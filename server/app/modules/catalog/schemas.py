"""Catalog search and adopt (copy into my products)."""

import uuid
from datetime import datetime
from typing import Literal

from pydantic import (
    BaseModel,
    ConfigDict,
    Field,
)

from app.core.schemas import Fields, Positive
from app.modules.foods.schemas import PORTION, PRODUCT, PRODUCT_ALIAS


class CatalogProductRead(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    code: str
    name: str
    name_pl: str | None
    name_uk: str | None
    name_en: str | None
    brand: str | None
    countries: list[str]
    country_rank: int
    kcal_100g: float
    protein_100g: float
    fat_100g: float
    carbs_100g: float
    fiber_100g: float | None
    nutrition_per: Literal["100g", "100ml"]
    image_url: str | None
    fetched_at: datetime
    # Set when this OFF product is already one of "my products".
    adopted_product_id: uuid.UUID | None = None


class CatalogSearchResponse(BaseModel):
    items: list[CatalogProductRead]
    source: Literal["off", "cache"]
    # False when OFF was needed but unreachable or rate-limited: results are cache-only.
    off_available: bool


class AdoptPortion(Fields):
    name: str = Field(min_length=1)
    grams: float = Positive


class AdoptRequest(Fields):
    """Copy a catalog product into my products, with my own name, aliases and portions."""

    id: uuid.UUID | None = None
    name: str | None = Field(default=None, min_length=1)
    aliases: list[str] = Field(default_factory=list)
    portions: list[AdoptPortion] = Field(default_factory=list)
    is_favorite: bool = False


class AdoptResponse(BaseModel):
    product: PRODUCT.read  # type: ignore[valid-type]
    aliases: list[PRODUCT_ALIAS.read]  # type: ignore[valid-type]
    portions: list[PORTION.read]  # type: ignore[valid-type]
