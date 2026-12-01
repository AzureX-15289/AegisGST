import hashlib
import io
import json
from uuid import UUID

from fastapi import APIRouter, Depends, File, HTTPException, UploadFile
from PIL import Image
from sqlalchemy.orm import Session as DBSession

from app.db import get_db
from app.deps import current_user, require_role
from app.gemini import extract_invoice
from app.models import Document, Invoice, User

router = APIRouter(prefix="/documents", tags=["documents"])


def _compress_image(image_bytes: bytes, max_dim: int = 1920, quality: int = 85) -> bytes:
    """Resize + re-encode to JPEG. Cuts 5MB phone photos to ~300KB."""
    try:
        img = Image.open(io.BytesIO(image_bytes))
    except Exception:
        return image_bytes  # not a valid image; Gemini will fail cleanly

    if img.mode in ("RGBA", "P"):
        img = img.convert("RGB")

    if max(img.size) > max_dim:
        ratio = max_dim / max(img.size)
        new_size = tuple(int(d * ratio) for d in img.size)
        img = img.resize(new_size, Image.LANCZOS)

    out = io.BytesIO()
    img.save(out, format="JPEG", quality=quality, optimize=True)
    return out.getvalue()


@router.post("/upload")
async def upload_document(
    org_id: UUID,
    file: UploadFile = File(...),
    user: User = Depends(current_user),
    db: DBSession = Depends(get_db),
):
    require_role(org_id, ["owner", "accountant"])(user=user, db=db)

    if not file.content_type or not file.content_type.startswith("image/"):
        raise HTTPException(400, "file must be an image")

    data = await file.read()
    if len(data) > 10 * 1024 * 1024:
        raise HTTPException(400, "file must be under 10MB")

    data = _compress_image(data)
    mime_type = "image/jpeg"

    sha256 = hashlib.sha256(data).hexdigest()

    doc = Document(
        org_id=org_id,
        uploaded_by=user.id,
        filename=file.filename or "upload",
        mime_type=mime_type,
        size_bytes=len(data),
        sha256=sha256,
    )
    db.add(doc)
    db.flush()

    try:
        extracted = extract_invoice(data, mime_type, db)
    except Exception as e:
        db.rollback()
        raise HTTPException(502, f"extraction failed: {e}")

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
    db.commit()

    return {
        "document_id": str(doc.id),
        "invoice_id": str(inv.id),
        "extracted": {
            k: (str(v) if hasattr(v, "as_tuple") else v)
            for k, v in extracted.items()
            if k != "confidence"
        },
        "confidence": extracted["confidence"],
        "status": inv.status,
    }