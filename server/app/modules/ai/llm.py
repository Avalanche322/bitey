"""Ollama client that splits a Ukrainian food phrase into foods, amounts and units.

The model only extracts structure («2 яйця і вівсянка 60 г» → яйце ×2, вівсянка 60 г). Which
meal it is, which of my products each food is, and the grams are decided by the app, the same
way as for its own parser (docs/adr/0008-local-llm-and-whisper.md). The model does not see my
food names: with them it added foods from the list that were never said.
"""

import json
import logging
import re
from functools import lru_cache
from typing import Any, Literal

import httpx
from pydantic import BaseModel, Field, ValidationError, field_validator

from app.core.config import Settings, get_settings
from app.modules.ai.errors import AiUnavailable
from app.modules.ai.version import prompt_version

log = logging.getLogger(__name__)

Unit = Literal["g", "kg", "ml", "l", "pcs", "portion"]
MAX_GRAMS_EACH = 2000


class ParsedItem(BaseModel):
    food: str = Field(min_length=1, max_length=100)
    qty: float | None = Field(default=None, gt=0, le=100_000)
    unit: Unit | None = None
    portion: str | None = Field(default=None, max_length=50)
    # The model's guess of one piece or portion in grams («тост» → 30). The app uses it only
    # when I have no portion of my own for the product.
    grams_each: float | None = None

    @field_validator("grams_each", mode="before")
    @classmethod
    def _plausible_weight(cls, value: Any) -> float | None:
        """A silly guess is dropped, not a reason to fail the whole answer."""
        if isinstance(value, int | float) and 0 < value <= MAX_GRAMS_EACH:
            return float(value)
        return None


class _Answer(BaseModel):
    items: list[ParsedItem] = Field(max_length=20)


# Ollama constrains generation to this JSON Schema, so the answer always has this shape.
SCHEMA: dict[str, Any] = {
    "type": "object",
    "properties": {
        "items": {
            "type": "array",
            "items": {
                "type": "object",
                "properties": {
                    "food": {"type": "string"},
                    "qty": {"type": ["number", "null"]},
                    "unit": {
                        "type": ["string", "null"],
                        "enum": ["g", "kg", "ml", "l", "pcs", "portion", None],
                    },
                    "portion": {"type": ["string", "null"]},
                    "grams_each": {"type": ["number", "null"]},
                },
                "required": ["food", "qty", "unit", "portion", "grams_each"],
            },
        }
    },
    "required": ["items"],
}

# Asked again only when a phrase came back with no foods. The model sometimes closes the list at
# once: «на вечерю буріто», «шаурма», «two eggs and a banana» came back empty (2026-12-10), and
# the chat could only say it did not understand. Not asked first: with it, «яєчня: півтора яйця,
# ковбаса 25 грам» became яєчня instead of its parts.
AT_LEAST_ONE: dict[str, Any] = {
    **SCHEMA,
    "properties": {"items": {**SCHEMA["properties"]["items"], "minItems": 1}},
}
# What a phrase's answer depends on (its version): both schemas.
PARSE_SCHEMAS = {"items": SCHEMA, "if_empty": AT_LEAST_ONE}

# Rules come from the Phase 6 benchmark: each line fixes a mistake the models made.
SYSTEM = """You split a Ukrainian food diary phrase into foods. Reply with JSON only.
- items: one per food. Whatever comes after «з», «із», «зі» is a separate food: «кава з молоком» → кава, молоко; «тости з маслом» → тост, масло; «канапка з сиром» → канапка, сир. But a food with its describing words is one: «йогурт грецький», «хліб житній», «куряча грудка», «сир кисломолочний». Words naming the meal («на обід», «снідала», «перекус») are not foods. A dish described by what it was made of is not a food itself, only its parts are: «яєчня: півтора яйця, ковбаса 25 грам» → яйце, ковбаса (no яєчня). Each food once: one item per food that was said.
- food: the food name in Ukrainian, nominative case, singular, lower case («яйця» → «яйце», «вівсянкою» → «вівсянка», «курячої грудки» → «куряча грудка», «ковбасою із курки» → «ковбаса з курки»). Keep the word that was said, only change its ending: «печериці» stays «печериці». A brand or maker said with a food stays in its name, after the food: «дві сосиски від Кракуса» → «сосиска кракус», «йогурт Данон» → «йогурт данон».
- qty: the number said, digits or words («два» → 2, «пів» → 0.5, «півтора» → 1.5, «сто п'ятдесят» → 150), or null if none. The number may come after the unit: «грам сто п'ятдесят» → 150 g. «50 грам» is 50, not 0.5. A number with a unit belongs to the food named just before it: «ковбаса, 25 грам, печериці 35 грам» → ковбаса 25 g, печериці 35 g; «тостовий хліб та ковбаса куряча 14 грам» → хліб with no number, ковбаса куряча 14 g.
- unit: g, kg, ml, l, pcs (pieces, «шт», counted things like яйця or банани), portion, or null.
- portion: a named portion (склянка, тарілка, ложка, чашка, шматок, скибка (also misheard as «скипка», «скіпка»), жменя) in nominative; then unit is portion and qty is 1 unless another number is said («тарілку борщу» → food борщ, qty 1, portion тарілка; «склянка молока» → food молоко, portion склянка). «ложка меду» is a portion, not ml. Otherwise portion is null.
- grams_each: your estimate of the weight in grams of one piece or one portion as usually eaten in Ukraine: тост 30, скибка хліба 30, тостовий хліб 30, яйце 55, сосиска 45, канапка 60, банан 120, яблуко 180, котлета 100, склянка 250, тарілка борщу 300, ложка меду 10. For a food added to another one, the amount added: масло на тост 5, молоко в каву 30. Give it for every food whose unit is pcs, portion or null, also when no number was said («бульдак» → 100, «масло» with тости → 15). Null only when unit is g, kg, ml or l.
- Ignore filler words («ну», «е-е», «десь», «приблизно», «такий»). Never add a food that was not said."""


