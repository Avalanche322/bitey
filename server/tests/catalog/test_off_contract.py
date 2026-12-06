"""The shared Open Food Facts contract (contracts/off/, docs/adr/0012): the app runs the same
examples in app/src/shared/api/off.contract.test.ts, so both sides behave alike."""

import json

import pytest

from app.core.config import Settings
from app.modules.catalog.off.client import to_search_words
from app.modules.catalog.off.mapper import to_catalog_row
from app.modules.catalog.off.rules import RULES, contracts_dir
from app.modules.catalog.off.translit import latin_variants, to_latin


def _examples(name: str) -> list[dict]:
    return json.loads((contracts_dir() / name).read_text(encoding="utf-8"))


@pytest.mark.parametrize("example", _examples("products.json"), ids=lambda e: e["case"])
def test_product(example):
    assert to_catalog_row(example["raw"]) == example["expected"]


@pytest.mark.parametrize("example", _examples("latin.json"), ids=lambda e: e["text"])
def test_latin(example):
    assert to_latin(example["text"]) == example["latin"]
    assert latin_variants(example["text"]) == example["variants"]


@pytest.mark.parametrize("example", _examples("search-words.json"), ids=lambda e: e["text"])
def test_search_words(example):
    assert to_search_words(example["text"]) == example["words"]


def test_server_limits_default_to_the_shared_ones():
    defaults = Settings.model_fields
    assert defaults["off_search_per_minute"].default == RULES["limits_per_minute"]["search"]
    assert defaults["off_product_per_minute"].default == RULES["limits_per_minute"]["product"]
