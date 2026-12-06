"""POST /api/v1/catalog/web with SearXNG, the pages and Ollama mocked (respx), and products
whose values came from the web. Pages here are made up, not copied."""

import json

import httpx
import pytest
from sqlalchemy import select

from app.core.config import get_settings
from app.core.session import get_engine
from app.modules.ai.models import AiRequest
from app.modules.catalog.models import WebLookup

SEARX = f"{get_settings().searxng_url}/search"
CHAT = f"{get_settings().ollama_url}/api/chat"
HTML = {"content-type": "text/html; charset=utf-8"}

TABLE = """<html><head><title>{title}</title></head><body>
<h1>{title}</h1><p>Wartość odżywcza w 100 g</p><table>
<tr><td>Wartość energetyczna</td><td>350 kJ / 82 kcal</td></tr>
<tr><td>Tłuszcz</td><td>0 g</td></tr><tr><td>Węglowodany</td><td>11 g</td></tr>
<tr><td>Białko</td><td>9,6 g</td></tr><tr><td>Błonnik</td><td>0 g</td></tr></table>{extra}
</body></html>"""

MARKUP = """<html><head><title>Skyr waniliowy – tabela kalorii</title>
<script type="application/ld+json">{"@type": "Product", "name": "Skyr waniliowy",
"nutrition": {"@type": "NutritionInformation", "servingSize": "100 g", "calories": "82 kcal",
"proteinContent": "9,6 g", "fatContent": "0 g", "carbohydrateContent": "11 g"}}</script>
</head><body>Skyr</body></html>"""


def _results(*urls: str) -> httpx.Response:
    return httpx.Response(200, json={"results": [{"url": u, "title": u} for u in urls]})


def _page(title: str = "Skyr waniliowy 150 g", extra: str = "") -> httpx.Response:
    return httpx.Response(200, text=TABLE.format(title=title, extra=extra), headers=HTML)


def _model(**answer) -> httpx.Response:
    values = {"same_food": True, "per": "100g", "name": "Skyr waniliowy", "brand": "Mleczarnia",
              "kcal": 82, "protein": 9.6, "fat": 0, "carbs": 11, "fiber": 0}  # fmt: skip
    return httpx.Response(200, json={"message": {"content": json.dumps({**values, **answer})}})


def _log_rows() -> list[AiRequest]:
    with get_engine().connect() as conn:
        return list(conn.execute(select(AiRequest).where(AiRequest.kind == "web")).all())


def test_finds_values_on_pages_with_their_addresses_and_caches_them(client, web):
    search = web.get(SEARX).mock(
        return_value=_results(
            "https://calories.example/skyr",
            "https://maker.example/skyr",
            "https://maker.example/skyr-450",  # same site: one find is enough
            "https://blog.example/what-is-skyr",
        )
    )
    web.get("https://calories.example/skyr").mock(
        return_value=httpx.Response(200, text=MARKUP, headers=HTML)
    )
    web.get("https://maker.example/skyr").mock(return_value=_page())
    web.get("https://maker.example/skyr-450").mock(return_value=_page("Skyr waniliowy 450 g"))
    web.get("https://blog.example/what-is-skyr").mock(
        return_value=httpx.Response(200, text="<p>Skyr: dużo białka.</p>", headers=HTML)
    )
    model = web.post(CHAT).mock(return_value=_model(name="Skyr waniliowy 150 g"))

    resp = client.post("/api/v1/catalog/web", json={"q": "skyr waniliowy"})

    assert resp.status_code == 200, resp.text
    body = resp.json()
    assert body["source"] == "web" and body["error"] is None
    assert [(i["site"], i["method"]) for i in body["items"]] == [
        ("calories.example", "jsonld"),
        ("maker.example", "llm"),
    ]
    first, second = body["items"]
    assert first["url"] == "https://calories.example/skyr" and first["kcal_100g"] == 82
    assert second == {
        "url": "https://maker.example/skyr",
        "site": "maker.example",
        "title": "https://maker.example/skyr",
        "name": "Skyr waniliowy 150 g",
        "brand": "Mleczarnia",
        "per": "100g",
        "kcal_100g": 82,
        "protein_100g": 9.6,
        "fat_100g": 0,
        "carbs_100g": 11,
        "fiber_100g": 0,
        "method": "llm",
    }
    # Only the page with a label table went to the model; the blog post has no values.
    assert model.call_count == 1
    sent = json.loads(model.calls.last.request.content)
    assert sent["messages"][1]["content"].startswith("Шукали: skyr waniliowy\nСторінка: ")
    assert "350 kJ / 82 kcal" in sent["messages"][1]["content"]
    assert search.calls.last.request.url.params["q"] == "skyr waniliowy kcal"

    again = client.post("/api/v1/catalog/web", json={"q": "  Skyr   waniliowy "})
    assert again.json()["source"] == "cache" and again.json()["items"] == body["items"]
    assert search.call_count == 1
    assert len(_log_rows()) == 1


