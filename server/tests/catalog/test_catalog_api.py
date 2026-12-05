"""Catalog endpoints: OFF → cache → adopt, with OFF mocked by respx."""

import uuid
from datetime import timedelta

import httpx
from sqlalchemy import update

from app.core.config import get_settings
from app.core.db import utcnow
from app.core.session import get_engine
from app.modules.catalog.models import CatalogProduct
from tests.conftest import load_fixture

SEARCH_URL = get_settings().off_search_url
PRODUCT_URL = get_settings().off_product_url
LACIATE = "5900820000011"


def _mock_search(off, status=200):
    body = load_fixture("off_search_milk.json") if status == 200 else {}
    return off.get(SEARCH_URL).mock(return_value=httpx.Response(status, json=body))


def _mock_product(off, code=LACIATE, status=200):
    body = load_fixture("off_product_laciate.json") if status == 200 else {"status": 0}
    return off.get(f"{PRODUCT_URL}/{code}").mock(return_value=httpx.Response(status, json=body))


# ---------- search ----------


def test_search_covers_all_countries_and_skips_unusable(client, off):
    route = _mock_search(off)
    body = client.get("/api/v1/catalog/search", params={"q": "Mleko"}).json()

    assert route.calls[0].request.url.params["q"] == "mleko"  # no country filter
    assert body["source"] == "off" and body["off_available"] is True
    codes = {i["code"] for i in body["items"]}
    # Ukrainian, German and Polish milk; the product without energy value is dropped.
    assert codes == {"4820217631783", "4000000000001", "5900120010727", "5900512901954"}


def test_name_matches_rank_above_off_relevance(client, off):
    body = load_fixture("off_search_milk.json")
    soy = {**body["hits"][2], "code": "5900000000099", "product_name": "Napój sojowy",
           "brands": ["xx:Alpro"]}  # fmt: skip
    body["hits"].insert(0, soy)  # OFF ranks it first, but it doesn't mention "mleko"
    off.get(SEARCH_URL).mock(return_value=httpx.Response(200, json=body))

    items = client.get("/api/v1/catalog/search", params={"q": "mleko"}).json()["items"]
    codes = [i["code"] for i in items]
    assert codes.index("5900000000099") > codes.index("5900512901954")


def test_repeated_search_is_served_from_cache(client, off):
    route = _mock_search(off)
    client.get("/api/v1/catalog/search", params={"q": "mleko"})
    again = client.get("/api/v1/catalog/search", params={"q": "  MLEKO "}).json()

    assert route.call_count == 1
    assert again["source"] == "cache"
    assert {i["code"] for i in again["items"]} >= {"5900120010727", "5900512901954"}


def test_search_falls_back_to_cache_when_off_is_down(client, off):
    _mock_search(off)
    client.get("/api/v1/catalog/search", params={"q": "mleko"})

    off.routes.clear()
    _mock_search(off, status=503)
    body = client.get("/api/v1/catalog/search", params={"q": "mlek"}).json()

    assert body["source"] == "cache" and body["off_available"] is False
    assert {"5900120010727", "5900512901954"} <= {i["code"] for i in body["items"]}


def test_cyrillic_query_with_few_hits_is_also_searched_in_latin(client, off):
    body = load_fixture("off_search_milk.json")

    def reply(request):
        q = request.url.params["q"]
        if q.startswith("buldak"):
            return httpx.Response(200, json=body)
        return httpx.Response(200, json={"hits": []})

    route = off.get(SEARCH_URL).mock(side_effect=reply)
    found = client.get("/api/v1/catalog/search", params={"q": "Бульдак"}).json()

    assert route.call_count == 2
    assert found["source"] == "off" and len(found["items"]) == 4


def test_short_beginnings_are_not_spelled_in_latin(client, off):
    route = _mock_search(off, status=200)
    route.mock(return_value=httpx.Response(200, json={"hits": []}))
    client.get("/api/v1/catalog/search", params={"q": "пе"})
    client.get("/api/v1/catalog/search", params={"q": "печ"})
    sent = [c.request.url.params["q"] for c in route.calls]
    assert sent == ["пе", "печ"]  # no «pe», «pech»


