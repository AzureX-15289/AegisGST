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
    text = (
        str(value)
        .replace("₹", "INR ")
        .replace("\u2014", "-")
        .replace("\u2013", "-")
    )
    normalized = unicodedata.normalize("NFKD", text)
    return normalized.encode("latin-1", errors="replace").decode("latin-1")


def _add_section_heading(pdf: Any, title: str) -> None:
    pdf.ln(5)
    pdf.set_font("Helvetica", style="B", size=12)
    pdf.set_text_color(15, 23, 42)
    pdf.multi_cell(
        pdf.epw,
        7,
        _pdf_text(title),
        new_x="LMARGIN",
        new_y="NEXT",
    )
    y = pdf.get_y()
    pdf.set_draw_color(203, 213, 225)
    pdf.line(pdf.l_margin, y, pdf.w - pdf.r_margin, y)
    pdf.ln(3)
    pdf.set_text_color(30, 41, 59)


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

    class AuditPackPDF(FPDF):
        def footer(self) -> None:
            self.set_y(-13)
            self.set_draw_color(226, 232, 240)
            self.line(self.l_margin, self.get_y(), self.w - self.r_margin, self.get_y())
            self.ln(2)
            self.set_font("Helvetica", size=8)
            self.set_text_color(100, 116, 139)
            self.cell(
                self.epw * 0.7,
                4,
                _pdf_text(f"AegisGST Audit Evidence Pack | {org_name} | Pack {pack_id}"),
            )
            self.cell(
                self.epw * 0.3,
                4,
                f"Page {self.page_no()} of {{nb}}",
                align="R",
            )

    pdf = AuditPackPDF()
    pdf.alias_nb_pages()
    pdf.set_auto_page_break(auto=True, margin=18)
    pdf.add_page()
    pdf.set_title(_pdf_text(f"AegisGST Audit Pack - {org_name}"))

    pdf.set_font("Helvetica", style="B", size=9)
    pdf.set_text_color(79, 70, 229)
    pdf.multi_cell(
        pdf.epw,
        5,
        "AEGISGST - COMPLIANCE & AUDIT EVIDENCE PACK",
        new_x="LMARGIN",
        new_y="NEXT",
    )
    pdf.set_font("Helvetica", style="B", size=18)
    pdf.set_text_color(15, 23, 42)
    pdf.multi_cell(
        pdf.epw,
        10,
        "GST Compliance & Audit Evidence Pack",
        new_x="LMARGIN",
        new_y="NEXT",
    )
    pdf.set_draw_color(15, 23, 42)
    pdf.line(pdf.l_margin, pdf.get_y() + 1, pdf.w - pdf.r_margin, pdf.get_y() + 1)
    pdf.ln(4)

    latest_recon = next(
        (ev for ev in audit_events if ev.action == "reconciliation.gstr2b"),
        None,
    )

    # Shaded Executive Summary Box
    pdf.set_fill_color(248, 250, 252)
    pdf.set_draw_color(203, 213, 225)
    box_top = pdf.get_y()
    box_height = 30 if latest_recon else 24
    pdf.rect(pdf.l_margin, box_top, pdf.epw, box_height, style="DF")
    pdf.set_xy(pdf.l_margin + 4, box_top + 3)

    pdf.set_font("Helvetica", style="B", size=10)
    pdf.set_text_color(15, 23, 42)
    pdf.cell(pdf.epw * 0.55, 5, _pdf_text(f"Organization: {org_name}"))
    pdf.set_font("Helvetica", size=9)
    pdf.set_text_color(71, 85, 105)
    pdf.cell(pdf.epw * 0.42, 5, _pdf_text(f"Period: {period_label}"), align="R", new_x="LMARGIN", new_y="NEXT")

    pdf.set_x(pdf.l_margin + 4)
    pdf.set_font("Helvetica", size=9)
    pdf.cell(pdf.epw * 0.55, 5, _pdf_text(f"Pack ID: {pack_id}"))
    pdf.set_font("Helvetica", style="B", size=10)
    pdf.set_text_color(185, 28, 28)
    pdf.cell(pdf.epw * 0.42, 5, _pdf_text(f"Total At Risk: INR {_money(total_at_risk)}"), align="R", new_x="LMARGIN", new_y="NEXT")

    pdf.set_x(pdf.l_margin + 4)
    pdf.set_font("Helvetica", size=9)
    pdf.set_text_color(51, 65, 85)
    pdf.cell(pdf.epw * 0.95, 5, _pdf_text(f"Open Compliance Flags: {len(flag_rows)}"), new_x="LMARGIN", new_y="NEXT")

    if latest_recon and isinstance(latest_recon.metadata_json, dict):
        meta = latest_recon.metadata_json
        pdf.set_x(pdf.l_margin + 4)
        pdf.cell(
            pdf.epw * 0.95,
            5,
            _pdf_text(
                f"Latest GSTR-2B Reconciliation: "
                f"Matched {meta.get('matched_count', 0)} | "
                f"Missing {meta.get('missing_count', 0)} | "
                f"Mismatches {meta.get('mismatch_count', 0)}"
            ),
            new_x="LMARGIN",
            new_y="NEXT",
        )
    pdf.set_y(box_top + box_height + 2)

    _add_section_heading(pdf, "1. Open Compliance Flags")
    if not flag_rows:
        _add_pdf_text(pdf, "No open compliance flags.")
    for idx, (flag, invoice, rule) in enumerate(flag_rows, start=1):
        pdf.set_fill_color(248, 250, 252)
        pdf.set_font("Helvetica", style="B", size=9.5)
        pdf.set_text_color(15, 23, 42)
        pdf.multi_cell(
            pdf.epw,
            6,
            _pdf_text(f"{idx}. {flag.rule_id} v{flag.rule_version} - {rule.title}"),
            fill=True,
            new_x="LMARGIN",
            new_y="NEXT",
        )
        pdf.set_font("Helvetica", size=9)
        pdf.set_text_color(51, 65, 85)
        pdf.multi_cell(
            pdf.epw,
            5.5,
            _pdf_text(
                f"Invoice: {invoice.invoice_no or 'N/A'}  |  "
                f"Supplier: {invoice.vendor_name or 'N/A'}  |  "
                f"At Risk: INR {_money(flag.amount_at_risk)}"
            ),
            new_x="LMARGIN",
            new_y="NEXT",
        )
        pdf.set_text_color(71, 85, 105)
        pdf.multi_cell(pdf.epw, 5, _pdf_text(flag.explanation), new_x="LMARGIN", new_y="NEXT")
        pdf.ln(2.5)

    _add_section_heading(pdf, "2. Supplier Trust Scores")
    if not supplier_gstins:
        _add_pdf_text(pdf, "No suppliers are linked to this organization.")
    else:
        pdf.set_fill_color(241, 245, 249)
        pdf.set_font("Helvetica", style="B", size=8.5)
        pdf.set_text_color(15, 23, 42)
        pdf.cell(pdf.epw * 0.38, 6, "Supplier GSTIN", border=1, fill=True)
        pdf.cell(pdf.epw * 0.20, 6, "Trust Score", border=1, fill=True)
        pdf.cell(pdf.epw * 0.20, 6, "Mismatches", border=1, fill=True)
        pdf.cell(pdf.epw * 0.22, 6, "Orgs Affected", border=1, fill=True, new_x="LMARGIN", new_y="NEXT")
        pdf.set_font("Helvetica", size=8.5)
        pdf.set_text_color(51, 65, 85)
        for gstin in sorted(supplier_gstins):
            trust = trust_scores.get(gstin)
            pdf.cell(pdf.epw * 0.38, 6, _pdf_text(gstin), border=1)
            if trust is not None:
                pdf.cell(pdf.epw * 0.20, 6, f"{trust.score}/100", border=1)
                pdf.cell(pdf.epw * 0.20, 6, str(trust.mismatch_count), border=1)
                pdf.cell(pdf.epw * 0.22, 6, str(trust.businesses_affected), border=1, new_x="LMARGIN", new_y="NEXT")
            else:
                pdf.cell(pdf.epw * 0.62, 6, "Score unavailable", border=1, new_x="LMARGIN", new_y="NEXT")

    _add_section_heading(pdf, "3. Append-Only Audit Trail")
    if not audit_events:
        _add_pdf_text(pdf, "No audit events recorded.")
    else:
        pdf.set_fill_color(241, 245, 249)
        pdf.set_font("Helvetica", style="B", size=8)
        pdf.set_text_color(15, 23, 42)
        pdf.cell(pdf.epw * 0.26, 6, "Timestamp", border=1, fill=True)
        pdf.cell(pdf.epw * 0.30, 6, "Action", border=1, fill=True)
        pdf.cell(pdf.epw * 0.44, 6, "Entity Reference", border=1, fill=True, new_x="LMARGIN", new_y="NEXT")
        pdf.set_font("Helvetica", size=8)
        pdf.set_text_color(51, 65, 85)
        for audit_event in audit_events:
            ts = audit_event.created_at.strftime("%Y-%m-%d %H:%M UTC")
            pdf.cell(pdf.epw * 0.26, 5.5, _pdf_text(ts), border=1)
            pdf.cell(pdf.epw * 0.30, 5.5, _pdf_text(audit_event.action), border=1)
            pdf.cell(
                pdf.epw * 0.44,
                5.5,
                _pdf_text(f"{audit_event.entity_type} {audit_event.entity_id}"),
                border=1,
                new_x="LMARGIN",
                new_y="NEXT",
            )

    _add_section_heading(pdf, "4. Compliance Notice & Signatory Verification")
    pdf.set_font("Helvetica", size=9)
    pdf.set_text_color(71, 85, 105)
    pdf.multi_cell(
        pdf.epw,
        5,
        _pdf_text(
            f"Evidentiary Notice: This working-paper pack reflects deterministic GST rule "
            f"evaluations, supplier trust signals, and append-only audit logs recorded for "
            f"{org_name}. It is intended for internal pre-filing review and Chartered "
            f"Accountant verification and does not constitute a statutory GST Portal filing."
        ),
        new_x="LMARGIN",
        new_y="NEXT",
    )
    pdf.ln(10)
    y_sig = pdf.get_y()
    col_w = (pdf.epw - 14) / 2
    pdf.set_draw_color(148, 163, 184)
    pdf.line(pdf.l_margin, y_sig, pdf.l_margin + col_w, y_sig)
    pdf.line(pdf.l_margin + col_w + 14, y_sig, pdf.w - pdf.r_margin, y_sig)
    pdf.ln(2)
    pdf.set_font("Helvetica", style="B", size=9)
    pdf.set_text_color(15, 23, 42)
    pdf.cell(col_w, 5, _pdf_text(f"Authorised Signatory ({org_name})"))
    pdf.cell(14, 5, "")
    pdf.cell(col_w, 5, "Chartered Accountant / Reviewer", new_x="LMARGIN", new_y="NEXT")
    pdf.set_font("Helvetica", size=8)
    pdf.set_text_color(100, 116, 139)
    pdf.cell(col_w, 4, "Name, Designation & Date")
    pdf.cell(14, 4, "")
    pdf.cell(col_w, 4, "Membership No., UDIN, Seal & Date", new_x="LMARGIN", new_y="NEXT")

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
