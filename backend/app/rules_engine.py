from decimal import Decimal
from typing import Any
from uuid import UUID

from sqlalchemy import func
from sqlalchemy.orm import Session as DBSession

from app.models import AuditEvent, ComplianceFlag, Invoice, RuleLibrary
from app.validation import is_valid_gstin as _is_valid_gstin

RULE_VERSION = "2026.1"
ZERO = Decimal("0.00")
ONE_DOLLAR = Decimal("1.00")
RULES: tuple[dict[str, str], ...] = (
    {
        "id": "GST-001",
        "version": RULE_VERSION,
        "category": "GST",
        "title": "Invalid supplier GSTIN",
        "description": "Supplier GSTIN must have a valid format and checksum.",
        "default_severity": "high",
    },
    {
        "id": "GST-002",
        "version": RULE_VERSION,
        "category": "GST",
        "title": "Invoice tax total mismatch",
        "description": "Taxable value plus tax components should equal invoice total.",
        "default_severity": "high",
    },
    {
        "id": "GST-003",
        "version": RULE_VERSION,
        "category": "GST",
        "title": "Conflicting tax split",
        "description": "IGST and intra-state CGST/SGST should not both be charged.",
        "default_severity": "medium",
    },
    {
        "id": "DUP-001",
        "version": RULE_VERSION,
        "category": "DUPLICATE",
        "title": "Potential duplicate invoice",
        "description": "The same supplier GSTIN and invoice number already exist.",
        "default_severity": "medium",
    },
    {
        "id": "EWAY-001",
        "version": RULE_VERSION,
        "category": "EWAY",
        "title": "E-way bill verification required",
        "description": "Consignments above ₹50,000 require e-way bill verification.",
        "default_severity": "low",
    },
    {
        "id": "GST-004",
        "version": RULE_VERSION,
        "category": "GST",
        "title": "Missing mandatory invoice particulars",
        "description": "Invoice number, date, taxable value, and total amount are required to claim ITC.",
        "default_severity": "high",
    },
    {
        "id": "GST-005",
        "version": RULE_VERSION,
        "category": "GST",
        "title": "Non-GST or zero-tax document",
        "description": "Document lacks supplier GSTIN and Indian GST tax components (e.g., proforma, foreign, or unregistered bill).",
        "default_severity": "medium",
    },
    {
        "id": "RECON-001",
        "version": RULE_VERSION,
        "category": "GST",
        "title": "Supplier invoice missing from GSTR-2B filing",
        "description": "Supplier invoices must reconcile with the GSTR-2B filing.",
        "default_severity": "high",
    },
)

INVOICE_EVALUATION_RULE_IDS = (
    "GST-001",
    "GST-002",
    "GST-003",
    "GST-004",
    "GST-005",
    "DUP-001",
    "EWAY-001",
)




def seed_rules(db: DBSession) -> None:
    """Insert or refresh the currently supported, versioned rules."""
    for rule_data in RULES:
        rule = db.get(RuleLibrary, rule_data["id"])
        if rule is None:
            db.add(RuleLibrary(**rule_data))
            continue
        for field, value in rule_data.items():
            setattr(rule, field, value)
    db.flush()


def _decimal(value: Decimal | None) -> Decimal:
    if value is None:
        return ZERO
    if not isinstance(value, Decimal):
        raise TypeError("invoice monetary fields must be Decimal values")
    return value


def _money(value: Decimal) -> str:
    return format(value.quantize(Decimal("0.01")), ".2f")


def _tax_total(invoice: Invoice) -> Decimal:
    return _decimal(invoice.cgst) + _decimal(invoice.sgst) + _decimal(invoice.igst)


def _flag(
    invoice: Invoice,
    rule: RuleLibrary,
    amount_at_risk: Decimal,
    explanation: str,
) -> ComplianceFlag:
    return ComplianceFlag(
        org_id=invoice.org_id,
        invoice_id=invoice.id,
        rule_id=rule.id,
        rule_version=rule.version,
        category=rule.category,
        amount_at_risk=amount_at_risk.quantize(Decimal("0.01")),
        explanation=explanation,
        status="open",
    )


