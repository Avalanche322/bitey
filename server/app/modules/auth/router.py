"""Registration, login, logout (docs/adr/0007-accounts-and-auth.md)."""

from typing import Annotated, Any

from fastapi import APIRouter, Depends, HTTPException, Request, Response, status

from app.core.deps import SessionDep
from app.modules.auth import service as auth
from app.modules.auth.deps import BearerDep, CurrentUser
from app.modules.auth.schemas import AuthResponse, LoginRequest, RegisterRequest, UserRead

router = APIRouter(prefix="/auth", tags=["auth"])

LimiterDep = Annotated[auth.AttemptLimiter, Depends(auth.get_attempt_limiter)]


def _check_rate(limiter: auth.AttemptLimiter, request: Request, username: str) -> None:
    address = request.client.host if request.client else "unknown"
    if not limiter.allow(f"user:{username.strip().lower()}", f"addr:{address}"):
        raise HTTPException(
            status.HTTP_429_TOO_MANY_REQUESTS,
            "Забагато спроб, зачекайте хвилину",
            headers={"Retry-After": "60"},
        )


@router.post("/register", response_model=AuthResponse, status_code=status.HTTP_201_CREATED)
def register(
    body: RegisterRequest, request: Request, session: SessionDep, limiter: LimiterDep
) -> Any:
    _check_rate(limiter, request, body.username)
    token, user = auth.register(session, body)
    return {"token": token, "user": user}


@router.post("/login", response_model=AuthResponse)
def login(body: LoginRequest, request: Request, session: SessionDep, limiter: LimiterDep) -> Any:
    _check_rate(limiter, request, body.username)
    token, user = auth.login(session, body)
    return {"token": token, "user": user}


@router.get("/me", response_model=UserRead)
def me(user: CurrentUser) -> Any:
    return user


@router.post("/logout", status_code=status.HTTP_204_NO_CONTENT)
def logout(_user: CurrentUser, credentials: BearerDep, session: SessionDep) -> Response:
    assert credentials is not None  # current_user already checked it
    auth.logout(session, credentials.credentials)
    return Response(status_code=status.HTTP_204_NO_CONTENT)
