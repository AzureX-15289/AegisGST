import csv
import io
import re
from dataclasses import dataclass
from datetime import datetime
from decimal import Decimal, InvalidOperation
from uuid import UUID

from fastapi import APIRouter, Depends, File, HTTPException, UploadFile
from sqlalchemy import func
from sqlalchemy.orm import Session as DBSession

from app.db import get_db
from app.deps import current_user, require_client_user, require_role
from app.models import (
    AuditEvent,
    ComplianceFlag,
    Invoice,
    RuleLibrary,
    Supplier,
    TrustScore,
    User,
)
from app.rules_engine import RULE_VERSION

router = APIRouter(
    tags=["ledger", "reconciliation", "suppliers"],
    dependencies=[Depends(require_client_user)],
)
READ_ROLES = ["owner", "accountant", "reviewer"]
WRITE_ROLES = ["owner", "accountant"]
ZERO = Decimal("0.00")
ONE_DOLLAR = Decimal("1.00")
CENT = Decimal("0.01")


def calculate_credit_readiness_score(
    open_flags_count: int,
    total_at_risk: Decimal,
) -> int:
    issue_penalty = min(60, max(0, open_flags_count) * 10)
    exposure_bands = max(0, int(total_at_risk // Decimal("10000")))
    exposure_penalty = min(40, exposure_bands * 4)
    return max(0, 100 - issue_penalty - exposure_penalty)


HEADER_ALIASES = {
    "gstin": ("gstin", "gstinofsupplier", "suppliergstin", "gstinofvendor"),
    "invoice_no": (
        "invoiceno",
        "invoicenumber",
        "documentno",
        "documentnumber",
        "billno",
    ),
    "taxable": ("taxable", "taxablevalue", "taxableamount"),
    "tax": ("tax", "taxamount", "totaltax", "totaltaxamount", "taxpayable", "total"),
}


@dataclass(frozen=True)
class Gstr2bEntry:
    gstin: str
    invoice_no: str
    taxable: Decimal
    tax: Decimal


def _normalized_header(value: str) -> str:
    return re.sub(r"[^a-z0-9]", "", value.casefold())


def _normalized_invoice_key(gstin: str, invoice_no: str) -> tuple[str, str]:
    return gstin.strip().upper(), invoice_no.strip().casefold()


def _parse_csv_amount(value: str | None, row_number: int, field: str) -> Decimal:
    normalized = (value or "").strip().replace(",", "").replace("₹", "")
    if not normalized:
        raise HTTPException(
            status_code=400,
            detail=f"CSV row {row_number} has no {field} amount",
        )
    try:
        amount = Decimal(normalized)
    except InvalidOperation as exc:
        raise HTTPException(
            status_code=400,
            detail=f"CSV row {row_number} has an invalid {field} amount",
        ) from exc
    if not amount.is_finite():
        raise HTTPException(
            status_code=400,
            detail=f"CSV row {row_number} has a non-finite {field} amount",
        )
    return amount

def _read_gstr2b_csv(file: UploadFile) -> dict[tuple[str, str], Gstr2bEntry]:
    content = file.file.read()
    if not content:
        raise HTTPException(status_code=400, detail="CSV file is empty")
    try:
        text = content.decode("utf-8-sig")
    except UnicodeDecodeError:
        try:
            text = content.decode("utf-16")
        except UnicodeDecodeError as exc:
            raise HTTPException(
                status_code=400,
                detail="CSV file must use UTF-8 or UTF-16 encoding",
            ) from exc

    reader = csv.DictReader(io.StringIO(text))
    if not reader.fieldnames:
        raise HTTPException(status_code=400, detail="CSV header row is required")
    header_lookup: dict[str, str] = {}
    for header in reader.fieldnames:
        if header:
            header_lookup.setdefault(_normalized_header(header), header)

    columns: dict[str, str] = {}
    for field, aliases in HEADER_ALIASES.items():
        column = next(
            (header_lookup[alias] for alias in aliases if alias in header_lookup),
            None,
        )
        if column is not None:
            columns[field] = column

    split_tax_cols = [
        header_lookup[alias]
        for alias in ("igst", "cgst", "sgst", "cess")
        if alias in header_lookup
    ]

    if (
        "gstin" not in columns
        or "invoice_no" not in columns
        or "taxable" not in columns
        or ("tax" not in columns and not split_tax_cols)
    ):
        raise HTTPException(
            status_code=400,
            detail=(
                "CSV requires GSTIN, invoice number, taxable value, "
                "and tax (or total / IGST+CGST+SGST) columns"
            ),
        )

    doc_type_col = header_lookup.get("documenttype") or header_lookup.get("doctype")
    entries: dict[tuple[str, str], Gstr2bEntry] = {}
    try:
        for row_number, row in enumerate(reader, start=2):
            if not any(
                isinstance(value, str) and value.strip()
                for value in row.values()
            ):
                continue
            gstin = (row.get(columns["gstin"]) or "").strip().upper()
            invoice_no = (row.get(columns["invoice_no"]) or "").strip()
            doc_type = (row.get(doc_type_col) or "").strip().upper() if doc_type_col else ""

            if not gstin and doc_type == "BOE":
                continue
            if not gstin or not invoice_no:
                raise HTTPException(
                    status_code=400,
                    detail=f"CSV row {row_number} requires GSTIN and invoice number",
                )

            taxable = _parse_csv_amount(row.get(columns["taxable"]), row_number, "taxable")
            if "tax" in columns:
                raw_tax = _parse_csv_amount(row.get(columns["tax"]), row_number, "tax")
                tax = (
                    (raw_tax - taxable)
                    if _normalized_header(columns["tax"]) == "total"
                    else raw_tax
                )
            else:
                tax = Decimal("0.00")
                for col in split_tax_cols:
                    val = (row.get(col) or "").strip()
                    if val:
                        tax += _parse_csv_amount(val, row_number, col)

            key = _normalized_invoice_key(gstin, invoice_no)
            if key in entries:
                raise HTTPException(
                    status_code=400,
                    detail=f"CSV contains duplicate supplier invoice row at row {row_number}",
                )
            entries[key] = Gstr2bEntry(
                gstin=gstin,
                invoice_no=invoice_no,
                taxable=taxable,
                tax=tax,
            )
    except csv.Error as exc:
        raise HTTPException(status_code=400, detail="CSV file could not be parsed") from exc
    return entries


def _decimal(value: Decimal | None) -> Decimal:
    if value is None:
        return ZERO
    if not isinstance(value, Decimal):
        raise TypeError("invoice monetary fields must be Decimal values")
    return value


def _invoice_tax(invoice: Invoice) -> Decimal:
    return _decimal(invoice.cgst) + _decimal(invoice.sgst) + _decimal(invoice.igst)


def _money(value: Decimal) -> str:
    return format(value.quantize(CENT), ".2f")


def recalculate_supplier_trust(db: DBSession, gstin: str) -> TrustScore:
    normalized_gstin = gstin.strip().upper()
    if not normalized_gstin:
        raise ValueError("supplier GSTIN is required")

    latest_name = (
        db.query(Invoice.vendor_name)
        .filter(
            func.upper(func.trim(Invoice.vendor_gstin)) == normalized_gstin,
            Invoice.vendor_name.is_not(None),
            func.trim(Invoice.vendor_name) != "",
        )
        .order_by(Invoice.created_at.desc())
        .first()
    )
    supplier = db.get(Supplier, normalized_gstin)
    legal_name = latest_name[0] if latest_name else None
    if supplier is None:
        supplier = Supplier(gstin=normalized_gstin, legal_name=legal_name)
        db.add(supplier)
        db.flush()
    elif legal_name:
        supplier.legal_name = legal_name

    mismatch_count = (
        db.query(func.count(func.distinct(ComplianceFlag.invoice_id)))
        .join(Invoice, Invoice.id == ComplianceFlag.invoice_id)
        .filter(
            ComplianceFlag.rule_id == "RECON-001",
            ComplianceFlag.status == "open",
            func.upper(func.trim(Invoice.vendor_gstin)) == normalized_gstin,
        )
        .scalar()
        or 0
    )
    businesses_affected = (
        db.query(func.count(func.distinct(Invoice.org_id)))
        .filter(func.upper(func.trim(Invoice.vendor_gstin)) == normalized_gstin)
        .scalar()
        or 0
    )

    score = max(0, min(100, 100 - (mismatch_count * 12)))
    trust_score = db.get(TrustScore, normalized_gstin)
    if trust_score is None:
        trust_score = TrustScore(
            gstin=normalized_gstin,
            score=score,
            mismatch_count=mismatch_count,
            delayed_filings=0,
            businesses_affected=max(1, businesses_affected),
        )
        db.add(trust_score)
    else:
        trust_score.mismatch_count = mismatch_count
        trust_score.businesses_affected = max(1, businesses_affected)
        trust_score.score = max(
            0,
            min(
                100,
                100
                - (mismatch_count * 12)
                - (trust_score.delayed_filings * 8),
            ),
        )
        trust_score.updated_at = datetime.utcnow()
    db.flush()
    return trust_score


@router.get("/leak-ledger")
def get_leak_ledger(
    org_id: UUID,
    user: User = Depends(current_user),
    db: DBSession = Depends(get_db),
) -> dict[str, object]:
    require_role(org_id, READ_ROLES)(user=user, db=db)
    rows = (
        db.query(ComplianceFlag, Invoice)
        .join(Invoice, Invoice.id == ComplianceFlag.invoice_id)
        .filter(
            ComplianceFlag.org_id == org_id,
            ComplianceFlag.status == "open",
        )
        .all()
    )
    rows.sort(
        key=lambda pair: (pair[0].amount_at_risk, pair[0].created_at),
        reverse=True,
    )
    gstins = {
        invoice.vendor_gstin.strip().upper()
        for _, invoice in rows
        if invoice.vendor_gstin and invoice.vendor_gstin.strip()
    }
    trust_scores = (
        {
            trust.gstin: trust.score
            for trust in db.query(TrustScore)
            .filter(TrustScore.gstin.in_(gstins))
            .all()
        }
        if gstins
        else {}
    )

    items: list[dict[str, object]] = []
    total_at_risk = ZERO
    for flag, invoice in rows:
        amount_at_risk = flag.amount_at_risk
        total_at_risk += amount_at_risk
        normalized_gstin = (
            invoice.vendor_gstin.strip().upper()
            if invoice.vendor_gstin and invoice.vendor_gstin.strip()
            else None
        )
        items.append(
            {
                "flag_id": str(flag.id),
                "invoice_id": str(invoice.id),
                "vendor_name": invoice.vendor_name,
                "vendor_gstin": invoice.vendor_gstin,
                "supplier_trust_score": (
                    trust_scores.get(normalized_gstin, 100)
                    if normalized_gstin
                    else None
                ),
                "invoice_no": invoice.invoice_no,
                "category": flag.category,
                "rule_id": flag.rule_id,
                "rule_version": flag.rule_version,
                "amount_at_risk": _money(amount_at_risk),
                "explanation": flag.explanation,
                "created_at": flag.created_at.isoformat(),
            }
        )
    return {
        "total_at_risk": _money(total_at_risk),
        "active_issues_count": len(rows),
        "credit_readiness_score": calculate_credit_readiness_score(
            len(rows), total_at_risk
        ),
        "items": items,
    }


@router.post("/reconcile/gstr2b")
def reconcile_gstr2b(
    org_id: UUID,
    file: UploadFile = File(...),
    user: User = Depends(current_user),
    db: DBSession = Depends(get_db),
) -> dict[str, int]:
    require_role(org_id, WRITE_ROLES)(user=user, db=db)
    entries = _read_gstr2b_csv(file)
    rule = db.get(RuleLibrary, "RECON-001")
    if rule is None or rule.version != RULE_VERSION:
        raise HTTPException(
            status_code=503,
            detail="GSTR-2B reconciliation rule is not available",
        )

    invoices = (
        db.query(Invoice)
        .filter(
            Invoice.org_id == org_id,
            Invoice.status.in_(("pending_review", "confirmed")),
        )
        .all()
    )
    invoice_ids = [invoice.id for invoice in invoices]
    stale_flags = (
        db.query(ComplianceFlag)
        .filter(
            ComplianceFlag.org_id == org_id,
            ComplianceFlag.rule_id == rule.id,
            ComplianceFlag.status == "open",
            ComplianceFlag.invoice_id.in_(invoice_ids),
        )
        .all()
        if invoice_ids
        else []
    )
    for flag in stale_flags:
        db.delete(flag)
    db.flush()

    matched_count = 0
    missing_count = 0
    mismatch_count = 0
    new_flags: list[ComplianceFlag] = []
    supplier_gstins: set[str] = set()

    for invoice in invoices:
        if invoice.vendor_gstin and invoice.vendor_gstin.strip():
            supplier_gstins.add(invoice.vendor_gstin.strip().upper())
        if not invoice.vendor_gstin or not invoice.invoice_no:
            entry = None
        else:
            entry = entries.get(
                _normalized_invoice_key(invoice.vendor_gstin, invoice.invoice_no)
            )

        invoice_tax = _invoice_tax(invoice)
        if entry is None:
            missing_count += 1
            explanation = (
                f"Supplier invoice {invoice.invoice_no or '(number unavailable)'} "
                f"for GSTIN {invoice.vendor_gstin or '(GSTIN unavailable)'} "
                f"is missing from the uploaded GSTR-2B filing. "
                f"Rule {rule.id} v{rule.version}."
            )
        else:
            difference = abs(invoice_tax - entry.tax)
            if difference <= ONE_DOLLAR:
                matched_count += 1
                continue
            mismatch_count += 1
            explanation = (
                f"GSTR-2B tax ₹{_money(entry.tax)} differs from invoice tax "
                f"₹{_money(invoice_tax)} by ₹{_money(difference)}. "
                f"Rule {rule.id} v{rule.version}."
            )
        new_flags.append(
            ComplianceFlag(
                org_id=org_id,
                invoice_id=invoice.id,
                rule_id=rule.id,
                rule_version=rule.version,
                category=rule.category,
                amount_at_risk=invoice_tax.quantize(CENT),
                explanation=explanation,
                status="open",
            )
        )

    uploaded_keys = {
        _normalized_invoice_key(inv.vendor_gstin, inv.invoice_no)
        for inv in invoices
        if inv.vendor_gstin and inv.invoice_no
    }
    missing_bills = [
        {
            "gstin": entry.gstin,
            "invoice_no": entry.invoice_no,
            "taxable": _money(entry.taxable),
            "tax": _money(entry.tax),
            "total": _money(entry.taxable + entry.tax),
        }
        for key, entry in entries.items()
        if key not in uploaded_keys
    ]
    gstr2b_entries = {
        f"{entry.gstin}|{entry.invoice_no.casefold()}": {
            "gstin": entry.gstin,
            "invoice_no": entry.invoice_no,
            "taxable": _money(entry.taxable),
            "tax": _money(entry.tax),
        }
        for entry in entries.values()
    }

    db.add_all(new_flags)
    db.flush()
    for gstin in sorted(supplier_gstins):
        recalculate_supplier_trust(db, gstin)
    db.add(
        AuditEvent(
            org_id=org_id,
            actor_user_id=user.id,
            entity_type="organization",
            entity_id=org_id,
            action="reconciliation.gstr2b",
            metadata_json={
                "rule_id": rule.id,
                "rule_version": rule.version,
                "matched_count": matched_count,
                "missing_count": missing_count,
                "mismatch_count": mismatch_count,
                "new_flags_created": len(new_flags),
                "missing_bills": missing_bills,
                "gstr2b_entries": gstr2b_entries,
                "cleared_open_flags": [
                    {
                        "flag_id": str(flag.id),
                        "invoice_id": str(flag.invoice_id),
                        "amount_at_risk": _money(flag.amount_at_risk),
                    }
                    for flag in stale_flags
                ],
                "created_open_flags": [
                    {
                        "flag_id": str(flag.id),
                        "invoice_id": str(flag.invoice_id),
                        "rule_id": flag.rule_id,
                        "rule_version": flag.rule_version,
                        "amount_at_risk": _money(flag.amount_at_risk),
                    }
                    for flag in new_flags
                ],
            },
        )
    )
    db.commit()
    return {
        "matched_count": matched_count,
        "missing_count": missing_count,
        "mismatch_count": mismatch_count,
        "new_flags_created": len(new_flags),
    }


def reconcile_invoice_against_latest_gstr2b(db: DBSession, invoice: Invoice) -> None:
    latest_recon = (
        db.query(AuditEvent)
        .filter(
            AuditEvent.org_id == invoice.org_id,
            AuditEvent.action == "reconciliation.gstr2b",
        )
        .order_by(AuditEvent.created_at.desc())
        .first()
    )
    entries = (
        (latest_recon.metadata_json or {}).get("gstr2b_entries")
        if latest_recon
        else None
    )
    if not isinstance(entries, dict):
        return

    rule = db.get(RuleLibrary, "RECON-001")
    if rule is None or rule.version != RULE_VERSION:
        return

    stale_flags = (
        db.query(ComplianceFlag)
        .filter(
            ComplianceFlag.org_id == invoice.org_id,
            ComplianceFlag.invoice_id == invoice.id,
            ComplianceFlag.rule_id == rule.id,
            ComplianceFlag.status == "open",
        )
        .all()
    )
    for flag in stale_flags:
        db.delete(flag)
    db.flush()

    entry = None
    if invoice.vendor_gstin and invoice.invoice_no:
        gstin, inv_no = _normalized_invoice_key(
            invoice.vendor_gstin, invoice.invoice_no
        )
        entry = entries.get(f"{gstin}|{inv_no}")

    invoice_tax = _invoice_tax(invoice)
    if entry is None:
        explanation = (
            f"Supplier invoice {invoice.invoice_no or '(number unavailable)'} "
            f"for GSTIN {invoice.vendor_gstin or '(GSTIN unavailable)'} "
            f"is missing from the uploaded GSTR-2B filing. "
            f"Rule {rule.id} v{rule.version}."
        )
        db.add(
            ComplianceFlag(
                org_id=invoice.org_id,
                invoice_id=invoice.id,
                rule_id=rule.id,
                rule_version=rule.version,
                category=rule.category,
                amount_at_risk=invoice_tax.quantize(CENT),
                explanation=explanation,
                status="open",
            )
        )
    else:
        entry_tax = Decimal(str(entry["tax"]))
        difference = abs(invoice_tax - entry_tax)
        if difference > ONE_DOLLAR:
            explanation = (
                f"GSTR-2B tax ₹{_money(entry_tax)} differs from invoice tax "
                f"₹{_money(invoice_tax)} by ₹{_money(difference)}. "
                f"Rule {rule.id} v{rule.version}."
            )
            db.add(
                ComplianceFlag(
                    org_id=invoice.org_id,
                    invoice_id=invoice.id,
                    rule_id=rule.id,
                    rule_version=rule.version,
                    category=rule.category,
                    amount_at_risk=invoice_tax.quantize(CENT),
                    explanation=explanation,
                    status="open",
                )
            )

    db.flush()
    if invoice.vendor_gstin and invoice.vendor_gstin.strip():
        recalculate_supplier_trust(db, invoice.vendor_gstin)


@router.get("/suppliers/{gstin}/trust")
def get_supplier_trust(
    gstin: str,
    user: User = Depends(current_user),
    db: DBSession = Depends(get_db),
) -> dict[str, object]:
    del user
    normalized_gstin = gstin.strip().upper()
    supplier = db.get(Supplier, normalized_gstin)
    trust_score = db.get(TrustScore, normalized_gstin)
    if supplier is None or trust_score is None:
        raise HTTPException(status_code=404, detail="supplier trust score not found")
    return {
        "gstin": supplier.gstin,
        "legal_name": supplier.legal_name,
        "score": trust_score.score,
        "mismatch_count": trust_score.mismatch_count,
        "delayed_filings": trust_score.delayed_filings,
        "businesses_affected": trust_score.businesses_affected,
        "updated_at": trust_score.updated_at.isoformat(),
    }