def evaluate_invoice(
    db: DBSession,
    invoice: Invoice,
    actor_user_id: UUID | None = None,
) -> list[ComplianceFlag]:
    """Evaluate deterministic GST rules and append an evaluation audit event."""
    rules = {rule.id: rule for rule in db.query(RuleLibrary).all()}
    missing_rules = {rule["id"] for rule in RULES} - rules.keys()
    if missing_rules:
        raise RuntimeError(f"Rule library is missing rules: {', '.join(sorted(missing_rules))}")

    old_flags = (
        db.query(ComplianceFlag)
        .filter(
            ComplianceFlag.invoice_id == invoice.id,
            ComplianceFlag.status == "open",
            ComplianceFlag.rule_id.in_(INVOICE_EVALUATION_RULE_IDS),
        )
        .all()
    )
    cleared_flags: list[dict[str, Any]] = [
        {
            "id": str(flag.id),
            "rule_id": flag.rule_id,
            "rule_version": flag.rule_version,
            "category": flag.category,
            "amount_at_risk": _money(flag.amount_at_risk),
            "explanation": flag.explanation,
        }
        for flag in old_flags
    ]
    for flag in old_flags:
        db.delete(flag)
    db.flush()

    flags: list[ComplianceFlag] = []
    tax_total = _tax_total(invoice)
    vendor_gstin = (invoice.vendor_gstin or "").strip()

    if not vendor_gstin:
        if tax_total > ZERO:
            flags.append(
                _flag(
                    invoice,
                    rules["GST-001"],
                    tax_total,
                    f"Supplier GSTIN is missing on an invoice charging ₹{_money(tax_total)} in tax.",
                )
            )
    elif not _is_valid_gstin(vendor_gstin):
        flags.append(
            _flag(
                invoice,
                rules["GST-001"],
                tax_total,
                f"Supplier GSTIN {invoice.vendor_gstin!r} has an invalid format or checksum.",
            )
        )

    missing_fields: list[str] = []
    if not (invoice.invoice_no or "").strip():
        missing_fields.append("invoice number")
    if not (invoice.invoice_date or "").strip():
        missing_fields.append("invoice date")
    if invoice.taxable is None:
        missing_fields.append("taxable value")
    if invoice.total is None:
        missing_fields.append("total amount")

    if missing_fields:
        flags.append(
            _flag(
                invoice,
                rules["GST-004"],
                tax_total,
                f"Invoice is missing mandatory fields: {', '.join(missing_fields)}.",
            )
        )

    if not vendor_gstin and tax_total == ZERO:
        flags.append(
            _flag(
                invoice,
                rules["GST-005"],
                ZERO,
                "Document has no Indian supplier GSTIN and ₹0.00 GST (proforma, foreign, or non-GST bill); ineligible for ITC.",
            )
        )


    monetary_values = (
        invoice.taxable,
        invoice.cgst,
        invoice.sgst,
        invoice.igst,
        invoice.total,
    )
    if all(value is not None for value in monetary_values):
        expected_total = (
            _decimal(invoice.taxable)
            + _decimal(invoice.cgst)
            + _decimal(invoice.sgst)
            + _decimal(invoice.igst)
        )
        difference = abs(expected_total - _decimal(invoice.total))
        if difference > ONE_DOLLAR:
            flags.append(
                _flag(
                    invoice,
                    rules["GST-002"],
                    difference,
                    f"Invoice total differs from taxable value plus tax by ₹{_money(difference)}.",
                )
            )

    igst = _decimal(invoice.igst)
    cgst = _decimal(invoice.cgst)
    sgst = _decimal(invoice.sgst)
    if igst > ZERO and (cgst > ZERO or sgst > ZERO):
        flags.append(
            _flag(
                invoice,
                rules["GST-003"],
                igst,
                "IGST and CGST/SGST are both present on the same invoice.",
            )
        )

    if invoice.vendor_gstin and invoice.invoice_no:
        duplicate = (
            db.query(Invoice)
            .filter(
                Invoice.org_id == invoice.org_id,
                Invoice.id != invoice.id,
                func.upper(Invoice.vendor_gstin)
                == invoice.vendor_gstin.strip().upper(),
                func.lower(func.trim(Invoice.invoice_no))
                == invoice.invoice_no.strip().lower(),
            )
            .first()
        )
        if duplicate:
            flags.append(
                _flag(
                    invoice,
                    rules["DUP-001"],
                    tax_total,
                    f"Invoice number {invoice.invoice_no!r} for GSTIN "
                    f"{invoice.vendor_gstin!r} already exists in this organization.",
                )
            )

    if invoice.total is not None and _decimal(invoice.total) > Decimal("50000.00"):
        flags.append(
            _flag(
                invoice,
                rules["EWAY-001"],
                ZERO,
                "Invoice total exceeds ₹50,000; verify whether an e-way bill is required.",
            )
        )

    db.add_all(flags)
    db.flush()
    if invoice.vendor_gstin and invoice.vendor_gstin.strip():
        from app.ledger import recalculate_supplier_trust

        recalculate_supplier_trust(db, invoice.vendor_gstin)
    db.add(
        AuditEvent(
            org_id=invoice.org_id,
            actor_user_id=actor_user_id,
            entity_type="invoice",
            entity_id=invoice.id,
            action="invoice.evaluated",
            metadata_json={
                "rule_version": RULE_VERSION,
                "cleared_open_flags": cleared_flags,
                "created_open_flags": [
                    {
                        "id": str(flag.id),
                        "rule_id": flag.rule_id,
                        "rule_version": flag.rule_version,
                        "category": flag.category,
                        "amount_at_risk": _money(flag.amount_at_risk),
                        "explanation": flag.explanation,
                    }
                    for flag in flags
                ],
            },
        )
    )
    db.flush()
    return flags
