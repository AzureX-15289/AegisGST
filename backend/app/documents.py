import hashlib
import io
import json
import re
import warnings
from uuid import UUID

from fastapi import APIRouter, Depends, File, HTTPException, UploadFile
from sqlalchemy.exc import SQLAlchemyError
from sqlalchemy.orm import Session as DBSession

from app.db import get_db
from app.deps import current_user, require_client_user, require_role
from app.gemini import ExtractionError, extract_invoice, normalize_confidence
from app.models import AuditEvent, Document, Invoice, User
from app.ledger import reconcile_invoice_against_latest_gstr2b
from app.rules_engine import evaluate_invoice

router = APIRouter(
    prefix="/documents",
    tags=["documents"],
    dependencies=[Depends(require_client_user)],
)

MAX_UPLOAD_SIZE = 10 * 1024 * 1024
MAX_IMAGE_DIMENSION = 1920
COMPRESSIBLE_IMAGE_TYPES = {"image/jpeg", "image/jpg", "image/png", "image/webp", "image/bmp", "image/tiff", "image/gif"}
DIRECT_PASSTHROUGH_TYPES = {"application/pdf", "image/heic", "image/heif", "image/avif", "text/plain", "text/csv"}
ALLOWED_MIME_TYPES = COMPRESSIBLE_IMAGE_TYPES | DIRECT_PASSTHROUGH_TYPES

EXTENSION_MIME_MAP = {
    ".jpg": "image/jpeg",
    ".jpeg": "image/jpeg",
    ".png": "image/png",
    ".webp": "image/webp",
    ".heic": "image/heic",
    ".heif": "image/heif",
    ".heics": "image/heic",
    ".heifs": "image/heif",
    ".avif": "image/avif",
    ".gif": "image/gif",
    ".bmp": "image/bmp",
    ".tif": "image/tiff",
    ".tiff": "image/tiff",
    ".pdf": "application/pdf",
    ".csv": "text/csv",
    ".txt": "text/plain",
}


def resolve_upload_mime_type(file: UploadFile) -> str:
    raw_type = (file.content_type or "").split(";", maxsplit=1)[0].strip().lower()
    if raw_type == "image/heic-sequence":
        return "image/heic"
    if raw_type == "image/heif-sequence":
        return "image/heif"
    if raw_type and raw_type != "application/octet-stream":
        return raw_type
    filename = (file.filename or "").lower()
    for ext, mime in EXTENSION_MIME_MAP.items():
        if filename.endswith(ext):
            return mime
    return raw_type


def _compress_image(image_bytes: bytes) -> bytes:
    """Validate, orient, resize and re-encode a JPEG or PNG as JPEG."""
    from PIL import Image, ImageOps, UnidentifiedImageError

    try:
        with warnings.catch_warnings():
            warnings.simplefilter("error", Image.DecompressionBombWarning)
            with Image.open(io.BytesIO(image_bytes)) as source:
                if source.format not in {"JPEG", "PNG", "WEBP", "BMP", "TIFF", "GIF"}:
                    raise ValueError("unsupported image format")
                source.verify()

            with Image.open(io.BytesIO(image_bytes)) as source:
                source.load()
                image = ImageOps.exif_transpose(source)
                if max(image.size) > MAX_IMAGE_DIMENSION:
                    ratio = MAX_IMAGE_DIMENSION / max(image.size)
                    new_size = tuple(
                        max(1, int(dimension * ratio)) for dimension in image.size
                    )
                    image = image.resize(new_size, Image.Resampling.LANCZOS)
                if image.mode != "RGB":
                    image = image.convert("RGB")

                output = io.BytesIO()
                image.save(output, format="JPEG", quality=85, optimize=True)
                return output.getvalue()
    except (
        Image.DecompressionBombError,
        Image.DecompressionBombWarning,
        OSError,
        UnidentifiedImageError,
        ValueError,
    ) as exc:
        raise ValueError("file must be a valid JPEG or PNG image") from exc


def _invoice_to_response(doc: Document, inv: Invoice, duplicate: bool = False) -> dict:
    """Build the API response shape from an existing document + invoice."""

    def _fmt(v):
        return str(v) if v is not None else None

    try:
        confidence = json.loads(inv.confidence_json or "{}")
    except json.JSONDecodeError:
        confidence = {}

    return {
        "document_id": str(doc.id),
        "invoice_id": str(inv.id),
        "extracted": {
            "vendor_name": inv.vendor_name,
            "vendor_gstin": inv.vendor_gstin,
            "invoice_no": inv.invoice_no,
            "invoice_date": inv.invoice_date,
            "taxable": _fmt(inv.taxable),
            "cgst": _fmt(inv.cgst),
            "sgst": _fmt(inv.sgst),
            "igst": _fmt(inv.igst),
            "total": _fmt(inv.total),
        },
        "confidence": normalize_confidence(confidence),
        "status": inv.status,
        "duplicate": duplicate,
    }


