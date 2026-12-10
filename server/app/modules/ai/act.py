"""The chat's model: what a message asks for and everything needed to do it.

Two steps per message (`decide`): which action (log food, change or remove something already
logged, log a meal of another day again, create a product or a dish), then what that action
needs. With a server the model
decides everything (2026-12-08); the phone's rules only work without one.

What the model sees is chosen per step (context, not wording, made the difference):
- The first step, the action, sees every task of the chat side by side (`FIRST_SYSTEM`): with
  only its own rules it mistook corrections for food (benchmark 2026-12-10).
- The later steps have the phrase prompt of `/parse` as their system prompt, word for word:
  logging food (most messages) gets exactly the context that scored best on the food benchmark.
  Each step's own rules come in the user message, so a step never sees another's rules: in one
  shared prompt, «a whole meal has no target» spread to «прибери банан з перекусу».
- The day's entries are shown only to a change or a removal, as the targets the answer may
  name. Shown to the first step, they made plain food look like a change.
The phone matches the foods to my catalog and counts the grams, as for `/parse`.
"""

import logging
from typing import Any, Literal, get_args

from pydantic import BaseModel, Field, ValidationError, field_validator

from app.modules.ai.errors import AiUnavailable
from app.modules.ai.llm import (
    AT_LEAST_ONE,
    MAX_GRAMS_EACH,
    SCHEMA,
    SYSTEM,
    LlmClient,
    ParsedItem,
    Unit,
    merge_stray_units,
    normalize,
)

log = logging.getLogger(__name__)

MAX_PER_G = 1000  # values are given per 100 g, a piece or a pack; never per more than 1 kg
MAX_ENTRIES = 60  # a day's entry names sent along; more is not a day of eating
MAX_DAYS_AGO = 7  # a meal is repeated from the last week («вчора», «позавчора»)
MAX_CHANGES = 10

Action = Literal["add_food", "edit_entry", "remove_entry", "repeat_meal", "new_product", "new_dish"]
# What the first step may answer; a repeated meal is not decided there yet (see `_steps`).
FIRST_ACTIONS = [a for a in get_args(Action) if a != "repeat_meal"]
Meal = Literal["breakfast", "lunch", "dinner", "snack"]
# The model names meals in Ukrainian: with English values it picked the wrong one 6 times in 41.
MEALS_UK: dict[str, Meal] = {
    "сніданок": "breakfast",
    "обід": "lunch",
    "вечеря": "dinner",
    "перекус": "snack",
}

_ITEM = SCHEMA["properties"]["items"]["items"]
_NUMBER = {"type": ["number", "null"]}
_NAME = {"type": ["string", "null"]}
_MEAL = {"type": ["string", "null"], "enum": [*MEALS_UK, None]}


def _all_required(properties: dict[str, Any]) -> dict[str, Any]:
    """The model leaves out a field it may skip even when the message says it («200 ккал на
    60 грам» came back without per_g), so every field of a step is required (null allowed).
    It fills them in order: a field that settles a question comes before what depends on it."""
    return {"type": "object", "properties": properties, "required": list(properties)}


def _target(entries: list[str]) -> dict[str, Any]:
    """Only a food of the day can be changed or removed; any name when the day is not known."""
    return {"type": ["string", "null"], "enum": [*entries, None]} if entries else _NAME


_NOT_FOODS = "This time do not split the phrase into foods."
_MEAL_RULE = "сніданок, обід, вечеря or перекус"

