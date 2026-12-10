"""Benchmark of the chat's model (/act, app/modules/ai/act.py) on the real model: `just bench-actions`.

Part 1, actions: does the model pick what the message asks for (log, change, remove, create)
and read its fields right? Part 2, food: the phrases of tools/bench.py, parsed by /act's
add_food (no rules around the model) next to today's /parse (rules before and after it), so
logging food is not worse than before. tools/bench.py is copied to /tmp/bench_food.py first.
Changes and removals are said on a day of entries (DAY). Prints ACTIONS_RESULT with the scores
and the prompt version at the end.
"""

import json
import sys
import time
from typing import Any

from app.modules.ai.act import Decision, decide, version
from app.modules.ai.llm import ParsedItem, get_llm_client

# phrase → (action, checks). Checks: «target»/«name» a stem of it (None: must be null), «meal»
# (None: must be null), «qty», «unit», «each» (grams_each given), «kcal»… per 100 g, «items»:
# stems of the foods, «cooked».
Case = tuple[str, str, dict[str, Any]]
CASES: list[Case] = [
    # Logging food: must stay add_food, with the meal only when it is said.
    ("на обід 2 яйця і вівсянка 60 г", "add_food", {"items": ["яйц", "вівсян"], "meal": "lunch"}),
    ("кава з молоком", "add_food", {"items": ["кав", "молок"], "meal": None}),
    ("додай каву", "add_food", {"items": ["кав"]}),
    ("ще одна канапка", "add_food", {"items": ["канапк"]}),
    ("з'їв ще тарілку борщу", "add_food", {"items": ["борщ"]}),
    ("на сніданок одна канапка", "add_food", {"items": ["канапк"], "meal": "breakfast"}),
    ("Насніданок два яйця і тост з маслом", "add_food", {"items": ["яйц", "тост", "масл"], "meal": "breakfast"}),
    ("Нас не данок вівсянка з бананом", "add_food", {"items": ["вівсян", "банан"], "meal": "breakfast"}),
    ("повечеряв гречкою з котлетою", "add_food", {"items": ["гречк", "котлет"], "meal": "dinner"}),
    ("йогурт, грам сто п'ятдесят", "add_food", {"items": ["йогурт"], "meal": None}),
    ("two eggs and a banana", "add_food", {"items": ["яйц", "банан"]}),
    ("забув записати, на обід був рис 150 г", "add_food", {"items": ["рис"], "meal": "lunch"}),
    # Changing what is logged.
    ("зміни канапку на 110 грам", "edit_entry", {"target": "канапк", "qty": 110, "unit": "g", "meal": None}),
    ("борщ був не 300, а 250 грам", "edit_entry", {"target": "борщ", "qty": 250, "meal": None}),
    ("ні, канапок було дві", "edit_entry", {"target": "канапк", "qty": 2, "unit": "pcs"}),
    ("ні, яєць було два", "edit_entry", {"target": "яйц", "qty": 2, "unit": "pcs", "each": True}),
    ("виправ вівсянку на 80 г", "edit_entry", {"target": "вівсян", "qty": 80}),
    ("кава була 200 мл", "edit_entry", {"target": "кав", "qty": 200, "unit": "ml", "meal": None}),
    ("кава була з обіду, перенеси її на сніданок", "edit_entry", {"target": "кав", "meal": "breakfast", "qty": None}),
    ("перенеси яблуко на перекус", "edit_entry", {"target": "яблук", "meal": "snack", "qty": None}),
    ("перенеси каву на сніданок", "edit_entry", {"target": "кав", "meal": "breakfast", "qty": None}),
    ("рису було менше, десь 100 грам", "edit_entry", {"target": "рис", "qty": 100}),
    ("я помилився, яєць було три", "edit_entry", {"target": "яйц", "qty": 3}),
    ("змени гречку на 200", "edit_entry", {"target": "гречк", "qty": 200}),
    ("change the sandwich to 110 grams", "edit_entry", {"qty": 110}),
    ("молока не склянка, а пів склянки", "edit_entry", {"target": "молок", "qty": 0.5}),
    ("сирник перенеси на вечерю", "edit_entry", {"target": "сирник", "meal": "dinner"}),
    # Removing.
    ("видали каву", "remove_entry", {"target": "кав"}),
    ("прибери банан з перекусу", "remove_entry", {"target": "банан", "meal": "snack"}),
    ("я не їв борщ, видали", "remove_entry", {"target": "борщ"}),
    ("кави сьогодні не було", "remove_entry", {"target": "кав"}),
    ("видали все з обіду", "remove_entry", {"target": None, "meal": "lunch"}),
    ("забери останню канапку", "remove_entry", {"target": "канапк"}),
    ("скасуй вівсянку", "remove_entry", {"target": "вівсян"}),
    ("delete the coffee", "remove_entry", {}),
    ("видали сніданок", "remove_entry", {"target": None, "meal": "breakfast"}),
    ("прибери йогурт", "remove_entry", {"target": "йогурт"}),
    # New product: values per 100 g.
    ("створи продукт сирник: 220 ккал, білки 12, жири 9, вуглеводи 25", "new_product", {"name": "сирник", "kcal": 220, "protein": 12, "fat": 9, "carbs": 25}),
    ("новий продукт хумус, 166 калорій на 100 грам, білок 8, жир 10, вуглеводи 14", "new_product", {"name": "хумус", "kcal": 166, "protein": 8, "fat": 10, "carbs": 14}),
    ("додай новий продукт гранола: двісті тридцять ккал", "new_product", {"name": "гранол", "kcal": 230}),
    ("запам'ятай продукт протеїновий батончик, 200 ккал на 60 грам, білка 20", "new_product", {"name": "батончик", "kcal": 333.3, "protein": 33.3}),
    ("new product oat milk 45 kcal", "new_product", {"kcal": 45}),
    # New dish.
    ("створи страву канапка: хліб 30 г, сир 20 г, масло 5 г, готова важить 110", "new_dish", {"name": "канапк", "items": ["хліб", "сир", "масл"], "cooked": 110}),
    ("нова страва омлет: три яйця, молоко 50 мл, сир 20 грам", "new_dish", {"name": "омлет", "items": ["яйц", "молок", "сир"]}),
    ("запиши рецепт сирників: сир 500 г, яйце, борошно 60 г, цукор 30 г", "new_dish", {"name": "сирник", "items": ["сир", "яйц", "борошн", "цукор"]}),
    ("створи страву салат з огірків і помідорів, огірок 150, помідор 150, олія 10", "new_dish", {"name": "салат", "items": ["огір", "помідор", "олі"]}),
    ("new dish porridge: oats 50 g, milk 200 ml", "new_dish", {"items": ["вівс", "молок"]}),
]  # fmt: skip

