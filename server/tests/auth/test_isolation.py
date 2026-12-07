"""Products and dishes are one base for everyone (docs/adr/0011-shared-foods.md); the diary,
goals and profile stay private to each user (docs/adr/0007-accounts-and-auth.md)."""

import uuid

from sqlalchemy.orm import Session

from app.core.session import get_engine
from app.modules.foods.models import Product
from tests.catalog.test_catalog_api import LACIATE, _mock_product
from tests.sync.test_crud import _log_entry
from tests.sync.test_sync import product_row, pull, push, ts

PRODUCTS = "/api/v1/products"
LOG = "/api/v1/log-entries"


def creator(product_id: str) -> str:
    """user_id is not part of the API; it only records who created the row."""
    with Session(get_engine()) as session:
        product = session.get(Product, uuid.UUID(product_id))
        assert product is not None
        return str(product.user_id)


def me(c) -> str:
    return c.get("/api/v1/auth/me").json()["id"]


# ---------- shared: products, dishes, portions ----------


def test_crud_shows_everyones_products(client, other_client, product):
    url = f"{PRODUCTS}/{product['id']}"
    assert [p["id"] for p in other_client.get(PRODUCTS).json()] == [product["id"]]
    assert other_client.get(url).json()["name"] == "Вівсянка"

    changed = other_client.patch(url, json={"name": "Вівсянка дрібна"})
    assert changed.status_code == 200
    assert client.get(url).json()["name"] == "Вівсянка дрібна"
    # The creator stays the same whoever edits.
    assert creator(product["id"]) == me(client)


def test_crud_portion_of_someone_elses_product(client, other_client, product):
    portion = {"product_id": product["id"], "name": "Миска", "grams": 60}
    resp = other_client.post("/api/v1/portions", json=portion)
    assert resp.status_code == 201
    assert [p["name"] for p in client.get("/api/v1/portions").json()] == ["Миска"]


def test_crud_create_with_an_existing_id_is_a_conflict(client, other_client, product):
    resp = other_client.post(PRODUCTS, json={"id": product["id"], "name": "x", "kcal_100g": 1})
    assert resp.status_code == 409


def test_pull_returns_everyones_foods(client, other_client):
    push(client, ("products", product_row(name="Моє")))
    push(other_client, ("products", product_row(name="Чуже")))

    for c in (client, other_client):
        assert sorted(ch["row"]["name"] for ch in pull(c)["changes"]) == ["Моє", "Чуже"]


def test_push_updates_someone_elses_product_last_write_wins(client, other_client):
    egg = product_row(name="Яйце", updated_at=ts(-20))
    push(client, ("products", egg))

    body = push(other_client, ("products", {**egg, "name": "Яйце куряче", "updated_at": ts(-1)}))
    assert body["errors"] == [] and len(body["accepted"]) == 1
    assert pull(client)["changes"][0]["row"]["name"] == "Яйце куряче"
    assert creator(egg["id"]) == me(client)

    # An older change from the creator loses, as with any row.
    late = push(client, ("products", {**egg, "name": "Старе", "updated_at": ts(-10)}))
    assert late["rejected"][0]["row"]["name"] == "Яйце куряче"


def test_push_portion_on_someone_elses_product(client, other_client):
    egg = product_row()
    push(client, ("products", egg))
    portion = {"id": str(uuid.uuid4()), "product_id": egg["id"], "name": "1 шт", "grams": 55,
               "updated_at": ts(-5)}  # fmt: skip

    body = push(other_client, ("portions", portion))
    assert body["errors"] == []
    assert [c["table"] for c in pull(client)["changes"]] == ["products", "portions"]


def test_dish_ingredients_are_shared(client, other_client):
    egg = product_row()
    dish = {"id": str(uuid.uuid4()), "name": "Омлет", "kcal_100g": 150, "cooked_weight_g": 180,
            "updated_at": ts(-5)}  # fmt: skip
    item = {"id": str(uuid.uuid4()), "recipe_id": dish["id"], "product_id": egg["id"],
            "grams": 110, "updated_at": ts(-5)}  # fmt: skip
    # Children may come before their parents in one batch (deferred foreign keys).
    body = push(client, ("recipe_items", item), ("recipes", dish), ("products", egg))
    assert body["errors"] == []

    changes = pull(other_client)["changes"]
    assert [c["table"] for c in changes] == ["products", "recipes", "recipe_items"]
    assert changes[1]["row"]["cooked_weight_g"] == 180
    assert changes[2]["row"]["grams"] == 110

    other_client.patch(f"/api/v1/recipe-items/{item['id']}", json={"grams": 120})
    assert client.get(f"/api/v1/recipe-items/{item['id']}").json()["grams"] == 120


def test_push_ignores_a_client_supplied_owner(client, other_client):
    mine = product_row(name="Моє", user_id=me(other_client))
    push(client, ("products", mine))
    assert creator(mine["id"]) == me(client)


# ---------- private: the diary, goals, profile ----------


def test_log_is_private_but_may_use_someone_elses_product(client, other_client, product):
    entry = _log_entry(product["id"], "2026-12-04")
    created = other_client.post(LOG, json=entry)
    assert created.status_code == 201
    url = f"{LOG}/{created.json()['id']}"

    assert len(other_client.get(f"{LOG}/by-day/2026-12-04").json()) == 1
    assert client.get(f"{LOG}/by-day/2026-12-04").json() == []
    assert client.get(LOG).json() == []
    # Someone else's entry looks exactly like a missing one.
    assert client.get(url).status_code == 404
    assert client.patch(url, json={"grams": 1}).status_code == 404
    assert client.delete(url).status_code == 404


def test_pull_returns_only_my_diary(client, other_client, product):
    entry = {**_log_entry(product["id"], "2026-12-04"), "id": str(uuid.uuid4()),
             "updated_at": ts(-5)}  # fmt: skip
    push(other_client, ("log_entries", entry))

    assert [c["table"] for c in pull(other_client)["changes"]] == ["products", "log_entries"]
    assert [c["table"] for c in pull(client)["changes"]] == ["products"]


def test_push_cannot_overwrite_someone_elses_diary(client, other_client, product):
    entry = {**_log_entry(product["id"], "2026-12-04"), "id": str(uuid.uuid4()),
             "updated_at": ts(-20)}  # fmt: skip
    push(client, ("log_entries", entry))

    body = push(other_client, ("log_entries", {**entry, "grams": 1, "updated_at": ts(-1)}))
    assert body["accepted"] == [] and body["rejected"] == []
    assert body["errors"] == [
        {"table": "log_entries", "id": entry["id"], "detail": "id is already used by another row"}
    ]
    assert client.get(f"{LOG}/{entry['id']}").json()["grams"] == 60


# ---------- catalog ----------


def test_catalog_product_is_adopted_once_for_everyone(off, client, other_client):
    _mock_product(off)
    code = LACIATE
    assert client.get(f"/api/v1/catalog/barcode/{code}").status_code == 200

    adopted = client.post(f"/api/v1/catalog/{code}/adopt", json={"aliases": ["молоко"]})
    assert adopted.status_code == 201
    product_id = adopted.json()["product"]["id"]

    theirs = other_client.get(f"/api/v1/catalog/barcode/{code}").json()
    assert theirs["adopted_product_id"] == product_id
    again = other_client.post(f"/api/v1/catalog/{code}/adopt", json={})
    assert again.status_code == 409
    assert again.json()["detail"]["product_id"] == product_id