# The first step's prompt, the one of 2026-12-08 («варіант E»): every task of the chat side by
# side, the action decided first. With `/parse`'s prompt and only the action's rules instead, the
# action was wrong 6 times in 47 rather than once («ні, яєць було два», «кава була 200 мл» became
# food; «перенеси» a removal), so this step keeps it. Its other tasks are only context now.
FIRST_SYSTEM = (
    """You help a Ukrainian (sometimes English) food diary app. Each message gives a task and the user's words: do only that task. Reply with JSON only.

Task «дія»: what the user wants done.
- action: add_food: food that was eaten, the usual case. edit_entry: a correction of food already logged: «зміни», «виправ», «перенеси», «не X, а Y», or «було/була/були» with a new amount. remove_entry: only with «видали», «прибери», «скасуй», «забери», «не їв», «не було». new_product: only with «створи», «новий», «запам'ятай» and nutrition values. new_dish: only with «створи страву», «нова страва», «рецепт» and its ingredients.
  A food with an amount is add_food: «склянка молока», «3 канапки», «ложка меду», «з'їв ще тарілку борщу», «вечеряла борщем, одна тарілка», «повечеряв гречкою з котлетою». Eating words («з'їв», «ще», «повечеряв», «обідав», «перекусив») never mean a change or a removal.
- meal: сніданок, обід, вечеря or перекус only when a word of the message names it, also joined or misheard («на сніданок», «насніданок», «Нас не данок», «снідала», «обідав», «на вечерю», «повечеряв», «перекусив»); otherwise null («склянка молока», «з'їв ще тарілку борщу» → null: a food is no meal).

Task «продукти»: split the words into foods.
- items: """
    + SYSTEM.split("\n", 1)[1].removeprefix("- items: ")
    + """

Task «зміна»: food already logged gets another amount or meal.
- target: the food's name in Ukrainian, nominative, singular, lower case («канапок було дві» → «канапка», «кава була 200 мл» → «кава»).
- qty, unit, grams_each: the new amount said, read as in task «продукти» («канапок було дві» → 2, pcs, 60; «борщ був не 300, а 250 грам» → 250, g, null); all null when no new number is said («перенеси каву на сніданок»).
- meal: where it moves to, only when the words say to move it («перенеси на сніданок» → сніданок); otherwise null.

Task «видалення»: food already logged is removed.
- target: the food's name as in task «зміна». A meal is never a target: when everything of a meal goes, target is null and meal names it («видали все з обіду» → target null, meal обід; «видали сніданок» → target null, meal сніданок).
- meal: the meal named («прибери банан з перекусу» → перекус); otherwise null.

Task «продукт»: a new product.
- name: in Ukrainian, nominative, as said. kcal, protein, fat, carbs: the numbers said, digits or words; null when not said. per_g: grams those values are for («200 ккал на 60 грам» → 60); 100 when not said.

Task «страва»: a new dish of mine.
- name: the dish in Ukrainian, nominative («створи страву канапка: …» → «канапка»). cooked_weight_g: the weight of the whole cooked dish if said («готова важить 110» → 110); otherwise null."""
)
# The user message of each later step but the foods, which is `/parse`'s own («Фраза: …»).
TASKS: dict[str, str] = {
    "зміна": f"""{_NOT_FOODS} The user corrects food already in the diary.
{{diary}}
- new_number: true only when the phrase says a new amount as a number, digits or words («канапок було дві», «борщ був не 300, а 250 грам», «пів склянки»); false when it only moves the food («перенеси яблуко на перекус», «кава була з обіду, перенеси її на сніданок»).
- target: the food of the diary the phrase is about.
- qty, unit, grams_each: the new amount, read as for items («канапок було дві» → 2, pcs, 60; «борщ був не 300, а 250 грам» → 250, g, null); all null when new_number is false.
- meal: where the food moves to, only when the phrase says to move it («перенеси на сніданок» → сніданок); otherwise null.""",
    "видалення": f"""{_NOT_FOODS} The user removes food from the diary.
{{diary}}
- whole_meal: true when the phrase names no food, only a meal, so everything of it goes («видали все з обіду», «видали сніданок», «скасуй вечерю»); false when it names a food.
- target: the food of the diary the phrase names («прибери банан з перекусу» → банан, «я не їв борщ» → борщ). Null when whole_meal is true.
- meal: the meal the phrase names ({_MEAL_RULE}: «з перекусу» → перекус, «все з обіду» → обід); otherwise null.""",
    "повтор": f"""{_NOT_FOODS} The user logs a meal of another day again, maybe with other amounts.
- days_ago: how many days ago that meal was: 1 for «вчора», «вчорашній»; 2 for «позавчора», «позавчорашній»; 1 when no day is said.
- from_meal: the meal repeated ({_MEAL_RULE}: «повтори вчорашній сніданок» → сніданок).
- meal: where it goes, only when the phrase names another meal for it («вчорашній обід на вечерю» → вечеря); otherwise null.
- changes: only amounts the phrase says are other this time; empty when none («повтори вчорашній сніданок» → []). Each:
  - target: the food, in Ukrainian, nominative, singular, lower case («але вівсянки 80 грам» → вівсянка); null when no food is named («заміни 200 грам на 150»).
  - old_qty: the amount replaced, when said («заміни 200 грам на 150» → 200); otherwise null.
  - qty, unit, grams_each: the new amount, read as for items («вівсянки 80 грам» → 80, g, null; «заміни 200 грам на 150» → 150, g, null; «яєць три» → 3, pcs, 60).""",
    "продукт": f"""{_NOT_FOODS} The user creates a new product.
- name: the product, in Ukrainian, nominative, as said.
- kcal, protein, fat, carbs: the numbers said, digits or words («двісті тридцять ккал» → 230); null when not said.
- per_g: grams those values are for («200 ккал на 60 грам» → 60); 100 when not said.""",
    "страва": f"""{_NOT_FOODS} The user creates a dish of their own.
- name: the dish, in Ukrainian, nominative («створи страву канапка: …» → канапка, «рецепт сирників» → сирники).
- cooked_weight_g: the weight of the whole cooked dish if said («готова важить 110» → 110); otherwise null.""",
}


