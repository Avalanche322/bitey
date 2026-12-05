"""Open Food Facts mapping, rate limiting and HTTP client (no database needed)."""

import httpx
import pytest
import respx

from app.config import get_settings
from app.off.client import OffClient, OffUnavailable, to_search_words
from app.off.mapper import country_rank, to_catalog_row
from app.off.ratelimit import TokenBucket
from tests.conftest import load_fixture

SEARCH_URL = get_settings().off_search_url
PRODUCT_URL = get_settings().off_product_url


# ---------- mapper ----------


def test_maps_search_hit():
    hit = load_fixture("off_search_milk.json")["hits"][2]  # Łowicz milk, Poland
    row = to_catalog_row(hit)
    assert row is not None
    assert row["code"] == "5900120010727"
    assert row["brand"] == "Łowicz"  # "xx:" prefix stripped
    assert row["countries"] == ["en:poland"]
    assert row["country_rank"] == 0
    assert row["kcal_100g"] == 44.0
    assert row["nutrition_per"] == "100g"


def test_kcal_falls_back_to_kilojoules_and_keeps_100ml():
    hit = load_fixture("off_search_milk.json")["hits"][1]  # German, only energy-kj
    row = to_catalog_row(hit)
    assert row is not None
    assert row["kcal_100g"] == pytest.approx(197 / 4.184, abs=0.1)
    assert row["nutrition_per"] == "100ml"
    assert row["country_rank"] == 2


def test_product_without_energy_is_skipped():
    hit = load_fixture("off_search_milk.json")["hits"][3]
    assert to_catalog_row(hit) is None


def test_maps_product_api_shape():
    product = load_fixture("off_product_laciate.json")["product"]
    row = to_catalog_row(product)
    assert row is not None
    assert row["brand"] == product["brands"]  # plain string in the product API
    assert row["country_rank"] == 0  # Poland is among countries_tags


def test_negative_and_garbage_numbers_are_ignored():
    raw = {"code": "1", "product_name": "x", "nutriments": {"energy-kcal_100g": "12",
           "proteins_100g": -3, "fat_100g": "n/a"}}  # fmt: skip
    row = to_catalog_row(raw)
    assert row is not None
    assert (row["kcal_100g"], row["protein_100g"], row["fat_100g"]) == (12.0, 0.0, 0.0)


@pytest.mark.parametrize(
    ("countries", "rank"),
    [
        (["en:poland", "en:germany"], 0),
        (["en:ukraine"], 1),
        (["en:france", "en:united-states"], 2),
        (["en:united-states"], 3),
        ([], 3),
    ],
)
def test_country_rank(countries, rank):
    assert country_rank(countries) == rank


# ---------- rate limit ----------


def test_token_bucket_refills_over_time():
    now = [0.0]
    bucket = TokenBucket(per_minute=2, clock=lambda: now[0])
    assert bucket.try_acquire() and bucket.try_acquire()
    assert not bucket.try_acquire()
    now[0] += 30  # half a minute → one token back
    assert bucket.try_acquire()
    assert not bucket.try_acquire()


# ---------- client ----------


def test_search_words_strip_lucene_syntax():
    assert to_search_words('mleko* "2%" (łaciate) OR:x') == "mleko 2% łaciate OR x"


@respx.mock
def test_search_sends_country_filter_and_user_agent():
    route = respx.get(SEARCH_URL).mock(
        return_value=httpx.Response(200, json=load_fixture("off_search_milk.json"))
    )
    hits = OffClient(get_settings()).search("mleko")
    assert len(hits) == 5
    request = route.calls.last.request
    assert request.headers["user-agent"].startswith("TrakingCalories/")
    q = request.url.params["q"]
    assert q.startswith("mleko countries:(")
    assert '"en:poland"' in q and '"en:ukraine"' in q and '"en:germany"' in q


@respx.mock
def test_search_rate_limit_and_server_errors_raise_unavailable():
    respx.get(SEARCH_URL).mock(return_value=httpx.Response(503))
    client = OffClient(get_settings())
    with pytest.raises(OffUnavailable):
        client.search("mleko")

    client.search_bucket = TokenBucket(per_minute=1, clock=lambda: 0.0)
    client.search_bucket.try_acquire()
    with pytest.raises(OffUnavailable, match="rate limit"):
        client.search("mleko")


@respx.mock
def test_product_lookup():
    code = "5900820000011"
    respx.get(f"{PRODUCT_URL}/{code}").mock(
        return_value=httpx.Response(200, json=load_fixture("off_product_laciate.json"))
    )
    respx.get(f"{PRODUCT_URL}/123456789").mock(
        return_value=httpx.Response(404, json={"status": 0, "status_verbose": "product not found"})
    )
    client = OffClient(get_settings())
    assert client.product(code)["code"] == code
    assert client.product("123456789") is None
    assert client.product("not-a-barcode") is None  # no request made


# ---------- transliteration ----------


def test_transliterates_ukrainian_to_latin():
    from app.off.translit import latin_variants, to_latin

    assert to_latin("бульдак") == "buldak"
    assert to_latin("йогурт ябко") == "yohurt yabko"
    assert to_latin("м'ясо") == "miaso"
    assert latin_variants("гауда") == ["hauda", "gauda"]
    assert latin_variants("buldak") == []
