"""/act: the chat's model decides what a message asks for. Ollama is mocked by respx."""

import json
from collections.abc import Iterator

import httpx
import pytest
import respx
from fastapi import FastAPI

from app.core.config import get_settings
from app.modules.ai.act import FIRST_SYSTEM, ingredients_said
from app.modules.ai.llm import SCHEMA, SYSTEM, LlmClient, get_llm_client

CHAT_URL = f"{get_settings().ollama_url}/api/chat"


@pytest.fixture
def models(app: FastAPI) -> Iterator[respx.MockRouter]:
    with respx.mock(assert_all_called=False) as mock:
        llm = LlmClient(get_settings())
        app.dependency_overrides[get_llm_client] = lambda: llm
        yield mock


def _answers(models, *contents: dict, status: int = 200):
    """One answer per step, in order: the action first, then what it needs."""

    def reply(content: dict) -> httpx.Response:
        body = {"message": {"content": json.dumps(content, ensure_ascii=False)}}
        return httpx.Response(status, json=body)

    return models.post(CHAT_URL).mock(side_effect=[reply(c) for c in contents])


def _sent(route) -> list[tuple[str, list[str]]]:
    """What each step asked: the user's message and the answer's fields."""
    out = []
    for call in route.calls:
        body = json.loads(call.request.content)
        out.append((body["messages"][-1]["content"], list(body["format"]["properties"])))
    return out


def _bodies(route) -> list[dict]:
    return [json.loads(call.request.content) for call in route.calls]


def test_act_logs_food_with_the_meal_the_model_heard(client, models):
    egg = {"food": "яйце", "qty": 2, "unit": "pcs", "portion": None, "grams_each": 55}
    route = _answers(models, {"action": "add_food", "meal": "сніданок"}, {"items": [egg]})

    resp = client.post("/api/v1/act", json={"text": "Насніданок  два яйця"})

    assert resp.status_code == 200, resp.text
    got = resp.json()
    assert got["action"] == "add_food" and got["meal"] == "breakfast"
    assert got["items"] == [egg] and got["target"] is None and got["product"] is None
    first, foods = _bodies(route)
    # The action is decided with every task in view; logging food is asked exactly as /parse.
    assert first["messages"][0]["content"] == FIRST_SYSTEM
    assert first["messages"][1]["content"] == "Завдання: дія\nПовідомлення: Насніданок два яйця"
    assert foods["messages"][0]["content"] == SYSTEM
    assert foods["messages"][1]["content"] == "Фраза: насніданок два яйця"
    assert foods["format"] == SCHEMA
    assert first["format"]["required"] == ["action", "meal"]
    assert first["options"]["num_predict"] < 800  # the first answer is short


def test_act_asks_again_for_at_least_one_food_when_none_came_back(client, models):
    burrito = {"food": "буріто", "qty": None, "unit": None, "portion": None, "grams_each": 250}
    route = _answers(
        models,
        {"action": "add_food", "meal": "вечеря"},
        {"items": []},
        {"items": [burrito]},
    )
    got = client.post("/api/v1/act", json={"text": "На вечерю буріто"}).json()
    assert (got["meal"], got["items"]) == ("dinner", [burrito])
    first, again = _bodies(route)[1:]
    assert again["messages"] == first["messages"]
    assert "minItems" not in first["format"]["properties"]["items"]
    assert again["format"]["properties"]["items"]["minItems"] == 1


def test_act_merges_a_stray_unit_into_the_food_before_it(client, models):
    yogurt = {"food": "йогурт", "qty": None, "unit": None, "portion": None, "grams_each": None}
    gram = {"food": "грам", "qty": 150, "unit": "g", "portion": None, "grams_each": None}
    _answers(models, {"action": "add_food", "meal": None}, {"items": [yogurt, gram]})
    got = client.post("/api/v1/act", json={"text": "йогурт, грам сто п'ятдесят"}).json()
    assert [(i["food"], i["qty"], i["unit"]) for i in got["items"]] == [("йогурт", 150, "g")]


def test_act_changes_an_entry_of_the_day(client, models):
    change = {"new_number": True, "target": "канапка", "qty": 2, "unit": "pcs"}
    route = _answers(
        models, {"action": "edit_entry", "meal": None}, {**change, "grams_each": 60, "meal": None}
    )
    day = ["Канапка", "Кава  з молоком", "канапка", ""]
    got = client.post("/api/v1/act", json={"text": "канапок було дві", "entries": day}).json()
    first, second = _bodies(route)
    # The day goes to the change only, as the names it may answer with.
    assert "канапка" not in first["messages"][1]["content"]
    assert "Today's diary: канапка, кава з молоком." in second["messages"][1]["content"]
    assert second["format"]["properties"]["target"]["enum"] == ["канапка", "кава з молоком", None]
    assert list(second["format"]["properties"])[:2] == ["new_number", "target"]
    assert (got["action"], got["target"], got["qty"], got["unit"], got["grams_each"]) == (
        "edit_entry",
        "канапка",
        2,
        "pcs",
        60,
    )


