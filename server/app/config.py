from functools import lru_cache

from pydantic import Field
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    """Runtime configuration, read from environment variables (see infra/.env.example)."""

    model_config = SettingsConfigDict(env_file=".env", extra="ignore")

    database_url: str = Field(
        default="postgresql+psycopg://calories:calories@localhost:5432/calories",
        description="SQLAlchemy URL of the PostgreSQL database.",
    )
    api_token: str = Field(
        min_length=32,
        description="Bearer token the mobile app must send. Generate with `openssl rand -hex 32`.",
    )


@lru_cache
def get_settings() -> Settings:
    return Settings()  # type: ignore[call-arg]  # values come from the environment
