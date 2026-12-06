"""/sync/push and /sync/pull: last-write-wins, idempotency, soft deletes, cursor paging."""

import threading
import uuid
from datetime import datetime, timedelta

from sqlalchemy import insert

from app.core.db import utcnow
from app.core.session import get_engine
from app.modules.foods.models import Product

PUSH = "/api/v1/sync/push"
PULL = "/api/v1/sync/pull"


def ts(minutes: float = 0) -> str:
    return (utcnow() + timedelta(minutes=minutes)).isoformat()


def same_time(a: str, b: str) -> bool:
    return datetime.fromisoformat(a) == datetime.fromisoformat(b)


def product_row(**overrides) -> dict:
    row = {"id": str(uuid.uuid4()), "name": "Яйце", "kcal_100g": 143, "updated_at": ts(-30)}
    return row | overrides


def push(client, *changes: tuple[str, dict]) -> dict:
    resp = client.post(PUSH, json={"changes": [{"table": t, "row": r} for t, r in changes]})
    assert resp.status_code == 200, resp.text
    return resp.json()


def pull(client, since: int = 0, limit: int = 500) -> dict:
    resp = client.get(PULL, params={"since": since, "limit": limit})
    assert resp.status_code == 200, resp.text
    return resp.json()


# ---------- push ----------


def test_push_then_pull_returns_rows_in_server_order(client):
    egg = product_row()
    portion = {"id": str(uuid.uuid4()), "product_id": egg["id"], "name": "1 шт", "grams": 55,
               "updated_at": ts(-30)}  # fmt: skip
    # The child comes first in the batch: the server applies parent tables first.
    body = push(client, ("portions", portion), ("products", egg))

    assert body["errors"] == [] and body["rejected"] == []
    assert [(a["table"], a["id"]) for a in body["accepted"]] == [
        ("products", egg["id"]),
        ("portions", portion["id"]),
    ]

    page = pull(client)
    assert [c["table"] for c in page["changes"]] == ["products", "portions"]
    assert page["changes"][0]["row"]["name"] == "Яйце"
    assert page["cursor"] == body["accepted"][1]["server_seq"]
    assert page["has_more"] is False

    empty = pull(client, since=page["cursor"])
    assert empty == {"changes": [], "cursor": page["cursor"], "has_more": False}


def test_repeated_push_is_idempotent(client):
    egg = product_row()
    first = push(client, ("products", egg))["accepted"][0]
    again = push(client, ("products", egg))["accepted"][0]

    assert again == first  # same server_seq: nothing was written
    assert len(pull(client)["changes"]) == 1


def test_older_change_is_rejected_with_the_server_row(client):
    egg = product_row(name="Яйце C1", updated_at=ts(-10))
    push(client, ("products", egg))

    body = push(client, ("products", {**egg, "name": "Стара назва", "updated_at": ts(-20)}))
    assert body["accepted"] == []
    assert body["rejected"][0]["table"] == "products"
    assert body["rejected"][0]["row"]["name"] == "Яйце C1"


def test_newer_change_wins_and_keeps_created_at(client):
    created = ts(-60)
    egg = product_row(created_at=created, updated_at=ts(-20))
    first = push(client, ("products", egg))["accepted"][0]

    newer = {**egg, "name": "Яйце куряче", "created_at": ts(-5), "updated_at": ts(-10)}
    second = push(client, ("products", newer))["accepted"][0]
    assert second["server_seq"] > first["server_seq"]

    stored = client.get(f"/api/v1/products/{egg['id']}").json()
    assert stored["name"] == "Яйце куряче"
    assert same_time(stored["created_at"], created)
    assert len(pull(client)["changes"]) == 1  # one row, latest version


def test_soft_delete_propagates(client):
    egg = product_row(updated_at=ts(-20))
    push(client, ("products", egg))
    deleted_at = ts(-10)
    push(client, ("products", {**egg, "deleted_at": deleted_at, "updated_at": deleted_at}))

    row = pull(client)["changes"][0]["row"]
    assert same_time(row["deleted_at"], deleted_at)
    assert client.get(f"/api/v1/products/{egg['id']}").status_code == 404


def test_row_with_unknown_parent_fails_alone(client):
    egg = product_row()
    orphan = {"id": str(uuid.uuid4()), "product_id": str(uuid.uuid4()), "name": "1 шт",
              "grams": 55, "updated_at": ts(-30)}  # fmt: skip
    body = push(client, ("portions", orphan), ("products", egg))

    assert [a["id"] for a in body["accepted"]] == [egg["id"]]
    assert body["errors"][0]["id"] == orphan["id"]
    assert "Constraint violation" in body["errors"][0]["detail"]
    assert [c["table"] for c in pull(client)["changes"]] == ["products"]


