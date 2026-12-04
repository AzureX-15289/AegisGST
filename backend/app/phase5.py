import hashlib
import secrets
from datetime import datetime, timedelta, timezone
from decimal import Decimal
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.orm import Session as DBSession

from app.db import get_db
from app.deps import current_user, require_client_user, require_role
from app.models import (
    AuditEvent,
    ComplianceFlag,
    Document,
    Invoice,
    Notice,
    Organization,
    Supplier,
    TrustScore,
    User,
)
from app.rules_engine import evaluate_invoice

router = APIRouter(tags=["filings", "audit-events", "demo"])
READ_ROLES = ["owner", "accountant", "reviewer"]
WRITE_ROLES = ["owner", "accountant"]
ZERO = Decimal("0.00")
CENT = Decimal("0.01")
DEMO_NOTICE_REFERENCE = "DEMO-ASMT-10-001"
DEMO_SUPPLIER_GSTIN = "27AABCS1234F1Z5"


def _money(value: Decimal) -> str:
    return format(value.quantize(CENT), ".2f")


@router.post("/filings/simulate")
def simulate_filing(
    org_id: UUID,
    user: User = Depends(require_client_user),
    db: DBSession = Depends(get_db),
) -> dict[str, object]:
    require_role(org_id, WRITE_ROLES)(user=user, db=db)
    flags = (
        db.query(ComplianceFlag)
        .filter(
            ComplianceFlag.org_id == org_id,
            ComplianceFlag.status == "open",
        )
        .all()
    )
    total_at_risk = sum((flag.amount_at_risk for flag in flags), ZERO).quantize(CENT)
    filed_at = datetime.now(timezone.utc)
    arn = f"SIM-ARN-{filed_at.strftime('%Y%m%d')}-{secrets.token_hex(3).upper()}"
    disclaimer = "Simulated filing only. Real GST filing requires GSP licensing."
    db.add(
        AuditEvent(
            org_id=org_id,
            actor_user_id=user.id,
            entity_type="gst_filing",
            entity_id=org_id,
            action="filing.simulated",
            metadata_json={
                "arn": arn,
                "status": "simulated_filed",
                "total_at_risk": _money(total_at_risk),
                "open_flags_count": len(flags),
                "disclaimer": disclaimer,
                "filed_at": filed_at.isoformat(),
            },
        )
    )
    db.commit()
    return {
        "arn": arn,
        "status": "simulated_filed",
        "open_flags_at_filing": len(flags),
        "disclaimer": disclaimer,
        "filed_at": filed_at.isoformat(),
    }


@router.get("/audit-events")
def list_audit_events(
    org_id: UUID,
    user: User = Depends(current_user),
    db: DBSession = Depends(get_db),
) -> list[dict[str, object]]:
    require_role(org_id, READ_ROLES)(user=user, db=db)
    events = (
        db.query(AuditEvent)
        .filter(AuditEvent.org_id == org_id)
        .order_by(AuditEvent.created_at.desc(), AuditEvent.id.desc())
        .limit(50)
        .all()
    )
    return [
        {
            "id": str(event.id),
            "action": event.action,
            "entity_type": event.entity_type,
            "entity_id": str(event.entity_id),
            "actor_user_id": (
                str(event.actor_user_id) if event.actor_user_id is not None else None
            ),
            "metadata_json": event.metadata_json,
            "created_at": event.created_at.isoformat(),
        }
        for event in events
    ]


def _demo_invoice(
    db: DBSession,
    *,
    org_id: UUID,
    user_id: UUID,
    suffix: str,
    vendor_name: str,
    vendor_gstin: str,
    invoice_no: str,
    taxable: Decimal,
    cgst: Decimal,
    sgst: Decimal,
    total: Decimal,
) -> Invoice:
    sha256 = hashlib.sha256(
        f"{org_id}:aegisgst-phase5-demo:{suffix}".encode("utf-8")
    ).hexdigest()
    document = Document(
        org_id=org_id,
        uploaded_by=user_id,
        filename=f"{invoice_no.lower()}.jpg",
        mime_type="image/jpeg",
        size_bytes=184_320,
        sha256=sha256,
    )
    db.add(document)
    db.flush()
    invoice = Invoice(
        document_id=document.id,
        org_id=org_id,
        vendor_name=vendor_name,
        vendor_gstin=vendor_gstin,
        invoice_no=invoice_no,
        invoice_date="2026-04-15",
        taxable=taxable,
        cgst=cgst,
        sgst=sgst,
        igst=ZERO,
        total=total,
        status="confirmed",
    )
    return invoice


def _demo_seed_response(
    *,
    seeded: bool,
    invoice_count: int,
    flag_count: int,
    total_at_risk: str,
    sample_notice_exists: bool,
) -> dict[str, object]:
    return {
        "seeded": seeded,
        "invoice_count": invoice_count,
        "flag_count": flag_count,
        "total_at_risk": total_at_risk,
        "sample_notice_exists": sample_notice_exists,
    }


