"""The food log by day, plus CRUD over log entries, goals and the profile."""

from datetime import date
from typing import Any

from fastapi import APIRouter
from sqlalchemy import select

from app.core.deps import SessionDep
from app.modules.auth.deps import CurrentUser
from app.modules.log import models, schemas
from app.modules.sync.crud import crud_router

router = APIRouter()


@router.get("/log-entries/by-day/{day}", response_model=list[schemas.LOG_ENTRY.read], tags=["log"])
def log_entries_for_day(day: date, session: SessionDep, user: CurrentUser) -> Any:
    stmt = (
        select(models.LogEntry)
        .where(
            models.LogEntry.user_id == user.id,
            models.LogEntry.day == day,
            models.LogEntry.deleted_at.is_(None),
        )
        .order_by(models.LogEntry.created_at)
    )
    return session.scalars(stmt).all()


for _model, _schemas, _prefix, _tag in (
    (models.LogEntry, schemas.LOG_ENTRY, "/log-entries", "log"),
    (models.Goal, schemas.GOAL, "/goals", "goals"),
    (models.Profile, schemas.PROFILE, "/profile", "profile"),
):
    router.include_router(crud_router(_model, _schemas, _prefix, _tag))
