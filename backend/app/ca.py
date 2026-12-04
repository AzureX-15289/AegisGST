import secrets
from datetime import datetime, timezone
from decimal import Decimal
from io import BytesIO
from typing import Any
from uuid import UUID, uuid4

from fastapi import APIRouter, Depends, HTTPException
from fastapi.responses import StreamingResponse
from pydantic import BaseModel, Field
from sqlalchemy import func, or_
from sqlalchemy.orm import Session as DBSession

from app.db import get_db
from app.deps import require_ca_user, require_client_user, require_role
from app.ledger import calculate_credit_readiness_score
from app.models import (
    AuditEvent,
    CaInvite,
    ComplianceFlag,
    Invoice,
    Membership,
    Organization,
    RuleLibrary,
    Supplier,
    TrustScore,
    User,
)
from app.packs import _build_audit_pack_pdf

router = APIRouter(tags=["ca-portal"])
ZERO = Decimal("0.00")
CENT = Decimal("0.01")


class AssignCaRequest(BaseModel):
    identifier: str = Field(min_length=3, max_length=255)


class RedeemInviteRequest(BaseModel):
    invite_code: str = Field(pattern=r"^AEGIS-\d{4}$")


def _money(amount: Decimal) -> str:
    return format(amount.quantize(CENT), ".2f")


def _assert_ca_membership(db: DBSession, user: User, org_id: UUID) -> None:
    membership = db.query(Membership).filter_by(
        user_id=user.id,
        org_id=org_id,
        role="ca_viewer",
        status="active",
    ).first()
    if not membership:
        raise HTTPException(status_code=403, detail="You are not assigned to this client.")


def _log_ca_event(
    db: DBSession,
    *,
    org_id: UUID,
    user: User,
    action: str,
    entity_type: str,
    entity_id: UUID,
    metadata: dict[str, Any] | None = None,
) -> None:
    db.add(
        AuditEvent(
            org_id=org_id,
            actor_user_id=user.id,
            entity_type=entity_type,
            entity_id=entity_id,
            action=action,
            metadata_json=metadata or {},
        )
    )


@router.post("/orgs/{org_id}/assign-ca")
def assign_ca(
    org_id: UUID,
    payload: AssignCaRequest,
    user: User = Depends(require_client_user),
    db: DBSession = Depends(get_db),
) -> dict[str, object]:
    require_role(org_id, ["owner"])(user=user, db=db)
    identifier = payload.identifier.strip()
    normalized = identifier.lower()
    ca_user = (
        db.query(User)
        .filter(
            User.account_type == "ca",
            or_(
                func.lower(User.email) == normalized,
                func.upper(User.ca_code) == identifier.upper(),
            ),
        )
        .first()
    )

    if ca_user:
        membership = db.query(Membership).filter_by(
            user_id=ca_user.id, org_id=org_id
        ).first()
        if membership:
            membership.role = "ca_viewer"
            membership.status = "active"
        else:
            db.add(
                Membership(
                    user_id=ca_user.id,
                    org_id=org_id,
                    role="ca_viewer",
                    status="active",
                )
            )
        _log_ca_event(
            db,
            org_id=org_id,
            user=user,
            action="ca.assigned",
            entity_type="user",
            entity_id=ca_user.id,
            metadata={"ca_email": ca_user.email, "ca_code": ca_user.ca_code},
        )
        db.commit()
        return {
            "status": "assigned",
            "user_id": str(ca_user.id),
            "email": ca_user.email,
            "ca_code": ca_user.ca_code,
        }

    for _ in range(10):
        invite_code = f"AEGIS-{secrets.randbelow(10000):04d}"
        if not db.query(CaInvite).filter_by(invite_code=invite_code).first():
            break
    else:
        raise HTTPException(status_code=503, detail="Could not allocate an invite code.")

    invite = CaInvite(
        org_id=org_id,
        ca_email=normalized if "@" in normalized else None,
        invite_code=invite_code,
        invited_by=user.id,
        status="pending",
    )
    db.add(invite)
    db.flush()
    _log_ca_event(
        db,
        org_id=org_id,
        user=user,
        action="ca.assigned",
        entity_type="ca_invite",
        entity_id=invite.id,
        metadata={"invite_id": str(invite.id)},
    )
    db.commit()
    return {
        "status": "pending",
        "invite_id": str(invite.id),
        "invite_code": invite.invite_code,
        "email": invite.ca_email,
    }


