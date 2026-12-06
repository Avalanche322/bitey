"""One «Шукати в інтернеті» lookup: cache, SearXNG, the pages, their values (ADR 0010).

The database connection is not held while pages are read and the model works (up to ~1 min).
"""

import json
import logging
import time
import uuid
from concurrent.futures import ThreadPoolExecutor
from datetime import timedelta
from typing import Any

from sqlalchemy.orm import Session

from app.core.config import get_settings
from app.core.db import utcnow
from app.modules.ai.errors import AiUnavailable
from app.modules.ai.journal import remember
from app.modules.ai.llm import LlmClient
from app.modules.catalog.models import WebLookup
from app.modules.catalog.off.client import to_search_words
from app.modules.catalog.web.client import Page, SearchHit, WebClient, WebUnavailable, site_of
from app.modules.catalog.web.extract import from_markup, from_text
from app.modules.catalog.web.extract import version as extract_version
from app.modules.catalog.web.page import PageText, read_html

log = logging.getLogger(__name__)

BUDGET_SPENT = "time budget spent"


def lookup_key(q: str | None, barcode: str | None) -> str:
    return f"ean:{barcode}" if barcode else f"q:{to_search_words(q or '').lower()}"


def _search_text(q: str | None, barcode: str | None) -> str:
    # "kcal" pulls label tables and calorie sites up, in any language.
    return barcode if barcode else f"{q} kcal"


def _cached(session: Session, key: str) -> list[dict[str, Any]] | None:
    row = session.get(WebLookup, key)
    if row is None:
        return None
    settings = get_settings()
    ttl = (
        timedelta(days=settings.web_lookup_ttl_days)
        if row.items
        else timedelta(hours=settings.web_empty_ttl_hours)
    )
    return row.items if row.fetched_at > utcnow() - ttl else None


def _read_pages(web: WebClient, hits: list[SearchHit]) -> list[tuple[SearchHit, Page]]:
    """The first pages, read at once (each takes up to WEB_PAGE_TIMEOUT_S), in search order."""
    with ThreadPoolExecutor(max_workers=max(1, len(hits))) as pool:
        pages = list(pool.map(web.fetch, [h.url for h in hits]))
    return [(hit, page) for hit, page in zip(hits, pages, strict=True) if page is not None]


def _find(
    llm: LlmClient,
    asked: str,
    pages: list[tuple[SearchHit, PageText, str]],
    started: float,
) -> tuple[list[dict[str, Any]], str | None]:
    """Values from the pages, best first; and why the model stopped, if it did."""
    settings = get_settings()
    finds: list[dict[str, Any]] = []
    sites: set[str] = set()
    seen_values: set[tuple[Any, ...]] = set()
    model_error: str | None = None
    for hit, text, url in pages:
        if len(finds) >= settings.web_max_finds:
            break
        site = site_of(url)
        if site in sites:  # one find per site: its other pages say the same
            continue
        found = from_markup(text)
        if found is None and model_error is None:
            if time.monotonic() - started > settings.web_llm_budget_s:
                model_error = BUDGET_SPENT
                continue
            try:
                found = from_text(llm, asked, text)
            except AiUnavailable as exc:
                model_error = str(exc)
                continue
        if found is None:
            continue
        sites.add(site)
        values = (
            (found["name"] or "").lower(),
            *(found[k] for k in ("kcal_100g", "protein_100g", "fat_100g", "carbs_100g")),
        )
        if values in seen_values:  # a mirror of a page already found (calorie-table.cz/.sk)
            continue
        seen_values.add(values)
        finds.append({**found, "url": url, "site": site, "title": hit.title or text.title})
    return finds, model_error


def search_web(
    session: Session,
    user_id: uuid.UUID,
    web: WebClient,
    llm: LlmClient,
    q: str | None,
    barcode: str | None,
) -> dict[str, Any]:
    key = lookup_key(q, barcode)
    cached = _cached(session, key)
    if cached is not None:
        return {"items": cached, "source": "cache", "error": None}
    session.rollback()  # don't hold a database connection while pages are read

    started = time.monotonic()
    asked = f"штрихкод {barcode}" if barcode else (q or "")
    try:
        hits = web.search(_search_text(q, barcode))
    except WebUnavailable as exc:
        error = f"search: {exc}"
        remember(session, user_id, "web", key, started, error=error, prompt=extract_version(llm))
        error = "too_many" if "rate limit" in str(exc) else "search_unavailable"
        return {"items": [], "source": "web", "error": error}

    settings = get_settings()
    pages = [
        (hit, read_html(page.html), page.url)
        for hit, page in _read_pages(web, hits[: settings.web_pages])
    ]
    if barcode:  # pages that show the barcode itself are surely about this product
        pages.sort(key=lambda p: barcode not in p[1].text and barcode not in p[2])
    finds, model_error = _find(llm, asked, pages, started)

    tried = [{"url": url, "found": any(f["url"] == url for f in finds)} for _, _, url in pages]
    remember(
        session,
        user_id,
        "web",
        key,
        started,
        output=json.dumps({"finds": finds, "pages": tried}, ensure_ascii=False),
        error=f"model: {model_error}" if model_error else None,
        prompt=extract_version(llm),
    )
    if finds or model_error is None:  # a model failure is not "nothing on the web"
        session.merge(WebLookup(query=key, items=finds, fetched_at=utcnow()))
        session.commit()
    error = None
    if not finds and model_error:
        error = "timeout" if model_error == BUDGET_SPENT else "model_unavailable"
    return {"items": finds, "source": "web", "error": error}
