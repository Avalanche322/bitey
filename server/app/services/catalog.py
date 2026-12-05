"""Catalog: Open Food Facts behind a Postgres cache (docs/adr/0004-open-food-facts-api.md)."""

import uuid
from collections.abc import Iterable, Sequence
from datetime import timedelta
from typing import Any

from fastapi import HTTPException, status
from sqlalchemy import func, or_, select
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.orm import Session

from app.config import get_settings
from app.db.base import utcnow
from app.models import (
    CatalogProduct,
    CatalogQuery,
    Portion,
    Product,
    ProductAlias,
)
from app.off.client import OffClient, OffUnavailable, to_search_words
from app.off.mapper import to_catalog_row
from app.off.translit import latin_variants
from app.schemas import AdoptRequest

MIN_QUERY_LENGTH = 2
# Name search shows products sold in Poland only (country_rank 0, see off/mapper.py). The cache
# also holds products of other countries, from barcodes and from earlier, wider searches.
POLAND = 0
SIMILARITY_THRESHOLD = 0.3
_UPSERT_COLUMNS = (
    "name", "name_pl", "name_uk", "name_en", "brand", "countries", "country_rank", "kcal_100g",
    "protein_100g", "fat_100g", "carbs_100g", "fiber_100g", "nutrition_per", "image_url",
    "fetched_at",
)  # fmt: skip


def normalize_query(text: str) -> str:
    return to_search_words(text).lower()


def _upsert(session: Session, rows: Sequence[dict[str, Any]]) -> None:
    if not rows:
        return
    now = utcnow()
    values = [{**row, "fetched_at": now} for row in rows]
    stmt = insert(CatalogProduct).values(values)
    stmt = stmt.on_conflict_do_update(
        index_elements=[CatalogProduct.code],
        set_={col: getattr(stmt.excluded, col) for col in _UPSERT_COLUMNS},
    )
    session.execute(stmt)


def _map_unique(raw_items: Iterable[dict[str, Any]]) -> list[dict[str, Any]]:
    rows: dict[str, dict[str, Any]] = {}
    for raw in raw_items:
        row = to_catalog_row(raw)
        if row is not None and row["code"] not in rows:
            rows[row["code"]] = row
    return list(rows.values())


def _adopted_ids(
    session: Session, user_id: uuid.UUID, codes: Sequence[str]
) -> dict[str, uuid.UUID]:
    """The catalog is shared; "already in my products" is per user."""
    if not codes:
        return {}
    stmt = select(Product.off_code, Product.id).where(
        Product.user_id == user_id, Product.off_code.in_(codes), Product.deleted_at.is_(None)
    )
    return {code: pid for code, pid in session.execute(stmt).all() if code is not None}


def _as_dict(product: CatalogProduct) -> dict[str, Any]:
    return {c.key: getattr(product, c.key) for c in CatalogProduct.__table__.columns}


def _with_adopted(
    session: Session, user_id: uuid.UUID, products: Sequence[CatalogProduct]
) -> list[dict[str, Any]]:
    adopted = _adopted_ids(session, user_id, [p.code for p in products])
    return [{**_as_dict(p), "adopted_product_id": adopted.get(p.code)} for p in products]


def _mentions(product: CatalogProduct, query: str) -> bool:
    text = " ".join(
        filter(None, (product.name, product.name_pl, product.name_uk, product.brand))
    ).lower()
    return all(word in text for word in query.split())


def _search_cache(session: Session, query: str, limit: int) -> list[CatalogProduct]:
    pattern = f"%{query}%"
    names = (CatalogProduct.name, CatalogProduct.name_pl, CatalogProduct.name_uk,
             CatalogProduct.brand)  # fmt: skip
    similarity = func.greatest(
        *(func.similarity(func.lower(func.coalesce(col, "")), query) for col in names)
    )
    stmt = (
        select(CatalogProduct)
        .where(
            CatalogProduct.country_rank == POLAND,
            or_(
                *(func.lower(col).like(pattern) for col in names),
                similarity > SIMILARITY_THRESHOLD,
            ),
        )
        .order_by(similarity.desc(), CatalogProduct.name)
        .limit(limit)
    )
    return list(session.scalars(stmt))


# A Cyrillic query with fewer hits than this is also searched in Latin letters: imported
# products are named that way in OFF («бульдак» finds nothing, «buldak» finds Samyang).
ENOUGH_HITS = 5
# While a name is being typed the app searches each pause («пе», «печ», «пече»…). Short
# beginnings are not worth extra OFF requests in Latin letters (10 a minute in all).
MIN_LATIN_LENGTH = 4


