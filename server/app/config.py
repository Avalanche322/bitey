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

    # Open Food Facts (docs/adr/0004-open-food-facts-api.md)
    off_search_url: str = "https://search.openfoodfacts.org/search"
    off_product_url: str = "https://world.openfoodfacts.org/api/v2/product"
    off_user_agent: str = "TrakingCalories/0.1 (personal, self-hosted)"
    off_timeout_s: float = 10.0
    # Our own ceilings, below OFF's published limits (search ~10/min, product reads 100/min).
    off_search_per_minute: int = 10
    off_product_per_minute: int = 60
    # A phrase already sent to OFF is answered from cache for this long.
    catalog_query_ttl_hours: int = 24 * 7
    # A cached barcode lookup is refreshed from OFF after this long.
    catalog_product_ttl_days: int = 30


@lru_cache
def get_settings() -> Settings:
    return Settings()  # type: ignore[call-arg]  # values come from the environment
