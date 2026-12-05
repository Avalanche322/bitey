"""Database models. Schema overview: docs/architecture.md, «Модель даних»."""

import uuid
from datetime import date, datetime

from sqlalchemy import (
    CheckConstraint,
    Date,
    DateTime,
    Float,
    ForeignKey,
    Integer,
    SmallInteger,
    Text,
)
from sqlalchemy.dialects.postgresql import ARRAY
from sqlalchemy.orm import Mapped, mapped_column

from app.db.base import Base, SyncMixin, utcnow

MEALS = ("breakfast", "lunch", "dinner", "snack")
LOG_SOURCES = ("manual", "barcode", "repeat", "voice")
PRODUCT_SOURCES = ("manual", "off")
SEXES = ("male", "female")
ACTIVITY_LEVELS = ("sedentary", "light", "moderate", "active", "very_active")
WEIGHT_GOALS = ("lose", "maintain", "gain")
AI_KINDS = ("parse", "transcribe")


def _in(column: str, values: tuple[str, ...]) -> str:
    quoted = ", ".join(f"'{v}'" for v in values)
    return f"{column} IN ({quoted})"


def _fk(target: str) -> ForeignKey:
    # Deferred, so a sync batch can insert children before parents in one transaction.
    return ForeignKey(target, deferrable=True, initially="DEFERRED")


_EXACTLY_ONE_TARGET = "(product_id IS NULL) <> (recipe_id IS NULL)"


# ---------- accounts (docs/adr/0007-accounts-and-auth.md) ----------


class User(Base):
    __tablename__ = "users"
    __table_args__ = (CheckConstraint("username ~ '^[a-z0-9._-]{3,32}$'", name="username_format"),)

    id: Mapped[uuid.UUID] = mapped_column(primary_key=True, default=uuid.uuid4)
    # Stored lower-case, so uniqueness is case-insensitive.
    username: Mapped[str] = mapped_column(Text, unique=True)
    password_hash: Mapped[str] = mapped_column(Text)  # Argon2id
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)


class AuthSession(Base):
    """A signed-in device. Only a SHA-256 of the token is stored."""

    __tablename__ = "sessions"

    id: Mapped[uuid.UUID] = mapped_column(primary_key=True, default=uuid.uuid4)
    user_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("users.id", ondelete="CASCADE"), index=True
    )
    token_hash: Mapped[str] = mapped_column(Text, unique=True)
    device_name: Mapped[str | None] = mapped_column(Text)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)
    last_used_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)
    expires_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))


# ---------- synced tables ----------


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
    off_code: Mapped[str | None] = mapped_column(Text, index=True)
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
        CheckConstraint(f"goal IS NULL OR {_in('goal', WEIGHT_GOALS)}", name="goal"),
        CheckConstraint(
            "rate_kg_week IS NULL OR (rate_kg_week >= 0 AND rate_kg_week <= 1)", name="rate_kg_week"
        ),
        CheckConstraint(
            "target_weight_kg IS NULL OR target_weight_kg > 0", name="target_weight_kg"
        ),
    )

    sex: Mapped[str | None] = mapped_column(Text)
    birth_date: Mapped[date | None] = mapped_column(Date)
    height_cm: Mapped[float | None] = mapped_column(Float)
    weight_kg: Mapped[float | None] = mapped_column(Float)
    activity: Mapped[str | None] = mapped_column(Text)
    # What the personal calorie norm aims for (docs/adr/0009-calorie-norm.md).
    goal: Mapped[str | None] = mapped_column(Text)
    rate_kg_week: Mapped[float | None] = mapped_column(Float)
    target_weight_kg: Mapped[float | None] = mapped_column(Float)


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


class AiRequest(Base):
    """What was sent to the models and what came back, to see why a phrase was misread.

    Kept for AI_LOG_DAYS; not synced to the phone."""

    __tablename__ = "ai_requests"
    __table_args__ = (CheckConstraint(_in("kind", AI_KINDS), name="kind"),)

    id: Mapped[uuid.UUID] = mapped_column(primary_key=True, default=uuid.uuid4)
    user_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("users.id", ondelete="CASCADE"), index=True
    )
    kind: Mapped[str] = mapped_column(Text)
    # parse: the phrase; transcribe: the recording's length and size
    input: Mapped[str] = mapped_column(Text)
    # parse: the items as JSON; transcribe: the text
    output: Mapped[str | None] = mapped_column(Text)
    error: Mapped[str | None] = mapped_column(Text)
    ms: Mapped[int] = mapped_column(Integer)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=utcnow, index=True
    )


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