# «грам 150» → «150 грам»: the models read a number after the unit as a count (1 шт).
_UNIT_THEN_NUMBER = re.compile(
    r"\b(грам\w*|гр|г|кілограм\w*|кг|мілілітр\w*|мл|літр\w*|л)\.?\s+(\d+(?:[.,]\d+)?)(?!\s*(?:г|гр|грам|мл|кг|л)\b)",
    re.IGNORECASE,
)


def normalize(text: str) -> str:
    text = " ".join(text.lower().split())
    return _UNIT_THEN_NUMBER.sub(r"\2 \1", text)


_UNIT_WORD = re.compile(r"^(грам\w*|гр|г|кілограм\w*|кг|мілілітр\w*|мл|літр\w*|л)\.?$")


# A portion word the model sometimes lists as a food («хліб, одна скипка» → хліб, скипка).
_PORTION_WORD = re.compile(
    r"^(скибк\w*|скипк\w*|скіпк\w*|шматок|шматк\w*|склянк\w*|тарілк\w*|ложк\w*|чашк\w*|жмен\w*)$"
)


def merge_stray_units(items: list[ParsedItem]) -> list[ParsedItem]:
    """«йогурт, грам сто п'ятдесят» sometimes comes back as foods «йогурт» and «грам» (150 g),
    «хліб, одна скипка» as «хліб» and «скипка»: the amount belongs to the food before it."""
    merged: list[ParsedItem] = []
    for item in items:
        prev = merged[-1] if merged else None
        if (
            _UNIT_WORD.match(item.food.strip())
            and item.qty is not None
            and prev
            and prev.qty is None
        ):
            merged[-1] = prev.model_copy(
                update={"qty": item.qty, "unit": item.unit, "portion": None, "grams_each": None}
            )
        elif _PORTION_WORD.match(item.food.strip()) and prev and prev.qty is None:
            portion = "скибка" if item.food.strip()[:3] in ("ски", "скі") else item.food.strip()
            merged[-1] = prev.model_copy(
                update={
                    "qty": item.qty or 1,
                    "unit": "portion",
                    "portion": portion,
                    "grams_each": item.grams_each,
                }
            )
        elif _PORTION_WORD.match(item.food.strip()):
            continue  # a portion of nothing said: drop it rather than search for «скипка»
        else:
            merged.append(item)
    return merged


class LlmClient:
    def __init__(self, settings: Settings, transport: httpx.BaseTransport | None = None):
        self._settings = settings
        self._http = httpx.Client(timeout=settings.llm_timeout_s, transport=transport)

    def version(self, system: str = SYSTEM, schema: dict[str, Any] = PARSE_SCHEMAS) -> str:
        """The prompt's version (app/modules/ai/version.py); phrase parsing by default."""
        return prompt_version(self._settings.llm_model, system, schema)

    def foods(self, user: str) -> dict[str, Any]:
        """The foods of a phrase (`user`: «Фраза: …»), asked again when none came back."""
        answer = self.chat_json(SYSTEM, user, SCHEMA)
        if not answer.get("items"):
            answer = self.chat_json(SYSTEM, user, AT_LEAST_ONE)
        return answer

    def parse(self, text: str) -> list[ParsedItem]:
        answer = self.foods(f"Фраза: {normalize(text)}")
        try:
            return merge_stray_units(_Answer.model_validate(answer).items)
        except ValidationError as exc:
            log.warning("Ollama answer is not usable: %s", exc)
            raise AiUnavailable("bad answer from the model") from exc

    def chat_json(
        self,
        system: str,
        user: str,
        schema: dict[str, Any],
        num_ctx: int = 4096,  # one size for every prompt: a new size reloads the model
        num_predict: int = 800,
    ) -> dict[str, Any]:
        """One system + user message; the answer is constrained to `schema` and parsed."""
        body = {
            "model": self._settings.llm_model,
            "stream": False,
            "think": False,
            "format": schema,
            "keep_alive": -1,  # stay in memory: loading takes ~30 s on this CPU
            "options": {"temperature": 0, "num_ctx": num_ctx, "num_predict": num_predict},
            "messages": [
                {"role": "system", "content": system},
                {"role": "user", "content": user},
            ],
        }
        try:
            resp = self._http.post(f"{self._settings.ollama_url}/api/chat", json=body)
        except httpx.HTTPError as exc:
            log.warning("Ollama request failed: %s", exc)
            raise AiUnavailable(str(exc)) from exc
        if resp.status_code != 200:
            log.warning("Ollama returned HTTP %s: %s", resp.status_code, resp.text[:200])
            raise AiUnavailable(f"HTTP {resp.status_code}")
        try:
            answer = json.loads(resp.json()["message"]["content"])
        except (ValueError, KeyError, TypeError) as exc:
            log.warning("Ollama answer is not usable: %s", exc)
            raise AiUnavailable("bad answer from the model") from exc
        if not isinstance(answer, dict):
            raise AiUnavailable("bad answer from the model")
        return answer


@lru_cache
def get_llm_client() -> LlmClient:
    return LlmClient(get_settings())
