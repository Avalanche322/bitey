"""Benchmark of phrase parsing by the real model (docs/adr/0008-local-llm-and-whisper.md).

Runs on the server next to Ollama; the script is not in the image, so it is piped in (from
infra/): `docker compose exec -T api python - < ../server/tools/bench.py`.
Scores are computed by code against expected answers, not by another model. When the model
gets a new kind of phrase wrong, add the phrase here and check the prompt against all of them.
"""

import json
import time
from datetime import datetime

from app.modules.ai.llm import ParsedItem, get_llm_client

# phrase → expected foods: (stem of the name, qty or None = any, unit or None = any,
# (min, max) grams of one piece or None = not checked)
Expected = tuple[str, float | None, str | None, tuple[float, float] | None]
CASES: list[tuple[str, list[Expected]]] = [
    ("на обід 2 яйця і вівсянка 60 г", [("яйц", 2, None, (40, 70)), ("вівсян", 60, "g", None)]),
    ("склянка молока", [("молок", 1, "portion", (200, 300))]),
    ("вечеряла борщем, одна тарілка", [("борщ", 1, "portion", (250, 400))]),
    ("банан і пів яблука", [("банан", None, None, (90, 200)), ("яблук", 0.5, None, (120, 250))]),
    ("200 грам курячої грудки та рис 150", [("грудк", 200, "g", None), ("рис", 150, None, None)]),
    ("на сніданок два шматки житнього хліба і кава", [("хліб", 2, None, (20, 50)), ("кав", None, None, None)]),
    ("е-е, на перекус йогурт, ну такий, грам сто п'ятдесят", [("йогурт", 150, "g", None)]),
    ("сир кисломолочний 180", [("сир", 180, None, None)]),
    ("три яйця", [("яйц", 3, None, (40, 70))]),
    ("півтора банана", [("банан", 1.5, None, (90, 200))]),
    ("на обід тарілку борщу і два шматки хліба", [("борщ", 1, "portion", (250, 400)), ("хліб", 2, None, (20, 50))]),
    ("пів літра молока", [("молок", 0.5, "l", None)]),
    ("на вечерю рис 200 г, куряча грудка 150 г і яблуко", [("рис", 200, "g", None), ("грудк", 150, "g", None), ("яблук", None, None, (120, 250))]),
    ("снідала вівсянкою на молоці, 50 грам вівсянки і 200 мл молока", [("вівсян", 50, "g", None), ("молок", 200, "ml", None)]),
    ("кава з молоком", [("кав", None, None, None), ("молок", None, None, (10, 100))]),
    ("десь 100 грам сиру і банан", [("сир", 100, "g", None), ("банан", None, None, (90, 200))]),
    ("на перекус яблуко", [("яблук", None, None, (120, 250))]),
    ("два банани і склянку кефіру", [("банан", 2, None, (90, 200)), ("кефір", 1, "portion", (200, 300))]),
    ("обідав: гречка 150 грам, котлета", [("гречк", 150, "g", None), ("котлет", None, None, (60, 150))]),
    ("ложка меду", [("мед", 1, "portion", (5, 25))]),
    # From real use (2026-12-05).
    ("3 канапки", [("канапк", 3, None, (30, 120))]),
    ("3 тости", [("тост", 3, None, (20, 50))]),
    ("три тости з маслом", [("тост", 3, None, (20, 50)), ("масл", None, None, (3, 40))]),
    ("бульдак", [("бульдак", None, None, (70, 200))]),
    ("йогурт грецький 150 г", [("йогурт", 150, "g", None)]),
    ("З'їв яєчню, півтора яйця, ковбаса, 25 грам, печериці 35 грам. Тостовий хліб та ковбаса куряча 14 грам", [("яйц", 1.5, None, (40, 70)), ("ковбас", 25, "g", None), ("печериц", 35, "g", None), ("хліб", None, None, (20, 50)), ("куряч", 14, "g", None)]),
    ("Хліб, одна скипка, курча, шинка, одна скипка, кетчуп, намазаний на хліб", [("хліб", 1, None, (20, 50)), ("шинк", 1, None, (10, 60)), ("кетчуп", None, None, (5, 40))]),
    ("тост з кетчупом і ковбасою", [("тост", None, None, (20, 50)), ("кетчуп", None, None, (5, 40)), ("ковбас", None, None, (10, 80))]),
    ("я з'їв тостовий хліб з ковбасою із курки, 14 грам. Також з'їв яєчню півтора яйця, до яєчню я додав, печериці, 35 грам, ковбаси, 25 грам і тертого сиру, 10 грам.", [("хліб", None, None, (20, 50)), ("курк", 14, "g", None), ("яйц", 1.5, None, (40, 70)), ("печериц", 35, "g", None), ("ковбас", 25, "g", None), ("сир", 10, "g", None)]),
    ("дві сосиски від кракуса", [("кракус", 2, None, (30, 80))]),
    ("йогурт від Данон і банан", [("данон", None, None, None), ("банан", None, None, (90, 200))]),
    ("канапка з сиром і чай", [("канапк", None, None, (30, 120)), ("сир", None, None, (5, 50)), ("чай", None, None, None)]),
]  # fmt: skip


def score(got: list[ParsedItem], expected: list[Expected]) -> tuple[int, int, list[str]]:
    ok, total, notes = 0, 1, []
    if len(got) == len(expected):
        ok += 1
    else:
        notes.append(f"{len(got)} foods≠{len(expected)}")
    for stem, qty, unit, grams in expected:
        total += 1
        item = next((g for g in got if stem in g.food), None)
        if item is None:
            notes.append(f"no {stem}")
            continue
        good = (qty is None or (item.qty is not None and abs(item.qty - qty) < 1e-6)) and (
            unit is None or item.unit == unit
        )
        ok += good
        if not good:
            notes.append(f"{stem}: {item.qty} {item.unit}")
        if grams is not None:
            total += 1
            fits = item.grams_each is not None and grams[0] <= item.grams_each <= grams[1]
            ok += fits
            if not fits:
                notes.append(f"{stem}: {item.grams_each} g each")
    return ok, total, notes


def main() -> None:
    llm = get_llm_client()
    prompt = llm.version()
    print(f"prompt {prompt}\n")
    ok = total = 0
    times, cases = [], []
    for phrase, expected in CASES:
        start = time.monotonic()
        got = llm.parse(phrase)
        times.append(time.monotonic() - start)
        a, b, notes = score(got, expected)
        ok, total = ok + a, total + b
        shown = ", ".join(f"{g.food} {g.qty} {g.unit or ''} ~{g.grams_each}" for g in got)
        mark = "✓" if not notes else "✗"
        print(f"{mark} {phrase}  →  {shown}" + (f"   [{'; '.join(notes)}]" if notes else ""))
        cases.append({"phrase": phrase, "ok": a, "total": b, "notes": notes, "got": shown})
    ordered = sorted(times)
    median, worst = ordered[len(ordered) // 2], ordered[-1]
    print(f"\nscore {ok}/{total} ({100 * ok // total}%), median {median:.1f}s, max {worst:.1f}s")
    # One line for tools/bench_compare.py (`just bench` saves it and compares with the last run).
    result = {
        "prompt": prompt,
        "date": datetime.now().isoformat(timespec="seconds"),
        "score": ok,
        "total": total,
        "median_s": round(median, 2),
        "max_s": round(worst, 2),
        "cases": cases,
    }
    print("BENCH_RESULT " + json.dumps(result, ensure_ascii=False))


if __name__ == "__main__":
    main()
