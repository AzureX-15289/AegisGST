import json
from decimal import Decimal
from typing import Literal
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy import func
from sqlalchemy.orm import Session as DBSession

from app.db import get_db
from app.deps import current_user, require_client_user, require_role
from app.gemini import normalize_confidence
from app.models import (
    AuditEvent,
    ComplianceFlag,
    Document,
    Invoice,
    RuleLibrary,
    User,
)
from app.ledger import reconcile_invoice_against_latest_gstr2b
from app.rules_engine import evaluate_invoice
from app.schemas import CorrectedExtractedInvoiceFields

router = APIRouter(
    prefix="/invoices",
    tags=["invoices"],
    dependencies=[Depends(require_client_user)],
)
READ_ROLES = ["owner", "accountant", "reviewer"]
CONFIRM_ROLES = ["owner", "accountant"]
ZERO_MONEY = Decimal("0.00")


def _format_money(value: Decimal | None) -> str | None:
    return format(value.quantize(Decimal("0.01")), ".2f") if value is not None else None


def _confidence(invoice: Invoice) -> dict[str, float]:
    try:
        raw: object = json.loads(invoice.confidence_json or "{}")
    except json.JSONDecodeError:
        raw = {}
    return normalize_confidence(raw)


def _invoice_fields(invoice: Invoice) -> dict[str, str | None]:
    return {
        "vendor_name": invoice.vendor_name,
        "vendor_gstin": invoice.vendor_gstin,
        "invoice_no": invoice.invoice_no,
        "invoice_date": invoice.invoice_date,
        "taxable": _format_money(invoice.taxable),
        "cgst": _format_money(invoice.cgst),
        "sgst": _format_money(invoice.sgst),
        "igst": _format_money(invoice.igst),
        "total": _format_money(invoice.total),
    }


def _flag_response(flag: ComplianceFlag, rule: RuleLibrary) -> dict[str, object]:
    return {
        "id": str(flag.id),
        "org_id": str(flag.org_id),
        "invoice_id": str(flag.invoice_id),
        "rule_id": flag.rule_id,
        "rule_version": flag.rule_version,
        "category": flag.category,
        "title": rule.title,
        "rule_description": rule.description,
        "severity": rule.default_severity,
        "amount_at_risk": _format_money(flag.amount_at_risk) or "0.00",
        "explanation": flag.explanation,
        "status": flag.status,
        "created_at": flag.created_at.isoformat(),
    }


@router.get("")
def list_invoices(
    org_id: UUID,
    status: Literal["pending_review", "confirmed", "rejected", "missing"] | None = None,
    user: User = Depends(current_user),
    db: DBSession = Depends(get_db),
) -> list[dict[str, object]]:
    require_role(org_id, READ_ROLES)(user=user, db=db)
    open_flag_totals = (
        db.query(
            ComplianceFlag.invoice_id.label("invoice_id"),
            func.count(ComplianceFlag.id).label("open_flags_count"),
            func.coalesce(
                func.sum(ComplianceFlag.amount_at_risk), ZERO_MONEY
            ).label("amount_at_risk"),
        )
        .filter(ComplianceFlag.org_id == org_id, ComplianceFlag.status == "open")
        .group_by(ComplianceFlag.invoice_id)
        .subquery()
    )
    query = (
        db.query(
            Invoice,
            func.coalesce(open_flag_totals.c.open_flags_count, 0),
            func.coalesce(open_flag_totals.c.amount_at_risk, ZERO_MONEY),
        )
        .outerjoin(open_flag_totals, open_flag_totals.c.invoice_id == Invoice.id)
        .filter(Invoice.org_id == org_id)
    )
    rows: list[dict[str, object]] = []
    if status != "missing":
        if status is not None:
            query = query.filter(Invoice.status == status)
        rows = [
            {
                "id": str(invoice.id),
                "document_id": str(invoice.document_id),
                "vendor_name": invoice.vendor_name,
                "vendor_gstin": invoice.vendor_gstin,
                "invoice_no": invoice.invoice_no,
                "invoice_date": invoice.invoice_date,
                "total": _format_money(invoice.total),
                "status": invoice.status,
                "created_at": invoice.created_at.isoformat(),
                "open_flags_count": int(open_flags_count),
                "total_amount_at_risk": _format_money(amount_at_risk) or "0.00",
            }
            for invoice, open_flags_count, amount_at_risk in query.order_by(
                Invoice.created_at.desc()
            ).all()
        ]

    if status in (None, "missing"):
        latest_recon = (
            db.query(AuditEvent)
            .filter(
                AuditEvent.org_id == org_id,
                AuditEvent.action == "reconciliation.gstr2b",
            )
            .order_by(AuditEvent.created_at.desc())
            .first()
        )
        missing_bills = (
            (latest_recon.metadata_json or {}).get("missing_bills", [])
            if latest_recon
            else []
        )
        if missing_bills:
            existing_keys = {
                (
                    inv.vendor_gstin.strip().upper(),
                    inv.invoice_no.strip().casefold(),
                )
                for inv in db.query(Invoice)
                .filter(
                    Invoice.org_id == org_id,
                    Invoice.vendor_gstin.is_not(None),
                    Invoice.invoice_no.is_not(None),
                )
                .all()
            }
            missing_rows = []
            for bill in missing_bills:
                gstin = str(bill.get("gstin") or "").strip().upper()
                inv_no = str(bill.get("invoice_no") or "").strip()
                if not gstin or not inv_no:
                    continue
                if (gstin, inv_no.casefold()) in existing_keys:
                    continue
                missing_rows.append(
                    {
                        "id": f"missing-{gstin}-{inv_no}",
                        "document_id": "",
                        "vendor_name": None,
                        "vendor_gstin": gstin,
                        "invoice_no": inv_no,
                        "invoice_date": None,
                        "total": bill.get("total"),
                        "status": "missing",
                        "created_at": latest_recon.created_at.isoformat(),
                        "open_flags_count": 1,
                        "total_amount_at_risk": bill.get("tax") or "0.00",
                    }
                )
            rows = missing_rows + rows

    return rows


