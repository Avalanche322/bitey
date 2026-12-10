"""/parse and /transcribe, with Ollama and Whisper mocked by respx."""

import json
from collections.abc import Iterator

import httpx
import pytest
import respx
from fastapi import FastAPI

from app.core.config import get_settings
from app.modules.ai.llm import LlmClient, get_llm_client
from app.modules.ai.stt import SttClient, get_stt_client

CHAT_URL = f"{get_settings().ollama_url}/api/chat"
STT_URL = f"{get_settings().whisper_url}/v1/audio/transcriptions"


@pytest.fixture
def models(app: FastAPI) -> Iterator[respx.MockRouter]:
    with respx.mock(assert_all_called=False) as mock:
        settings = get_settings()
        llm, stt = LlmClient(settings), SttClient(settings)
        app.dependency_overrides[get_llm_client] = lambda: llm
        app.dependency_overrides[get_stt_client] = lambda: stt
        yield mock


def _llm_answers(models, content: str | dict, status: int = 200):
    body = {"message": {"content": content if isinstance(content, str) else json.dumps(content)}}
    return models.post(CHAT_URL).mock(return_value=httpx.Response(status, json=body))


def test_parse_returns_items_without_showing_my_foods_to_the_model(client, models):
    client.post("/api/v1/products", json={"name": "Вівсянка", "kcal_100g": 370})
    route = _llm_answers(
        models,
        {
            "items": [
                {"food": "яйце", "qty": 2, "unit": "pcs", "portion": None, "grams_each": 55},
                {"food": "вівсянка", "qty": 60, "unit": "g", "portion": None, "grams_each": None},
            ]
        },
    )

    resp = client.post("/api/v1/parse", json={"text": "на обід 2 яйця і вівсянка 60 г"})

    assert resp.status_code == 200, resp.text
    assert resp.json()["items"] == [
        {"food": "яйце", "qty": 2, "unit": "pcs", "portion": None, "grams_each": 55},
        {"food": "вівсянка", "qty": 60, "unit": "g", "portion": None, "grams_each": None},
    ]
    sent = json.loads(route.calls.last.request.content)
    assert sent["format"]["required"] == ["items"] and sent["options"]["temperature"] == 0
    # With my names in the prompt the model added foods that were never said.
    assert sent["messages"][-1]["content"] == "Фраза: на обід 2 яйця і вівсянка 60 г"


@pytest.mark.parametrize(
    ("content", "status"),
    [
        ("not json", 200),  # broken JSON
        ({"items": [{"food": "", "qty": 1, "unit": "g", "portion": None}]}, 200),  # empty food
        ({"items": [{"food": "яйце", "qty": -2, "unit": "pcs", "portion": None}]}, 200),
        ({"items": [{"food": "яйце", "qty": 2, "unit": "dozen", "portion": None}]}, 200),
        ({"error": "model not found"}, 404),
    ],
)
def test_parse_answers_503_when_the_model_fails(client, models, content, status):
    _llm_answers(models, content, status)
    resp = client.post("/api/v1/parse", json={"text": "два яйця"})
    assert resp.status_code == 503


@pytest.mark.parametrize("guess", [0, -5, 99_999, "багато", None])
def test_parse_drops_an_implausible_weight_guess(client, models, guess):
    item = {"food": "тост", "qty": 3, "unit": "pcs", "portion": None, "grams_each": guess}
    _llm_answers(models, {"items": [item]})
    resp = client.post("/api/v1/parse", json={"text": "три тости"})
    assert resp.status_code == 200
    assert resp.json()["items"][0] == {**item, "grams_each": None}


def test_parse_gives_a_stray_unit_to_the_food_before_it(client, models):
    yogurt = {"food": "йогурт", "qty": None, "unit": None, "portion": None, "grams_each": 100}
    gram = {"food": "грам", "qty": 150, "unit": "g", "portion": None, "grams_each": None}
    _llm_answers(models, {"items": [yogurt, gram]})
    resp = client.post("/api/v1/parse", json={"text": "йогурт, грам сто п'ятдесят"})
    assert resp.json()["items"] == [{**yogurt, "qty": 150, "unit": "g", "grams_each": None}]


