"""Offline-first sync: push with last-write-wins, pull by server_seq cursor.

See docs/adr/0002-offline-first-sync.md. Rules:

- Push applies a row only if its updated_at is newer than the stored one. An equal updated_at
  is a repeated push and is acknowledged without a write (idempotent). An older one is
  rejected and the server's current row is returned, so the client can take it.
- Each row is applied in its own savepoint with immediate constraints: one bad row (unknown
  parent, broken CHECK) is reported in `errors` and does not undo the rest of the batch.
- Rows are applied parent tables first, so a batch may contain a product and its portions in
  any order.
- Writers to synced tables are serialized by an advisory lock taken in the server_seq trigger
  (alembic/versions/0003). Pull takes the same lock in shared mode, so it never sees a
  higher server_seq committed while a lower one is still in flight and cursors never skip rows.
- Products, aliases, dishes and portions are one base shared by all users
  (docs/adr/0011-shared-foods.md): anyone may change them, last write wins, and user_id keeps
  who created the row. The diary, goals and profile are private (docs/adr/0007): an id owned
  by someone else is an error, and pull returns only the user's own private rows, so each
  user's cursor has gaps there.
"""

import uuid
from collections.abc import Sequence
from datetime import timedelta
from typing import Any

from pydantic import BaseModel, ValidationError
from sqlalchemy import func, select, text
from sqlalchemy.exc import DataError, IntegrityError
from sqlalchemy.orm import Session

from app.core.db import SyncMixin, utcnow
from app.modules.sync.registry import (
    SHARED_TABLES,
    SYNC_MODELS,
    SYNC_READ_SCHEMAS,
    SYNC_ROW_SCHEMAS,
)
from app.modules.sync.schemas import SyncChange

SYNC_LOCK_KEY = 727001  # keep in sync with alembic/versions/0003_serialize_sync_writes.py
MAX_CLOCK_SKEW = timedelta(minutes=5)

MODELS: dict[str, type[SyncMixin]] = {m.__tablename__: m for m in SYNC_MODELS}  # type: ignore[attr-defined]
_TABLE_ORDER = {name: i for i, name in enumerate(MODELS)}  # parents before children
_NOT_COPIED_ON_UPDATE = {"id", "created_at", "user_id"}  # the creator stays


class _NotYours(Exception):
    """The id of a private row belongs to another user."""


def _read(table: str, row: SyncMixin) -> dict[str, Any]:
    return SYNC_READ_SCHEMAS[table].model_validate(row).model_dump(mode="json")


def _validation_detail(exc: ValidationError) -> str:
    return "; ".join(
        f"{'.'.join(str(p) for p in err['loc']) or 'row'}: {err['msg']}" for err in exc.errors()
    )


def _db_detail(exc: IntegrityError | DataError) -> str:
    diag = getattr(exc.orig, "diag", None)
    message = getattr(diag, "message_primary", None)
    return f"Constraint violation: {message}" if message else "Constraint violation"


def _raw_id(row: dict[str, Any]) -> str | None:
    value = row.get("id")
    return str(value) if value is not None else None


def _apply(
    session: Session, user_id: uuid.UUID, table: str, data: BaseModel
) -> tuple[str, SyncMixin]:
    """Returns ("accepted" | "rejected", the row as now stored)."""
    model = MODELS[table]
    values = data.model_dump(exclude={"server_seq"}) | {"user_id": user_id}
    if values["created_at"] is None:
        del values["created_at"]

    current = session.get(model, values["id"], with_for_update=True, populate_existing=True)
    if current is not None and table not in SHARED_TABLES and current.user_id != user_id:
        raise _NotYours("id is already used by another row")
    if current is None:
        current = model(**values)
        session.add(current)
    elif values["updated_at"] > current.updated_at:
        for field, value in values.items():
            if field not in _NOT_COPIED_ON_UPDATE:
                setattr(current, field, value)
    elif values["updated_at"] < current.updated_at:
        return "rejected", current
    # equal updated_at: the same change pushed again, nothing to write
    session.flush()
    return "accepted", current


def push(
    session: Session, user_id: uuid.UUID, changes: Sequence[SyncChange]
) -> dict[str, list[Any]]:
    accepted: list[dict[str, Any]] = []
    rejected: list[dict[str, Any]] = []
    errors: list[dict[str, Any]] = []
    latest_allowed = utcnow() + MAX_CLOCK_SKEW

    # Make FK and CHECK violations fail at flush, inside the row's savepoint.
    session.execute(text("SET CONSTRAINTS ALL IMMEDIATE"))

    ordered = sorted(enumerate(changes), key=lambda pair: (_TABLE_ORDER[pair[1].table], pair[0]))
    for _, change in ordered:
        table = change.table
        try:
            data = SYNC_ROW_SCHEMAS[table].model_validate(change.row)
        except ValidationError as exc:
            errors.append(
                {"table": table, "id": _raw_id(change.row), "detail": _validation_detail(exc)}
            )
            continue

        row_id = str(data.id)  # type: ignore[attr-defined]
        if data.updated_at > latest_allowed:  # type: ignore[attr-defined]
            errors.append(
                {
                    "table": table,
                    "id": row_id,
                    "detail": "updated_at is in the future: check the device clock",
                }
            )
            continue

        try:
            with session.begin_nested():
                outcome, stored = _apply(session, user_id, table, data)
        except (IntegrityError, DataError) as exc:
            errors.append({"table": table, "id": row_id, "detail": _db_detail(exc)})
            continue
        except _NotYours as exc:
            errors.append({"table": table, "id": row_id, "detail": str(exc)})
            continue

        if outcome == "accepted":
            accepted.append({"table": table, "id": stored.id, "server_seq": stored.server_seq})
        else:
            rejected.append({"table": table, "row": _read(table, stored)})

    session.commit()
    return {"accepted": accepted, "rejected": rejected, "errors": errors}


def pull(session: Session, user_id: uuid.UUID, since: int, limit: int) -> dict[str, Any]:
    # Wait for in-flight writers to commit (see module docstring).
    session.execute(select(func.pg_advisory_xact_lock_shared(SYNC_LOCK_KEY)))

    # The `limit + 1` lowest server_seq of each table contain the global lowest `limit + 1`.
    found: list[tuple[int, str, SyncMixin]] = []
    for table, model in MODELS.items():
        stmt = select(model).where(model.server_seq > since)
        if table not in SHARED_TABLES:
            stmt = stmt.where(model.user_id == user_id)
        stmt = stmt.order_by(model.server_seq).limit(limit + 1)
        found += [(row.server_seq, table, row) for row in session.scalars(stmt)]
    found.sort(key=lambda item: item[0])

    page = found[:limit]
    result = {
        "changes": [{"table": table, "row": _read(table, row)} for _, table, row in page],
        "cursor": page[-1][0] if page else since,
        "has_more": len(found) > limit,
    }
    session.rollback()  # read-only; releases the shared lock right away
    return result
