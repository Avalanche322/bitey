"""Catalog search and adopt (copy into my products)."""

import uuid
from datetime import datetime
from typing import Literal

from pydantic import (
    BaseModel,
    ConfigDict,
    Field,
    model_validator,
)

from app.core.schemas import Fields, Positive
from app.modules.foods.schemas import PORTION, PRODUCT, PRODUCT_ALIAS


class CatalogProductRead(BaseModel):
    # Defaults are always sent, so the OpenAPI schema (and the app's types) mark them required.
    model_config = ConfigDict(
        from_attributes=True, json_schema_serialization_defaults_required=True
    )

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


class AdoptResponse(BaseModel):
    product: PRODUCT.read  # type: ignore[valid-type]
    aliases: list[PRODUCT_ALIAS.read]  # type: ignore[valid-type]
    portions: list[PORTION.read]  # type: ignore[valid-type]


# ---------- «Шукати в інтернеті» (docs/adr/0010-web-search.md) ----------


class WebSearchRequest(Fields):
    """A product name (as typed or said) or a barcode Open Food Facts doesn't know."""

    q: str | None = Field(default=None, min_length=2, max_length=100)
    barcode: str | None = Field(default=None, pattern=r"^\d{6,14}$")

    @model_validator(mode="after")
    def _one_of(self) -> "WebSearchRequest":
        if (self.q is None) == (self.barcode is None):
            raise ValueError("give either q or barcode")
        return self


class WebFind(BaseModel):
    """Values per 100 g read from one page. Shown with its source; saved only after the
    user checks them in the product form."""

    url: str
    site: str
    title: str
    name: str | None
    brand: str | None
    per: Literal["100g", "100ml"]
    kcal_100g: float
    protein_100g: float
    fat_100g: float
    carbs_100g: float
    fiber_100g: float | None
    # jsonld: schema.org markup on the page; llm: the model read the label table
    method: Literal["jsonld", "llm"]


WebSearchError = Literal["too_many", "search_unavailable", "model_unavailable", "timeout"]


class WebSearchResponse(BaseModel):
    model_config = ConfigDict(json_schema_serialization_defaults_required=True)

    items: list[WebFind]
    source: Literal["web", "cache"]
    # Why nothing could be looked up: search or model unavailable, too many searches.
    error: WebSearchError | None = None