def test_parse_gives_a_stray_portion_to_the_food_before_it(client, models):
    def item(food, qty=None, each=100):
        return {"food": food, "qty": qty, "unit": None, "portion": None, "grams_each": each}

    said = [
        item("хліб"),
        item("скипка", 1, 30),
        item("шинка"),
        item("скипка", 1, 30),
        item("скипка", 1),
    ]
    _llm_answers(models, {"items": said})
    got = client.post(
        "/api/v1/parse", json={"text": "хліб, одна скипка, шинка, одна скипка"}
    ).json()
    portion = {"qty": 1, "unit": "portion", "portion": "скибка"}
    assert got["items"] == [
        {**item("хліб"), **portion, "grams_each": 30},
        {**item("шинка"), **portion, "grams_each": 30},
    ]


def test_parse_asks_again_for_at_least_one_food_only_when_none_came_back(client, models):
    shawarma = {"food": "шаурма", "qty": None, "unit": None, "portion": None, "grams_each": 300}
    route = models.post(CHAT_URL).mock(
        side_effect=[
            httpx.Response(200, json={"message": {"content": json.dumps({"items": []})}}),
            httpx.Response(
                200,
                json={
                    "message": {"content": json.dumps({"items": [shawarma]}, ensure_ascii=False)}
                },
            ),
        ]
    )
    assert client.post("/api/v1/parse", json={"text": "шаурма"}).json()["items"] == [shawarma]
    sent = [json.loads(c.request.content)["format"]["properties"]["items"] for c in route.calls]
    assert ["minItems" in s for s in sent] == [False, True]


def test_parse_asks_once_when_foods_came_back(client, models):
    egg = {"food": "яйце", "qty": 2, "unit": "pcs", "portion": None, "grams_each": 55}
    route = _llm_answers(models, {"items": [egg]})
    assert client.post("/api/v1/parse", json={"text": "два яйця"}).json()["items"] == [egg]
    assert route.call_count == 1


def test_parse_answers_503_when_ollama_is_down(client, models):
    models.post(CHAT_URL).mock(side_effect=httpx.ConnectError("refused"))
    assert client.post("/api/v1/parse", json={"text": "два яйця"}).status_code == 503


def test_parse_validates_text_and_needs_sign_in(client, anon_client, models):
    assert client.post("/api/v1/parse", json={"text": "   "}).status_code == 422
    assert client.post("/api/v1/parse", json={"text": "x" * 301}).status_code == 422
    assert anon_client.post("/api/v1/parse", json={"text": "яйце"}).status_code == 401


def test_transcribe_returns_text_and_prompts_with_my_foods(client, models):
    client.post("/api/v1/products", json={"name": "Вівсянка", "kcal_100g": 370})
    route = models.post(STT_URL).mock(
        return_value=httpx.Response(200, json={"text": "  На обід вівсянка\n60 грам. "})
    )

    resp = client.post(
        "/api/v1/transcribe", files={"audio": ("rec.m4a", b"fake-audio", "audio/m4a")}
    )

    assert resp.status_code == 200, resp.text
    assert resp.json() == {"text": "На обід вівсянка 60 грам."}
    sent = route.calls.last.request.content
    assert b"fake-audio" in sent and "Вівсянка".encode() in sent
    assert b'name="language"\r\n\r\nuk\r\n' in sent  # Ukrainian unless the app says otherwise


