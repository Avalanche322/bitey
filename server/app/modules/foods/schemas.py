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
    is_favorite: bool = False


class ProductAliasFields(Fields):
    product_id: uuid.UUID
    alias: str = Field(min_length=1)


class RecipeFields(Fields):
    name: str = Field(min_length=1)
    cooked_weight_g: float | None = Field(default=None, gt=0)
    is_favorite: bool = False
    # Values per 100 g of a dish typed by hand, without ingredients; None when counted.
    kcal_100g: float | None = Field(default=None, ge=0)
    protein_100g: float | None = Field(default=None, ge=0)
    fat_100g: float | None = Field(default=None, ge=0)
    carbs_100g: float | None = Field(default=None, ge=0)
    fiber_100g: float | None = Field(default=None, ge=0)

    @model_validator(mode="after")
    def _kcal_with_macros(self) -> "RecipeFields":
        macros = (self.protein_100g, self.fat_100g, self.carbs_100g, self.fiber_100g)
        if self.kcal_100g is None and any(v is not None for v in macros):
            raise ValueError("protein, fat, carbs and fiber per 100 g need kcal_100g")
        return self


class RecipeItemFields(Fields):
    recipe_id: uuid.UUID
    product_id: uuid.UUID
    raw_grams: float = Positive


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
