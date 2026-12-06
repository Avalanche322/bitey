"""HTTP client for Open Food Facts.

- Name search: Search-a-licious (search.openfoodfacts.org), full text over the whole world
  database, with nutriments. The v2 product API has no full-text search.
- Barcode lookup: v2 product API (world.openfoodfacts.org/api/v2/product/{code}).

Every failure (rate limit, network, 5xx, bad JSON) becomes `OffUnavailable`, so callers can
fall back to the local cache.
"""

import logging
import re
from functools import lru_cache
from typing import Any

import httpx

from app.core.config import Settings, get_settings
from app.core.ratelimit import TokenBucket
from app.modules.catalog.off.rules import RULES

log = logging.getLogger(__name__)

# Shared with the app: contracts/off/rules.json (docs/adr/0012).
SEARCH_FIELDS = ",".join(RULES["search_fields"])
PRODUCT_FIELDS = ",".join(RULES["product_fields"])
_LANGS: str = RULES["search_langs"]

# Lucene syntax characters; user text is sent as plain words only.
_LUCENE_SPECIAL = re.compile(RULES["lucene_special"])
_BARCODE = re.compile(RULES["barcode_pattern"])


class OffUnavailable(Exception):
    """Open Food Facts could not be asked (rate limit, network, server error)."""


def to_search_words(text: str) -> str:
    """Strip Lucene operators and wildcards (OFF rejects free wildcards)."""
    return " ".join(_LUCENE_SPECIAL.sub(" ", text).split())


def is_barcode(code: str) -> bool:
    return bool(_BARCODE.match(code))


class OffClient:
    def __init__(self, settings: Settings, transport: httpx.BaseTransport | None = None):
        self._settings = settings
        self._http = httpx.Client(
            headers={"User-Agent": settings.off_user_agent},
            timeout=settings.off_timeout_s,
            transport=transport,
        )
        self.search_bucket = TokenBucket(settings.off_search_per_minute)
        self.product_bucket = TokenBucket(settings.off_product_per_minute)

    def search(self, text: str, page_size: int = 40) -> list[dict[str, Any]]:
        words = to_search_words(text)
        if not words:
            return []
        if not self.search_bucket.try_acquire():
            raise OffUnavailable("local search rate limit reached")
        params = {
            # The whole world, no country filter (2026-12-05): imported products and ones whose
            # countries are not filled in are found too.
            "q": words,
            "langs": _LANGS,
            "page_size": str(page_size),
            "fields": SEARCH_FIELDS,
        }
        data = self._get_json(self._settings.off_search_url, params)
        hits = data.get("hits")
        if not isinstance(hits, list):
            raise OffUnavailable(f"unexpected search response: {data.get('errors')}")
        return hits

    def product(self, code: str) -> dict[str, Any] | None:
        """Raw product dict, or None if OFF doesn't know the barcode."""
        if not is_barcode(code):
            return None
        if not self.product_bucket.try_acquire():
            raise OffUnavailable("local product rate limit reached")
        url = f"{self._settings.off_product_url}/{code}"
        data = self._get_json(url, {"fields": PRODUCT_FIELDS}, not_found_ok=True)
        if data.get("status") != 1 or not isinstance(data.get("product"), dict):
            return None
        return data["product"]

    def _get_json(
        self, url: str, params: dict[str, str], not_found_ok: bool = False
    ) -> dict[str, Any]:
        try:
            resp = self._http.get(url, params=params)
        except httpx.HTTPError as exc:
            log.warning("OFF request failed: %s", exc)
            raise OffUnavailable(str(exc)) from exc
        if not_found_ok and resp.status_code == 404:
            return {"status": 0}
        if resp.status_code != 200:
            log.warning("OFF returned HTTP %s for %s", resp.status_code, url)
            raise OffUnavailable(f"HTTP {resp.status_code}")
        try:
            return resp.json()
        except ValueError as exc:
            raise OffUnavailable("invalid JSON from OFF") from exc


@lru_cache
def get_off_client() -> OffClient:
    """Process-wide client, so the rate limit buckets are shared by all requests."""
    return OffClient(get_settings())
