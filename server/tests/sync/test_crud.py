import json
import uuid
from datetime import UTC, datetime

import pytest


def test_create_get_list_product(client, product):
    assert product["name"] == "Вівсянка"
    assert product["source"] == "manual"
    assert product["deleted_at"] is None

    got = client.get(f"/api/v1/products/{product['id']}").json()
    assert got == product

    listed = client.get("/api/v1/products").json()
    assert [p["id"] for p in listed] == [product["id"]]


def test_client_supplied_id_and_clock_are_kept(client):
    item_id = str(uuid.uuid4())
    clock = "2026-12-01T08:30:00Z"
    resp = client.post(
        "/api/v1/products",
        json={"id": item_id, "updated_at": clock, "name": "Яйце", "kcal_100g": 143},
    )
    assert resp.status_code == 201
    body = resp.json()
    assert body["id"] == item_id
    assert datetime.fromisoformat(body["updated_at"]) == datetime(2026, 12, 1, 8, 30, tzinfo=UTC)


def test_duplicate_id_conflicts(client, product):
    resp = client.post("/api/v1/products", json={"id": product["id"], "name": "x", "kcal_100g": 1})
    assert resp.status_code == 409


def test_patch_updates_fields_and_clock(client, product):
    resp = client.patch(f"/api/v1/products/{product['id']}", json={"kcal_100g": 380})
    assert resp.status_code == 200
    body = resp.json()
    assert body["kcal_100g"] == 380
    assert body["name"] == "Вівсянка"
    assert body["updated_at"] > product["updated_at"]


def test_soft_delete(client, product):
    assert client.delete(f"/api/v1/products/{product['id']}").status_code == 204
    assert client.get(f"/api/v1/products/{product['id']}").status_code == 404
    assert client.get("/api/v1/products").json() == []

    deleted = client.get(f"/api/v1/products/{product['id']}?include_deleted=true").json()
    assert deleted["deleted_at"] is not None
    listed = client.get("/api/v1/products?include_deleted=true").json()
    assert [p["id"] for p in listed] == [product["id"]]


def test_unknown_id_is_404(client):
    assert client.get(f"/api/v1/products/{uuid.uuid4()}").status_code == 404
    assert client.patch(f"/api/v1/products/{uuid.uuid4()}", json={"name": "x"}).status_code == 404
    assert client.delete(f"/api/v1/products/{uuid.uuid4()}").status_code == 404


def test_validation_errors(client):
    assert client.post("/api/v1/products", json={"name": "x", "kcal_100g": -1}).status_code == 422
    assert client.post("/api/v1/products", json={"name": "", "kcal_100g": 1}).status_code == 422
    assert (
        client.post("/api/v1/products", json={"name": "x", "kcal_100g": 1, "bogus": 1}).status_code
        == 422
    )


def test_portion_needs_exactly_one_target(client, product):
    neither = client.post("/api/v1/portions", json={"name": "порція", "grams": 60})
    assert neither.status_code == 422

    ok = client.post(
        "/api/v1/portions", json={"product_id": product["id"], "name": "моя порція", "grams": 60}
    )
    assert ok.status_code == 201


def test_unknown_foreign_key_is_422(client):
    resp = client.post(
        "/api/v1/product-aliases", json={"product_id": str(uuid.uuid4()), "alias": "вівсянка"}
    )
    assert resp.status_code == 422
    assert "Constraint violation" in resp.json()["detail"]


def _log_entry(product_id: str, day: str, meal: str = "breakfast") -> dict:
    return {
        "day": day,
        "meal": meal,
        "product_id": product_id,
        "name_snapshot": "Вівсянка",
        "grams": 60,
        "kcal": 222,
        "protein": 7.8,
        "fat": 4.2,
        "carbs": 36,
    }


def test_log_entries_by_day(client, product):
    for day in ("2026-12-03", "2026-12-04", "2026-12-04"):
        assert (
            client.post("/api/v1/log-entries", json=_log_entry(product["id"], day)).status_code
            == 201
        )

    day_entries = client.get("/api/v1/log-entries/by-day/2026-12-04").json()
    assert len(day_entries) == 2
    assert all(e["day"] == "2026-12-04" for e in day_entries)


def test_log_entry_rejects_unknown_meal(client, product):
    body = _log_entry(product["id"], "2026-12-04", meal="brunch")
    assert client.post("/api/v1/log-entries", json=body).status_code == 422


