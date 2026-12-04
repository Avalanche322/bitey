"""Database models. Schema overview: docs/architecture.md, «Модель даних»."""

import uuid
from datetime import date

from sqlalchemy import CheckConstraint, Date, Float, ForeignKey, Integer, Text
from sqlalchemy.orm import Mapped, mapped_column

from app.db.base import Base, SyncMixin

MEALS = ("breakfast", "lunch", "dinner", "snack")
LOG_SOURCES = ("manual", "barcode", "repeat", "voice")
PRODUCT_SOURCES = ("manual", "off")
SEXES = ("male", "female")
ACTIVITY_LEVELS = ("sedentary", "light", "moderate", "active", "very_active")


def _in(column: str, values: tuple[str, ...]) -> str:
    quoted = ", ".join(f"'{v}'" for v in values)
    return f"{column} IN ({quoted})"


def _fk(target: str) -> ForeignKey:
    # Deferred, so a sync batch can insert children before parents in one transaction.
    return ForeignKey(target, deferrable=True, initially="DEFERRED")


_EXACTLY_ONE_TARGET = "(product_id IS NULL) <> (recipe_id IS NULL)"


class Product(SyncMixin, Base):
    __tablename__ = "products"
    __table_args__ = (
        CheckConstraint(_in("source", PRODUCT_SOURCES), name="source"),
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
    off_code: Mapped[str | None] = mapped_column(Text)
    is_favorite: Mapped[bool] = mapped_column(default=False)


class ProductAlias(SyncMixin, Base):
    __tablename__ = "product_aliases"

    product_id: Mapped[uuid.UUID] = mapped_column(_fk("products.id"), index=True)
    alias: Mapped[str] = mapped_column(Text)


class Recipe(SyncMixin, Base):
    __tablename__ = "recipes"
    __table_args__ = (
        CheckConstraint(
            "cooked_weight_g IS NULL OR cooked_weight_g > 0", name="cooked_weight_positive"
        ),
    )

    name: Mapped[str] = mapped_column(Text)
    # NULL means "no weight change while cooking": the sum of raw ingredients is used.
    cooked_weight_g: Mapped[float | None] = mapped_column(Float)
    is_favorite: Mapped[bool] = mapped_column(default=False)


class RecipeItem(SyncMixin, Base):
    __tablename__ = "recipe_items"
    __table_args__ = (CheckConstraint("raw_grams > 0", name="raw_grams_positive"),)

    recipe_id: Mapped[uuid.UUID] = mapped_column(_fk("recipes.id"), index=True)
    product_id: Mapped[uuid.UUID] = mapped_column(_fk("products.id"), index=True)
    raw_grams: Mapped[float] = mapped_column(Float)


class Portion(SyncMixin, Base):
    __tablename__ = "portions"
    __table_args__ = (
        CheckConstraint(_EXACTLY_ONE_TARGET, name="exactly_one_target"),
        CheckConstraint("grams > 0", name="grams_positive"),
    )

    product_id: Mapped[uuid.UUID | None] = mapped_column(_fk("products.id"), index=True)
    recipe_id: Mapped[uuid.UUID | None] = mapped_column(_fk("recipes.id"), index=True)
    name: Mapped[str] = mapped_column(Text)
    grams: Mapped[float] = mapped_column(Float)


class LogEntry(SyncMixin, Base):
    """One eaten item. Nutrient columns are a snapshot computed by the client
    (docs/adr/0003-calculation-in-client.md), so later product edits don't rewrite history."""

    __tablename__ = "log_entries"
    __table_args__ = (
        CheckConstraint(_EXACTLY_ONE_TARGET, name="exactly_one_target"),
        CheckConstraint(_in("meal", MEALS), name="meal"),
        CheckConstraint(_in("source", LOG_SOURCES), name="source"),
        CheckConstraint("grams > 0", name="grams_positive"),
    )

    day: Mapped[date] = mapped_column(Date, index=True)
    meal: Mapped[str] = mapped_column(Text)
    product_id: Mapped[uuid.UUID | None] = mapped_column(_fk("products.id"), index=True)
    recipe_id: Mapped[uuid.UUID | None] = mapped_column(_fk("recipes.id"), index=True)
    name_snapshot: Mapped[str] = mapped_column(Text)
    grams: Mapped[float] = mapped_column(Float)
    kcal: Mapped[float] = mapped_column(Float)
    protein: Mapped[float] = mapped_column(Float)
    fat: Mapped[float] = mapped_column(Float)
    carbs: Mapped[float] = mapped_column(Float)
    fiber: Mapped[float | None] = mapped_column(Float)
    source: Mapped[str] = mapped_column(Text, default="manual")


class Goal(SyncMixin, Base):
    __tablename__ = "goals"
    __table_args__ = (
        CheckConstraint(
            "kcal > 0 AND protein_g >= 0 AND fat_g >= 0 AND carbs_g >= 0", name="positive"
        ),
    )

    valid_from: Mapped[date] = mapped_column(Date, index=True)
    kcal: Mapped[int] = mapped_column(Integer)
    protein_g: Mapped[int] = mapped_column(Integer)
    fat_g: Mapped[int] = mapped_column(Integer)
    carbs_g: Mapped[int] = mapped_column(Integer)


class Profile(SyncMixin, Base):
    __tablename__ = "profile"
    __table_args__ = (
        CheckConstraint(f"sex IS NULL OR {_in('sex', SEXES)}", name="sex"),
        CheckConstraint(f"activity IS NULL OR {_in('activity', ACTIVITY_LEVELS)}", name="activity"),
    )

    sex: Mapped[str | None] = mapped_column(Text)
    birth_date: Mapped[date | None] = mapped_column(Date)
    height_cm: Mapped[float | None] = mapped_column(Float)
    weight_kg: Mapped[float | None] = mapped_column(Float)
    activity: Mapped[str | None] = mapped_column(Text)


SYNC_MODELS: tuple[type[SyncMixin], ...] = (
    Product,
    ProductAlias,
    Recipe,
    RecipeItem,
    Portion,
    LogEntry,
    Goal,
    Profile,
)
