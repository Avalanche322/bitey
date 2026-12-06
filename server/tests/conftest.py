"""Tests run against a real PostgreSQL (triggers, deferred FKs and CHECKs matter here).

Set TEST_DATABASE_URL to a disposable database; it is wiped and migrated at session start.
"""

import itertools
import json
import os
from collections.abc import Callable, Iterator

import pytest
import respx
from alembic.config import Config
from fastapi import FastAPI
from fastapi.testclient import TestClient
from sqlalchemy import create_engine, text

from alembic import command

TEST_DATABASE_URL = os.environ.get("TEST_DATABASE_URL")
if not TEST_DATABASE_URL:
    pytest.exit("TEST_DATABASE_URL is not set (a disposable PostgreSQL database)", returncode=2)

os.environ["DATABASE_URL"] = TEST_DATABASE_URL

from app.core.config import get_settings  # noqa: E402
from app.core.session import get_engine  # noqa: E402
from app.main import create_app  # noqa: E402
from app.modules.ai.llm import LlmClient, get_llm_client  # noqa: E402
from app.modules.ai.models import AiRequest  # noqa: E402
from app.modules.auth.models import AuthSession, User  # noqa: E402
from app.modules.auth.service import AttemptLimiter, get_attempt_limiter  # noqa: E402
from app.modules.catalog.models import CatalogProduct, CatalogQuery, WebLookup  # noqa: E402
from app.modules.catalog.off.client import OffClient, get_off_client  # noqa: E402
from app.modules.catalog.web.client import WebClient, get_web_client  # noqa: E402
from app.modules.sync.registry import SYNC_MODELS  # noqa: E402

PASSWORD = "correct horse battery"
_usernames = (f"user{i}" for i in itertools.count())

SERVER_DIR = os.path.dirname(os.path.dirname(__file__))


@pytest.fixture(scope="session", autouse=True)
def _migrated_database() -> Iterator[None]:
    engine = create_engine(TEST_DATABASE_URL)
    with engine.begin() as conn:
        conn.execute(text("DROP SCHEMA public CASCADE; CREATE SCHEMA public"))
    engine.dispose()
    command.upgrade(Config(os.path.join(SERVER_DIR, "alembic.ini")), "head")
    yield
    get_engine().dispose()


@pytest.fixture(autouse=True)
def _clean_tables() -> Iterator[None]:
    yield
    names = [m.__tablename__ for m in SYNC_MODELS]  # type: ignore[attr-defined]
    names += [
        CatalogProduct.__tablename__,
        CatalogQuery.__tablename__,
        WebLookup.__tablename__,
    ]
    names += [AiRequest.__tablename__, AuthSession.__tablename__, User.__tablename__]
    with get_engine().begin() as conn:
        conn.execute(text(f"TRUNCATE {', '.join(names)}"))


@pytest.fixture
def app() -> FastAPI:
    app = create_app()
    # Tests register many accounts from one address; test_auth.py checks the real limit.
    limiter = AttemptLimiter(per_minute=10_000)
    app.dependency_overrides[get_attempt_limiter] = lambda: limiter
    return app


@pytest.fixture
def off(app: FastAPI) -> Iterator[respx.MockRouter]:
    """Fresh OFF client (own rate-limit buckets) whose HTTP calls hit respx mocks only."""
    with respx.mock(assert_all_called=False) as mock:
        client = OffClient(get_settings())
        app.dependency_overrides[get_off_client] = lambda: client
        yield mock


PUBLIC_IP = "93.184.216.34"
# Hosts that resolve to addresses the server must never open (LAN, tailnet, loopback).
PRIVATE_HOSTS = {"intranet.test": "10.0.0.5", "tailnet.test": "100.101.102.103",
                 "localhost": "127.0.0.1"}  # fmt: skip


def fake_resolve(host: str, port: int) -> list:
    return [(2, 1, 6, "", (PRIVATE_HOSTS.get(host, PUBLIC_IP), port))]


@pytest.fixture
def web(app: FastAPI) -> Iterator[respx.MockRouter]:
    """Fresh web search and LLM clients (own rate limit) whose HTTP calls hit respx mocks
    only; every host resolves to a public address except PRIVATE_HOSTS."""
    with respx.mock(assert_all_called=False) as mock:
        settings = get_settings()
        web_client = WebClient(settings, resolve=fake_resolve)
        llm = LlmClient(settings)
        app.dependency_overrides[get_web_client] = lambda: web_client
        app.dependency_overrides[get_llm_client] = lambda: llm
        yield mock


def register(client: TestClient, username: str, password: str = PASSWORD) -> dict:
    resp = client.post("/api/v1/auth/register", json={"username": username, "password": password})
    assert resp.status_code == 201, resp.text
    return resp.json()


@pytest.fixture
def new_client(app: FastAPI) -> Iterator[Callable[[], TestClient]]:
    """Makes clients signed in as fresh, separate users."""
    opened: list[TestClient] = []

    def make() -> TestClient:
        c = TestClient(app)
        c.__enter__()
        opened.append(c)
        token = register(c, next(_usernames))["token"]
        c.headers["Authorization"] = f"Bearer {token}"
        return c

    yield make
    for c in opened:
        c.__exit__(None, None, None)


@pytest.fixture
def client(new_client: Callable[[], TestClient]) -> TestClient:
    return new_client()


@pytest.fixture
def other_client(new_client: Callable[[], TestClient]) -> TestClient:
    return new_client()


@pytest.fixture
def anon_client(app: FastAPI) -> Iterator[TestClient]:
    with TestClient(app) as c:
        yield c


def load_fixture(name: str) -> dict:
    with open(os.path.join(os.path.dirname(__file__), "fixtures", name), encoding="utf-8") as f:
        return json.load(f)


@pytest.fixture
def product(client: TestClient) -> dict:
    resp = client.post(
        "/api/v1/products",
        json={
            "name": "Вівсянка",
            "kcal_100g": 370,
            "protein_100g": 13,
            "fat_100g": 7,
            "carbs_100g": 60,
        },
    )
    assert resp.status_code == 201, resp.text
    return resp.json()
