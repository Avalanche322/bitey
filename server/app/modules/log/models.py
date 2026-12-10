"""The food log, calorie goals and the profile (synced)."""

import uuid
from datetime import date

from sqlalchemy import (
    CheckConstraint,
    Date,
    Float,
    Integer,
    Text,
)
from sqlalchemy.orm import Mapped, mapped_column

from app.core.db import Base, SyncMixin, check_in, deferred_fk
from app.modules.foods.models import EXACTLY_ONE_TARGET

MEALS = ("breakfast", "lunch", "dinner", "snack")
LOG_SOURCES = ("manual", "barcode", "repeat", "voice")
SEXES = ("male", "female")
ACTIVITY_LEVELS = ("sedentary", "light", "moderate", "active", "very_active")
WEIGHT_GOALS = ("lose", "maintain", "gain")


class LogEntry(SyncMixin, Base):
    """One eaten item. Nutrient columns are a snapshot computed by the client
    (docs/adr/0003-calculation-in-client.md), so later product edits don't rewrite history."""

    __tablename__ = "log_entries"
    __table_args__ = (
        CheckConstraint(EXACTLY_ONE_TARGET, name="exactly_one_target"),
        CheckConstraint(check_in("meal", MEALS), name="meal"),
        CheckConstraint(check_in("source", LOG_SOURCES), name="source"),
        CheckConstraint("grams > 0", name="grams_positive"),
    )

    day: Mapped[date] = mapped_column(Date, index=True)
    meal: Mapped[str] = mapped_column(Text)
    product_id: Mapped[uuid.UUID | None] = mapped_column(deferred_fk("products.id"), index=True)
    recipe_id: Mapped[uuid.UUID | None] = mapped_column(deferred_fk("recipes.id"), index=True)
    name_snapshot: Mapped[str] = mapped_column(Text)
    grams: Mapped[float] = mapped_column(Float)
    kcal: Mapped[float] = mapped_column(Float)
    protein: Mapped[float] = mapped_column(Float)
    fat: Mapped[float] = mapped_column(Float)
    carbs: Mapped[float] = mapped_column(Float)
    fiber: Mapped[float | None] = mapped_column(Float)
    source: Mapped[str] = mapped_column(Text, default="manual")
    # A dish made another way this time: its parts as eaten, a JSON snapshot like the values
    # (schemas.EntryParts), so the entry can be changed again later. Null for anything else.
    parts: Mapped[str | None] = mapped_column(Text)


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
        CheckConstraint(f"sex IS NULL OR {check_in('sex', SEXES)}", name="sex"),
        CheckConstraint(
            f"activity IS NULL OR {check_in('activity', ACTIVITY_LEVELS)}", name="activity"
        ),
        CheckConstraint(f"goal IS NULL OR {check_in('goal', WEIGHT_GOALS)}", name="goal"),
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
