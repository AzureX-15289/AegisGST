import hashlib
import json
import os
import subprocess
import sys
import unittest
from datetime import datetime, timedelta
from decimal import Decimal
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import Mock, patch

from sqlalchemy import create_engine
from sqlalchemy.orm import Session

from app.db import Base
from app.gemini import (
    _call_gemini,
    _parse,
    _parse_notice,
    _to_decimal,
    extract_notice,
)
from app.models import ExtractionCache


def _mock_gemini_types():
    return SimpleNamespace(
        Part=SimpleNamespace(from_bytes=Mock(return_value="image-part")),
        GenerateContentConfig=lambda **values: SimpleNamespace(**values),
        HttpOptions=lambda **values: SimpleNamespace(**values),
    )


class GeminiParsingTests(unittest.TestCase):
    def test_parse_normalizes_confidence_and_decimal_fields(self):
        result = _parse(
            json.dumps(
                {
                    "vendor_name": "Acme",
                    "taxable": "1,234.50",
                    "confidence": {"vendor_name": 1.4, "total": "0.8"},
                }
            )
        )

        self.assertEqual(result["vendor_name"], "Acme")
        self.assertEqual(result["taxable"], Decimal("1234.50"))
        self.assertEqual(result["confidence"]["vendor_name"], 1.0)
        self.assertEqual(result["confidence"]["total"], 0.8)
        self.assertEqual(result["confidence"]["cgst"], 0.0)

    def test_parse_rejects_non_object_response(self):
        with self.assertRaisesRegex(ValueError, "JSON object"):
            _parse("[]")

    def test_non_finite_amounts_are_ignored(self):
        self.assertIsNone(_to_decimal("NaN"))
        self.assertIsNone(_to_decimal("Infinity"))

    def test_notice_parser_preserves_decimal_amount_and_rejects_rounding(self):
        notice = _parse_notice(
            json.dumps(
                {
                    "notice_type": "ASMT-10",
                    "due_date": "2026-08-15",
                    "amount_demanded": "1250.50",
                    "plain_explanation": "A plain-language explanation.",
                    "draft_reply": "A human-review draft.",
                }
            )
        )
        self.assertEqual(notice["amount_demanded"], Decimal("1250.50"))
        self.assertEqual(notice["due_date"].isoformat(), "2026-08-15")

        with self.assertRaisesRegex(ValueError, "amount_demanded"):
            _parse_notice(
                json.dumps(
                    {
                        "amount_demanded": "1.005",
                        "plain_explanation": "Explanation.",
                        "draft_reply": "Draft.",
                    }
                )
            )

    def test_api_import_defers_vision_dependencies(self):
        backend_dir = Path(__file__).resolve().parents[1]
        environment = os.environ.copy()
        environment["DATABASE_URL"] = "sqlite://"
        result = subprocess.run(
            [
                sys.executable,
                "-c",
                "import sys; import app.main; "
                "assert 'PIL' not in sys.modules; "
                "assert 'google.genai' not in sys.modules",
            ],
            cwd=backend_dir,
            env=environment,
            capture_output=True,
            text=True,
        )

        self.assertEqual(result.returncode, 0, result.stderr)

    def test_gemini_rotates_keys_on_rate_limit(self):
        types = _mock_gemini_types()
        rate_limited_client = SimpleNamespace(
            models=SimpleNamespace(
                generate_content=Mock(side_effect=RuntimeError("HTTP 429 quota"))
            )
        )
        working_client = SimpleNamespace(
            models=SimpleNamespace(
                generate_content=Mock(return_value=SimpleNamespace(text="{}"))
            )
        )
        with (
            patch.dict(os.environ, {"GEMINI_API_KEY": " key-one, ,key-two, "}),
            patch("app.gemini._key_rotation_index", 0),
            patch(
                "app.gemini._get_gemini_client",
                side_effect=[
                    (rate_limited_client, types),
                    (working_client, types),
                ],
            ) as get_client,
            patch("app.gemini.time.sleep") as sleep,
        ):
            result, model = _call_gemini(b"image", "image/jpeg")

        self.assertEqual((result, model), ("{}", "gemini-3.8-flash"))
        self.assertEqual(
            [call.args[0] for call in get_client.call_args_list],
            ["key-one", "key-two"],
        )
        sleep.assert_called_once_with(0.5)
        self.assertEqual(
            working_client.models.generate_content.call_args.kwargs[
                "config"
            ].http_options.timeout,
            12_000,
        )

    def test_gemini_cascades_to_flash_lite_on_service_unavailable(self):
        types = _mock_gemini_types()
        client = SimpleNamespace(
            models=SimpleNamespace(
                generate_content=Mock(
                    side_effect=[
                        RuntimeError("HTTP 503 unavailable"),
                        SimpleNamespace(text="{}"),
                    ]
                )
            )
        )
        with (
            patch.dict(os.environ, {"GEMINI_API_KEY": "single-key"}),
            patch("app.gemini._key_rotation_index", 0),
            patch("app.gemini._get_gemini_client", return_value=(client, types)),
            patch("app.gemini.time.sleep"),
        ):
            result, model = _call_gemini(b"image", "image/jpeg")

        self.assertEqual((result, model), ("{}", "gemini-3.5-flash-lite"))
        calls = client.models.generate_content.call_args_list
        self.assertEqual(
            [call.kwargs["model"] for call in calls],
            ["gemini-3.8-flash", "gemini-3.5-flash-lite"],
        )

    def test_upstream_quota_failure_is_diagnostic_and_redacts_api_key(self):
        types = _mock_gemini_types()
        client = SimpleNamespace(
            models=SimpleNamespace(
                generate_content=Mock(
                    side_effect=RuntimeError("HTTP 429 quota for single-key")
                )
            )
        )
        with (
            patch.dict(os.environ, {"GEMINI_API_KEY": "single-key"}),
            patch("app.gemini._key_rotation_index", 0),
            patch("app.gemini._get_gemini_client", return_value=(client, types)),
            patch("app.gemini.time.sleep"),
            self.assertLogs("app.gemini", level="WARNING") as captured_logs,
            self.assertRaisesRegex(
                RuntimeError,
                r"model=gemini-3\.5-flash-lite.*HTTP 429 quota for \[REDACTED\]",
            ),
        ):
            _call_gemini(b"image", "image/jpeg")

        self.assertNotIn("single-key", "\n".join(captured_logs.output))

    def test_gemini_retry_budget_limits_attempt_timeouts(self):
        types = _mock_gemini_types()
        clock = [0.0]
        request_timeouts = []

        def exhaust_request_budget(**kwargs):
            timeout_ms = kwargs["config"].http_options.timeout
            request_timeouts.append(timeout_ms)
            clock[0] += timeout_ms / 1000
            raise RuntimeError("HTTP 429 quota")

        client = SimpleNamespace(
            models=SimpleNamespace(
                generate_content=Mock(side_effect=exhaust_request_budget)
            )
        )

        def advance_clock(seconds):
            clock[0] += seconds

        with (
            patch.dict(os.environ, {"GEMINI_API_KEY": "single-key"}),
            patch("app.gemini._key_rotation_index", 0),
            patch("app.gemini._get_gemini_client", return_value=(client, types)),
            patch("app.gemini.time.monotonic", side_effect=lambda: clock[0]),
            patch("app.gemini.time.sleep", side_effect=advance_clock),
            self.assertRaisesRegex(RuntimeError, "20-second retry budget"),
        ):
            _call_gemini(b"image", "image/jpeg")

        self.assertEqual(request_timeouts, [12_000, 6_500])
        self.assertLessEqual(clock[0], 20.0)

    def test_notice_extraction_cache_skips_gemini_for_repeated_document(self):
        engine = create_engine("sqlite://")
        Base.metadata.create_all(engine)
        document = b"%PDF-1.7\ncached notice"
        result_json = json.dumps(
            {
                "notice_type": "ASMT-10",
                "reference_no": "REF-1",
                "due_date": "2026-08-15",
                "amount_demanded": "1250.50",
                "plain_explanation": "A notice explanation.",
                "draft_reply": "A draft reply.",
            }
        )
        with Session(engine) as db:
            db.add(
                ExtractionCache(
                    sha256=hashlib.sha256(document).hexdigest(),
                    prompt_version="notice-v1-hi",
                    result_json=result_json,
                    model_used="gemini-3.8-flash",
                    created_at=datetime.utcnow(),
                    expires_at=datetime.utcnow() + timedelta(days=1),
                )
            )
            db.commit()
            with patch("app.gemini._call_gemini") as call_gemini:
                result = extract_notice(document, "application/pdf", "hi", db)

        self.assertEqual(result["reference_no"], "REF-1")
        self.assertEqual(result["amount_demanded"], Decimal("1250.50"))
        call_gemini.assert_not_called()
        engine.dispose()


if __name__ == "__main__":
    unittest.main()
