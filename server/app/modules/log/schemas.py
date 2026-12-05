"""Fields and schemas of the food log, goals and the profile."""

from datetime import date
from typing import Literal

from pydantic import (
    Field,
)

from app.core.schemas import Fields, NonNegative, Positive, Schemas
from app.modules.foods.schemas import ExactlyOneTarget

Meal = Literal["breakfast", "lunch", "dinner", "snack"]
LogSource = Literal["manual", "barcode", "repeat", "voice"]
Sex = Literal["male", "female"]
Activity = Literal["sedentary", "light", "moderate", "active", "very_active"]
WeightGoal = Literal["lose", "maintain", "gain"]


class LogEntryFields(ExactlyOneTarget):
    day: date
    meal: Meal
    name_snapshot: str = Field(min_length=1)
    grams: float = Positive
    kcal: float = NonNegative
    protein: float = NonNegative
    fat: float = NonNegative
    carbs: float = NonNegative
    fiber: float | None = Field(default=None, ge=0)
    source: LogSource = "manual"


class GoalFields(Fields):
    valid_from: date
    kcal: int = Positive
    protein_g: int = NonNegative
    fat_g: int = NonNegative
    carbs_g: int = NonNegative


class ProfileFields(Fields):
    sex: Sex | None = None
    birth_date: date | None = None
    height_cm: float | None = Field(default=None, gt=0)
    weight_kg: float | None = Field(default=None, gt=0)
    activity: Activity | None = None
    goal: WeightGoal | None = None
    rate_kg_week: float | None = Field(default=None, ge=0, le=1)
    target_weight_kg: float | None = Field(default=None, gt=0)


LOG_ENTRY = Schemas(LogEntryFields)
GOAL = Schemas(GoalFields)
PROFILE = Schemas(ProfileFields)
