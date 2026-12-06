"""Phrase parsing and speech (docs/adr/0008-local-llm-and-whisper.md)."""

from typing import Annotated, Literal

from pydantic import (
    BaseModel,
    ConfigDict,
    StringConstraints,
)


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
