"""Schema building blocks for synced tables: each resource declares its fields once and
gets create / update / read / sync-row schemas from them. Validation mirrors the CHECK
constraints in the models, so clients get a 422 with a clear message instead of a
database error."""

import uuid
from datetime import datetime
from typing import Any, Optional

from pydantic import (
    AwareDatetime,
    BaseModel,
    ConfigDict,
    Field,
    create_model,
)

NonNegative = Field(ge=0)
Positive = Field(gt=0)


class Fields(BaseModel):
    model_config = ConfigDict(extra="forbid")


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


def sync_row_schema(fields: type[BaseModel]) -> type[BaseModel]:
    return create_model(
        f"{fields.__name__.removesuffix('Fields')}SyncRow", __base__=(fields, SyncRow)
    )