def test_invalid_rows_are_reported_per_row(client, product):
    both_targets = {"id": str(uuid.uuid4()), "product_id": product["id"],
                    "recipe_id": str(uuid.uuid4()), "name": "x", "grams": 1,
                    "updated_at": ts(-1)}  # fmt: skip
    naive_clock = product_row(updated_at="2026-12-01T10:00:00")
    no_id = {k: v for k, v in product_row().items() if k != "id"}
    future = product_row(updated_at=ts(60))
    ok = product_row()

    body = push(
        client,
        ("portions", both_targets),
        ("products", naive_clock),
        ("products", no_id),
        ("products", future),
        ("products", ok),
    )
    assert [a["id"] for a in body["accepted"]] == [ok["id"]]
    errors = {e["id"]: e["detail"] for e in body["errors"]}
    assert "exactly one of product_id or recipe_id" in errors[both_targets["id"]]
    assert "timezone" in errors[naive_clock["id"]]
    assert "id: Field required" in errors[None]
    assert "in the future" in errors[future["id"]]


def test_echoed_server_seq_is_ignored(client):
    seq = push(client, ("products", product_row(server_seq=999_999)))["accepted"][0]["server_seq"]
    assert seq != 999_999


def test_push_rejects_unknown_table_and_oversized_batch(client):
    bad_table = client.post(PUSH, json={"changes": [{"table": "users", "row": {}}]})
    assert bad_table.status_code == 422

    too_many = [{"table": "products", "row": product_row()} for _ in range(501)]
    assert client.post(PUSH, json={"changes": too_many}).status_code == 422


# ---------- pull ----------


def test_pull_pages_with_cursor(client):
    push(client, *(("products", product_row(name=f"P{i}")) for i in range(5)))

    seen, cursor, pages = [], 0, 0
    while True:
        page = pull(client, since=cursor, limit=2)
        seen += [c["row"]["name"] for c in page["changes"]]
        cursor, pages = page["cursor"], pages + 1
        if not page["has_more"]:
            break
    assert seen == [f"P{i}" for i in range(5)]
    assert pages == 3


def test_crud_changes_appear_in_pull(client, product):
    cursor = pull(client)["cursor"]
    client.patch(f"/api/v1/products/{product['id']}", json={"name": "Вівсянка дрібна"})

    changes = pull(client, since=cursor)["changes"]
    assert [(c["table"], c["row"]["name"]) for c in changes] == [("products", "Вівсянка дрібна")]


def test_pull_waits_for_uncommitted_writer(client):
    """A row whose server_seq is taken but not yet committed must not be skipped."""
    user_id = client.get("/api/v1/auth/me").json()["id"]
    result: dict = {}
    reader = threading.Thread(target=lambda: result.update(pull(client)))
    with get_engine().connect() as writer:
        writer.execute(insert(Product).values(user_id=user_id, name="Повільний запис", kcal_100g=1))
        # The writer holds the sync lock until it commits; pull must wait for it.
        reader.start()
        reader.join(timeout=0.5)
        assert reader.is_alive(), "pull did not wait for the in-flight writer"
        writer.commit()

    reader.join(timeout=5)
    assert not reader.is_alive()
    assert [c["row"]["name"] for c in result["changes"]] == ["Повільний запис"]


def test_sync_requires_sign_in(anon_client):
    assert anon_client.get(PULL).status_code == 401
    assert anon_client.post(PUSH, json={"changes": []}).status_code == 401


def test_recipe_values_per_100g_sync(client):
    """A dish is pushed and pulled with its values; one without kcal is an error."""
    typed = {"id": str(uuid.uuid4()), "name": "Сирники з кафе", "kcal_100g": 220,
             "protein_100g": 14, "fat_100g": 9, "carbs_100g": 21, "updated_at": ts(-5)}  # fmt: skip
    no_kcal = {"id": str(uuid.uuid4()), "name": "x", "fat_100g": 3, "updated_at": ts(-5)}
    body = push(client, ("recipes", typed), ("recipes", no_kcal))
    assert [a["id"] for a in body["accepted"]] == [typed["id"]]
    assert "kcal_100g" in body["errors"][0]["detail"]

    rows = {c["row"]["id"]: c["row"] for c in pull(client)["changes"] if c["table"] == "recipes"}
    assert (rows[typed["id"]]["kcal_100g"], rows[typed["id"]]["carbs_100g"]) == (220, 21)


def test_recipe_items_are_not_a_sync_table(client):
    resp = client.post(PUSH, json={"changes": [{"table": "recipe_items", "row": {}}]})
    assert resp.status_code == 422