# The day a change or a removal is said on: names as products in my catalog are written.
DAY = [
    "Канапка", "Кава з молоком", "Борщ український", "Яйце куряче", "Вівсянка", "Банан",
    "Йогурт грецький", "Рис", "Гречка", "Яблуко", "Молоко", "Сирник", "Сендвіч з куркою",
]  # fmt: skip

_PRODUCT = {
    "kcal": "kcal_100g",
    "protein": "protein_100g",
    "fat": "fat_100g",
    "carbs": "carbs_100g",
}


def _close(got: Any, want: float) -> bool:
    return isinstance(got, int | float) and abs(got - want) <= max(0.06, abs(want) * 0.002)


def check(d: Decision | None, want: str, checks: dict[str, Any]) -> tuple[int, int, list[str]]:
    if d is None:
        return 0, 1 + len(checks), ["no answer"]
    ok, total = int(d.action == want), 1
    notes = [] if d.action == want else [f"action {d.action}"]
    product = d.product.model_dump() if d.product else {}
    foods = [i.food.lower() for i in d.items]
    for key, value in checks.items():
        total += 1
        got: Any
        if key == "items":
            got = foods
            good = all(any(s in f for f in foods) for s in value)
        elif key in ("target", "name"):
            got = d.target if key == "target" else (d.dish_name or product.get("name"))
            good = not got if value is None else value in str(got or "").lower()
        elif key == "meal":
            got, good = d.meal, d.meal == value
        elif key == "unit":
            got, good = d.unit, d.unit == value
        elif key == "each":
            got, good = d.grams_each, d.grams_each is not None
        elif key == "cooked":
            got = d.cooked_weight_g
            good = _close(got, value)
        elif key == "qty":
            got = d.qty
            good = got is None if value is None else _close(got, value)
        else:
            got = product.get(_PRODUCT[key])
            good = _close(got, value)
        ok += good
        if not good:
            notes.append(f"{key} {got}")
    return ok, total, notes


def actions() -> dict[str, Any]:
    llm = get_llm_client()
    print(f"\n== actions ({version(llm)})", flush=True)
    right = ok = total = 0
    times = []
    for phrase, want, checks in CASES:
        start = time.monotonic()
        d: Decision | None
        try:
            d = decide(llm, phrase, DAY)
        except Exception as exc:  # noqa: BLE001 — a broken answer is a result here
            d = None
            print(f"   error {exc}")
        times.append(time.monotonic() - start)
        a, b, notes = check(d, want, checks)
        right += bool(d and d.action == want)
        ok, total = ok + a, total + b
        shown = d.model_dump_json(exclude_none=True)[:160] if d else "-"
        extra = f"   [{'; '.join(notes)}]" if notes else ""
        print(
            f"{'✓' if not notes else '✗'} {times[-1]:5.1f}s {phrase}  →  {shown}{extra}", flush=True
        )
    t = sorted(times)
    summary = {
        "label": "actions",
        "prompt": version(llm),
        "action": f"{right}/{len(CASES)}",
        "score": f"{ok}/{total}",
        "median_s": round(t[len(t) // 2], 1),
        "max_s": round(t[-1], 1),
    }
    print(f"-- actions: {summary}", flush=True)
    return summary


def _act_items(phrase: str) -> list[ParsedItem]:
    return decide(get_llm_client(), phrase, DAY).items


def food() -> list[dict[str, Any]]:
    """The food phrases of bench.py: today's /parse next to /act's add_food."""
    sys.path.insert(0, "/tmp")
    from bench_food import CASES as FOOD  # noqa: PLC0415 — copied in beside this script
    from bench_food import score  # noqa: PLC0415

    out = []
    for label, parse in (("/parse", get_llm_client().parse), ("/act add_food", _act_items)):
        print(f"\n== food phrases: {label}", flush=True)
        ok = total = 0
        times = []
        for phrase, expected in FOOD:
            start = time.monotonic()
            try:
                got = parse(phrase)
            except Exception as exc:  # noqa: BLE001
                got = []
                print(f"   error {exc}")
            times.append(time.monotonic() - start)
            a, b, notes = score(got, expected)
            ok, total = ok + a, total + b
            extra = f"   [{'; '.join(notes)}]" if notes else ""
            print(f"{'✓' if not notes else '✗'} {times[-1]:5.1f}s {phrase[:60]}{extra}", flush=True)
        t = sorted(times)
        print(f"-- {label}: {ok}/{total}, median {t[len(t) // 2]:.1f}s", flush=True)
        out.append({"label": label, "score": f"{ok}/{total}", "median_s": round(t[len(t) // 2], 1)})
    return out


if __name__ == "__main__":
    results = [actions(), *food()]
    print("ACTIONS_RESULT " + json.dumps(results, ensure_ascii=False))
