"""Fields and schemas of the food log, goals and the profile."""

from datetime import date
from typing import Literal

from pydantic import (
    BaseModel,
    ConfigDict,
    Field,
    ValidationError,
    field_validator,
)

from app.core.schemas import Fields, NonNegative, Positive, Schemas
from app.modules.foods.schemas import ExactlyOneTarget

Meal = Literal["breakfast", "lunch", "dinner", "snack"]
LogSource = Literal["manual", "barcode", "repeat", "voice"]
Sex = Literal["male", "female"]
Activity = Literal["sedentary", "light", "moderate", "active", "very_active"]
WeightGoal = Literal["lose", "maintain", "gain"]


class EntryPart(BaseModel):
    """One product of a dish as eaten, with its values then (the product may change later)."""

    model_config = ConfigDict(extra="forbid")

    product_id: str | None = Field(default=None, max_length=64)
    name: str = Field(min_length=1, max_length=200)
    grams: float = Field(gt=0, le=10_000)
    kcal_100g: float = Field(ge=0, le=1000)
    protein_100g: float = Field(ge=0, le=100)
    fat_100g: float = Field(ge=0, le=100)
    carbs_100g: float = Field(ge=0, le=100)


class EntryParts(BaseModel):
    """What a dish logged once was made of; `cooked_weight_g`: the cooked dish, if weighed."""

    model_config = ConfigDict(extra="forbid")

    items: list[EntryPart] = Field(min_length=1, max_length=50)
    cooked_weight_g: float | None = Field(default=None, gt=0, le=50_000)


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
    # JSON text of EntryParts, kept as the phone wrote it (the phone stores it as text too).
    parts: str | None = Field(default=None, max_length=20_000)

    @field_validator("parts")
    @classmethod
    def _parts_shape(cls, value: str | None) -> str | None:
        if value is not None:
            try:
                EntryParts.model_validate_json(value)
            except ValidationError as exc:
                raise ValueError(f"parts: {exc.errors()[0]['msg']}") from exc
        return value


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
