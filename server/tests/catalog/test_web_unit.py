"""Web search pieces without the database: page reading, value checks, address checks and
the SearXNG/page client (HTTP mocked by respx). Pages here are made up, not copied."""

import json

import httpx
import pytest
import respx

from app.core.config import get_settings
from app.modules.catalog.web.client import UnsafeAddress, WebClient, WebUnavailable, check_public
from app.modules.catalog.web.extract import from_markup, plausible
from app.modules.catalog.web.page import (
    kinds_with_numbers,
    nutrient_window,
    nutrition_from_ld,
    read_html,
)
from tests.conftest import fake_resolve

SEARX = f"{get_settings().searxng_url}/search"

LABEL_PAGE = """<html><head><title>Skyr waniliowy 150 g – Mleczarnia</title>
<script>var x = "kcal kcal kcal";</script><style>.kcal{}</style></head><body>
<nav>Produkty Jogurty Serki Kontakt</nav>
<ul class="others">
  <li>Jogurt brzoskwiniowy 150 g · 2,79 zł · 98 kcal</li>
  <li>Jogurt truskawkowy 100 g · 3,29 zł · 102 kcal</li>
  <li>Kefir 400 g · 4,19 zł · 55 kcal</li>
</ul>
<h2>Wartość odżywcza w 100 g</h2>
<table>
<tr><td>Wartość energetyczna</td><td>350 kJ / 82 kcal</td></tr>
<tr><td>Tłuszcz</td><td>0 g</td></tr>
<tr><td>Węglowodany</td><td>11 g</td></tr><tr><td>w tym cukry</td><td>11 g</td></tr>
<tr><td>Białko</td><td>9,6 g</td></tr><tr><td>Sól</td><td>0,06 g</td></tr>
</table><footer>ul. Mleczna 1</footer></body></html>"""


def _ld(data: object) -> str:
    return f'<html><script type="application/ld+json">{json.dumps(data)}</script></html>'


# ---------- page ----------


def test_read_html_keeps_visible_text_and_title_only():
    page = read_html(LABEL_PAGE)
    assert page.title == "Skyr waniliowy 150 g – Mleczarnia"
    assert "var x" not in page.text and ".kcal" not in page.text
    assert "350 kJ / 82 kcal" in page.text and "Mleczarnia" not in page.text


def test_window_is_the_label_table_not_the_list_of_other_products():
    window, kinds = nutrient_window(read_html(LABEL_PAGE).text, size=300)
    assert kinds == 4  # energy, fat, carbs, protein (no fiber on this label)
    assert "Białko" in window and "9,6 g" in window
    assert "Kefir" not in window


def test_window_of_a_page_without_values_names_few_kinds():
    _, kinds = nutrient_window(read_html("<p>Skyr to islandzki jogurt. Ma dużo białka.</p>").text)
    assert kinds == 1


def test_a_table_whose_numbers_scripts_fill_in_is_not_worth_reading():
    empty = "Wartość energetyczna\nkJ\nkcal\nTłuszcz\ng\ng\nWęglowodany\ng\ng\nBiałko\ng\ng"
    assert kinds_with_numbers(empty) == 0
    filled = "Wartość energetyczna 82 kcal\nTłuszcze\n0 g\nWęglowodany 11 g\nBiałko: 9,6 g"
    assert kinds_with_numbers(filled) == 4


def test_ld_values_for_100_g():
    html = _ld(
        {
            "@context": "https://schema.org",
            "@type": "Product",
            "name": "Skyr waniliowy",
            "brand": {"@type": "Brand", "name": "Mleczarnia"},
            "nutrition": {
                "@type": "NutritionInformation",
                "servingSize": "100 g",
                "calories": "350 kJ / 82 kcal",
                "proteinContent": "9,6 g",
                "fatContent": "0 g",
                "carbohydrateContent": "11 g",
            },
        }
    )
    found = nutrition_from_ld(read_html(html).ld_json)
    assert found == {
        "name": "Skyr waniliowy",
        "brand": "Mleczarnia",
        "per": "100g",
        "kcal_100g": 82.0,
        "protein_100g": 9.6,
        "fat_100g": 0.0,
        "carbs_100g": 11.0,
        "fiber_100g": None,
    }


def test_ld_values_per_piece_are_scaled_to_100_g():
    html = _ld(
        {
            "@graph": [
                {
                    "@type": "Recipe",
                    "name": "Bułka",
                    "nutrition": {
                        "@type": "NutritionInformation",
                        "servingSize": "Sztuka (60 g)",
                        "calories": "178 kcal",
                        "proteinContent": "5,5 g",
                        "fatContent": "2,2 g",
                        "carbohydrateContent": "34,0 g",
                        "fiberContent": "1,1 g",
                    },
                }
            ]
        }
    )
    found = nutrition_from_ld(read_html(html).ld_json)
    assert found is not None
    assert found["kcal_100g"] == pytest.approx(296.7, abs=0.1)
    assert found["carbs_100g"] == pytest.approx(56.67, abs=0.01)
    assert found["fiber_100g"] == pytest.approx(1.83, abs=0.01)


def test_ld_without_serving_size_is_not_trusted():
    html = _ld({"@type": "NutritionInformation", "calories": "178 kcal"})
    assert nutrition_from_ld(read_html(html).ld_json) is None
    assert nutrition_from_ld(["{not json"]) is None


def test_markup_whose_kcal_do_not_add_up_is_dropped():
    html = _ld(
        {
            "@type": "Product",
            "name": "X",
            "nutrition": {
                "@type": "NutritionInformation",
                "servingSize": "100 g",
                "calories": "820 kcal",  # kcal of a different product, or a typo
                "proteinContent": "9 g",
                "fatContent": "0 g",
                "carbohydrateContent": "11 g",
            },
        }
    )
    assert from_markup(read_html(html)) is None


