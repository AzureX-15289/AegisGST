import hashlib
import json
import os
import re
import time
from datetime import datetime, timedelta
from decimal import Decimal, InvalidOperation
from typing import Any

from dotenv import load_dotenv
load_dotenv()

from google import genai
from google.genai import types
from sqlalchemy.orm import Session as DBSession

_api_key = os.getenv("GEMINI_API_KEY", "")
_client = (
    genai.Client(
        api_key=_api_key,
        http_options=types.HttpOptions(
            api_version="v1beta",
            timeout=45_000,  # Six app-level attempts stay within Vercel's 300s limit.
        ),
    )
    if _api_key
    else None
)

MODELS = ["gemini-2.5-flash-lite", "gemini-2.5-flash", "gemini-3.6-flash"]

PROMPT_VERSION = "v1"

# Cache TTL in days. Override via env var; default 60.
CACHE_TTL_DAYS = int(os.getenv("EXTRACTION_CACHE_TTL_DAYS", "60"))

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
        return Decimal(str(value).replace(",", "").replace("₹", "").strip())
    except (InvalidOperation, ValueError):
        return None


def _call_gemini(image_bytes: bytes, mime_type: str) -> tuple[str, str]:
    """Try each model with retries. Returns (raw_response_text, model_used)."""
    if _client is None:
        raise RuntimeError("GEMINI_API_KEY is not set")

    last_err: Exception | None = None
    overall_start = time.time()

    for model in MODELS:
        for attempt in range(2):
            started = time.time()
            try:
                response = _client.models.generate_content(
                    model=model,
                    contents=[
                        types.Part.from_bytes(data=image_bytes, mime_type=mime_type),
                        PROMPT,
                    ],
                )
                elapsed = time.time() - started
                print(
                    f"[gemini] SUCCESS model={model} attempt={attempt + 1} "
                    f"took={elapsed:.1f}s total={time.time() - overall_start:.1f}s",
                    flush=True,
                )
                return response.text or "{}", model
            except Exception as e:
                elapsed = time.time() - started
                err = str(e)
                last_err = e
                print(
                    f"[gemini] FAIL model={model} attempt={attempt + 1} "
                    f"took={elapsed:.1f}s err={err[:120]}",
                    flush=True,
                )

                transient = (
                    "503" in err
                    or "429" in err
                    or "UNAVAILABLE" in err
                    or "RESOURCE_EXHAUSTED" in err
                    or "overloaded" in err.lower()
                )

                if transient and attempt == 0:
                    time.sleep(2)
                    continue

                break

    raise last_err if last_err else RuntimeError("all models failed")


def _parse(raw: str) -> dict[str, Any]:
    cleaned = _strip_code_fence(raw)
    try:
        data = json.loads(cleaned)
    except json.JSONDecodeError as e:
        raise ValueError(f"Gemini returned invalid JSON: {e}") from e

    return {
        "vendor_name": data.get("vendor_name"),
        "vendor_gstin": data.get("vendor_gstin"),
        "invoice_no": data.get("invoice_no"),
        "invoice_date": data.get("invoice_date"),
        "taxable": _to_decimal(data.get("taxable")),
        "cgst": _to_decimal(data.get("cgst")),
        "sgst": _to_decimal(data.get("sgst")),
        "igst": _to_decimal(data.get("igst")),
        "total": _to_decimal(data.get("total")),
        "confidence": data.get("confidence", {}),
    }


def extract_invoice(
    image_bytes: bytes,
    mime_type: str,
    db: DBSession,
) -> dict[str, Any]:
    """
    Postgres-backed cache with TTL. Same image + same prompt_version = cache hit.
    Expired entries are treated as misses and refreshed in place on the next call.
    """
    from app.models import ExtractionCache  # local import avoids circular dep

    sha = _sha256(image_bytes)
    now = datetime.utcnow()

    cached = (
        db.query(ExtractionCache)
        .filter_by(sha256=sha, prompt_version=PROMPT_VERSION)
        .first()
    )

    if cached and cached.expires_at > now:
        return _parse(cached.result_json)

    # Cache miss or expired → real Gemini call
    raw, model = _call_gemini(image_bytes, mime_type)
    result = _parse(raw)  # validate before caching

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
    db.commit()

    return result