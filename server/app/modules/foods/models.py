"""My products, recipes and portions (synced). Schema overview: docs/architecture.md."""

import uuid

from sqlalchemy import (
    CheckConstraint,
    Float,
    Text,
)
from sqlalchemy.orm import Mapped, mapped_column

from app.core.db import Base, SyncMixin, check_in, deferred_fk

# web: values read from a web page and checked by the user (docs/adr/0010-web-search.md)
PRODUCT_SOURCES = ("manual", "off", "web")

# A portion or a log entry points at a product or a recipe, never both.
EXACTLY_ONE_TARGET = "(product_id IS NULL) <> (recipe_id IS NULL)"


class Product(SyncMixin, Base):
    __tablename__ = "products"
    __table_args__ = (
        CheckConstraint(check_in("source", PRODUCT_SOURCES), name="source"),
        CheckConstraint(
            "kcal_100g >= 0 AND protein_100g >= 0 AND fat_100g >= 0 AND carbs_100g >= 0",
            name="nutrients_non_negative",
        ),
    )

    name: Mapped[str] = mapped_column(Text)
    original_name: Mapped[str | None] = mapped_column(Text)
    kcal_100g: Mapped[float] = mapped_column(Float)
    protein_100g: Mapped[float] = mapped_column(Float, default=0)
    fat_100g: Mapped[float] = mapped_column(Float, default=0)
    carbs_100g: Mapped[float] = mapped_column(Float, default=0)
    fiber_100g: Mapped[float | None] = mapped_column(Float)
    source: Mapped[str] = mapped_column(Text, default="manual")
    barcode: Mapped[str | None] = mapped_column(Text, index=True)
    off_code: Mapped[str | None] = mapped_column(Text, index=True)
    # The page the values came from, for source "web".
    source_url: Mapped[str | None] = mapped_column(Text)
    is_favorite: Mapped[bool] = mapped_column(default=False)


class ProductAlias(SyncMixin, Base):
    __tablename__ = "product_aliases"

    product_id: Mapped[uuid.UUID] = mapped_column(deferred_fk("products.id"), index=True)
    alias: Mapped[str] = mapped_column(Text)


class Recipe(SyncMixin, Base):
    __tablename__ = "recipes"
    __table_args__ = (
        CheckConstraint(
            "cooked_weight_g IS NULL OR cooked_weight_g > 0", name="cooked_weight_positive"
        ),
        CheckConstraint(
            "(kcal_100g IS NULL AND protein_100g IS NULL AND fat_100g IS NULL"
            " AND carbs_100g IS NULL AND fiber_100g IS NULL)"
            " OR (kcal_100g IS NOT NULL AND kcal_100g >= 0 AND COALESCE(protein_100g, 0) >= 0"
            " AND COALESCE(fat_100g, 0) >= 0 AND COALESCE(carbs_100g, 0) >= 0"
            " AND COALESCE(fiber_100g, 0) >= 0)",
            name="values_100g",
        ),
    )

    name: Mapped[str] = mapped_column(Text)
    # NULL means "no weight change while cooking": the sum of raw ingredients is used.
    cooked_weight_g: Mapped[float | None] = mapped_column(Float)
    is_favorite: Mapped[bool] = mapped_column(default=False)
    # A dish without ingredients: its values per 100 g, typed by hand (or from a web find).
    # With ingredients these stay NULL and the values are counted from them.
    kcal_100g: Mapped[float | None] = mapped_column(Float)
    protein_100g: Mapped[float | None] = mapped_column(Float)
    fat_100g: Mapped[float | None] = mapped_column(Float)
    carbs_100g: Mapped[float | None] = mapped_column(Float)
    fiber_100g: Mapped[float | None] = mapped_column(Float)


class RecipeItem(SyncMixin, Base):
    __tablename__ = "recipe_items"
    __table_args__ = (CheckConstraint("raw_grams > 0", name="raw_grams_positive"),)

    recipe_id: Mapped[uuid.UUID] = mapped_column(deferred_fk("recipes.id"), index=True)
    product_id: Mapped[uuid.UUID] = mapped_column(deferred_fk("products.id"), index=True)
    raw_grams: Mapped[float] = mapped_column(Float)


class Portion(SyncMixin, Base):
    __tablename__ = "portions"
    __table_args__ = (
        CheckConstraint(EXACTLY_ONE_TARGET, name="exactly_one_target"),
        CheckConstraint("grams > 0", name="grams_positive"),
    )

    product_id: Mapped[uuid.UUID | None] = mapped_column(deferred_fk("products.id"), index=True)
    recipe_id: Mapped[uuid.UUID | None] = mapped_column(deferred_fk("recipes.id"), index=True)
    name: Mapped[str] = mapped_column(Text)
    grams: Mapped[float] = mapped_column(Float)
