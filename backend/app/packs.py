import unicodedata
from datetime import datetime, timezone
from decimal import Decimal
from io import BytesIO
from typing import Any
from uuid import UUID

from fastapi import APIRouter, Depends
from fastapi.responses import StreamingResponse
from sqlalchemy import func
from sqlalchemy.orm import Session as DBSession

from app.db import get_db
from app.deps import current_user, require_client_user, require_role
from app.models import (
    AuditEvent,
    AuditPack,
    ComplianceFlag,
    Invoice,
    Membership,
    Organization,
    RuleLibrary,
    TrustScore,
    User,
)

router = APIRouter(
    tags=["audit-packs", "accountant"],
    dependencies=[Depends(require_client_user)],
)
READ_ROLES = ["owner", "accountant", "reviewer"]
ZERO = Decimal("0.00")
CENT = Decimal("0.01")


def _money(value: Decimal) -> str:
    return format(value.quantize(CENT), ".2f")


def _pdf_text(value: object) -> str:
    normalized = unicodedata.normalize("NFKD", str(value))
    return normalized.encode("latin-1", errors="replace").decode("latin-1")


def _add_pdf_text(pdf: Any, text: object, *, bold: bool = False) -> None:
    pdf.set_font("Helvetica", style="B" if bold else "", size=10)
    pdf.multi_cell(
        pdf.epw,
        6,
        _pdf_text(text),
        new_x="LMARGIN",
        new_y="NEXT",
    )


def _build_audit_pack_pdf(
    *,
    pack_id: UUID,
    org_name: str,
    period_label: str,
    total_at_risk: Decimal,
    flag_rows: list[tuple[ComplianceFlag, Invoice, RuleLibrary]],
    supplier_gstins: set[str],
    trust_scores: dict[str, TrustScore],
    audit_events: list[AuditEvent],
) -> bytes:
    from fpdf import FPDF

    pdf = FPDF()
    pdf.set_auto_page_break(auto=True, margin=15)
    pdf.add_page()
    pdf.set_title(_pdf_text(f"AegisGST Audit Pack - {org_name}"))
    pdf.set_font("Helvetica", style="B", size=18)
    pdf.multi_cell(
        pdf.epw,
        10,
        "AegisGST Audit Pack",
        new_x="LMARGIN",
        new_y="NEXT",
    )
    _add_pdf_text(pdf, f"Organization: {org_name}")
    _add_pdf_text(pdf, f"Period: {period_label}")
    _add_pdf_text(pdf, f"Pack ID: {pack_id}")
    _add_pdf_text(pdf, f"Open amount at risk: INR {_money(total_at_risk)}")
    _add_pdf_text(pdf, f"Open compliance flags: {len(flag_rows)}")

    pdf.ln(3)
    _add_pdf_text(pdf, "Open compliance flags", bold=True)
    if not flag_rows:
        _add_pdf_text(pdf, "No open compliance flags.")
    for flag, invoice, rule in flag_rows:
        _add_pdf_text(
            pdf,
            f"{flag.rule_id} v{flag.rule_version} - {rule.title}",
            bold=True,
        )
        _add_pdf_text(
            pdf,
            f"Invoice: {invoice.invoice_no or 'Not available'} | "
            f"Supplier: {invoice.vendor_name or 'Not available'} | "
            f"At risk: INR {_money(flag.amount_at_risk)}",
        )
        _add_pdf_text(pdf, flag.explanation)

    pdf.ln(3)
    _add_pdf_text(pdf, "Supplier Trust Scores", bold=True)
    if not supplier_gstins:
        _add_pdf_text(pdf, "No suppliers are linked to this organization.")
    for gstin in sorted(supplier_gstins):
        trust = trust_scores.get(gstin)
        if trust is not None:
            _add_pdf_text(
                pdf,
                f"{gstin}: {trust.score}/100 "
                f"(mismatches {trust.mismatch_count}; "
                f"businesses affected {trust.businesses_affected})",
            )
        else:
            _add_pdf_text(pdf, f"{gstin}: score unavailable")

    pdf.ln(3)
    _add_pdf_text(pdf, "Recent audit trail", bold=True)
    if not audit_events:
        _add_pdf_text(pdf, "No audit events recorded.")
    for audit_event in audit_events:
        _add_pdf_text(
            pdf,
            f"{audit_event.created_at.isoformat()} | {audit_event.action} | "
            f"{audit_event.entity_type} {audit_event.entity_id}",
        )

    return bytes(pdf.output())


