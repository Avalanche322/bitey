"""Push / pull of the sync protocol (docs/adr/0002-offline-first-sync.md)."""

import uuid
from typing import Any, Literal

from pydantic import (
    BaseModel,
    Field,
)

SyncTable = Literal[
    "products", "product_aliases", "recipes", "recipe_items", "portions", "log_entries",
    "goals", "profile",
]  # fmt: skip
MAX_PUSH_CHANGES = 500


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