def _steps(entries: list[str]) -> dict[str, dict[str, Any]]:
    """Each step's answer: small, so it is fast on this CPU."""
    return {
        # A repeated meal is not offered here: with it among the actions, or even a yes/no for it,
        # corrections became food or removals («ні, яєць було два», «кава була 200 мл»,
        # «перенеси яблуко на перекус»; 2026-12-10). This step stays the one of «варіант E».
        "дія": _all_required({"action": {"type": "string", "enum": FIRST_ACTIONS}, "meal": _MEAL}),
        "продукти": SCHEMA,
        "зміна": _all_required(
            {
                "new_number": {"type": "boolean"},
                "target": _target(entries),
                "qty": _NUMBER,
                "unit": _ITEM["properties"]["unit"],
                "grams_each": _NUMBER,
                "meal": _MEAL,
            }
        ),
        # whole_meal first: with only the day's foods to name, the model picked one of them for
        # «видали все з обіду» (2026-12-10); a yes/no first settles it, as new_number does.
        "видалення": _all_required(
            {"whole_meal": {"type": "boolean"}, "target": _target(entries), "meal": _MEAL}
        ),
        "повтор": _all_required(
            {
                "days_ago": {"type": "integer", "enum": list(range(1, MAX_DAYS_AGO + 1))},
                "from_meal": _MEAL,
                "meal": _MEAL,
                "changes": {
                    "type": "array",
                    "maxItems": MAX_CHANGES,
                    "items": _all_required(
                        {
                            "target": _NAME,
                            "old_qty": _NUMBER,
                            "qty": _NUMBER,
                            "unit": _ITEM["properties"]["unit"],
                            "grams_each": _NUMBER,
                        }
                    ),
                },
            }
        ),
        "продукт": _all_required(
            {
                "name": _NAME,
                "kcal": _NUMBER,
                "protein": _NUMBER,
                "fat": _NUMBER,
                "carbs": _NUMBER,
                "per_g": _NUMBER,
            }
        ),
        "страва": _all_required({"name": _NAME, "cooked_weight_g": _NUMBER}),
    }


# The second step of each action; a dish needs its ingredients too («продукти»).
SECOND = {
    "add_food": ["продукти"],
    "edit_entry": ["зміна"],
    "remove_entry": ["видалення"],
    "repeat_meal": ["повтор"],
    "new_product": ["продукт"],
    "new_dish": ["страва", "продукти"],
}


def _plausible(value: Any) -> float | None:
    """A piece or portion the model guessed; None when it can't be one."""
    if isinstance(value, int | float) and 0 < value <= MAX_GRAMS_EACH:
        return float(value)
    return None


def _positive(value: float | None) -> float | None:
    return value if value is not None and value > 0 else None


class RepeatChange(BaseModel):
    """Another amount of one food of the repeated meal, found by its name or its old amount."""

    target: str | None = Field(default=None, max_length=100)
    old_qty: float | None = None
    qty: float
    unit: Unit | None = None
    grams_each: float | None = None


