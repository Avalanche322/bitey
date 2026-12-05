"""Generic CRUD router for synchronised tables.

The mobile app mostly talks to the server through /sync (Phase 3); these endpoints exist for
debugging, scripts and admin tasks. Deletes are soft (deleted_at), like everywhere else.
"""

import uuid
from typing import Any

from fastapi import APIRouter, HTTPException, Query, Response, status
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.core.db import SyncMixin, utcnow
from app.core.deps import SessionDep
from app.core.schemas import Schemas
from app.modules.auth.deps import CurrentUser
from app.modules.auth.models import User
from app.modules.sync.ownership import foreign_parent


def _commit(session: Session) -> None:
    try:
        session.commit()
    except IntegrityError as exc:
        session.rollback()
        # Deferred FKs and CHECK constraints surface here (e.g. unknown product_id).
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
            detail=f"Constraint violation: {exc.orig.diag.message_primary}"  # type: ignore[union-attr]
            if getattr(exc.orig, "diag", None)
            else "Constraint violation",
        ) from exc


def _check_parents(session: Session, user: User, values: dict[str, Any]) -> None:
    field = foreign_parent(session, user.id, values)
    if field is not None:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, detail=f"{field}: no such row")


def _get_or_404(
    session: Session, model: type[SyncMixin], user: User, item_id: uuid.UUID, deleted: bool
):
    row = session.get(model, item_id)
    # Another user's row is reported exactly like a missing one.
    if row is None or row.user_id != user.id or (row.deleted_at is not None and not deleted):
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Not found")
    return row


def crud_router(model: type[SyncMixin], schemas: Schemas, prefix: str, tag: str) -> APIRouter:
    router = APIRouter(prefix=prefix, tags=[tag])
    Create, Update, Read = schemas.create, schemas.update, schemas.read  # noqa: N806

    @router.get("", response_model=list[Read])
    def list_items(
        session: SessionDep,
        user: CurrentUser,
        include_deleted: bool = False,
        limit: int = Query(default=100, ge=1, le=1000),
        offset: int = Query(default=0, ge=0),
    ) -> Any:
        stmt = (
            select(model)
            .where(model.user_id == user.id)
            .order_by(model.updated_at.desc(), model.id)
        )
        if not include_deleted:
            stmt = stmt.where(model.deleted_at.is_(None))
        return session.scalars(stmt.limit(limit).offset(offset)).all()

    @router.get("/{item_id}", response_model=Read)
    def get_item(
        item_id: uuid.UUID, session: SessionDep, user: CurrentUser, include_deleted: bool = False
    ) -> Any:
        return _get_or_404(session, model, user, item_id, include_deleted)

    @router.post("", response_model=Read, status_code=status.HTTP_201_CREATED)
    def create_item(body: Create, session: SessionDep, user: CurrentUser) -> Any:  # type: ignore[valid-type]
        data = body.model_dump(exclude_none=True)  # type: ignore[attr-defined]
        if "id" in data and session.get(model, data["id"]) is not None:
            raise HTTPException(status.HTTP_409_CONFLICT, detail="Item with this id exists")
        _check_parents(session, user, data)
        row = model(**data, user_id=user.id)
        session.add(row)
        _commit(session)
        return row

    @router.patch("/{item_id}", response_model=Read)
    def update_item(
        item_id: uuid.UUID,
        body: Update,  # type: ignore[valid-type]
        session: SessionDep,
        user: CurrentUser,
    ) -> Any:
        row = _get_or_404(session, model, user, item_id, deleted=False)
        changes = body.model_dump(exclude_unset=True)  # type: ignore[attr-defined]
        _check_parents(session, user, changes)
        for field, value in changes.items():
            setattr(row, field, value)
        if "updated_at" not in changes or changes["updated_at"] is None:
            row.updated_at = utcnow()
        _commit(session)
        return row

    @router.delete("/{item_id}", status_code=status.HTTP_204_NO_CONTENT)
    def delete_item(item_id: uuid.UUID, session: SessionDep, user: CurrentUser) -> Response:
        row = _get_or_404(session, model, user, item_id, deleted=False)
        row.deleted_at = row.updated_at = utcnow()
        _commit(session)
        return Response(status_code=status.HTTP_204_NO_CONTENT)

    return router
