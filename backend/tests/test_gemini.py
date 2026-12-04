import json
import os
import subprocess
import sys
import unittest
from decimal import Decimal
from pathlib import Path

from app.gemini import _parse, _parse_notice, _to_decimal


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


if __name__ == "__main__":
    unittest.main()
