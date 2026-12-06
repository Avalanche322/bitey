"""server_seq is the sync cursor: it must grow on every insert and update, across tables."""


def test_server_seq_assigned_on_insert(product):
    assert isinstance(product["server_seq"], int)
    assert product["server_seq"] > 0


def test_server_seq_grows_on_update_and_delete(client, product):
    updated = client.patch(f"/api/v1/products/{product['id']}", json={"name": "Овсянка"}).json()
    assert updated["server_seq"] > product["server_seq"]

    client.delete(f"/api/v1/products/{product['id']}")
    deleted = client.get(f"/api/v1/products/{product['id']}?include_deleted=true").json()
    assert deleted["server_seq"] > updated["server_seq"]


def test_server_seq_is_global_across_tables(client, product):
    recipe = client.post("/api/v1/recipes", json={"name": "Борщ", "kcal_100g": 49}).json()
    goal = client.post(
        "/api/v1/goals",
        json={
            "valid_from": "2026-12-01",
            "kcal": 2100,
            "protein_g": 140,
            "fat_g": 70,
            "carbs_g": 230,
        },
    ).json()
    seqs = [product["server_seq"], recipe["server_seq"], goal["server_seq"]]
    assert seqs == sorted(seqs)
    assert len(set(seqs)) == 3
