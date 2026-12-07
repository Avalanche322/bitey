"""Fields and schemas of my products, recipes and portions."""

import uuid
from typing import Literal

from pydantic import (
    Field,
    model_validator,
)

from app.core.schemas import Fields, NonNegative, Positive, Schemas

ProductSource = Literal["manual", "off", "web"]


class ProductFields(Fields):
    name: str = Field(min_length=1)
    original_name: str | None = None
    kcal_100g: float = NonNegative
    protein_100g: float = Field(default=0, ge=0)
    fat_100g: float = Field(default=0, ge=0)
    carbs_100g: float = Field(default=0, ge=0)
    fiber_100g: float | None = Field(default=None, ge=0)
    source: ProductSource = "manual"
    barcode: str | None = None
    off_code: str | None = None
    # Where the values were read, for source "web" (docs/adr/0010-web-search.md).
    source_url: str | None = Field(default=None, max_length=2000, pattern=r"^https?://")


class ProductAliasFields(Fields):
    product_id: uuid.UUID
    alias: str = Field(min_length=1)


class RecipeFields(Fields):
    name: str = Field(min_length=1)
    kcal_100g: float = Field(ge=0)
    protein_100g: float = Field(default=0, ge=0)
    fat_100g: float = Field(default=0, ge=0)
    carbs_100g: float = Field(default=0, ge=0)
    fiber_100g: float | None = Field(default=None, ge=0)
    cooked_weight_g: float | None = Field(default=None, gt=0)


class RecipeItemFields(Fields):
    recipe_id: uuid.UUID
    product_id: uuid.UUID
    grams: float = Positive


class ExactlyOneTarget(Fields):
    product_id: uuid.UUID | None = None
    recipe_id: uuid.UUID | None = None

    @model_validator(mode="after")
    def _exactly_one_target(self) -> "ExactlyOneTarget":
        if (self.product_id is None) == (self.recipe_id is None):
            raise ValueError("exactly one of product_id or recipe_id must be set")
        return self


class PortionFields(ExactlyOneTarget):
    name: str = Field(min_length=1)
    grams: float = Positive


PRODUCT = Schemas(ProductFields)
PRODUCT_ALIAS = Schemas(ProductAliasFields)
RECIPE = Schemas(RecipeFields)
RECIPE_ITEM = Schemas(RecipeItemFields)
PORTION = Schemas(PortionFields)