def test_model_answers_that_do_not_fit_are_dropped(client, web):
    web.get(SEARX).mock(
        return_value=_results(
            "https://a.example/list", "https://b.example/kj", "https://c.example/portion"
        )
    )
    for site in ("a", "b", "c"):
        web.get(url__startswith=f"https://{site}.example/").mock(return_value=_page())
    web.post(CHAT).mock(
        side_effect=[
            _model(same_food=False),  # a list of many products
            _model(kcal=350),  # kJ copied as kcal: macros say ~82
            _model(per=None),  # values only per portion
        ]
    )

    resp = client.post("/api/v1/catalog/web", json={"q": "skyr"})

    assert resp.status_code == 200
    assert resp.json() == {"items": [], "source": "web", "error": None}


def test_the_same_values_from_a_mirror_site_are_shown_once(client, web):
    web.get(SEARX).mock(
        return_value=_results("https://tables.example.cz/skyr", "https://tables.example.sk/skyr")
    )
    web.get(url__startswith="https://tables.example.").mock(return_value=_page())
    web.post(CHAT).mock(return_value=_model())

    items = client.post("/api/v1/catalog/web", json={"q": "skyr"}).json()["items"]

    assert [i["site"] for i in items] == ["tables.example.cz"]


def test_barcode_pages_that_show_the_code_come_first(client, web):
    web.get(SEARX).mock(
        return_value=_results("https://shop.example/other", "https://shop2.example/skyr")
    )
    web.get("https://shop.example/other").mock(return_value=_page("Jogurt"))
    web.get("https://shop2.example/skyr").mock(return_value=_page(extra="<p>EAN 5901234123457</p>"))
    model = web.post(CHAT).mock(return_value=_model())

    resp = client.post("/api/v1/catalog/web", json={"barcode": "5901234123457"})

    assert resp.status_code == 200, resp.text
    assert resp.json()["items"][0]["url"] == "https://shop2.example/skyr"
    first_prompt = json.loads(model.calls[0].request.content)["messages"][1]["content"]
    assert first_prompt.startswith("Шукали: штрихкод 5901234123457\n")


def test_pages_in_private_networks_are_never_opened(client, web):
    web.get(SEARX).mock(return_value=_results("http://intranet.test/skyr"))
    private = web.get("http://intranet.test/skyr").mock(return_value=_page())

    resp = client.post("/api/v1/catalog/web", json={"q": "skyr"})

    assert resp.json()["items"] == [] and not private.called


def test_model_down_is_said_and_not_remembered_as_nothing_found(client, web):
    search = web.get(SEARX).mock(return_value=_results("https://maker.example/skyr"))
    web.get("https://maker.example/skyr").mock(return_value=_page())
    web.post(CHAT).mock(return_value=httpx.Response(500))

    resp = client.post("/api/v1/catalog/web", json={"q": "skyr"})
    assert resp.json() == {"items": [], "source": "web", "error": "model_unavailable"}

    client.post("/api/v1/catalog/web", json={"q": "skyr"})
    assert search.call_count == 2  # not answered from cache
    rows = _log_rows()
    assert len(rows) == 2 and rows[0].error.startswith("model:")


def test_search_down(client, web):
    web.get(SEARX).mock(return_value=httpx.Response(502))
    resp = client.post("/api/v1/catalog/web", json={"q": "skyr"})
    assert resp.status_code == 200
    assert resp.json() == {"items": [], "source": "web", "error": "search_unavailable"}


def test_nothing_found_is_cached_for_a_short_while(client, web):
    search = web.get(SEARX).mock(return_value=_results())
    client.post("/api/v1/catalog/web", json={"q": "skyr"})
    assert client.post("/api/v1/catalog/web", json={"q": "skyr"}).json()["source"] == "cache"
    assert search.call_count == 1
    with get_engine().connect() as conn:
        assert conn.execute(select(WebLookup.items)).scalar_one() == []


@pytest.mark.parametrize(
    "body",
    [{}, {"q": "skyr", "barcode": "5901234123457"}, {"q": "s"}, {"barcode": "12ab"}],
)
def test_request_needs_a_name_or_a_barcode(client, web, body):
    assert client.post("/api/v1/catalog/web", json=body).status_code == 422


def test_needs_sign_in(anon_client):
    assert anon_client.post("/api/v1/catalog/web", json={"q": "skyr"}).status_code == 401


# ---------- products from the web ----------


def test_product_keeps_where_its_values_were_read(client):
    resp = client.post(
        "/api/v1/products",
        json={
            "name": "Скір ванільний",
            "kcal_100g": 82,
            "protein_100g": 9.6,
            "source": "web",
            "source_url": "https://maker.example/skyr",
        },
    )
    assert resp.status_code == 201, resp.text
    assert resp.json()["source"] == "web"
    assert resp.json()["source_url"] == "https://maker.example/skyr"


def test_source_url_must_be_a_web_address(client):
    resp = client.post(
        "/api/v1/products",
        json={"name": "X", "kcal_100g": 1, "source": "web", "source_url": "javascript:alert(1)"},
    )
    assert resp.status_code == 422