@router.post("/demo/seed")
def seed_demo_data(
    org_id: UUID,
    user: User = Depends(require_client_user),
    db: DBSession = Depends(get_db),
) -> dict[str, object]:
    require_role(org_id, WRITE_ROLES)(user=user, db=db)
    org = (
        db.query(Organization)
        .filter(Organization.id == org_id)
        .with_for_update()
        .first()
    )
    if org is None:
        raise HTTPException(status_code=404, detail="organization not found")

    existing_seed = (
        db.query(AuditEvent)
        .filter(
            AuditEvent.org_id == org_id,
            AuditEvent.action == "demo.seeded",
        )
        .order_by(AuditEvent.created_at.desc())
        .first()
    )
    if existing_seed is not None:
        metadata = existing_seed.metadata_json
        return _demo_seed_response(
            seeded=False,
            invoice_count=int(metadata["invoice_count"]),
            flag_count=int(metadata["flag_count"]),
            total_at_risk=str(metadata["total_at_risk"]),
            sample_notice_exists=bool(metadata["sample_notice_exists"]),
        )

    invoices = [
        _demo_invoice(
            db,
            org_id=org_id,
            user_id=user.id,
            suffix="sharma-steel-001",
            vendor_name="Sharma Steel",
            vendor_gstin=DEMO_SUPPLIER_GSTIN,
            invoice_no="SS-2026-001",
            taxable=Decimal("100000.00"),
            cgst=Decimal("9000.00"),
            sgst=Decimal("9000.00"),
            total=Decimal("118000.00"),
        ),
        _demo_invoice(
            db,
            org_id=org_id,
            user_id=user.id,
            suffix="metro-components-001",
            vendor_name="Metro Components",
            vendor_gstin="27AAPFU0939F1ZV",
            invoice_no="MC-2026-001",
            taxable=Decimal("200000.00"),
            cgst=Decimal("18000.00"),
            sgst=Decimal("18000.00"),
            total=Decimal("219500.00"),
        ),
    ]
    db.add_all(invoices)
    db.flush()

    demo_flags = []
    for invoice in invoices:
        demo_flags.extend(evaluate_invoice(db, invoice, actor_user_id=user.id))
    db.flush()
    demo_flag_ids = [flag.id for flag in demo_flags]
    open_demo_flags = (
        db.query(ComplianceFlag)
        .filter(
            ComplianceFlag.org_id == org_id,
            ComplianceFlag.invoice_id.in_([invoice.id for invoice in invoices]),
            ComplianceFlag.status == "open",
        )
        .all()
    )
    total_at_risk = sum(
        (flag.amount_at_risk for flag in open_demo_flags), ZERO
    ).quantize(CENT)
    if total_at_risk != Decimal("34500.00"):
        raise RuntimeError(
            f"Demo compliance flags totalled {_money(total_at_risk)}, expected 34500.00"
        )

    supplier = db.get(Supplier, DEMO_SUPPLIER_GSTIN)
    trust_score = db.get(TrustScore, DEMO_SUPPLIER_GSTIN)
    if supplier is None or trust_score is None:
        raise RuntimeError("Demo supplier trust data was not created")
    supplier.legal_name = "Sharma Steel"

    sample_notice = (
        db.query(Notice)
        .filter(
            Notice.org_id == org_id,
            Notice.reference_no == DEMO_NOTICE_REFERENCE,
        )
        .first()
    )
    if sample_notice is None:
        sample_notice = Notice(
            org_id=org_id,
            notice_type="ASMT-10",
            reference_no=DEMO_NOTICE_REFERENCE,
            due_date=datetime.now(timezone.utc).date() + timedelta(days=30),
            amount_demanded=Decimal("12500.00"),
            plain_explanation=(
                "Sample notice: the tax department requests clarification "
                "about a return entry."
            ),
            draft_reply=(
                "We are reviewing the cited return entry and will provide "
                "supporting records for your consideration."
            ),
            status="open",
        )
        db.add(sample_notice)
    db.flush()

    invoice_count = len(invoices)
    flag_count = len(open_demo_flags)
    total_at_risk_text = _money(total_at_risk)
    sample_notice_exists = True
    db.add(
        AuditEvent(
            org_id=org_id,
            actor_user_id=user.id,
            entity_type="organization",
            entity_id=org_id,
            action="demo.seeded",
            metadata_json={
                "invoice_count": invoice_count,
                "flag_count": flag_count,
                "flag_ids": [str(flag_id) for flag_id in demo_flag_ids],
                "total_at_risk": total_at_risk_text,
                "sample_notice_exists": sample_notice_exists,
                "supplier_gstin": DEMO_SUPPLIER_GSTIN,
            },
        )
    )
    db.commit()
    return _demo_seed_response(
        seeded=True,
        invoice_count=invoice_count,
        flag_count=flag_count,
        total_at_risk=total_at_risk_text,
        sample_notice_exists=sample_notice_exists,
    )

