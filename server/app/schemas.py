"""Request/response schemas. Validation mirrors the CHECK constraints in app/models.py so
clients get a 422 with a clear message instead of a database error."""

import uuid
from datetime import date, datetime
from typing import Annotated, Any, Literal, Optional

from pydantic import (
    AwareDatetime,
    BaseModel,
    BeforeValidator,
    ConfigDict,
    Field,
    StringConstraints,
    create_model,
    model_validator,
)

Meal = Literal["breakfast", "lunch", "dinner", "snack"]
LogSource = Literal["manual", "barcode", "repeat", "voice"]
ProductSource = Literal["manual", "off"]
Sex = Literal["male", "female"]
Activity = Literal["sedentary", "light", "moderate", "active", "very_active"]
WeightGoal = Literal["lose", "maintain", "gain"]

NonNegative = Field(ge=0)
Positive = Field(gt=0)


class _Fields(BaseModel):
    model_config = ConfigDict(extra="forbid")


# ---------- resource fields (shared by create / update / read) ----------


class ProductFields(_Fields):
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
    is_favorite: bool = False


class ProductAliasFields(_Fields):
    product_id: uuid.UUID
    alias: str = Field(min_length=1)


class RecipeFields(_Fields):
    name: str = Field(min_length=1)
    cooked_weight_g: float | None = Field(default=None, gt=0)
    is_favorite: bool = False


class RecipeItemFields(_Fields):
    recipe_id: uuid.UUID
    product_id: uuid.UUID
    raw_grams: float = Positive


class _ExactlyOneTarget(_Fields):
    product_id: uuid.UUID | None = None
    recipe_id: uuid.UUID | None = None

    @model_validator(mode="after")
    def _exactly_one_target(self) -> "_ExactlyOneTarget":
        if (self.product_id is None) == (self.recipe_id is None):
            raise ValueError("exactly one of product_id or recipe_id must be set")
        return self


class PortionFields(_ExactlyOneTarget):
    name: str = Field(min_length=1)
    grams: float = Positive


class LogEntryFields(_ExactlyOneTarget):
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


class GoalFields(_Fields):
    valid_from: date
    kcal: int = Positive
    protein_g: int = NonNegative
    fat_g: int = NonNegative
    carbs_g: int = NonNegative


class ProfileFields(_Fields):
    sex: Sex | None = None
    birth_date: date | None = None
    height_cm: float | None = Field(default=None, gt=0)
    weight_kg: float | None = Field(default=None, gt=0)
    activity: Activity | None = None
    goal: WeightGoal | None = None
    rate_kg_week: float | None = Field(default=None, ge=0, le=1)
    target_weight_kg: float | None = Field(default=None, gt=0)


# ---------- create / update / read builders ----------


class SyncCreate(BaseModel):
    """Client may supply its own id and clock (offline-created rows keep their identity)."""

    id: uuid.UUID | None = None
    updated_at: datetime | None = None


class SyncRead(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    created_at: datetime
    updated_at: datetime
    deleted_at: datetime | None
    server_seq: int


def _create_schema(fields: type[BaseModel]) -> type[BaseModel]:
    return create_model(
        f"{fields.__name__.removesuffix('Fields')}Create", __base__=(fields, SyncCreate)
    )


def _read_schema(fields: type[BaseModel]) -> type[BaseModel]:
    # Built from ORM rows (from_attributes); the database already guarantees the
    # cross-field rules, so the inherited validators always pass here.
    return create_model(
        f"{fields.__name__.removesuffix('Fields')}Read", __base__=(fields, SyncRead)
    )


def _update_schema(fields: type[BaseModel]) -> type[BaseModel]:
    """All fields optional (PATCH). Cross-field rules are enforced by the database."""
    optional: dict[str, Any] = {
        name: (Optional[info.annotation], None)  # noqa: UP045 - needs a runtime type object
        for name, info in fields.model_fields.items()
    }
    optional["updated_at"] = (Optional[datetime], None)  # noqa: UP045
    return create_model(
        f"{fields.__name__.removesuffix('Fields')}Update",
        __config__=ConfigDict(extra="forbid"),
        **optional,
    )


class Schemas:
    def __init__(self, fields: type[BaseModel]):
        self.create = _create_schema(fields)
        self.update = _update_schema(fields)
        self.read = _read_schema(fields)


PRODUCT = Schemas(ProductFields)
PRODUCT_ALIAS = Schemas(ProductAliasFields)
RECIPE = Schemas(RecipeFields)
RECIPE_ITEM = Schemas(RecipeItemFields)
PORTION = Schemas(PortionFields)
LOG_ENTRY = Schemas(LogEntryFields)
GOAL = Schemas(GoalFields)
PROFILE = Schemas(ProfileFields)


# ---------- Open Food Facts catalog ----------


class CatalogProductRead(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    code: str
    name: str
    name_pl: str | None
    name_uk: str | None
    name_en: str | None
    brand: str | None
    countries: list[str]
    country_rank: int
    kcal_100g: float
    protein_100g: float
    fat_100g: float
    carbs_100g: float
    fiber_100g: float | None
    nutrition_per: Literal["100g", "100ml"]
    image_url: str | None
    fetched_at: datetime
    # Set when this OFF product is already one of "my products".
    adopted_product_id: uuid.UUID | None = None


class CatalogSearchResponse(BaseModel):
    items: list[CatalogProductRead]
    source: Literal["off", "cache"]
    # False when OFF was needed but unreachable or rate-limited: results are cache-only.
    off_available: bool


class AdoptPortion(_Fields):
    name: str = Field(min_length=1)
    grams: float = Positive


class AdoptRequest(_Fields):
    """Copy a catalog product into my products, with my own name, aliases and portions."""

    id: uuid.UUID | None = None
    name: str | None = Field(default=None, min_length=1)
    aliases: list[str] = Field(default_factory=list)
    portions: list[AdoptPortion] = Field(default_factory=list)
    is_favorite: bool = False


class AdoptResponse(BaseModel):
    product: PRODUCT.read  # type: ignore[valid-type]
    aliases: list[PRODUCT_ALIAS.read]  # type: ignore[valid-type]
    portions: list[PORTION.read]  # type: ignore[valid-type]


class Health(BaseModel):
    status: Literal["ok"]
    database: Literal["ok"]


# ---------- phrase parsing and speech (docs/adr/0008-local-llm-and-whisper.md) ----------


class ParseRequest(BaseModel):
    text: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=300)]