@router.get("/orgs/{org_id}/assigned-cas")
def list_assigned_cas(
    org_id: UUID,
    user: User = Depends(require_client_user),
    db: DBSession = Depends(get_db),
) -> dict[str, list[dict[str, object]]]:
    require_role(org_id, ["owner"])(user=user, db=db)
    assigned = (
        db.query(User, Membership)
        .join(Membership, Membership.user_id == User.id)
        .filter(
            Membership.org_id == org_id,
            Membership.role == "ca_viewer",
            Membership.status == "active",
            User.account_type == "ca",
        )
        .order_by(User.email.asc())
        .all()
    )
    invites = (
        db.query(CaInvite)
        .filter_by(org_id=org_id, status="pending")
        .order_by(CaInvite.created_at.desc())
        .all()
    )
    return {
        "assigned_cas": [
            {"user_id": str(ca_user.id), "email": ca_user.email, "ca_code": ca_user.ca_code}
            for ca_user, _ in assigned
        ],
        "pending_invites": [
            {
                "invite_id": str(invite.id),
                "email": invite.ca_email,
                "invite_code": invite.invite_code,
                "created_at": invite.created_at.isoformat(),
            }
            for invite in invites
        ],
    }


@router.delete("/orgs/{org_id}/assign-ca/{target_id}")
def revoke_ca(
    org_id: UUID,
    target_id: UUID,
    user: User = Depends(require_client_user),
    db: DBSession = Depends(get_db),
) -> dict[str, bool]:
    require_role(org_id, ["owner"])(user=user, db=db)
    membership = db.query(Membership).filter_by(
        org_id=org_id, user_id=target_id, role="ca_viewer", status="active"
    ).first()
    invite = db.query(CaInvite).filter_by(
        id=target_id, org_id=org_id, status="pending"
    ).first()
    if not membership and not invite:
        raise HTTPException(status_code=404, detail="CA assignment or invite not found.")

    entity_type = "user" if membership else "ca_invite"
    if membership:
        membership.status = "revoked"
    if invite:
        invite.status = "revoked"
    _log_ca_event(
        db,
        org_id=org_id,
        user=user,
        action="ca.revoked",
        entity_type=entity_type,
        entity_id=target_id,
    )
    db.commit()
    return {"ok": True}


@router.post("/ca/redeem-invite")
def redeem_invite(
    payload: RedeemInviteRequest,
    user: User = Depends(require_ca_user),
    db: DBSession = Depends(get_db),
) -> dict[str, object]:
    invite = (
        db.query(CaInvite)
        .filter_by(invite_code=payload.invite_code, status="pending")
        .first()
    )
    if not invite:
        raise HTTPException(status_code=404, detail="Invite code not found or already used.")
    if invite.ca_email and invite.ca_email.lower() != user.email.lower():
        raise HTTPException(status_code=403, detail="This invite was created for a different email.")

    membership = db.query(Membership).filter_by(
        user_id=user.id, org_id=invite.org_id
    ).first()
    if membership:
        membership.role = "ca_viewer"
        membership.status = "active"
    else:
        db.add(
            Membership(
                user_id=user.id,
                org_id=invite.org_id,
                role="ca_viewer",
                status="active",
            )
        )
    invite.status = "accepted"
    _log_ca_event(
        db,
        org_id=invite.org_id,
        user=user,
        action="ca.invite_accepted",
        entity_type="ca_invite",
        entity_id=invite.id,
        metadata={"user_id": str(user.id)},
    )
    db.commit()
    return {"ok": True, "org_id": str(invite.org_id)}


@router.get("/ca/clients")
def list_ca_clients(
    user: User = Depends(require_ca_user),
    db: DBSession = Depends(get_db),
) -> list[dict[str, object]]:
    memberships = (
        db.query(Membership, Organization)
        .join(Organization, Organization.id == Membership.org_id)
        .filter(
            Membership.user_id == user.id,
            Membership.role == "ca_viewer",
            Membership.status == "active",
        )
        .all()
    )
    flag_totals = {
        org_id: (total or ZERO, int(count))
        for org_id, total, count in db.query(
            ComplianceFlag.org_id,
            func.coalesce(func.sum(ComplianceFlag.amount_at_risk), ZERO),
            func.count(ComplianceFlag.id),
        )
        .filter(ComplianceFlag.status == "open")
        .group_by(ComplianceFlag.org_id)
        .all()
    }
    pending_counts = {
        org_id: int(count)
        for org_id, count in db.query(Invoice.org_id, func.count(Invoice.id))
        .filter(Invoice.status == "pending_review")
        .group_by(Invoice.org_id)
        .all()
    }
    summaries = []
    for _, org in memberships:
        total, flag_count = flag_totals.get(org.id, (ZERO, 0))
        summaries.append(
            {
                "org_id": str(org.id),
                "org_name": org.name,
                "total_at_risk": _money(total),
                "open_flags_count": flag_count,
                "pending_invoices_count": pending_counts.get(org.id, 0),
            }
        )
    summaries.sort(key=lambda summary: Decimal(str(summary["total_at_risk"])), reverse=True)
    return summaries


