"""Register, sign in and the user (docs/adr/0007-accounts-and-auth.md)."""

import uuid
from datetime import datetime
from typing import Annotated, Any

from pydantic import (
    BaseModel,
    BeforeValidator,
    ConfigDict,
    Field,
    StringConstraints,
)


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