class _Change(BaseModel):
    target: str | None = Field(default=None, max_length=100)
    old_qty: float | None = None
    qty: float | None = None
    unit: Unit | None = None
    grams_each: float | None = None

    @field_validator("old_qty", "qty")
    @classmethod
    def _amount(cls, value: float | None) -> float | None:
        return _positive(value)

    @field_validator("grams_each", mode="before")
    @classmethod
    def _each(cls, value: Any) -> float | None:
        return _plausible(value)


class _Answer(BaseModel):
    action: Action
    meal: str | None = None
    items: list[ParsedItem] = Field(default_factory=list, max_length=30)
    new_number: bool = False
    whole_meal: bool = False
    target: str | None = Field(default=None, max_length=100)
    qty: float | None = None
    unit: Unit | None = None
    grams_each: float | None = None
    days_ago: int | None = None
    from_meal: str | None = None
    changes: list[_Change] = Field(default_factory=list, max_length=MAX_CHANGES)
    name: str | None = None
    kcal: float | None = None
    protein: float | None = None
    fat: float | None = None
    carbs: float | None = None
    per_g: float | None = None
    cooked_weight_g: float | None = None

    @field_validator("qty", "kcal", "protein", "fat", "carbs", "cooked_weight_g")
    @classmethod
    def _not_negative(cls, value: float | None) -> float | None:
        """A negative number means «not said»; zero stays (zero kcal: water, black coffee)."""
        return value if value is not None and value >= 0 else None

    @field_validator("grams_each", mode="before")
    @classmethod
    def _plausible_weight(cls, value: Any) -> float | None:
        return _plausible(value)

    @field_validator("days_ago", mode="before")
    @classmethod
    def _days(cls, value: Any) -> int | None:
        return value if isinstance(value, int) and 1 <= value <= MAX_DAYS_AGO else None


class ProductValues(BaseModel):
    name: str
    kcal_100g: float
    protein_100g: float | None
    fat_100g: float | None
    carbs_100g: float | None


class Decision(BaseModel):
    action: Action
    meal: Meal | None
    items: list[ParsedItem]
    target: str | None
    qty: float | None
    unit: Unit | None
    # The model's guess of one piece or portion, for a new amount in pieces (as for items).
    grams_each: float | None
    # A repeated meal: which one, how many days ago, and the amounts that are other this time;
    # `meal` is where it goes (null: the same meal).
    days_ago: int | None
    from_meal: Meal | None
    changes: list[RepeatChange]
    product: ProductValues | None
    dish_name: str | None
    cooked_weight_g: float | None


def _per_100(value: float | None, per_g: float) -> float | None:
    return None if value is None else round(value * 100 / per_g, 1)


def _product(a: _Answer) -> ProductValues | None:
    """Values per 100 g; None without a name or calories, or with ones that can't be right."""
    name = (a.name or "").strip()[:100]
    if a.per_g is not None and not 1 <= a.per_g <= MAX_PER_G:
        return None  # «на 0 грам», «на 5000 грам»: a misheard amount, not values to scale
    per_g = a.per_g or 100
    kcal = _per_100(a.kcal, per_g)
    if not name or kcal is None or kcal > 1000:
        return None
    macros = {k: _per_100(getattr(a, k), per_g) for k in ("protein", "fat", "carbs")}
    if any(v is not None and v > 100 for v in macros.values()):
        return None
    return ProductValues(
        name=name,
        kcal_100g=kcal,
        protein_100g=macros["protein"],
        fat_100g=macros["fat"],
        carbs_100g=macros["carbs"],
    )


def _meal(name: str | None) -> Meal | None:
    return MEALS_UK.get((name or "").strip().lower())


def _changes(a: _Answer) -> list[RepeatChange]:
    """Amounts said for the repeated meal; one with no new number is no change."""
    return [
        RepeatChange(
            target=(c.target or "").strip().lower() or None,
            old_qty=c.old_qty,
            qty=c.qty,
            unit=c.unit,
            grams_each=c.grams_each,
        )
        for c in a.changes
        if c.qty is not None and (c.target or c.old_qty)
    ]


