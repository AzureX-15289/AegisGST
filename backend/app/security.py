import hashlib
import secrets
import os
from datetime import datetime, timedelta
from argon2 import PasswordHasher
from argon2.exceptions import VerifyMismatchError

ph = PasswordHasher()
PEPPER = os.getenv("AUTH_PEPPER", "dev-pepper-change-me")

def hash_password(password: str) -> str:
    return ph.hash(password + PEPPER)

def verify_password(stored_hash: str, password: str) -> bool:
    try:
        ph.verify(stored_hash, password + PEPPER)
        return True
    except VerifyMismatchError:
        return False

def new_session_token() -> tuple[str, str]:
    token = secrets.token_urlsafe(32)
    token_hash = hashlib.sha256(token.encode()).hexdigest()
    return token, token_hash

def session_expiry(days: int = 7) -> datetime:
    return datetime.utcnow() + timedelta(days=days)