import hashlib
import json
import os
import re
import time
from datetime import datetime, timedelta
from decimal import Decimal, InvalidOperation
import math
from typing import Any

from dotenv import load_dotenv
load_dotenv()

from sqlalchemy.orm import Session as DBSession

_client: Any | None = None

MODELS = ["gemini-2.5-flash-lite", "gemini-2.5-flash", "gemini-3.6-flash"]

PROMPT_VERSION = "v1"

CACHE_TTL_DAYS = int(os.getenv("EXTRACTION_CACHE_TTL_DAYS", "60"))
if CACHE_TTL_DAYS < 1:
    raise ValueError("EXTRACTION_CACHE_TTL_DAYS must be at least 1")

PROMPT = """You are reading a photographed invoice from an Indian business.
Extract these fields. Return ONLY valid JSON, no markdown, no commentary.

Schema:
{
  "vendor_name":   string or null,
  "vendor_gstin":  string or null (15 chars, GSTIN format),
  "invoice_no":    string or null,
  "invoice_date":  string or null (YYYY-MM-DD if possible),
  "taxable":       string or null (numeric only, no currency symbols),
  "cgst":          string or null,
  "sgst":          string or null,
  "igst":          string or null,
  "total":         string or null,
  "confidence": {
    "vendor_name":  number 0..1,
    "vendor_gstin": number 0..1,
    "invoice_no":   number 0..1,
    "invoice_date": number 0..1,
    "taxable":      number 0..1,
    "cgst":         number 0..1,
    "sgst":         number 0..1,
    "igst":         number 0..1,
    "total":        number 0..1
  }
}

Rules:
- Do NOT calculate any tax. Extract only what is printed.
- If a field is not visible, set value to null and confidence to 0.
- Numeric fields must be strings with only digits and one optional decimal point.
- Return a single JSON object. Nothing else.
"""


def _sha256(b: bytes) -> str:
    return hashlib.sha256(b).hexdigest()


def _strip_code_fence(text: str) -> str:
    text = text.strip()
    if text.startswith("```"):
        text = re.sub(r"^```(?:json)?\s*", "", text)
        text = re.sub(r"\s*```$", "", text)
    return text


def _to_decimal(value: Any) -> Decimal | None:
    if value is None or value == "":
        return None
    try:
        amount = Decimal(str(value).replace(",", "").replace("₹", "").strip())
        if not amount.is_finite() or abs(amount) >= Decimal("1000000000000"):
            return None
        return amount.quantize(Decimal("0.01"))
    except (InvalidOperation, ValueError):
        return None


def normalize_confidence(value: Any) -> dict[str, float]:
    fields = (
        "vendor_name",
        "vendor_gstin",
        "invoice_no",
        "invoice_date",
        "taxable",
        "cgst",
        "sgst",
        "igst",
        "total",
    )
    scores = value if isinstance(value, dict) else {}
    normalized: dict[str, float] = {}
    for field in fields:
        try:
            score = float(scores.get(field, 0))
        except (TypeError, ValueError):
            score = 0.0
        normalized[field] = (
            min(1.0, max(0.0, score)) if math.isfinite(score) else 0.0
        )
    return normalized


class ExtractionError(RuntimeError):
    """Raised when the model cannot return a usable invoice extraction."""


def _call_gemini(
    image_bytes: bytes,
    mime_type: str,
    client: Any,
    sdk_types: Any,
) -> tuple[str, str]:
    """Single attempt per model (3 models = 3 attempts max)."""
    last_err: Exception | None = None
    overall_start = time.time()

    for model in MODELS:
        started = time.time()
        try:
            response = client.models.generate_content(
                model=model,
                contents=[
                    sdk_types.Part.from_bytes(
                        data=image_bytes,
                        mime_type=mime_type,
                    ),
                    PROMPT,
                ],
            )
            elapsed = time.time() - started
            print(
                f"[gemini] SUCCESS model={model} "
                f"took={elapsed:.1f}s total={time.time() - overall_start:.1f}s",
                flush=True,
            )
            return response.text or "{}", model
        except Exception as e:
            elapsed = time.time() - started
            err = str(e)
            last_err = e
            print(
                f"[gemini] FAIL model={model} "
                f"took={elapsed:.1f}s err={err[:120]}",
                flush=True,
            )
            # move to next model — no retry within a model
            continue

    raise last_err if last_err else RuntimeError("all models failed")


def _parse(raw: str) -> dict[str, Any]:
    cleaned = _strip_code_fence(raw)
    try:
        data = json.loads(cleaned)
    except json.JSONDecodeError as e:
        raise ValueError(f"Gemini returned invalid JSON: {e}") from e

    if not isinstance(data, dict):
        raise ValueError("Gemini response must be a JSON object")

    def text_value(field: str, max_length: int) -> str | None:
        value = data.get(field)
        if value is None:
            return None
        if isinstance(value, (dict, list, bool)):
            raise ValueError(f"Gemini returned an invalid {field}")
        result = str(value).strip()
        if len(result) > max_length:
            raise ValueError(f"Gemini returned an oversized {field}")
        return result or None

    raw_confidence = data.get("confidence")

    return {
        "vendor_name": text_value("vendor_name", 255),
        "vendor_gstin": text_value("vendor_gstin", 15),
        "invoice_no": text_value("invoice_no", 64),
        "invoice_date": text_value("invoice_date", 16),
        "taxable": _to_decimal(data.get("taxable")),
        "cgst": _to_decimal(data.get("cgst")),
        "sgst": _to_decimal(data.get("sgst")),
        "igst": _to_decimal(data.get("igst")),
        "total": _to_decimal(data.get("total")),
        "confidence": normalize_confidence(raw_confidence),
    }


def extract_invoice(
    image_bytes: bytes,
    mime_type: str,
    db: DBSession,
) -> dict[str, Any]:
    """
    Postgres-backed cache with TTL. Same image + same prompt_version = cache hit.
    Uses db.flush() (not commit) so the caller can commit atomically.
    """
    from app.models import ExtractionCache

    sha = _sha256(image_bytes)
    now = datetime.utcnow()

    cached = (
        db.query(ExtractionCache)
        .filter_by(sha256=sha, prompt_version=PROMPT_VERSION)
        .first()
    )

    if cached and cached.expires_at > now:
        try:
            return _parse(cached.result_json)
        except (TypeError, ValueError):
            db.delete(cached)
            db.flush()

    try:
        api_key = os.getenv("GEMINI_API_KEY", "")
        if not api_key:
            raise RuntimeError("GEMINI_API_KEY is not set")

        from google import genai
        from google.genai import types

        global _client
        if _client is None:
            _client = genai.Client(
                api_key=api_key,
                http_options=types.HttpOptions(
                    api_version="v1beta",
                    timeout=90_000,
                ),
            )
        raw, model = _call_gemini(image_bytes, mime_type, _client, types)
    except Exception as exc:
        raise ExtractionError(str(exc)) from exc

    try:
        result = _parse(raw)
    except (TypeError, ValueError) as exc:
        raise ExtractionError(str(exc)) from exc

    new_expiry = now + timedelta(days=CACHE_TTL_DAYS)

    if cached:
        cached.result_json = raw
        cached.model_used = model
        cached.created_at = now
        cached.expires_at = new_expiry
    else:
        db.add(
            ExtractionCache(
                sha256=sha,
                prompt_version=PROMPT_VERSION,
                result_json=raw,
                model_used=model,
                created_at=now,
                expires_at=new_expiry,
            )
        )

    db.flush()  # push to DB; caller commits

    return result