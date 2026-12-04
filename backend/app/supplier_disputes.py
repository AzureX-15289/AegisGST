import re
from urllib.parse import quote
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, field_validator
from sqlalchemy.orm import Session as DBSession

from app.db import get_db
from app.deps import require_client_user, require_role
from app.models import AuditEvent, ComplianceFlag, Invoice, SupplierDispute, User

router = APIRouter(tags=["supplier-disputes"])


class SupplierDisputeRequest(BaseModel):
    supplier_phone: str
    flag_id: UUID | None = None

    @field_validator("supplier_phone")
    @classmethod
    def normalize_phone(cls, value: str) -> str:
        digits = re.sub(r"\D", "", value or "")
        if re.fullmatch(r"[6-9]\d{9}", digits):
            return f"+91{digits}"
        if re.fullmatch(r"0[6-9]\d{9}", digits):
            return f"+91{digits[1:]}"
        if re.fullmatch(r"[1-9]\d{7,14}", digits):
            return f"+{digits}"
        raise ValueError(
            "Enter a valid 10-digit Indian mobile or international phone number."
        )


@router.post("/invoices/{invoice_id}/supplier-disputes")
def create_supplier_dispute(
    invoice_id: UUID,
    org_id: UUID,
    payload: SupplierDisputeRequest,
    user: User = Depends(require_client_user),
    db: DBSession = Depends(get_db),
) -> dict[str, object]:
    require_role(org_id, ["owner", "accountant"])(user=user, db=db)
    invoice = db.query(Invoice).filter_by(id=invoice_id, org_id=org_id).first()
    if not invoice:
        raise HTTPException(status_code=404, detail="Invoice not found.")

    flag_query = db.query(ComplianceFlag).filter_by(
        org_id=org_id,
        invoice_id=invoice_id,
        status="open",
    )
    if payload.flag_id:
        flag_query = flag_query.filter(ComplianceFlag.id == payload.flag_id)
        flag = flag_query.first()
    else:
        flag = flag_query.order_by(
            ComplianceFlag.amount_at_risk.desc(),
            ComplianceFlag.created_at.desc(),
        ).first()
    if not flag:
        raise HTTPException(
            status_code=409,
            detail="This invoice has no open compliance issue to discuss.",
        )

    supplier = invoice.vendor_name or "supplier"
    invoice_number = invoice.invoice_no or "your invoice"
    message = (
        f"Hello {supplier}, we are reconciling {invoice_number}. "
        f"Our GST review flagged this item: {flag.explanation} "
        f"(Rule {flag.rule_id}). Please review it and share supporting details "
        "or a corrected document if needed. This is a reconciliation request "
        "for review; no conclusion or payment decision has been made."
    )
    dispute = SupplierDispute(
        org_id=org_id,
        invoice_id=invoice_id,
        supplier_phone=payload.supplier_phone,
        message=message,
        status="draft",
        created_by=user.id,
    )
    db.add(dispute)
    db.flush()
    db.add(
        AuditEvent(
            org_id=org_id,
            actor_user_id=user.id,
            entity_type="supplier_dispute",
            entity_id=dispute.id,
            action="supplier_dispute.drafted",
            metadata_json={
                "invoice_id": str(invoice_id),
                "flag_id": str(flag.id),
                "status": "draft",
            },
        )
    )
    db.commit()
    phone_digits = re.sub(r"\D", "", payload.supplier_phone)
    return {
        "dispute_id": str(dispute.id),
        "status": dispute.status,
        "draft_message": dispute.message,
        "whatsapp_url": f"https://wa.me/{phone_digits}?text={quote(message)}",
        "created_at": dispute.created_at.isoformat(),
    }
