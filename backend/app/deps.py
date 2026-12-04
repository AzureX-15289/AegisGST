import hashlib
from datetime import datetime
from uuid import UUID
from fastapi import Cookie, Depends, HTTPException
from sqlalchemy.orm import Session as DBSession
from app.db import get_db
from app.models import User, Session as SessionModel, Membership

def current_user(
    session: str | None = Cookie(default=None),
    db: DBSession = Depends(get_db),
) -> User:
    if not session:
        raise HTTPException(401, "not authenticated")
    token_hash = hashlib.sha256(session.encode()).hexdigest()
    row = db.query(SessionModel).filter_by(token_hash=token_hash).first()
    if not row or row.expires_at <= datetime.utcnow():
        raise HTTPException(401, "session expired")
    user = db.query(User).filter_by(id=row.user_id).first()
    if not user:
        raise HTTPException(401, "user not found")
    return user


def require_client_user(user: User = Depends(current_user)) -> User:
    if user.account_type != "client":
        raise HTTPException(403, "This feature is available to client accounts only.")
    return user


def require_ca_user(user: User = Depends(current_user)) -> User:
    if user.account_type != "ca":
        raise HTTPException(403, "This feature is available to CA accounts only.")
    return user


def require_role(org_id: UUID, roles: list[str]):
    def dep(
        user: User = Depends(current_user),
        db: DBSession = Depends(get_db),
    ) -> User:
        m = db.query(Membership).filter_by(user_id=user.id, org_id=org_id).first()
        if not m or m.status != "active" or m.role not in roles:
            raise HTTPException(403, "forbidden")
        return user
    return dep