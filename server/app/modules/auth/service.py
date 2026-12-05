"""Accounts and sessions (docs/adr/0007-accounts-and-auth.md).

- Passwords: Argon2id. An unknown username still costs one hash verification, so response
  time does not reveal which usernames exist.
- Sessions: opaque random tokens; only their SHA-256 is stored. Expiry slides forward on use.
"""

import hashlib
import secrets
import threading
from datetime import timedelta
from functools import lru_cache

from argon2 import PasswordHasher
from argon2.exceptions import VerificationError
from fastapi import HTTPException, status
from sqlalchemy import delete, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.core.config import get_settings
from app.core.db import utcnow
from app.core.ratelimit import TokenBucket
from app.modules.auth.models import AuthSession, User
from app.modules.auth.schemas import LoginRequest, RegisterRequest

_hasher = PasswordHasher()  # Argon2id with the library's recommended parameters
_DUMMY_HASH = _hasher.hash(secrets.token_hex(16))
# Writing last_used_at on every request is wasteful; once per this interval is enough.
_TOUCH_INTERVAL = timedelta(hours=1)

INVALID_CREDENTIALS = "Невірний логін або пароль"


def hash_token(token: str) -> str:
    return hashlib.sha256(token.encode()).hexdigest()


def hash_password(password: str) -> str:
    return _hasher.hash(password)


def _verify(password_hash: str, password: str) -> bool:
    try:
        return _hasher.verify(password_hash, password)
    except VerificationError:
        return False


def _new_session(session: Session, user: User, device_name: str | None) -> str:
    token = secrets.token_urlsafe(32)
    now = utcnow()
    session.add(
        AuthSession(
            user_id=user.id,
            token_hash=hash_token(token),
            device_name=device_name,
            created_at=now,
            last_used_at=now,
            expires_at=now + timedelta(days=get_settings().session_ttl_days),
        )
    )
    return token


def register(session: Session, request: RegisterRequest) -> tuple[str, User]:
    if not get_settings().registration_enabled:
        raise HTTPException(status.HTTP_403_FORBIDDEN, "Реєстрацію закрито")
    taken = HTTPException(status.HTTP_409_CONFLICT, "Такий логін уже зайнятий")
    if session.scalar(select(User.id).where(User.username == request.username)) is not None:
        raise taken
    user = User(username=request.username, password_hash=hash_password(request.password))
    session.add(user)
    try:
        session.flush()
    except IntegrityError as exc:  # registered concurrently
        session.rollback()
        raise taken from exc
    token = _new_session(session, user, request.device_name)
    session.commit()
    return token, user


def login(session: Session, request: LoginRequest) -> tuple[str, User]:
    username = request.username.strip().lower()
    user = session.scalar(select(User).where(User.username == username))
    if user is None:
        _verify(_DUMMY_HASH, request.password)  # same cost as a real check
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, INVALID_CREDENTIALS)
    if not _verify(user.password_hash, request.password):
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, INVALID_CREDENTIALS)
    if _hasher.check_needs_rehash(user.password_hash):
        user.password_hash = hash_password(request.password)
    token = _new_session(session, user, request.device_name)
    session.commit()
    return token, user


def user_for_token(session: Session, token: str) -> User | None:
    found = session.execute(
        select(AuthSession, User)
        .join(User, User.id == AuthSession.user_id)
        .where(AuthSession.token_hash == hash_token(token))
    ).first()
    if found is None:
        return None
    auth_session, user = found
    now = utcnow()
    if auth_session.expires_at <= now:
        session.delete(auth_session)
        session.commit()
        return None
    if now - auth_session.last_used_at > _TOUCH_INTERVAL:
        auth_session.last_used_at = now
        auth_session.expires_at = now + timedelta(days=get_settings().session_ttl_days)
        session.commit()
    return user


def logout(session: Session, token: str) -> None:
    session.execute(delete(AuthSession).where(AuthSession.token_hash == hash_token(token)))
    session.commit()


def set_password(session: Session, username: str, password: str) -> None:
    """Admin reset (app/cli.py): new password, and every existing session is signed out."""
    user = session.scalar(select(User).where(User.username == username.strip().lower()))
    if user is None:
        raise LookupError(username)
    user.password_hash = hash_password(password)
    session.execute(delete(AuthSession).where(AuthSession.user_id == user.id))
    session.commit()


class AttemptLimiter:
    """Token bucket per key (username, client address) against password guessing."""

    def __init__(self, per_minute: int):
        self.per_minute = per_minute
        self._buckets: dict[str, TokenBucket] = {}
        self._lock = threading.Lock()

    MAX_KEYS = 10_000  # forget everything rather than grow without bound

    def allow(self, *keys: str) -> bool:
        with self._lock:
            if len(self._buckets) > self.MAX_KEYS:
                self._buckets.clear()
            buckets = [self._buckets.setdefault(k, TokenBucket(self.per_minute)) for k in keys]
        # Every key is charged, so neither a username nor an address can be hammered.
        return all([b.try_acquire() for b in buckets])


@lru_cache
def get_attempt_limiter() -> AttemptLimiter:
    return AttemptLimiter(get_settings().auth_attempts_per_minute)
