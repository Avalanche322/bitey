"""Phrase parsing and speech (docs/adr/0008-local-llm-and-whisper.md)."""

from typing import Annotated, Literal

from pydantic import (
    BaseModel,
    ConfigDict,
    Field,
    StringConstraints,
)

Meal = Literal["breakfast", "lunch", "dinner", "snack"]


class ParseRequest(BaseModel):
    text: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=300)]


class ParsedItemRead(BaseModel):
    model_config = ConfigDict(json_schema_serialization_defaults_required=True)

    food: str
    qty: float | None
    unit: Literal["g", "kg", "ml", "l", "pcs", "portion"] | None
    portion: str | None
    grams_each: float | None = None


class ParseResponse(BaseModel):
    items: list[ParsedItemRead]


class TranscribeResponse(BaseModel):
    text: str


class ActRequest(BaseModel):
    text: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=300)]
    # The names of the day's entries: the foods a change or a removal may name. The phone sends
    # them, as entries not synced yet count too; a long day is cut, not refused.
    entries: Annotated[
        list[Annotated[str, StringConstraints(max_length=200)]], Field(max_length=200)
    ] = []


class ProductValuesRead(BaseModel):
    model_config = ConfigDict(json_schema_serialization_defaults_required=True)

    name: str
    kcal_100g: float
    protein_100g: float | None
    fat_100g: float | None
    carbs_100g: float | None


class RepeatChangeRead(BaseModel):
    """Another amount for one food of a repeated meal: named in `target`, or found by the amount
    it had (`old_qty`, in `unit`) when no food was named."""

    model_config = ConfigDict(json_schema_serialization_defaults_required=True)

    target: str | None
    old_qty: float | None
    qty: float
    unit: Literal["g", "kg", "ml", "l", "pcs", "portion"] | None
    grams_each: float | None


class ActResponse(BaseModel):
    """What the message asks for. Fields the action does not use are null (items empty)."""

    model_config = ConfigDict(json_schema_serialization_defaults_required=True)

    action: Literal[
        "add_food", "edit_entry", "remove_entry", "repeat_meal", "new_product", "new_dish"
    ]
    meal: Meal | None
    items: list[ParsedItemRead]
    target: str | None
    qty: float | None
    unit: Literal["g", "kg", "ml", "l", "pcs", "portion"] | None
    grams_each: float | None
    # repeat_meal: the meal `days_ago` days before the chat's day, logged again into `meal`
    # (null: the same one), with other amounts for the foods in `changes`.
    days_ago: int | None
    from_meal: Meal | None
    changes: list[RepeatChangeRead]
    product: ProductValuesRead | None
    dish_name: str | None
    cooked_weight_g: float | None
