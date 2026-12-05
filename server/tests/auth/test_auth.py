"""Accounts and sessions (docs/adr/0007-accounts-and-auth.md)."""

from datetime import timedelta

from sqlalchemy import select, update
from sqlalchemy.orm import Session

from app.core.config import get_settings
from app.core.db import utcnow
from app.core.session import get_engine
from app.modules.auth import service as auth
from app.modules.auth.models import AuthSession, User
from app.modules.auth.service import AttemptLimiter, get_attempt_limiter
from tests.conftest import PASSWORD, register

REGISTER = "/api/v1/auth/register"
LOGIN = "/api/v1/auth/login"
ME = "/api/v1/auth/me"
LOGOUT = "/api/v1/auth/logout"


def bearer(token: str) -> dict:
    return {"Authorization": f"Bearer {token}"}


def login(client, username: str, password: str = PASSWORD):
    return client.post(LOGIN, json={"username": username, "password": password})


def test_health_is_open(anon_client):
    assert anon_client.get("/health").json() == {"status": "ok", "database": "ok"}


def test_api_requires_a_session(anon_client):
    resp = anon_client.get("/api/v1/products")
    assert resp.status_code == 401
    assert resp.headers["www-authenticate"] == "Bearer"
    assert anon_client.get("/api/v1/catalog/search", params={"q": "mleko"}).status_code == 401
    assert anon_client.get("/api/v1/products", headers=bearer("nope")).status_code == 401


def test_register_then_use_the_token(anon_client):
    body = register(anon_client, "  Olena.K  ")
    assert body["user"]["username"] == "olena.k"  # trimmed, lower-case
    assert len(body["token"]) >= 40

    me = anon_client.get(ME, headers=bearer(body["token"]))
    assert me.json()["username"] == "olena.k"
    with Session(get_engine()) as session:
        stored = session.scalar(select(User.password_hash).where(User.username == "olena.k"))
        token_hash = session.scalar(select(AuthSession.token_hash))
    assert stored.startswith("$argon2id$") and PASSWORD not in stored
    assert token_hash == auth.hash_token(body["token"])  # the token itself is not stored


def test_register_validates_and_rejects_duplicates(anon_client):
    register(anon_client, "olena")
    taken = anon_client.post(REGISTER, json={"username": "OLENA", "password": PASSWORD})
    assert taken.status_code == 409

    for username, password in [("ab", PASSWORD), ("ol ena", PASSWORD), ("ім'я", PASSWORD),
                               ("olena2", "abc")]:  # fmt: skip
        resp = anon_client.post(REGISTER, json={"username": username, "password": password})
        assert resp.status_code == 422, (username, resp.text)

    # Four characters are enough, with no rules about what they are.
    short = anon_client.post(REGISTER, json={"username": "olena3", "password": "1234"})
    assert short.status_code == 201, short.text


def test_registration_can_be_closed(anon_client, monkeypatch):
    monkeypatch.setattr(get_settings(), "registration_enabled", False)
    resp = anon_client.post(REGISTER, json={"username": "olena", "password": PASSWORD})
    assert resp.status_code == 403


def test_login_any_case_and_wrong_password(anon_client):
    register(anon_client, "olena")
    ok = login(anon_client, "Olena")
    assert ok.status_code == 200 and ok.json()["user"]["username"] == "olena"

    wrong = login(anon_client, "olena", "wrong password")
    unknown = login(anon_client, "nobody")
    assert wrong.status_code == unknown.status_code == 401
    assert wrong.json() == unknown.json()  # does not reveal which usernames exist


def test_each_login_is_its_own_session_and_logout_ends_one(anon_client):
    first = register(anon_client, "olena")["token"]
    second = login(anon_client, "olena").json()["token"]
    assert first != second

    assert anon_client.post(LOGOUT, headers=bearer(first)).status_code == 204
    assert anon_client.get(ME, headers=bearer(first)).status_code == 401
    assert anon_client.get(ME, headers=bearer(second)).status_code == 200


def test_expired_session_is_refused_and_removed(anon_client):
    token = register(anon_client, "olena")["token"]
    with get_engine().begin() as conn:
        conn.execute(update(AuthSession).values(expires_at=utcnow() - timedelta(seconds=1)))
    assert anon_client.get(ME, headers=bearer(token)).status_code == 401
    with Session(get_engine()) as session:
        assert session.scalar(select(AuthSession)) is None


def test_session_expiry_slides_forward_on_use(anon_client):
    token = register(anon_client, "olena")["token"]
    old = utcnow() - timedelta(days=30)
    with get_engine().begin() as conn:
        conn.execute(
            update(AuthSession).values(last_used_at=old, expires_at=old + timedelta(days=90))
        )
    assert anon_client.get(ME, headers=bearer(token)).status_code == 200
    with Session(get_engine()) as session:
        expires_at = session.scalar(select(AuthSession.expires_at))
    assert expires_at > utcnow() + timedelta(days=89)


def test_password_reset_ends_all_sessions(anon_client):
    token = register(anon_client, "olena")["token"]
    with Session(get_engine()) as session:
        auth.set_password(session, "Olena", "new password 123")
    assert anon_client.get(ME, headers=bearer(token)).status_code == 401
    assert login(anon_client, "olena").status_code == 401
    assert login(anon_client, "olena", "new password 123").status_code == 200


def test_attempts_are_limited_per_username_and_address(app, anon_client):
    limiter = AttemptLimiter(per_minute=3)
    app.dependency_overrides[get_attempt_limiter] = lambda: limiter
    register(anon_client, "olena")  # attempt 1 for this address

    assert login(anon_client, "olena", "guess 1").status_code == 401
    assert login(anon_client, "olena", "guess 2").status_code == 401
    blocked = login(anon_client, "olena")  # right password, but too many attempts
    assert blocked.status_code == 429
    assert blocked.headers["retry-after"] == "60"