class ParsedItemRead(BaseModel):
    food: str
    qty: float | None
    unit: Literal["g", "kg", "ml", "l", "pcs", "portion"] | None
    portion: str | None
    grams_each: float | None = None


class ParseResponse(BaseModel):
    items: list[ParsedItemRead]


class TranscribeResponse(BaseModel):
    text: str


# ---------- sync (docs/adr/0002-offline-first-sync.md) ----------

SyncTable = Literal[
    "products", "product_aliases", "recipes", "recipe_items", "portions", "log_entries",
    "goals", "profile",
]  # fmt: skip
MAX_PUSH_CHANGES = 500


class SyncRow(BaseModel):
    """Full row state as the client stores it. updated_at is the last-write-wins clock and
    must carry a timezone; server_seq and user_id are accepted (clients echo rows back) but
    ignored: the owner always comes from the session."""

    id: uuid.UUID
    created_at: AwareDatetime | None = None
    updated_at: AwareDatetime
    deleted_at: AwareDatetime | None = None
    server_seq: int | None = None
    user_id: uuid.UUID | None = None


def _sync_row_schema(fields: type[BaseModel]) -> type[BaseModel]:
    return create_model(
        f"{fields.__name__.removesuffix('Fields')}SyncRow", __base__=(fields, SyncRow)
    )


SYNC_ROW_SCHEMAS: dict[str, type[BaseModel]] = {
    "products": _sync_row_schema(ProductFields),
    "product_aliases": _sync_row_schema(ProductAliasFields),
    "recipes": _sync_row_schema(RecipeFields),
    "recipe_items": _sync_row_schema(RecipeItemFields),
    "portions": _sync_row_schema(PortionFields),
    "log_entries": _sync_row_schema(LogEntryFields),
    "goals": _sync_row_schema(GoalFields),
    "profile": _sync_row_schema(ProfileFields),
}
SYNC_READ_SCHEMAS: dict[str, type[BaseModel]] = {
    "products": PRODUCT.read,
    "product_aliases": PRODUCT_ALIAS.read,
    "recipes": RECIPE.read,
    "recipe_items": RECIPE_ITEM.read,
    "portions": PORTION.read,
    "log_entries": LOG_ENTRY.read,
    "goals": GOAL.read,
    "profile": PROFILE.read,
}


class SyncChange(BaseModel):
    """One row of one table. The row is validated per table by the sync service, so a bad
    row is reported in `errors` instead of failing the whole batch."""

    table: SyncTable
    row: dict[str, Any]


class PushRequest(BaseModel):
    changes: list[SyncChange] = Field(max_length=MAX_PUSH_CHANGES)


class PushAccepted(BaseModel):
    table: SyncTable
    id: uuid.UUID
    server_seq: int


class PushError(BaseModel):
    table: SyncTable
    id: str | None
    detail: str


class PushResponse(BaseModel):
    accepted: list[PushAccepted]
    rejected: list[SyncChange]  # stale: the server has a newer version, returned here
    errors: list[PushError]


class PullResponse(BaseModel):
    changes: list[SyncChange]
    cursor: int
    has_more: bool


# ---------- accounts (docs/adr/0007-accounts-and-auth.md) ----------


def _normalize_username(value: Any) -> Any:
    return value.strip().lower() if isinstance(value, str) else value


# Normalized before the pattern check, so "  Olena " registers as "olena".
Username = Annotated[
    str, BeforeValidator(_normalize_username), StringConstraints(pattern=r"^[a-z0-9._-]{3,32}$")
]
DeviceName = Annotated[str, StringConstraints(strip_whitespace=True, max_length=100)]


# Short and simple on purpose: the server is reachable only inside the tailnet (ADR 0007).
PASSWORD_MIN_LENGTH = 4


class RegisterRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    username: Username = Field(description="3–32 characters: a–z, 0–9, dot, dash, underscore")
    password: str = Field(min_length=PASSWORD_MIN_LENGTH, max_length=128)
    device_name: DeviceName | None = None


class LoginRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    username: str = Field(min_length=1, max_length=64)
    password: str = Field(min_length=1, max_length=128)
    device_name: DeviceName | None = None


class UserRead(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    username: str
    created_at: datetime


class AuthResponse(BaseModel):
    token: str = Field(description="Session token: send as `Authorization: Bearer <token>`")
    user: UserRead