def test_act_moves_an_entry_with_the_meal_of_the_change(client, models):
    move = {"new_number": False, "target": "кава", "qty": None, "unit": None}
    move |= {"grams_each": None, "meal": "сніданок"}
    _answers(models, {"action": "edit_entry", "meal": None}, move)
    got = client.post("/api/v1/act", json={"text": "перенеси каву на сніданок"}).json()
    assert (got["target"], got["qty"], got["meal"]) == ("кава", None, "breakfast")


def test_act_keeps_an_amount_only_with_a_number(client, models):
    """An amount the model filled in though it heard no new number is no change of it."""
    move = {"new_number": False, "target": "кава", "qty": 1, "unit": "pcs"}
    move |= {"grams_each": 200, "meal": "обід"}
    _answers(models, {"action": "edit_entry", "meal": None}, move)
    got = client.post("/api/v1/act", json={"text": "перенеси каву на обід"}).json()
    assert (got["qty"], got["unit"], got["grams_each"], got["meal"]) == (None, None, None, "lunch")


def test_act_takes_any_name_when_the_day_is_not_sent(client, models):
    route = _answers(
        models, {"action": "remove_entry", "meal": None}, {"target": "кава", "meal": None}
    )
    assert client.post("/api/v1/act", json={"text": "видали каву"}).json()["target"] == "кава"
    second = _bodies(route)[1]
    assert "enum" not in second["format"]["properties"]["target"]
    assert "diary:" not in second["messages"][1]["content"]


def test_act_removes_a_whole_meal_whatever_food_the_model_named(client, models):
    route = _answers(
        models,
        {"action": "remove_entry", "meal": None},
        {"whole_meal": True, "target": "борщ", "meal": "обід"},
    )
    got = client.post("/api/v1/act", json={"text": "видали обід", "entries": ["Борщ"]}).json()
    assert (got["action"], got["target"], got["meal"]) == ("remove_entry", None, "lunch")
    # Whether all of it goes is settled before a food is named.
    assert _sent(route)[1][1] == ["whole_meal", "target", "meal"]


def test_act_removes_the_food_named(client, models):
    _answers(
        models,
        {"action": "remove_entry", "meal": None},
        {"whole_meal": False, "target": "банан", "meal": "перекус"},
    )
    got = client.post("/api/v1/act", json={"text": "прибери банан з перекусу"}).json()
    assert (got["target"], got["meal"]) == ("банан", "snack")


def test_act_repeats_a_meal_with_other_amounts(client, models):
    oats = {"target": "Вівсянка", "old_qty": None, "qty": 80, "unit": "g", "grams_each": None}
    by_amount = {"target": None, "old_qty": 200, "qty": 150, "unit": "g", "grams_each": None}
    route = _answers(
        models,
        {"action": "repeat_meal", "meal": "сніданок"},
        {
            "days_ago": 1,
            "from_meal": "сніданок",
            "meal": "обід",
            "changes": [
                oats,
                by_amount,
                # Nothing to change: no new number, or nothing to find the food by.
                {**oats, "qty": None},
                {**by_amount, "old_qty": None},
            ],
        },
    )
    text = "повтори вчорашній сніданок на обід, але вівсянки 80 грам і заміни 200 грам на 150"
    got = client.post("/api/v1/act", json={"text": text}).json()
    assert _sent(route)[1][1] == ["days_ago", "from_meal", "meal", "changes"]
    assert (got["action"], got["days_ago"], got["from_meal"], got["meal"]) == (
        "repeat_meal",
        1,
        "breakfast",
        "lunch",
    )
    assert got["changes"] == [{**oats, "target": "вівсянка"}, by_amount]
    assert got["target"] is None and got["items"] == []


def test_act_repeats_into_the_same_meal_from_yesterday_by_default(client, models):
    _answers(
        models,
        {"action": "repeat_meal", "meal": None},
        {"days_ago": 30, "from_meal": "обід", "meal": None, "changes": []},
    )
    got = client.post("/api/v1/act", json={"text": "повтори обід"}).json()
    assert (got["days_ago"], got["from_meal"], got["meal"], got["changes"]) == (
        1,
        "lunch",
        None,
        [],
    )


