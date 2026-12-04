"""Tests run against a real PostgreSQL (triggers, deferred FKs and CHECKs matter here).

Set TEST_DATABASE_URL to a disposable database; it is wiped and migrated at session start.
"""

import os
import secrets
from collections.abc import Iterator

import pytest
from alembic.config import Config
from fastapi.testclient import TestClient
from sqlalchemy import create_engine, text

from alembic import command

TEST_DATABASE_URL = os.environ.get("TEST_DATABASE_URL")
if not TEST_DATABASE_URL:
    pytest.exit("TEST_DATABASE_URL is not set (a disposable PostgreSQL database)", returncode=2)

TOKEN = secrets.token_hex(32)
os.environ["DATABASE_URL"] = TEST_DATABASE_URL
os.environ["API_TOKEN"] = TOKEN

from app.db.session import get_engine  # noqa: E402  (env must be set first)
from app.main import create_app  # noqa: E402
from app.models import SYNC_MODELS  # noqa: E402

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
    tables = ", ".join(m.__tablename__ for m in SYNC_MODELS)  # type: ignore[attr-defined]
    with get_engine().begin() as conn:
        conn.execute(text(f"TRUNCATE {tables}"))


@pytest.fixture
def client() -> Iterator[TestClient]:
    with TestClient(create_app(), headers={"Authorization": f"Bearer {TOKEN}"}) as c:
        yield c


@pytest.fixture
def anon_client() -> Iterator[TestClient]:
    with TestClient(create_app()) as c:
        yield c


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
