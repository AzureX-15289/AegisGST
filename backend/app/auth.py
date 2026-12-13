import hashlib
import hmac
import os
import secrets
import smtplib
import threading
import time
from collections import deque
from datetime import datetime, timedelta
from email.message import EmailMessage

from fastapi import APIRouter, Cookie, Depends, HTTPException, Request, Response
from sqlalchemy import func
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session as DBSession

from app.db import get_db
from app.deps import current_user
from app.models import (
    AuditEvent,
    CaInvite,
    Membership,
    Organization,
    PasswordResetToken,
    Session as SessionModel,
    User,
)
from app.schemas import (
    ChangePasswordRequest,
    ForgotPasswordRequest,
    LoginRequest,
    MeOut,
    MembershipOut,
    ProfileUpdateRequest,
    ResetPasswordRequest,
    SignupRequest,
    UserOut,
)
from app.security import (
    PEPPER,
    hash_password,
    new_session_token,
    session_expiry,
    verify_password,
)

router = APIRouter(prefix="/auth", tags=["auth"])

COOKIE_NAME = "session"
COOKIE_MAX_AGE = 7 * 24 * 3600
IS_PROD = (
    os.getenv("ENVIRONMENT", os.getenv("VERCEL_ENV", "dev")).lower() == "production"
    or os.getenv("RENDER", "").lower() == "true"
    or bool(os.getenv("RAILWAY_ENVIRONMENT"))
)
LOGIN_RATE_LIMIT = 15
LOGIN_RATE_WINDOW_SECONDS = 5 * 60
_login_attempts: dict[tuple[str, str], deque[float]] = {}
_login_attempts_lock = threading.Lock()


def _consume_login_attempt(client_ip: str, normalized_email: str) -> int | None:
    now = time.monotonic()
    key = (client_ip, normalized_email)
    with _login_attempts_lock:
        attempts = _login_attempts.setdefault(key, deque())
        while attempts and now - attempts[0] >= LOGIN_RATE_WINDOW_SECONDS:
            attempts.popleft()
        if len(attempts) >= LOGIN_RATE_LIMIT:
            return max(
                1,
                int(LOGIN_RATE_WINDOW_SECONDS - (now - attempts[0])) + 1,
            )
        attempts.append(now)
        return None


def _set_cookie(response: Response, token: str) -> None:
    response.set_cookie(
        key=COOKIE_NAME,
        value=token,
        httponly=True,
        samesite="none" if IS_PROD else "lax",
        secure=IS_PROD,
        max_age=COOKIE_MAX_AGE,
        path="/",
    )


def _clear_cookie(response: Response) -> None:
    response.delete_cookie(
        key=COOKIE_NAME,
        httponly=True,
        samesite="none" if IS_PROD else "lax",
        secure=IS_PROD,
        path="/",
    )


def _log_user_event(
    db: DBSession,
    user: User,
    action: str,
    metadata: dict[str, object] | None = None,
) -> None:
    membership = (
        db.query(Membership.org_id)
        .filter_by(user_id=user.id, status="active")
        .first()
    )
    db.add(
        AuditEvent(
            org_id=membership[0] if membership else None,
            actor_user_id=user.id,
            entity_type="user",
            entity_id=user.id,
            action=action,
            metadata_json=metadata or {},
        )
    )


def _password_reset_hash(email: str, code: str) -> str:
    return hmac.new(
        PEPPER.encode(),
        f"{email}:{code}".encode(),
        hashlib.sha256,
    ).hexdigest()


def _link_pending_invites(db: DBSession, user: User) -> None:
    if user.account_type != "ca":
        return
    invites = (
        db.query(CaInvite)
        .filter(
            func.lower(CaInvite.ca_email) == user.email.lower(),
            CaInvite.status == "pending",
        )
        .all()
    )
    for invite in invites:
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
        db.add(
            AuditEvent(
                org_id=invite.org_id,
                actor_user_id=user.id,
                entity_type="ca_invite",
                entity_id=invite.id,
                action="ca.invite_accepted",
                metadata_json={"user_id": str(user.id)},
            )
        )


