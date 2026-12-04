import json
import os
import subprocess
import sys
import unittest
from decimal import Decimal
from pathlib import Path

from app.gemini import _parse, _to_decimal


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