@router.get("/{invoice_id}")
def get_invoice(
    invoice_id: UUID,
    org_id: UUID,
    user: User = Depends(current_user),
    db: DBSession = Depends(get_db),
) -> dict[str, object]:
    require_role(org_id, READ_ROLES)(user=user, db=db)
    invoice = (
        db.query(Invoice)
        .filter_by(id=invoice_id, org_id=org_id)
        .first()
    )
    if invoice is None:
        raise HTTPException(status_code=404, detail="invoice not found")

    document = db.query(Document).filter_by(id=invoice.document_id, org_id=org_id).first()
    if document is None:
        raise HTTPException(status_code=404, detail="invoice document not found")

    flag_rows = (
        db.query(ComplianceFlag, RuleLibrary)
        .join(RuleLibrary, ComplianceFlag.rule_id == RuleLibrary.id)
        .filter(
            ComplianceFlag.invoice_id == invoice.id,
            ComplianceFlag.org_id == org_id,
        )
        .order_by(ComplianceFlag.created_at.desc())
        .all()
    )
    return {
        "id": str(invoice.id),
        "invoice_id": str(invoice.id),
        "org_id": str(invoice.org_id),
        "document_id": str(document.id),
        "status": invoice.status,
        "extracted": _invoice_fields(invoice),
        "confidence": _confidence(invoice),
        "created_at": invoice.created_at.isoformat(),
        "document": {
            "document_id": str(document.id),
            "filename": document.filename,
            "mime_type": document.mime_type,
            "size_bytes": document.size_bytes,
            "created_at": document.created_at.isoformat(),
        },
        "document_url": None,
        "flags": [
            _flag_response(flag, rule) for flag, rule in flag_rows
        ],
    }


@router.patch("/{invoice_id}/confirm")
def confirm_invoice(
    invoice_id: UUID,
    org_id: UUID,
    payload: CorrectedExtractedInvoiceFields,
    user: User = Depends(current_user),
    db: DBSession = Depends(get_db),
) -> dict[str, object]:
    require_role(org_id, CONFIRM_ROLES)(user=user, db=db)
    invoice = (
        db.query(Invoice)
        .filter_by(id=invoice_id, org_id=org_id)
        .first()
    )
    if invoice is None:
        raise HTTPException(status_code=404, detail="invoice not found")

    values = payload.model_dump()
    for field in ("vendor_name", "vendor_gstin", "invoice_no", "invoice_date"):
        setattr(invoice, field, values[field])
    for field in ("taxable", "cgst", "sgst", "igst", "total"):
        value = values[field]
        setattr(invoice, field, Decimal(value) if value is not None else None)
    invoice.status = "confirmed"
    db.flush()

    evaluate_invoice(db, invoice, user.id)
    reconcile_invoice_against_latest_gstr2b(db, invoice)
    db.add(
        AuditEvent(
            org_id=org_id,
            actor_user_id=user.id,
            entity_type="invoice",
            entity_id=invoice.id,
            action="invoice.confirmed",
            metadata_json={
                "status": invoice.status,
                "corrected_fields": sorted(values.keys()),
            },
        )
    )
    db.commit()
    return get_invoice(invoice_id, org_id, user, db)