@router.get("/ca/clients/{org_id}/summary")
def get_ca_client_summary(
    org_id: UUID,
    user: User = Depends(require_ca_user),
    db: DBSession = Depends(get_db),
) -> dict[str, object]:
    _assert_ca_membership(db, user, org_id)
    org = db.query(Organization).filter_by(id=org_id).first()
    rows = (
        db.query(ComplianceFlag, Invoice, RuleLibrary)
        .join(Invoice, Invoice.id == ComplianceFlag.invoice_id)
        .join(RuleLibrary, RuleLibrary.id == ComplianceFlag.rule_id)
        .filter(ComplianceFlag.org_id == org_id, ComplianceFlag.status == "open")
        .order_by(ComplianceFlag.amount_at_risk.desc(), ComplianceFlag.created_at.desc())
        .all()
    )
    total_at_risk = sum((flag.amount_at_risk for flag, _, _ in rows), ZERO).quantize(CENT)
    flags = [
        {
            "vendor_name": invoice.vendor_name,
            "vendor_gstin": invoice.vendor_gstin,
            "invoice_no": invoice.invoice_no,
            "category": flag.category,
            "rule_id": flag.rule_id,
            "rule_version": flag.rule_version,
            "rule_title": rule.title,
            "amount_at_risk": _money(flag.amount_at_risk),
            "explanation": flag.explanation,
            "created_at": flag.created_at.isoformat(),
        }
        for flag, invoice, rule in rows
    ]
    gstins = {
        row[0].strip().upper()
        for row in db.query(Invoice.vendor_gstin)
        .filter(Invoice.org_id == org_id, Invoice.vendor_gstin.is_not(None))
        .distinct()
        .all()
        if row[0] and row[0].strip()
    }
    trust_rows = (
        db.query(TrustScore, Supplier)
        .join(Supplier, Supplier.gstin == TrustScore.gstin)
        .filter(TrustScore.gstin.in_(gstins))
        .order_by(Supplier.legal_name.asc())
        .all()
        if gstins
        else []
    )
    return {
        "org_id": str(org_id),
        "org_name": org.name if org else "Organization",
        "total_at_risk": _money(total_at_risk),
        "open_flags_count": len(flags),
        "credit_readiness_score": calculate_credit_readiness_score(
            len(flags), total_at_risk
        ),
        "flags": flags,
        "supplier_trust_scores": [
            {
                "gstin": trust.gstin,
                "legal_name": supplier.legal_name,
                "score": trust.score,
                "mismatch_count": trust.mismatch_count,
                "delayed_filings": trust.delayed_filings,
                "businesses_affected": trust.businesses_affected,
                "updated_at": trust.updated_at.isoformat(),
            }
            for trust, supplier in trust_rows
        ],
    }


@router.post("/ca/clients/{org_id}/pack")
def download_ca_client_pack(
    org_id: UUID,
    user: User = Depends(require_ca_user),
    db: DBSession = Depends(get_db),
) -> StreamingResponse:
    _assert_ca_membership(db, user, org_id)
    org = db.query(Organization).filter_by(id=org_id).first()
    if not org:
        raise HTTPException(status_code=404, detail="Client organization not found.")
    flag_rows = (
        db.query(ComplianceFlag, Invoice, RuleLibrary)
        .join(Invoice, Invoice.id == ComplianceFlag.invoice_id)
        .join(RuleLibrary, RuleLibrary.id == ComplianceFlag.rule_id)
        .filter(ComplianceFlag.org_id == org_id, ComplianceFlag.status == "open")
        .order_by(ComplianceFlag.amount_at_risk.desc(), ComplianceFlag.created_at.desc())
        .all()
    )
    total_at_risk = sum((flag.amount_at_risk for flag, _, _ in flag_rows), ZERO).quantize(
        CENT
    )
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
    pack_id = uuid4()
    period_label = datetime.now(timezone.utc).strftime("%Y-%m")
    content = _build_audit_pack_pdf(
        pack_id=pack_id,
        org_name=org.name,
        period_label=period_label,
        total_at_risk=total_at_risk,
        flag_rows=flag_rows,
        supplier_gstins=supplier_gstins,
        trust_scores=trust_scores,
        audit_events=audit_events,
    )
    _log_ca_event(
        db,
        org_id=org_id,
        user=user,
        action="ca.pack_downloaded",
        entity_type="audit_pack",
        entity_id=pack_id,
        metadata={"open_flags_count": len(flag_rows), "total_at_risk": _money(total_at_risk)},
    )
    db.commit()
    return StreamingResponse(
        BytesIO(content),
        media_type="application/pdf",
        headers={
            "Content-Disposition": f'attachment; filename="aegisgst-ca-pack-{pack_id}.pdf"'
        },
    )
