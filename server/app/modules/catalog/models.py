"""Open Food Facts cache on the server (docs/adr/0004-open-food-facts-api.md)."""

from datetime import datetime
from typing import Any

from sqlalchemy import DateTime, Float, Integer, SmallInteger, Text
from sqlalchemy.dialects.postgresql import ARRAY, JSONB
from sqlalchemy.orm import Mapped, mapped_column

from app.core.db import Base, utcnow


class CatalogProduct(Base):
    """Server-side cache of Open Food Facts products (docs/adr/0004-open-food-facts-api.md).

    Not synchronised to the phone: a product becomes "mine" only through adopt, which copies
    it into ``products``.
    """

    __tablename__ = "catalog_products"

    code: Mapped[str] = mapped_column(Text, primary_key=True)  # barcode / OFF code
    name: Mapped[str] = mapped_column(Text)
    name_pl: Mapped[str | None] = mapped_column(Text)
    name_uk: Mapped[str | None] = mapped_column(Text)
    name_en: Mapped[str | None] = mapped_column(Text)
    brand: Mapped[str | None] = mapped_column(Text)
    countries: Mapped[list[str]] = mapped_column(ARRAY(Text), default=list)
    # 0 = Poland, 1 = Ukraine, 2 = other EU, 3 = rest of the world (search ordering).
    country_rank: Mapped[int] = mapped_column(SmallInteger, default=3, index=True)
    # Trigram GIN indexes on lower(name|name_pl|name_uk|brand) live in migration 0002 only
    # (expression indexes); alembic/env.py excludes "*_trgm" indexes from autogenerate.
    kcal_100g: Mapped[float] = mapped_column(Float)
    protein_100g: Mapped[float] = mapped_column(Float, default=0)
    fat_100g: Mapped[float] = mapped_column(Float, default=0)
    carbs_100g: Mapped[float] = mapped_column(Float, default=0)
    fiber_100g: Mapped[float | None] = mapped_column(Float)
    # "100g" or "100ml": OFF stores both under *_100g keys.
    nutrition_per: Mapped[str] = mapped_column(Text, default="100g")
    image_url: Mapped[str | None] = mapped_column(Text)
    fetched_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)


class CatalogQuery(Base):
    """Remembers which search phrases were already sent to OFF, so repeats come from cache."""

    __tablename__ = "catalog_queries"

    query: Mapped[str] = mapped_column(Text, primary_key=True)  # normalised phrase
    result_count: Mapped[int] = mapped_column(Integer)
    fetched_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)


class WebLookup(Base):
    """Finds of «Шукати в інтернеті» (docs/adr/0010-web-search.md), so asking again is instant
    and the LLM is not busy for half a minute. Shared by all users, like the OFF cache.

    query: "q:<normalised words>" or "ean:<barcode>"; items: WebFind dicts, best first."""

    __tablename__ = "web_lookups"

    query: Mapped[str] = mapped_column(Text, primary_key=True)
    items: Mapped[list[dict[str, Any]]] = mapped_column(JSONB, default=list)
    fetched_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)