def test_cyrillic_query_with_enough_hits_skips_latin(client, off):
    body = load_fixture("off_search_milk.json")
    many = [{**body["hits"][2], "code": f"59000000001{i:02d}"} for i in range(6)]
    route = off.get(SEARCH_URL).mock(return_value=httpx.Response(200, json={"hits": many}))
    client.get("/api/v1/catalog/search", params={"q": "квасоля"})
    assert route.call_count == 1


def test_too_short_query_does_not_call_off(client, off):
    route = _mock_search(off)
    body = client.get("/api/v1/catalog/search", params={"q": "*"}).json()
    assert body["items"] == [] and route.call_count == 0


# ---------- barcode ----------


def test_barcode_lookup_is_cached(client, off):
    route = _mock_product(off)
    first = client.get(f"/api/v1/catalog/barcode/{LACIATE}")
    assert first.status_code == 200
    assert first.json()["name"] == "UHT milk 3.2% fat content"
    assert first.json()["adopted_product_id"] is None

    assert client.get(f"/api/v1/catalog/barcode/{LACIATE}").status_code == 200
    assert route.call_count == 1


def test_unknown_barcode_is_404(client, off):
    _mock_product(off, code="4006381333931", status=404)
    resp = client.get("/api/v1/catalog/barcode/4006381333931")
    assert resp.status_code == 404
    assert "not found" in resp.json()["detail"]


def test_barcode_when_off_is_down(client, off):
    _mock_product(off, status=503)
    assert client.get(f"/api/v1/catalog/barcode/{LACIATE}").status_code == 503


def test_stale_cache_is_used_when_off_is_down(client, off):
    _mock_product(off)
    client.get(f"/api/v1/catalog/barcode/{LACIATE}")
    with get_engine().begin() as conn:  # make the cached row older than the TTL
        conn.execute(update(CatalogProduct).values(fetched_at=utcnow() - timedelta(days=365)))

    off.routes.clear()
    _mock_product(off, status=503)
    resp = client.get(f"/api/v1/catalog/barcode/{LACIATE}")
    assert resp.status_code == 200
    assert resp.json()["code"] == LACIATE


# ---------- adopt ----------


def test_adopt_creates_my_product_with_aliases_and_portions(client, off):
    _mock_product(off)
    client.get(f"/api/v1/catalog/barcode/{LACIATE}")
    my_id = str(uuid.uuid4())

    resp = client.post(
        f"/api/v1/catalog/{LACIATE}/adopt",
        json={
            "id": my_id,
            "name": "Молоко 3.2%",
            "aliases": ["молоко", " молоко ", "лаціате"],
            "portions": [{"name": "склянка", "grams": 250}],
        },
    )
    assert resp.status_code == 201, resp.text
    body = resp.json()
    product = body["product"]
    assert product["id"] == my_id
    assert product["name"] == "Молоко 3.2%"
    assert product["original_name"] == "UHT milk 3.2% fat content"
    assert (product["source"], product["off_code"], product["barcode"]) == ("off", LACIATE, LACIATE)
    assert product["kcal_100g"] == 60
    assert [a["alias"] for a in body["aliases"]] == ["молоко", "лаціате"]
    assert body["portions"][0]["grams"] == 250

    # The catalog now knows this product is mine; adopting again conflicts.
    again = client.get(f"/api/v1/catalog/barcode/{LACIATE}").json()
    assert again["adopted_product_id"] == my_id
    conflict = client.post(f"/api/v1/catalog/{LACIATE}/adopt", json={})
    assert conflict.status_code == 409
    assert conflict.json()["detail"]["product_id"] == my_id


def test_adopt_defaults_to_catalog_name(client, off):
    _mock_product(off)
    client.get(f"/api/v1/catalog/barcode/{LACIATE}")
    product = client.post(f"/api/v1/catalog/{LACIATE}/adopt", json={}).json()["product"]
    assert product["name"] == "UHT milk 3.2% fat content"


def test_adopt_unknown_code_is_404(client, off):
    assert client.post("/api/v1/catalog/0000000000000/adopt", json={}).status_code == 404


def test_adopt_again_after_deleting_my_product(client, off):
    _mock_product(off)
    client.get(f"/api/v1/catalog/barcode/{LACIATE}")
    first = client.post(f"/api/v1/catalog/{LACIATE}/adopt", json={}).json()["product"]
    client.delete(f"/api/v1/products/{first['id']}")
    assert client.post(f"/api/v1/catalog/{LACIATE}/adopt", json={}).status_code == 201
