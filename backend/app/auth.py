import hashlib
import os

from fastapi import APIRouter, Cookie, Depends, HTTPException, Response
from sqlalchemy import func
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session as DBSession

from app.db import get_db
from app.deps import current_user
from app.models import Membership, Organization, Session as SessionModel, User
from app.schemas import LoginRequest, MeOut, MembershipOut, SignupRequest, UserOut
from app.security import (
    hash_password,
    new_session_token,
    session_expiry,
    verify_password,
)

router = APIRouter(prefix="/auth", tags=["auth"])

COOKIE_NAME = "session"
COOKIE_MAX_AGE = 7 * 24 * 3600
IS_PROD = os.getenv("ENVIRONMENT", os.getenv("VERCEL_ENV", "dev")) == "production"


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


@router.post("/signup")
def signup(
    payload: SignupRequest,
    response: Response,
    db: DBSession = Depends(get_db),
) -> dict[str, bool]:
    email = str(payload.email).strip().lower()
    if db.query(User).filter(func.lower(User.email) == email).first():
        raise HTTPException(status_code=409, detail="email already registered")

    user = User(email=email, password_hash=hash_password(payload.password))
    organization = Organization(name=payload.org_name.strip())
    db.add_all([user, organization])
    try:
        db.flush()
    except IntegrityError:
        db.rollback()
        if db.query(User).filter(func.lower(User.email) == email).first():
            raise HTTPException(status_code=409, detail="email already registered")
        raise

    db.add(Membership(user_id=user.id, org_id=organization.id, role="owner"))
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
    db: DBSession = Depends(get_db),
) -> dict[str, bool]:
    email = str(payload.email).strip().lower()
    user = db.query(User).filter(func.lower(User.email) == email).first()
    if not user or not verify_password(user.password_hash, payload.password):
        raise HTTPException(status_code=401, detail="invalid email or password")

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
        user=UserOut(id=str(user.id), email=user.email, locale=user.locale),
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