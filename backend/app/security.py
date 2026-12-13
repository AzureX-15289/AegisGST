import hashlib
import secrets
import os
from datetime import datetime, timedelta
from argon2 import PasswordHasher
from argon2.exceptions import InvalidHashError, VerificationError

ph = PasswordHasher()
IS_PROD = (
    os.getenv("ENVIRONMENT", os.getenv("VERCEL_ENV", "dev")).lower() == "production"
    or os.getenv("RENDER", "").lower() == "true"
    or bool(os.getenv("RAILWAY_ENVIRONMENT"))
)
PEPPER = os.getenv("AUTH_PEPPER", "").strip()
if IS_PROD and PEPPER in {
    "",
    "dev-pepper-change-me",
    "replace-with-a-random-secret",
}:
    raise RuntimeError("AUTH_PEPPER must be set to a unique secret in production")
if not PEPPER:
    PEPPER = "dev-pepper-change-me"

def hash_password(password: str) -> str:
    return ph.hash(password + PEPPER)

def verify_password(stored_hash: str, password: str) -> bool:
    try:
        ph.verify(stored_hash, password + PEPPER)
        return True
    except (VerificationError, InvalidHashError):
        return False

def new_session_token() -> tuple[str, str]:
    token = secrets.token_urlsafe(32)
    token_hash = hashlib.sha256(token.encode()).hexdigest()
    return token, token_hash

def session_expiry(days: int = 7) -> datetime:
    return datetime.utcnow() + timedelta(days=days)