def test_other_actions_repeat_nothing(client, models):
    _answers(
        models,
        {"action": "add_food", "meal": None},
        {"items": [{"food": "яйце", "qty": 2, "unit": "pcs", "portion": None, "grams_each": 55}]},
    )
    got = client.post("/api/v1/act", json={"text": "два яйця"}).json()
    assert (got["days_ago"], got["from_meal"], got["changes"]) == (None, None, [])


def test_act_creates_a_product_with_values_per_100_g(client, models):
    values = {"name": "Протеїновий батончик", "kcal": 200, "protein": 20}
    answer = {**values, "fat": None, "carbs": None, "per_g": 50}
    _answers(models, {"action": "new_product", "meal": None}, answer)
    got = client.post("/api/v1/act", json={"text": "створи продукт…"}).json()
    assert got["product"] == {
        "name": "Протеїновий батончик",
        "kcal_100g": 400,
        "protein_100g": 40,
        "fat_100g": None,
        "carbs_100g": None,
    }


@pytest.mark.parametrize(
    ("kcal", "per_g"), [(None, None), (5000, None), (200, 0), (200, -5), (200, 5000)]
)
def test_act_gives_no_product_without_believable_values(client, models, kcal, per_g):
    answer = {"name": "гранола", "kcal": kcal, "protein": None, "fat": None, "carbs": None}
    _answers(models, {"action": "new_product", "meal": None}, {**answer, "per_g": per_g})
    got = client.post("/api/v1/act", json={"text": "створи продукт гранола"}).json()
    assert got["action"] == "new_product" and got["product"] is None


def test_act_creates_a_dish_from_its_ingredients(client, models):
    bread = {"food": "хліб", "qty": 30, "unit": "g", "portion": None, "grams_each": None}
    route = _answers(
        models,
        {"action": "new_dish", "meal": None},
        {"name": "канапка", "cooked_weight_g": 110},
        {"items": [bread, {**bread, "food": "Канапка", "qty": None, "unit": None}]},
    )
    got = client.post("/api/v1/act", json={"text": "створи страву канапка: хліб 30 г"}).json()
    assert [fields for _, fields in _sent(route)][1:] == [["name", "cooked_weight_g"], ["items"]]
    assert got["dish_name"] == "канапка" and got["cooked_weight_g"] == 110
    assert got["items"] == [bread]
    # The foods are read from what follows the dish's name, so none is taken for the dish.
    assert _bodies(route)[2]["messages"][1]["content"] == "Фраза: хліб 30 г"


@pytest.mark.parametrize(
    ("said", "dish", "words"),
    [
        ("нова страва омлет: три яйця, молоко 50 мл", "омлет", "три яйця, молоко 50 мл"),
        ("запиши рецепт сирників: сир 500 г, яйце", "сирники", "сир 500 г, яйце"),
        ("створи страву канапка хліб і сир", "канапка", "хліб і сир"),
        ("омлет", "омлет", "омлет"),
    ],
)
def test_a_dish_is_made_of_the_words_after_its_name(said, dish, words):
    assert ingredients_said(said, dish) == words


@pytest.mark.parametrize(
    ("content", "status"),
    [({"action": "dance"}, 200), ({"error": "model not found"}, 404)],
)
def test_act_answers_503_when_the_model_fails(client, models, content, status):
    _answers(models, content, status=status)
    assert client.post("/api/v1/act", json={"text": "два яйця"}).status_code == 503


def test_act_answers_503_when_the_second_step_fails(client, models):
    _answers(models, {"action": "add_food", "meal": None}, {"items": "яйце"})
    assert client.post("/api/v1/act", json={"text": "два яйця"}).status_code == 503


def test_act_validates_and_is_remembered(client, anon_client, models):
    long_day = {"text": "видали каву", "entries": ["кава"] * 201}
    assert client.post("/api/v1/act", json=long_day).status_code == 422
    from sqlalchemy import select
    from sqlalchemy.orm import Session

    from app.core.session import get_engine
    from app.modules.ai.models import AiRequest

    assert client.post("/api/v1/act", json={"text": " "}).status_code == 422
    assert client.post("/api/v1/act", json={"text": "x" * 301}).status_code == 422
    assert anon_client.post("/api/v1/act", json={"text": "яйце"}).status_code == 401

    _answers(models, {"action": "remove_entry", "meal": None}, {"target": "кава", "meal": None})
    client.post("/api/v1/act", json={"text": "кави не було"})
    with Session(get_engine()) as session:
        row = session.scalars(select(AiRequest).where(AiRequest.kind == "act")).one()
    assert row.input == "кави не було" and '"target":"кава"' in row.output
    assert row.prompt.startswith("qwen3:4b@")