@router.post("/upload")
def upload_document(
    org_id: UUID,
    file: UploadFile = File(...),
    user: User = Depends(current_user),
    db: DBSession = Depends(get_db),
):
    require_role(org_id, ["owner", "accountant"])(user=user, db=db)

    content_type = resolve_upload_mime_type(file)
    if content_type not in ALLOWED_MIME_TYPES:
        raise HTTPException(
            400,
            "Unsupported file type. Upload a PDF, image (JPEG, PNG, WebP, HEIC), or CSV/text file.",
        )

    source_data = file.file.read(MAX_UPLOAD_SIZE + 1)
    if len(source_data) > MAX_UPLOAD_SIZE:
        raise HTTPException(400, "file must be 10MB or smaller")
    if not source_data:
        raise HTTPException(400, "file is empty")

    source_size = len(source_data)
    if content_type == "application/pdf":
        if not source_data.startswith(b"%PDF-"):
            raise HTTPException(400, "The uploaded PDF is invalid.")
        data = source_data
        mime_type = "application/pdf"
    elif content_type in DIRECT_PASSTHROUGH_TYPES:
        data = source_data
        mime_type = content_type
    else:
        try:
            data = _compress_image(source_data)
        except ValueError as exc:
            raise HTTPException(400, str(exc)) from exc
        mime_type = "image/jpeg"

    sha256 = hashlib.sha256(data).hexdigest()

    # ── Dedup short-circuit ──────────────────────────────────────────
    # If this exact image was already uploaded for this org, return the
    # existing invoice instead of creating a new document + invoice pair.
    existing_doc = (
        db.query(Document)
        .filter_by(org_id=org_id, sha256=sha256)
        .first()
    )
    if existing_doc:
        existing_inv = (
            db.query(Invoice)
            .filter_by(document_id=existing_doc.id)
            .first()
        )
        if existing_inv:
            extracted = extract_invoice(data, mime_type, db)
            existing_inv.vendor_name = extracted["vendor_name"]
            existing_inv.vendor_gstin = extracted["vendor_gstin"]
            existing_inv.invoice_no = extracted["invoice_no"]
            existing_inv.invoice_date = extracted["invoice_date"]
            existing_inv.taxable = extracted["taxable"]
            existing_inv.cgst = extracted["cgst"]
            existing_inv.sgst = extracted["sgst"]
            existing_inv.igst = extracted["igst"]
            existing_inv.total = extracted["total"]
            existing_inv.confidence_json = json.dumps(extracted["confidence"])
            db.flush()
            evaluate_invoice(db, existing_inv, user.id)
            reconcile_invoice_against_latest_gstr2b(db, existing_inv)
            db.commit()
            return _invoice_to_response(existing_doc, existing_inv, duplicate=True)

    # ── New upload ───────────────────────────────────────────────────
    doc = Document(
        org_id=org_id,
        uploaded_by=user.id,
        filename=re.split(r"[\\/]", file.filename or "invoice")[-1][:255],
        mime_type=mime_type,
        size_bytes=source_size,
        sha256=sha256,
    )
    db.add(doc)
    db.flush()

    try:
        extracted = extract_invoice(data, mime_type, db)
    except ExtractionError as e:
        db.rollback()
        raise HTTPException(502, f"extraction failed: {e}")
    except SQLAlchemyError:
        db.rollback()
        raise

    inv = Invoice(
        document_id=doc.id,
        org_id=org_id,
        vendor_name=extracted["vendor_name"],
        vendor_gstin=extracted["vendor_gstin"],
        invoice_no=extracted["invoice_no"],
        invoice_date=extracted["invoice_date"],
        taxable=extracted["taxable"],
        cgst=extracted["cgst"],
        sgst=extracted["sgst"],
        igst=extracted["igst"],
        total=extracted["total"],
        confidence_json=json.dumps(extracted["confidence"]),
        status="pending_review",
    )
    db.add(inv)
    try:
        db.flush()
        evaluate_invoice(db, inv, user.id)
        reconcile_invoice_against_latest_gstr2b(db, inv)
        db.add(
            AuditEvent(
                org_id=org_id,
                actor_user_id=user.id,
                entity_type="invoice",
                entity_id=inv.id,
                action="invoice.extracted",
                metadata_json={
                    "document_id": str(doc.id),
                    "status": inv.status,
                },
            )
        )
        db.commit()
    except SQLAlchemyError:
        db.rollback()
        raise

    return _invoice_to_response(doc, inv, duplicate=False)