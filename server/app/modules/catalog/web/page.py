"""Reading a product page: its visible text, schema.org nutrition markup, and the part of the
text that holds the label values (what the LLM gets to read)."""

import json
import re
from dataclasses import dataclass
from html.parser import HTMLParser
from typing import Any

_HIDDEN = {"script", "style", "noscript", "svg", "template", "head"}
_BLOCK = {
    "p", "div", "li", "tr", "br", "h1", "h2", "h3", "h4", "h5", "h6", "dt", "table", "section",
    "article", "ul", "ol", "header", "footer", "nav", "main", "aside", "form",
}  # fmt: skip
_CELL = {"td", "th", "dd", "span", "label"}


class _Reader(HTMLParser):
    def __init__(self) -> None:
        super().__init__(convert_charrefs=True)
        self.parts: list[str] = []
        self.ld_json: list[str] = []
        self.title = ""
        self._hidden = 0
        self._in_ld = False
        self._in_title = False

    def handle_starttag(self, tag: str, attrs: list[tuple[str, str | None]]) -> None:
        if tag == "script" and ("type", "application/ld+json") in attrs:
            self._in_ld = True
        if tag == "title":
            self._in_title = True
        if tag in _HIDDEN:
            self._hidden += 1
        elif tag in _BLOCK:
            self.parts.append("\n")
        elif tag in _CELL:
            self.parts.append(" ")

    def handle_endtag(self, tag: str) -> None:
        if tag in _HIDDEN and self._hidden:
            self._hidden -= 1
        if tag == "script":
            self._in_ld = False
        if tag == "title":
            self._in_title = False

    def handle_data(self, data: str) -> None:
        if self._in_ld:
            self.ld_json.append(data)
        elif self._in_title:
            self.title += data
        elif not self._hidden:
            self.parts.append(data)


@dataclass(frozen=True)
class PageText:
    title: str
    text: str
    ld_json: list[str]


def read_html(html: str) -> PageText:
    reader = _Reader()
    try:
        reader.feed(html)
        reader.close()
    except AssertionError:  # html.parser gives up on some broken markup; keep what it read
        pass
    text = re.sub(r"[ \t\r\f\v ]+", " ", "".join(reader.parts))
    text = re.sub(r" ?\n[ \n]*", "\n", text).strip()
    return PageText(title=" ".join(reader.title.split())[:200], text=text, ld_json=reader.ld_json)


# ---------- schema.org NutritionInformation ----------

_NUMBER = r"(\d+(?:[.,]\d+)?)"


def _number(value: Any) -> float | None:
    if isinstance(value, bool):
        return None
    if isinstance(value, int | float):
        return float(value)
    if isinstance(value, str):
        m = re.search(_NUMBER, value)
        if m:
            return float(m.group(1).replace(",", "."))
    return None


def _kcal(value: Any) -> float | None:
    """ "82 kcal", "350 kJ / 82 kcal", 82 → 82; only kilojoules → converted."""
    if isinstance(value, str):
        m = re.search(_NUMBER + r"\s*kcal", value, re.IGNORECASE)
        if m:
            return float(m.group(1).replace(",", "."))
        m = re.search(_NUMBER + r"\s*kj", value, re.IGNORECASE)
        if m:
            return round(float(m.group(1).replace(",", ".")) / 4.184, 1)
    return _number(value)


def _per_amount(serving: Any) -> tuple[float, str] | None:
    """How much the values are given for: "100 g" → (100, g), "Sztuka (60 g)" → (60, g).
    No serving size: unknown, the markup is not used (it may be per piece)."""
    if not isinstance(serving, str):
        return None
    m = re.search(_NUMBER + r"\s*(g|ml)\b", serving, re.IGNORECASE)
    if not m:
        return None
    amount = float(m.group(1).replace(",", "."))
    return (amount, m.group(2).lower()) if amount > 0 else None


def _nutrition_blocks(node: Any, parent: dict[str, Any] | None = None):
    """(NutritionInformation dict, the object it belongs to) anywhere in a JSON-LD tree."""
    if isinstance(node, list):
        for item in node:
            yield from _nutrition_blocks(item, parent)
    elif isinstance(node, dict):
        kind = node.get("@type")
        kinds = kind if isinstance(kind, list) else [kind]
        if "NutritionInformation" in kinds:
            yield node, parent
        for key, value in node.items():
            if key != "@context":
                yield from _nutrition_blocks(value, node)


