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
from pydantic import BaseModel, Field, ValidationError

from app.ai import AiUnavailable
from app.config import Settings, get_settings

log = logging.getLogger(__name__)

Unit = Literal["g", "kg", "ml", "l", "pcs", "portion"]


class ParsedItem(BaseModel):
    food: str = Field(min_length=1, max_length=100)
    qty: float | None = Field(default=None, gt=0, le=100_000)
    unit: Unit | None = None
    portion: str | None = Field(default=None, max_length=50)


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
                },
                "required": ["food", "qty", "unit", "portion"],
            },
        }
    },
    "required": ["items"],
}

# Rules come from the Phase 6 benchmark: each line fixes a mistake the models made.
SYSTEM = """You split a Ukrainian food diary phrase into foods. Reply with JSON only.
- items: one per food. «кава з молоком» is two foods, but a food with its describing words is one: «йогурт грецький», «хліб житній», «куряча грудка», «сир кисломолочний». Words naming the meal («на обід», «снідала», «перекус») are not foods.
- food: the food name in Ukrainian, nominative case, singular, lower case («яйця» → «яйце», «вівсянкою» → «вівсянка», «курячої грудки» → «куряча грудка»).
- qty: the number said, digits or words («два» → 2, «пів» → 0.5, «півтора» → 1.5, «сто п'ятдесят» → 150), or null if none. The number may come after the unit: «грам сто п'ятдесят» → 150 g. «50 грам» is 50, not 0.5.
- unit: g, kg, ml, l, pcs (pieces, «шт», counted things like яйця or банани), portion, or null.
- portion: a named portion (склянка, тарілка, ложка, чашка, шматок, скибка, жменя) in nominative; then unit is portion and qty is 1 unless another number is said («тарілку борщу» → qty 1, portion тарілка). «ложка меду» is a portion, not ml. Otherwise portion is null.
- Ignore filler words («ну», «е-е», «десь», «приблизно», «такий»). Never add a food that was not said."""


# «грам 150» → «150 грам»: the models read a number after the unit as a count (1 шт).
_UNIT_THEN_NUMBER = re.compile(
    r"\b(грам\w*|гр|г|кілограм\w*|кг|мілілітр\w*|мл|літр\w*|л)\.?\s+(\d+(?:[.,]\d+)?)(?!\s*(?:г|гр|грам|мл|кг|л)\b)",
    re.IGNORECASE,
)


def normalize(text: str) -> str:
    text = " ".join(text.lower().split())
    return _UNIT_THEN_NUMBER.sub(r"\2 \1", text)


class LlmClient:
    def __init__(self, settings: Settings, transport: httpx.BaseTransport | None = None):
        self._settings = settings
        self._http = httpx.Client(timeout=settings.llm_timeout_s, transport=transport)

    def parse(self, text: str) -> list[ParsedItem]:
        body = {
            "model": self._settings.llm_model,
            "stream": False,
            "think": False,
            "format": SCHEMA,
            "keep_alive": -1,  # stay in memory: loading takes ~30 s on this CPU
            "options": {"temperature": 0, "num_ctx": 2048, "num_predict": 400},
            "messages": [
                {"role": "system", "content": SYSTEM},
                {"role": "user", "content": f"Фраза: {normalize(text)}"},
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
            content = resp.json()["message"]["content"]
            return _Answer.model_validate(json.loads(content)).items
        except (ValueError, KeyError, TypeError, ValidationError) as exc:
            log.warning("Ollama answer is not usable: %s", exc)
            raise AiUnavailable("bad answer from the model") from exc


@lru_cache
def get_llm_client() -> LlmClient:
    return LlmClient(get_settings())
