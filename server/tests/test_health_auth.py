def test_health_is_open(anon_client):
    resp = anon_client.get("/health")
    assert resp.status_code == 200
    assert resp.json() == {"status": "ok", "database": "ok"}


def test_api_requires_token(anon_client):
    resp = anon_client.get("/api/v1/products")
    assert resp.status_code == 401
    assert resp.headers["www-authenticate"] == "Bearer"


def test_api_rejects_wrong_token(anon_client):
    resp = anon_client.get("/api/v1/products", headers={"Authorization": "Bearer nope"})
    assert resp.status_code == 401


def test_api_accepts_token(client):
    assert client.get("/api/v1/products").status_code == 200
