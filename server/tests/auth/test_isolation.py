"""Every user sees and changes only their own rows (docs/adr/0007-accounts-and-auth.md)."""

import uuid

from tests.catalog.test_catalog_api import LACIATE, _mock_product
from tests.sync.test_crud import _log_entry
from tests.sync.test_sync import product_row, pull, push, ts

PRODUCTS = "/api/v1/products"


def test_crud_shows_only_my_rows(client, other_client, product):
    url = f"{PRODUCTS}/{product['id']}"
    assert [p["id"] for p in client.get(PRODUCTS).json()] == [product["id"]]
    assert other_client.get(PRODUCTS).json() == []
    # Someone else's row looks exactly like a missing one.
    assert other_client.get(url).status_code == 404
    assert other_client.patch(url, json={"name": "Чуже"}).status_code == 404
    assert other_client.delete(url).status_code == 404
    assert client.get(url).json()["name"] == "Вівсянка"


def test_crud_cannot_point_at_another_users_parent(client, other_client, product):
    portion = {"product_id": product["id"], "name": "Миска", "grams": 60}
    resp = other_client.post("/api/v1/portions", json=portion)
    assert resp.status_code == 422
    assert "product_id" in resp.json()["detail"]

    mine = other_client.post(PRODUCTS, json={"name": "Моє", "kcal_100g": 1}).json()
    own = other_client.post("/api/v1/portions", json={**portion, "product_id": mine["id"]})
    assert own.status_code == 201
    moved = other_client.patch(
        f"/api/v1/portions/{own.json()['id']}", json={"product_id": product["id"]}
    )
    assert moved.status_code == 422


def test_crud_create_with_someone_elses_id_is_a_conflict(client, other_client, product):
    resp = other_client.post(PRODUCTS, json={"id": product["id"], "name": "x", "kcal_100g": 1})
    assert resp.status_code == 409


def test_log_by_day_is_per_user(client, other_client, product):
    entry = _log_entry(product["id"], "2026-12-04")
    assert client.post("/api/v1/log-entries", json=entry).status_code == 201
    assert len(client.get("/api/v1/log-entries/by-day/2026-12-04").json()) == 1
    assert other_client.get("/api/v1/log-entries/by-day/2026-12-04").json() == []


def test_pull_returns_only_my_changes(client, other_client):
    push(client, ("products", product_row(name="Моє")))
    push(other_client, ("products", product_row(name="Чуже")))

    assert [c["row"]["name"] for c in pull(client)["changes"]] == ["Моє"]
    assert [c["row"]["name"] for c in pull(other_client)["changes"]] == ["Чуже"]


def test_push_cannot_overwrite_another_users_row(client, other_client):
    egg = product_row(name="Яйце", updated_at=ts(-20))
    push(client, ("products", egg))

    body = push(other_client, ("products", {**egg, "name": "Перезапис", "updated_at": ts(-1)}))
    assert body["accepted"] == [] and body["rejected"] == []
    assert body["errors"] == [
        {"table": "products", "id": egg["id"], "detail": "id is already used by another row"}
    ]
    assert pull(client)["changes"][0]["row"]["name"] == "Яйце"


def test_push_cannot_attach_to_another_users_parent(client, other_client):
    egg = product_row()
    push(client, ("products", egg))
    portion = {"id": str(uuid.uuid4()), "product_id": egg["id"], "name": "1 шт", "grams": 55,
               "updated_at": ts(-5)}  # fmt: skip

    body = push(other_client, ("portions", portion))
    assert body["errors"][0]["detail"] == "product_id: no such row"
    assert pull(other_client)["changes"] == []


def test_push_ignores_a_client_supplied_owner(client, other_client):
    victim = other_client.get("/api/v1/auth/me").json()["id"]
    push(client, ("products", product_row(name="Моє", user_id=victim)))
    assert [p["name"] for p in client.get(PRODUCTS).json()] == ["Моє"]
    assert other_client.get(PRODUCTS).json() == []


def test_catalog_is_shared_but_adopt_is_per_user(off, client, other_client):
    _mock_product(off)
    code = LACIATE
    assert client.get(f"/api/v1/catalog/barcode/{code}").status_code == 200

    adopted = client.post(f"/api/v1/catalog/{code}/adopt", json={"aliases": ["молоко"]})
    assert adopted.status_code == 201
    product_id = adopted.json()["product"]["id"]

    mine = client.get(f"/api/v1/catalog/barcode/{code}").json()
    theirs = other_client.get(f"/api/v1/catalog/barcode/{code}").json()  # from the shared cache
    assert mine["adopted_product_id"] == product_id
    assert theirs["adopted_product_id"] is None
    assert other_client.post(f"/api/v1/catalog/{code}/adopt", json={}).status_code == 201