def _brand(owner: dict[str, Any]) -> str | None:
    brand = owner.get("brand")
    if isinstance(brand, dict):
        brand = brand.get("name")
    return brand.strip()[:100] if isinstance(brand, str) and brand.strip() else None


def nutrition_from_ld(ld_json: list[str]) -> dict[str, Any] | None:
    """Values per 100 g (or ml) from schema.org markup, or None if there are none usable."""
    for raw in ld_json:
        try:
            tree = json.loads(raw)
        except ValueError:
            continue
        for block, owner in _nutrition_blocks(tree):
            per = _per_amount(block.get("servingSize"))
            kcal = _kcal(block.get("calories"))
            if per is None or kcal is None:
                continue
            amount, unit = per
            scale = 100 / amount

            def value(key: str, block: dict[str, Any] = block, scale: float = scale):
                n = _number(block.get(key))
                return None if n is None else round(n * scale, 2)

            owner = owner or {}
            name = owner.get("name")
            return {
                "name": name.strip()[:150] if isinstance(name, str) else None,
                "brand": _brand(owner),
                "per": "100ml" if unit == "ml" else "100g",
                "kcal_100g": round(kcal * scale, 1),
                "protein_100g": value("proteinContent") or 0.0,
                "fat_100g": value("fatContent") or 0.0,
                "carbs_100g": value("carbohydrateContent") or 0.0,
                "fiber_100g": value("fiberContent"),
            }
    return None


# ---------- the part of the text with the label values ----------

# Words of a nutrition table in Polish, Ukrainian, English, German and Czech/Slovak, by kind.
_NUTRIENT_WORDS = re.compile(
    r"(?P<energy>kcal|ккал|warto[śs][ćc] energetyczn|енергетичн|energ)"
    r"|(?P<protein>bia[łl]k|білк|protein|eiwei|bílkovin)"
    r"|(?P<fat>t[łl]uszcz|жир|\bfat\b|fett|tuky|tuk\b)"
    r"|(?P<carbs>w[ęe]glowodan|вуглевод|carbohydrat|kohlenhydrat|sacharid)"
    r"|(?P<fiber>b[łl]onnik|клітковин|fib(?:re|er)|ballaststoff|vláknin)",
    re.IGNORECASE,
)


_NUMBER_SOON = re.compile(r"^[^\d\n]{0,12}(?:\n[^\d\n]{0,12})?\d")


def kinds_with_numbers(window: str) -> int:
    """How many kinds of nutrients have a number right after them («Białko 9,6 g»,
    «Tłusz\\n0g»). A table whose values are filled in by scripts reads «Tłuszcz / g / g»."""
    kinds = set()
    for m in _NUTRIENT_WORDS.finditer(window):
        rest = window[m.end() : m.end() + 40]
        rest = re.sub(r"^\w*", "", rest)  # the rest of the word: «Białk|o», «Tłuszcz|e»
        if _NUMBER_SOON.match(rest):
            kinds.add(m.lastgroup)
    return len(kinds)


def nutrient_window(text: str, size: int = 600) -> tuple[str, int]:
    """The `size` characters that name the most kinds of nutrients (energy, protein, fat,
    carbs, fiber); and how many kinds that is. Lists of other products («Kefir · 55 kcal»)
    name energy only, a label table names them all. Of equal windows the one with the most
    protein/fat/carbs/fiber words wins, then the one starting latest: closest to the table."""
    hits = [(m.start(), m.lastgroup) for m in _NUTRIENT_WORDS.finditer(text)]
    if not hits:
        return "", 0
    span = size * 5 // 6
    best_start, best_score, best_kinds = hits[0][0], (0, 0, 0), 0
    end = 0
    for i, (start, _) in enumerate(hits):
        while end < len(hits) and hits[end][0] < start + span:
            end += 1
        inside = hits[i:end]
        kinds = len({kind for _, kind in inside})
        score = (kinds, sum(1 for _, kind in inside if kind != "energy"), start)
        if score > best_score:
            best_start, best_score, best_kinds = start, score, kinds
    # The window starts a little before its first word, so a heading above stays in it.
    begin = max(0, best_start - (size - span))
    return text[begin : begin + size], best_kinds