def day_names(entries: list[str]) -> list[str]:
    """The day's entry names as the model sees them: lower case, each once, in order."""
    out: list[str] = []
    for raw in entries:
        name = " ".join(raw.split()).lower()[:100]
        if name and name not in out:
            out.append(name)
    return out[:MAX_ENTRIES]


def _user(task: str, said: str, entries: list[str]) -> str:
    if task == "продукти":
        return f"Фраза: {normalize(said)}"  # exactly what /parse asks
    diary = f"Today's diary: {', '.join(entries)}.\n" if entries else ""
    return f"{TASKS[task].replace('{diary}' + chr(10), diary)}\nФраза: {said}"


def ingredients_said(said: str, dish: str | None) -> str:
    """What a new dish is made of: the words after its name («нова страва омлет: три яйця, …» →
    «три яйця, …»). Given the whole phrase, the model took the first ingredient for the dish
    («омлет», 3 pcs) and the eggs were lost (2026-12-10)."""
    low = said.lower()
    at = low.find(dish.lower()) if dish else -1
    rest = said[at + len(dish) :] if dish and at >= 0 else said.partition(":")[2]
    rest = rest.lstrip(" :;,-–—")
    return rest or said


def _step(llm: LlmClient, task: str, said: str, entries: list[str]) -> dict[str, Any]:
    if task == "дія":
        return llm.chat_json(
            FIRST_SYSTEM,
            f"Завдання: дія\nПовідомлення: {said}",
            _steps(entries)[task],
            num_predict=120,
        )
    if task == "продукти":
        return llm.foods(_user(task, said, entries))  # exactly as /parse asks
    return llm.chat_json(
        SYSTEM,
        _user(task, said, entries),
        _steps(entries)[task],
        num_predict=120,
    )


def decide(llm: LlmClient, text: str, entries: list[str] | None = None) -> Decision:
    """Ask the model, in two steps; AiUnavailable when it is down or an answer can't be used.

    `entries`: the names of the day's entries, the foods a change or a removal may name.
    """
    said = " ".join(text.split())
    names = day_names(entries or [])
    raw = _step(llm, "дія", said, names)
    if raw.get("action") not in SECOND:
        log.warning("Ollama answer is not usable: action %r", raw.get("action"))
        raise AiUnavailable("bad answer from the model")
    for task in SECOND[raw["action"]]:
        words = (
            ingredients_said(said, raw.get("name"))
            if raw["action"] == "new_dish" and task == "продукти"
            else said
        )
        raw.update(_step(llm, task, words, names))  # the second step's meal is the one that counts
    try:
        a = _Answer.model_validate(raw)
    except ValidationError as exc:
        log.warning("Ollama answer is not usable: %s", exc)
        raise AiUnavailable("bad answer from the model") from exc

    edit = a.action == "edit_entry"
    # Everything of a meal goes: no food is named, whatever the model put in target.
    one_food = a.action == "remove_entry" and not a.whole_meal
    dish = a.action == "new_dish"
    repeat = a.action == "repeat_meal"
    amount = edit and a.new_number and a.qty  # no new number, no new amount (only a move)
    dish_name = ((a.name or "").strip()[:100] or None) if dish else None
    items = merge_stray_units(a.items) if a.action == "add_food" or dish else []
    if dish_name:  # the dish is no ingredient of itself («створи страву канапка: хліб…»)
        items = [i for i in items if i.food.strip().lower() != dish_name.lower()]
    return Decision(
        action=a.action,
        meal=_meal(a.meal),
        items=items,
        target=((a.target or "").strip().lower() or None) if edit or one_food else None,
        qty=a.qty if amount else None,
        unit=a.unit if amount else None,
        grams_each=a.grams_each if amount else None,
        days_ago=(a.days_ago or 1) if repeat else None,
        from_meal=_meal(a.from_meal) if repeat else None,
        changes=_changes(a) if repeat else [],
        product=_product(a) if a.action == "new_product" else None,
        dish_name=dish_name,
        cooked_weight_g=a.cooked_weight_g if dish and a.cooked_weight_g else None,
    )


def version(llm: LlmClient) -> str:
    return llm.version(
        SYSTEM,
        {"first": FIRST_SYSTEM, "tasks": TASKS, "steps": _steps([]), "if_empty": AT_LEAST_ONE},
    )
