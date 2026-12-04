"""Sync endpoints for the mobile app (docs/adr/0002-offline-first-sync.md)."""

from typing import Any

from fastapi import APIRouter, Query

from app.api.deps import CurrentUser, SessionDep
from app.schemas import PullResponse, PushRequest, PushResponse
from app.services import sync

router = APIRouter(prefix="/sync", tags=["sync"])


@router.post("/push", response_model=PushResponse)
def push(body: PushRequest, session: SessionDep, user: CurrentUser) -> Any:
    """Apply local changes (last-write-wins by updated_at). Safe to repeat."""
    return sync.push(session, user.id, body.changes)


@router.get("/pull", response_model=PullResponse)
def pull(
    session: SessionDep,
    user: CurrentUser,
    since: int = Query(default=0, ge=0, description="cursor from the previous pull"),
    limit: int = Query(default=500, ge=1, le=1000),
) -> Any:
    """Changes with server_seq > since, oldest first. Repeat with the returned cursor while
    has_more is true."""
    return sync.pull(session, user.id, since, limit)