def test_transcribe_listens_in_the_apps_language(client, models):
    route = models.post(STT_URL).mock(return_value=httpx.Response(200, json={"text": "Two eggs"}))

    resp = client.post(
        "/api/v1/transcribe",
        files={"audio": ("rec.m4a", b"fake-audio", "audio/m4a")},
        data={"language": "en"},
    )

    assert resp.status_code == 200, resp.text
    sent = route.calls.last.request.content
    assert b'name="language"\r\n\r\nen\r\n' in sent and b"Breakfast, lunch" in sent
    bad = client.post(
        "/api/v1/transcribe",
        files={"audio": ("rec.m4a", b"fake-audio", "audio/m4a")},
        data={"language": "de"},
    )
    assert bad.status_code == 422


def test_transcribe_rejects_empty_and_huge_recordings(client, models):
    empty = client.post("/api/v1/transcribe", files={"audio": ("a.m4a", b"", "audio/m4a")})
    assert empty.status_code == 422
    huge = client.post(
        "/api/v1/transcribe", files={"audio": ("a.m4a", b"0" * (5 * 1024 * 1024 + 1), "audio/m4a")}
    )
    assert huge.status_code == 413


def test_transcribe_answers_503_when_whisper_fails(client, models):
    models.post(STT_URL).mock(return_value=httpx.Response(500, text="boom"))
    resp = client.post("/api/v1/transcribe", files={"audio": ("a.m4a", b"x", "audio/m4a")})
    assert resp.status_code == 503


@pytest.mark.parametrize(
    ("said", "sent"),
    [
        ("На перекус Йогурт, Грам 150.", "на перекус йогурт, 150 грам."),
        ("мл 200 молока", "200 мл молока"),
        ("рис 150 г", "рис 150 г"),
        ("50 грам вівсянки", "50 грам вівсянки"),
    ],
)
def test_parse_puts_the_number_before_the_unit(client, models, said, sent):
    route = _llm_answers(models, {"items": []})
    client.post("/api/v1/parse", json={"text": said})
    user_message = json.loads(route.calls.last.request.content)["messages"][-1]["content"]
    assert user_message == f"Фраза: {sent}"


def test_transcribe_prompts_with_the_shared_foods(client, other_client, models):
    # Foods are one base for everyone (docs/adr/0011), so another user's product is a hint too.
    other_client.post("/api/v1/products", json={"name": "Сир Кремез", "kcal_100g": 100})
    route = models.post(STT_URL).mock(return_value=httpx.Response(200, json={"text": "сир"}))
    client.post("/api/v1/transcribe", files={"audio": ("a.m4a", b"x", "audio/m4a")})
    assert "Кремез".encode() in route.calls.last.request.content


def test_parse_and_transcribe_are_remembered_for_their_user(client, models):
    from sqlalchemy import select
    from sqlalchemy.orm import Session

    from app.core.session import get_engine
    from app.modules.ai.models import AiRequest

    item = {"food": "тост", "qty": 3, "unit": "pcs", "portion": None, "grams_each": 30}
    _llm_answers(models, {"items": [item]})
    client.post("/api/v1/parse", json={"text": "три тости"})
    models.post(CHAT_URL).mock(side_effect=httpx.ConnectError("refused"))
    client.post("/api/v1/parse", json={"text": "два яйця"})
    models.post(STT_URL).mock(return_value=httpx.Response(200, json={"text": "три тости"}))
    client.post("/api/v1/transcribe", files={"audio": ("a.m4a", b"x" * 2048, "audio/m4a")})

    with Session(get_engine()) as session:
        rows = session.scalars(select(AiRequest).order_by(AiRequest.created_at)).all()
    assert [(r.kind, r.input, r.error is None) for r in rows] == [
        ("parse", "три тости", True),
        ("parse", "два яйця", False),
        ("transcribe", "2 KB audio/m4a", True),
    ]
    assert '"food": "тост"' in rows[0].output and rows[2].output == "три тости"
    # Which prompt answered: the model and a hash of what it was told.
    assert rows[0].prompt == rows[1].prompt and rows[0].prompt.startswith("qwen3:4b@")
    assert rows[2].prompt.startswith("Systran/faster-whisper-small@")