def _send_password_reset_email(email: str, code: str) -> None:
    host = os.getenv("SMTP_HOST", "").strip()
    if not host:
        raise HTTPException(
            status_code=503,
            detail="Password reset email delivery is not configured.",
        )

    sender = os.getenv("SMTP_FROM_EMAIL", "").strip()
    if not sender:
        raise HTTPException(
            status_code=503,
            detail="Password reset email delivery is not configured.",
        )
    message = EmailMessage()
    message["Subject"] = "Your AegisGST password reset code"
    message["From"] = sender
    message["To"] = email
    message.set_content(
        f"Your AegisGST password reset code is {code}. "
        "It expires in 15 minutes. If you did not request this, ignore this email."
    )
    username = os.getenv("SMTP_USERNAME", "").strip()
    password = os.getenv("SMTP_PASSWORD", "")
    try:
        if os.getenv("SMTP_USE_SSL", "").lower() == "true":
            with smtplib.SMTP_SSL(
                host, int(os.getenv("SMTP_PORT", "465")), timeout=10
            ) as smtp:
                if username:
                    smtp.login(username, password)
                smtp.send_message(message)
        else:
            with smtplib.SMTP(
                host, int(os.getenv("SMTP_PORT", "587")), timeout=10
            ) as smtp:
                smtp.starttls()
                if username:
                    smtp.login(username, password)
                smtp.send_message(message)
    except (OSError, smtplib.SMTPException, ValueError) as exc:
        raise HTTPException(
            status_code=503,
            detail="Password reset email could not be sent. Please try again later.",
        ) from exc


@router.post("/signup")
def signup(
    payload: SignupRequest,
    response: Response,
    db: DBSession = Depends(get_db),
) -> dict[str, bool]:
    email = str(payload.email).strip().lower()
    if db.query(User).filter(func.lower(User.email) == email).first():
        raise HTTPException(status_code=409, detail="email already registered")

    user: User | None = None
    local_prefix = "".join(
        character for character in email.split("@", 1)[0] if character.isalnum()
    )[:4].upper().ljust(4, "X")
    password_hash = hash_password(payload.password)
    for _ in range(10):
        ca_code = (
            f"CA-{local_prefix}-{secrets.randbelow(10000):04d}"
            if payload.account_type == "ca"
            else None
        )
        user = User(
            email=email,
            password_hash=password_hash,
            account_type=payload.account_type,
            ca_code=ca_code,
        )
        db.add(user)
        try:
            db.flush()
            break
        except IntegrityError:
            db.rollback()
            if db.query(User).filter(func.lower(User.email) == email).first():
                raise HTTPException(status_code=409, detail="email already registered")
            if payload.account_type != "ca":
                raise
            user = None
    if user is None:
        raise HTTPException(status_code=503, detail="Could not allocate a unique CA code.")

    if payload.account_type == "client":
        organization = Organization(name=payload.org_name.strip())
        db.add(organization)
        db.flush()
        db.add(Membership(user_id=user.id, org_id=organization.id, role="owner"))
    _link_pending_invites(db, user)

    token, token_hash = new_session_token()
    db.add(
        SessionModel(
            user_id=user.id,
            token_hash=token_hash,
            expires_at=session_expiry(),
        )
    )
    db.commit()

    _set_cookie(response, token)
    return {"ok": True}


@router.post("/login")
def login(
    payload: LoginRequest,
    response: Response,
    request: Request,
    db: DBSession = Depends(get_db),
) -> dict[str, bool]:
    email = str(payload.email).strip().lower()
    client_ip = request.client.host if request.client else "unknown"
    retry_after = _consume_login_attempt(client_ip, email)
    if retry_after is not None:
        raise HTTPException(
            status_code=429,
            detail="Too many sign-in attempts for this account. Wait a few minutes and try again.",
            headers={"Retry-After": str(retry_after)},
        )
    user = db.query(User).filter(func.lower(User.email) == email).first()
    if not user or not verify_password(user.password_hash, payload.password):
        raise HTTPException(status_code=401, detail="invalid email or password")
    if payload.expected_account_type and user.account_type != payload.expected_account_type:
        raise HTTPException(status_code=403, detail="This account belongs to a different portal.")

    _link_pending_invites(db, user)
    token, token_hash = new_session_token()
    db.add(
        SessionModel(
            user_id=user.id,
            token_hash=token_hash,
            expires_at=session_expiry(),
        )
    )
    db.commit()

    _set_cookie(response, token)
    return {"ok": True}