@router.post("/packs/generate")
def generate_audit_pack(
    org_id: UUID,
    user: User = Depends(current_user),
    db: DBSession = Depends(get_db),
) -> StreamingResponse:
    require_role(org_id, READ_ROLES)(user=user, db=db)
    org = db.query(Organization).filter_by(id=org_id).first()
    flag_rows = (
        db.query(ComplianceFlag, Invoice, RuleLibrary)
        .join(Invoice, Invoice.id == ComplianceFlag.invoice_id)
        .join(RuleLibrary, RuleLibrary.id == ComplianceFlag.rule_id)
        .filter(
            ComplianceFlag.org_id == org_id,
            ComplianceFlag.status == "open",
        )
        .order_by(ComplianceFlag.amount_at_risk.desc(), ComplianceFlag.created_at.desc())
        .all()
    )
    total_at_risk = sum((flag.amount_at_risk for flag, _, _ in flag_rows), ZERO)
    total_at_risk = total_at_risk.quantize(CENT)
    supplier_gstins = {
        row[0].strip().upper()
        for row in db.query(Invoice.vendor_gstin)
        .filter(Invoice.org_id == org_id, Invoice.vendor_gstin.is_not(None))
        .distinct()
        .all()
        if row[0] and row[0].strip()
    }
    trust_scores = (
        {
            score.gstin: score
            for score in db.query(TrustScore)
            .filter(TrustScore.gstin.in_(supplier_gstins))
            .all()
        }
        if supplier_gstins
        else {}
    )
    audit_events = (
        db.query(AuditEvent)
        .filter(AuditEvent.org_id == org_id)
        .order_by(AuditEvent.created_at.desc())
        .limit(50)
        .all()
    )
    period_label = f"As of {datetime.now(timezone.utc).date().isoformat()}"
    pack = AuditPack(
        org_id=org_id,
        generated_by=user.id,
        period_label=period_label,
        total_at_risk=total_at_risk,
        open_flags_count=len(flag_rows),
    )
    db.add(pack)
    db.flush()
    pdf_bytes = _build_audit_pack_pdf(
        pack_id=pack.id,
        org_name=org.name if org else "Organization",
        period_label=period_label,
        total_at_risk=total_at_risk,
        flag_rows=flag_rows,
        supplier_gstins=supplier_gstins,
        trust_scores=trust_scores,
        audit_events=audit_events,
    )
    db.add(
        AuditEvent(
            org_id=org_id,
            actor_user_id=user.id,
            entity_type="audit_pack",
            entity_id=pack.id,
            action="pack.generated",
            metadata_json={
                "period_label": period_label,
                "total_at_risk": _money(total_at_risk),
                "open_flags_count": len(flag_rows),
            },
        )
    )
    db.commit()
    return StreamingResponse(
        BytesIO(pdf_bytes),
        media_type="application/pdf",
        headers={
            "Content-Disposition": f'attachment; filename="aegisgst-audit-pack-{pack.id}.pdf"'
        },
    )


@router.get("/accountant/overview")
def accountant_overview(
    user: User = Depends(current_user),
    db: DBSession = Depends(get_db),
) -> list[dict[str, object]]:
    flag_totals = (
        db.query(
            ComplianceFlag.org_id.label("org_id"),
            func.count(ComplianceFlag.id).label("open_flags_count"),
            func.coalesce(
                func.sum(ComplianceFlag.amount_at_risk), ZERO
            ).label("total_at_risk"),
        )
        .filter(ComplianceFlag.status == "open")
        .group_by(ComplianceFlag.org_id)
        .subquery()
    )
    pending_invoices = (
        db.query(
            Invoice.org_id.label("org_id"),
            func.count(Invoice.id).label("pending_invoices_count"),
        )
        .filter(Invoice.status == "pending_review")
        .group_by(Invoice.org_id)
        .subquery()
    )
    rows = (
        db.query(
            Organization,
            Membership.role,
            func.coalesce(flag_totals.c.total_at_risk, ZERO),
            func.coalesce(flag_totals.c.open_flags_count, 0),
            func.coalesce(pending_invoices.c.pending_invoices_count, 0),
        )
        .join(Membership, Membership.org_id == Organization.id)
        .outerjoin(flag_totals, flag_totals.c.org_id == Organization.id)
        .outerjoin(pending_invoices, pending_invoices.c.org_id == Organization.id)
        .filter(
            Membership.user_id == user.id,
            Membership.status == "active",
        )
        .all()
    )
    summaries = [
        (
            total_at_risk or ZERO,
            {
                "org_id": str(org.id),
                "org_name": org.name,
                "role": role,
                "total_at_risk": _money(total_at_risk or ZERO),
                "open_flags_count": int(open_flags_count),
                "pending_invoices_count": int(pending_count),
            },
        )
        for org, role, total_at_risk, open_flags_count, pending_count in rows
    ]
    summaries.sort(key=lambda entry: entry[0], reverse=True)
    return [summary for _, summary in summaries]