def test_profile_keeps_weight_goal_pace_and_target(client):
    body = {
        "sex": "female",
        "birth_date": "1996-05-01",
        "height_cm": 165,
        "weight_kg": 70,
        "activity": "moderate",
        "goal": "lose",
        "rate_kg_week": 0.5,
        "target_weight_kg": 63,
    }
    resp = client.post("/api/v1/profile", json=body)
    assert resp.status_code == 201, resp.text
    got = resp.json()
    assert (got["goal"], got["rate_kg_week"], got["target_weight_kg"]) == ("lose", 0.5, 63)
    # Profiles written before the weight goal existed stay valid.
    assert client.post("/api/v1/profile", json={"sex": "male"}).json()["goal"] is None


def test_profile_rejects_unknown_goal_and_unsafe_pace(client):
    assert client.post("/api/v1/profile", json={"goal": "bulk"}).status_code == 422
    assert client.post("/api/v1/profile", json={"rate_kg_week": 1.5}).status_code == 422
    assert client.post("/api/v1/profile", json={"target_weight_kg": 0}).status_code == 422


def test_recipe_has_values_per_100g(client):
    """A dish is a name and its values per 100 g, like a product; macros default to 0."""
    typed = {"name": "Канапка з лососем", "kcal_100g": 250, "protein_100g": 11, "fat_100g": 12,
             "carbs_100g": 24}  # fmt: skip
    resp = client.post("/api/v1/recipes", json=typed)
    assert resp.status_code == 201, resp.text
    got = resp.json()
    assert (got["kcal_100g"], got["protein_100g"], got["fiber_100g"]) == (250, 11, None)
    assert got["cooked_weight_g"] is None

    plain = client.post("/api/v1/recipes", json={"name": "Борщ мій", "kcal_100g": 49}).json()
    assert (plain["protein_100g"], plain["fat_100g"], plain["carbs_100g"]) == (0, 0, 0)


def test_recipe_values_need_kcal_and_no_negatives(client):
    assert client.post("/api/v1/recipes", json={"name": "x"}).status_code == 422
    assert client.post("/api/v1/recipes", json={"name": "x", "kcal_100g": -1}).status_code == 422
    recipe = client.post("/api/v1/recipes", json={"name": "x", "kcal_100g": 10}).json()
    resp = client.patch(f"/api/v1/recipes/{recipe['id']}", json={"fat_100g": -3})
    assert resp.status_code == 422


def test_recipe_cooked_weight_and_ingredient_grams_are_positive(client, product):
    bad = {"name": "x", "kcal_100g": 10, "cooked_weight_g": 0}
    assert client.post("/api/v1/recipes", json=bad).status_code == 422
    recipe = client.post("/api/v1/recipes", json={"name": "x", "kcal_100g": 10}).json()
    item = {"recipe_id": recipe["id"], "product_id": product["id"], "grams": 0}
    assert client.post("/api/v1/recipe-items", json=item).status_code == 422
    assert client.post("/api/v1/recipe-items", json=item | {"grams": 60}).status_code == 201


def test_log_entry_keeps_the_parts_of_a_dish_made_another_way(client, product):
    """A dish logged once with other ingredients keeps them, as JSON text, to change later."""
    parts = json.dumps(
        {
            "items": [
                {
                    "product_id": product["id"],
                    "name": "Вівсянка",
                    "grams": 60,
                    "kcal_100g": 370,
                    "protein_100g": 13,
                    "fat_100g": 7,
                    "carbs_100g": 60,
                }
            ],
            "cooked_weight_g": 200,
        },
        ensure_ascii=False,
    )
    resp = client.post(
        "/api/v1/log-entries", json={**_log_entry(product["id"], "2026-12-10"), "parts": parts}
    )
    assert resp.status_code == 201, resp.text
    assert json.loads(resp.json()["parts"])["cooked_weight_g"] == 200
    plain = client.post("/api/v1/log-entries", json=_log_entry(product["id"], "2026-12-10"))
    assert plain.json()["parts"] is None


_ZERO = {"name": "x", "grams": 5, "kcal_100g": 1, "protein_100g": 0, "fat_100g": 0, "carbs_100g": 0}


@pytest.mark.parametrize(
    "parts",
    [
        "не json",
        '{"items": []}',
        json.dumps({"items": [{**_ZERO, "grams": -5}]}),
        json.dumps({"items": [_ZERO], "extra": 1}),
    ],
)
def test_log_entry_rejects_parts_of_another_shape(client, product, parts):
    body = {**_log_entry(product["id"], "2026-12-10"), "parts": parts}
    assert client.post("/api/v1/log-entries", json=body).status_code == 422