@router.post("/logout")
def logout(
    response: Response,
    session: str | None = Cookie(default=None),
    db: DBSession = Depends(get_db),
) -> dict[str, bool]:
    if session:
        token_hash = hashlib.sha256(session.encode()).hexdigest()
        db.query(SessionModel).filter_by(token_hash=token_hash).delete(
            synchronize_session=False
        )
        db.commit()

    _clear_cookie(response)
    return {"ok": True}


@router.get("/me", response_model=MeOut)
def me(user: User = Depends(current_user)) -> MeOut:
    return MeOut(
        user=UserOut(
            id=str(user.id),
            email=user.email,
            locale=user.locale,
            account_type=user.account_type,
            ca_code=user.ca_code,
        ),
        memberships=[
            MembershipOut(
                org_id=str(membership.org_id),
                org_name=membership.org.name,
                role=membership.role,
            )
            for membership in user.memberships
            if membership.status == "active"
        ],
    )


@router.post("/change-password")
def change_password(
    payload: ChangePasswordRequest,
    user: User = Depends(current_user),
    db: DBSession = Depends(get_db),
) -> dict[str, bool]:
    if not verify_password(user.password_hash, payload.current_password):
        raise HTTPException(status_code=400, detail="Current password is incorrect.")
    user.password_hash = hash_password(payload.new_password)
    _log_user_event(db, user, "auth.password_changed")
    db.commit()
    return {"ok": True}


@router.patch("/profile", response_model=UserOut)
def update_profile(
    payload: ProfileUpdateRequest,
    user: User = Depends(current_user),
    db: DBSession = Depends(get_db),
) -> UserOut:
    user.locale = payload.locale
    _log_user_event(db, user, "auth.profile_updated", {"locale": payload.locale})
    db.commit()
    return UserOut(
        id=str(user.id),
        email=user.email,
        locale=user.locale,
        account_type=user.account_type,
        ca_code=user.ca_code,
    )


@router.post("/forgot-password")
def forgot_password(
    payload: ForgotPasswordRequest,
    db: DBSession = Depends(get_db),
) -> dict[str, object]:
    if IS_PROD and not os.getenv("SMTP_HOST", "").strip():
        raise HTTPException(
            status_code=503,
            detail="Password reset email delivery is not configured.",
        )

    email = str(payload.email).strip().lower()
    user = db.query(User).filter(func.lower(User.email) == email).first()
    if not user:
        return {"ok": True}

    code = f"{secrets.randbelow(1_000_000):06d}"
    db.query(PasswordResetToken).filter_by(user_id=user.id, used=False).update(
        {"used": True}, synchronize_session=False
    )
    db.add(
        PasswordResetToken(
            user_id=user.id,
            token_hash=_password_reset_hash(email, code),
            expires_at=datetime.utcnow() + timedelta(minutes=15),
            used=False,
        )
    )
    _log_user_event(db, user, "auth.password_reset_requested")
    if IS_PROD:
        _send_password_reset_email(email, code)
    db.commit()
    response: dict[str, object] = {"ok": True}
    if not IS_PROD:
        response["demo_reset_code"] = code
    return response


@router.post("/reset-password")
def reset_password(
    payload: ResetPasswordRequest,
    db: DBSession = Depends(get_db),
) -> dict[str, bool]:
    email = str(payload.email).strip().lower()
    user = db.query(User).filter(func.lower(User.email) == email).first()
    token_hash = _password_reset_hash(email, payload.reset_code)
    token = (
        db.query(PasswordResetToken)
        .filter_by(user_id=user.id, token_hash=token_hash, used=False)
        .first()
        if user
        else None
    )
    if not token or token.expires_at <= datetime.utcnow():
        raise HTTPException(
            status_code=400,
            detail="That reset code is invalid or has expired. Request a new code.",
        )

    user.password_hash = hash_password(payload.new_password)
    token.used = True
    _log_user_event(db, user, "auth.password_reset_completed")
    db.commit()
    return {"ok": True}