def _lookup(
    session: Session, off: OffClient, query: str, limit: int, call_off: bool
) -> tuple[list[CatalogProduct], str, bool]:
    """One query string: fresh cache, otherwise OFF, otherwise stale cache.

    Returns (products, source, off_available)."""
    ttl = timedelta(hours=get_settings().catalog_query_ttl_hours)
    remembered = session.get(CatalogQuery, query)
    if remembered is not None and remembered.fetched_at > utcnow() - ttl:
        return _search_cache(session, query, limit), "cache", True
    if not call_off:
        return _search_cache(session, query, limit), "cache", False

    try:
        hits = off.search(query)
    except OffUnavailable:
        return _search_cache(session, query, limit), "cache", False

    rows = _map_unique(hits)
    _upsert(session, rows)
    session.merge(CatalogQuery(query=query, result_count=len(rows), fetched_at=utcnow()))
    session.commit()

    # Products whose name or brand contains every query word first, then OFF's own order.
    order = {row["code"]: i for i, row in enumerate(rows)}
    stored = session.scalars(
        select(CatalogProduct).where(
            CatalogProduct.code.in_(order), CatalogProduct.country_rank == POLAND
        )
    ).all()
    ranked = sorted(stored, key=lambda p: (not _mentions(p, query), order[p.code]))
    return ranked[:limit], "off", True


def search(
    session: Session,
    user_id: uuid.UUID,
    off: OffClient,
    text: str,
    limit: int,
) -> dict[str, Any]:
    """Products sold in Poland only: I live there. A Cyrillic query that finds little is also
    searched in Latin letters («бульдак» → «buldak»)."""
    query = normalize_query(text)
    if len(query) < MIN_QUERY_LENGTH:
        return {"items": [], "source": "cache", "off_available": True}

    queries = [query]
    latin = latin_variants(query) if len(query) >= MIN_LATIN_LENGTH else []

    found: list[CatalogProduct] = []
    source, off_available = "cache", True
    for i, q in enumerate([*queries, *latin]):
        if i >= len(queries) and len(found) >= ENOUGH_HITS:
            break
        more, more_source, available = _lookup(session, off, q, limit, call_off=off_available)
        off_available = off_available and available
        seen = {p.code for p in found}
        found += [p for p in more if p.code not in seen]
        if more_source == "off":
            source = "off"

    # The query's own hits come first, then the Latin ones.
    return {
        "items": _with_adopted(session, user_id, found[:limit]),
        "source": source,
        "off_available": off_available,
    }


def by_barcode(session: Session, user_id: uuid.UUID, off: OffClient, code: str) -> dict[str, Any]:
    cached = session.get(CatalogProduct, code)
    ttl = timedelta(days=get_settings().catalog_product_ttl_days)
    if cached is not None and cached.fetched_at > utcnow() - ttl:
        return _with_adopted(session, user_id, [cached])[0]

    try:
        raw = off.product(code)
    except OffUnavailable as exc:
        if cached is not None:  # stale is better than nothing
            return _with_adopted(session, user_id, [cached])[0]
        raise HTTPException(
            status.HTTP_503_SERVICE_UNAVAILABLE, "Open Food Facts is unavailable, try later"
        ) from exc

    row = to_catalog_row(raw) if raw is not None else None
    if row is None:
        if cached is not None:
            return _with_adopted(session, user_id, [cached])[0]
        detail = (
            "Barcode not found in Open Food Facts"
            if raw is None
            else "Product has no energy value in Open Food Facts"
        )
        raise HTTPException(status.HTTP_404_NOT_FOUND, detail)

    _upsert(session, [row])
    session.commit()
    product = session.get(CatalogProduct, code, populate_existing=True)
    assert product is not None
    return _with_adopted(session, user_id, [product])[0]


def adopt(session: Session, user_id: uuid.UUID, code: str, request: AdoptRequest) -> dict[str, Any]:
    catalog = session.get(CatalogProduct, code)
    if catalog is None:
        raise HTTPException(
            status.HTTP_404_NOT_FOUND, "Unknown catalog product: search or scan it first"
        )
    existing = _adopted_ids(session, user_id, [code]).get(code)
    if existing is not None:
        raise HTTPException(
            status.HTTP_409_CONFLICT,
            {"message": "Already in my products", "product_id": str(existing)},
        )
    if request.id is not None and session.get(Product, request.id) is not None:
        raise HTTPException(status.HTTP_409_CONFLICT, "Item with this id exists")

    product = Product(
        id=request.id or uuid.uuid4(),
        user_id=user_id,
        name=request.name or catalog.name_uk or catalog.name,
        original_name=catalog.name,
        kcal_100g=catalog.kcal_100g,
        protein_100g=catalog.protein_100g,
        fat_100g=catalog.fat_100g,
        carbs_100g=catalog.carbs_100g,
        fiber_100g=catalog.fiber_100g,
        source="off",
        barcode=code,
        off_code=code,
        is_favorite=request.is_favorite,
    )
    session.add(product)

    unique_aliases = dict.fromkeys(a.strip() for a in request.aliases if a.strip())
    aliases = [
        ProductAlias(user_id=user_id, product_id=product.id, alias=a) for a in unique_aliases
    ]
    portions = [
        Portion(user_id=user_id, product_id=product.id, name=p.name, grams=p.grams)
        for p in request.portions
    ]
    session.add_all([*aliases, *portions])
    session.commit()
    return {"product": product, "aliases": aliases, "portions": portions}
