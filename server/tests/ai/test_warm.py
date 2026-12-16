"""Warming the chat's model after the server starts (app/modules/ai/warm.py)."""

import json
from typing import Any

import httpx

from app.core.config import get_settings
from app.modules.ai.llm import LlmClient
from app.modules.ai.warm import warm


def _client(replies: list[Any]) -> tuple[LlmClient, list[dict[str, Any]]]:
    asked: list[dict[str, Any]] = []

    def handle(request: httpx.Request) -> httpx.Response:
        asked.append(json.loads(request.content))
        reply = replies.pop(0)
        if isinstance(reply, int):
            return httpx.Response(reply)
        return httpx.Response(200, json={"message": {"content": json.dumps(reply)}})

    return LlmClient(get_settings(), transport=httpx.MockTransport(handle)), asked


FOOD = {"food": "банан", "qty": None, "unit": None, "portion": None, "grams_each": 120}


def test_warm_reads_both_prompts_of_logging_food_and_waits_for_ollama() -> None:
    # Ollama is not up yet, then answers.
    llm, asked = _client([503, {"action": "add_food", "meal": None}, {"items": [FOOD]}])

    assert warm(llm, attempts=3, pause_s=0)

    systems = [a["messages"][0]["content"] for a in asked[1:]]
    assert len(systems) == 2 and systems[0] != systems[1]


def test_warm_gives_up_quietly() -> None:
    llm, asked = _client([503, 503])

    assert not warm(llm, attempts=2, pause_s=0)
    assert len(asked) == 2