@pytest.mark.parametrize(
    ("kcal", "protein", "fat", "carbs", "fiber", "ok"),
    [
        (82, 9.6, 0, 11, None, True),
        (305, 14, 27, 1.6, None, True),
        (17, 0.9, 0.2, 2.9, 1.2, True),  # a vegetable: within 20 kcal
        (350, 9.6, 0, 11, None, False),  # kJ copied as kcal
        (82, 96, 0, 11, None, False),  # more than 100 g in 100 g
        (950, 0, 100, 0, None, False),
        (-1, 0, 0, 0, None, False),
    ],
)
def test_plausible(kcal, protein, fat, carbs, fiber, ok):
    values = {"kcal_100g": kcal, "protein_100g": protein, "fat_100g": fat, "carbs_100g": carbs}
    assert plausible({**values, "fiber_100g": fiber}) is ok


# ---------- addresses ----------


@pytest.mark.parametrize(
    "url",
    ["https://shop.example/product", "http://shop.example:80/p", "https://shop.example:443/p"],
)
def test_public_addresses_pass(url):
    check_public(url, fake_resolve)


@pytest.mark.parametrize(
    "url",
    [
        "http://intranet.test/admin",  # LAN
        "http://tailnet.test/",  # Tailscale (100.64.0.0/10)
        "http://localhost:80/",
        "https://shop.example:8000/",  # other ports
        "ftp://shop.example/file",
        "file:///etc/passwd",
        "http:///go/v1/abc",  # no host
    ],
)
def test_unsafe_addresses_are_refused(url):
    with pytest.raises(UnsafeAddress):
        check_public(url, fake_resolve)


def test_ip_literals_are_checked_too():
    def as_is(host, port):
        return [(2, 1, 6, "", (host, port))]

    with pytest.raises(UnsafeAddress):
        check_public("http://169.254.169.254/latest/meta-data", as_is)
    with pytest.raises(UnsafeAddress):
        check_public("http://192.168.1.1/", as_is)
    check_public("http://8.8.8.8/", as_is)


# ---------- client ----------


@pytest.fixture
def client() -> WebClient:
    return WebClient(get_settings(), resolve=fake_resolve)


@respx.mock
def test_search_drops_broken_links_useless_sites_and_repeats(client):
    respx.get(SEARX).mock(
        return_value=httpx.Response(
            200,
            json={
                "results": [
                    {"url": "https://maker.example/skyr", "title": "Skyr"},
                    {"url": "http:///go/v1/AQpEgP", "title": "broken"},
                    {"url": "https://www.youtube.com/watch?v=1", "title": "video"},
                    {"url": "https://pl.wikipedia.org/wiki/Skyr", "title": "wiki"},
                    {"url": "https://maker.example/skyr", "title": "again"},
                    {"url": "https://kalorie.example/skyr", "title": "Tabela"},
                ]
            },
        )
    )
    hits = client.search("skyr kcal")
    assert [h.url for h in hits] == ["https://maker.example/skyr", "https://kalorie.example/skyr"]
    assert respx.calls.last.request.url.params["format"] == "json"


@respx.mock
@pytest.mark.parametrize(
    "response",
    [httpx.Response(500), httpx.Response(200, text="<html>"), httpx.Response(200, json={})],
)
def test_search_failures_become_web_unavailable(client, response):
    respx.get(SEARX).mock(return_value=response)
    with pytest.raises(WebUnavailable):
        client.search("skyr")


def test_search_has_its_own_rate_limit(client):
    for _ in range(get_settings().web_search_per_minute):
        assert client.bucket.try_acquire()
    with pytest.raises(WebUnavailable, match="rate limit"):
        client.search("skyr")


@respx.mock
def test_fetch_follows_a_redirect_but_never_into_a_private_network(client):
    respx.get("https://shop.example/a").mock(
        return_value=httpx.Response(302, headers={"location": "/b"})
    )
    respx.get("https://shop.example/b").mock(
        return_value=httpx.Response(200, html="<p>ok</p>", headers={"content-type": "text/html"})
    )
    respx.get("https://shop.example/evil").mock(
        return_value=httpx.Response(302, headers={"location": "http://intranet.test/admin"})
    )
    admin = respx.get("http://intranet.test/admin").mock(return_value=httpx.Response(200))

    page = client.fetch("https://shop.example/a")
    assert page is not None and page.url == "https://shop.example/b" and "ok" in page.html
    assert client.fetch("https://shop.example/evil") is None
    assert not admin.called


@respx.mock
def test_fetch_skips_what_is_not_a_readable_page(client):
    respx.get("https://shop.example/pdf").mock(
        return_value=httpx.Response(
            200, content=b"%PDF", headers={"content-type": "application/pdf"}
        )
    )
    respx.get("https://shop.example/huge").mock(
        return_value=httpx.Response(
            200,
            content=b"x" * (get_settings().web_page_max_bytes + 1),
            headers={"content-type": "text/html"},
        )
    )
    respx.get("https://shop.example/gone").mock(return_value=httpx.Response(404))
    respx.get("https://shop.example/down").mock(side_effect=httpx.ConnectError("down"))
    for path in ("pdf", "huge", "gone", "down"):
        assert client.fetch(f"https://shop.example/{path}") is None


@respx.mock
def test_fetch_decodes_the_page_charset(client):
    body = "<p>Wartość energetyczna</p>".encode("iso-8859-2")
    respx.get("https://shop.example/old").mock(
        return_value=httpx.Response(
            200, content=body, headers={"content-type": "text/html; charset=iso-8859-2"}
        )
    )
    page = client.fetch("https://shop.example/old")
    assert page is not None and "Wartość" in page.html
