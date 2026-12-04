"""Tests run against a real PostgreSQL (triggers, deferred FKs and CHECKs matter here).

Set TEST_DATABASE_URL to a disposable database; it is wiped and migrated at session start.
"""

import json
import os
import secrets
from collections.abc import Iterator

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

TOKEN = secrets.token_hex(32)
os.environ["DATABASE_URL"] = TEST_DATABASE_URL
os.environ["API_TOKEN"] = TOKEN

from app.config import get_settings  # noqa: E402  (env must be set first)
from app.db.session import get_engine  # noqa: E402
from app.main import create_app  # noqa: E402
from app.models import SYNC_MODELS, CatalogProduct, CatalogQuery  # noqa: E402
from app.off.client import OffClient, get_off_client  # noqa: E402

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
    names += [CatalogProduct.__tablename__, CatalogQuery.__tablename__]
    with get_engine().begin() as conn:
        conn.execute(text(f"TRUNCATE {', '.join(names)}"))


@pytest.fixture
def app() -> FastAPI:
    return create_app()


@pytest.fixture
def off(app: FastAPI) -> Iterator[respx.MockRouter]:
    """Fresh OFF client (own rate-limit buckets) whose HTTP calls hit respx mocks only."""
    with respx.mock(assert_all_called=False) as mock:
        client = OffClient(get_settings())
        app.dependency_overrides[get_off_client] = lambda: client
        yield mock


@pytest.fixture
def client(app: FastAPI) -> Iterator[TestClient]:
    with TestClient(app, headers={"Authorization": f"Bearer {TOKEN}"}) as c:
        yield c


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
