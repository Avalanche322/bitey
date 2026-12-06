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

    # Accounts (docs/adr/0007-accounts-and-auth.md)
    registration_enabled: bool = Field(
        default=True, description="Allow new accounts from the app. Set false once all exist."
    )
    session_ttl_days: int = 90  # extended on use
    # Login/registration attempts per username and per client address.
    auth_attempts_per_minute: int = 10

    # Browser origins allowed to call the API. Empty in production (the iOS app is not a
    # browser); set only for the web dev preview, e.g. ["http://localhost:8081"].
    cors_origins: list[str] = []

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

    # Phrase parsing and speech (docs/adr/0008-local-llm-and-whisper.md). Both run on the
    # server's CPU, one request at a time; the app waits for them (its own parser is off).
    ollama_url: str = "http://ollama:11434"
    llm_model: str = "qwen3:4b"
    llm_timeout_s: float = 180.0  # a 6-food phrase takes ~55 s on the server's CPU
    whisper_url: str = "http://whisper:8000"
    stt_model: str = "Systran/faster-whisper-small"
    stt_timeout_s: float = 60.0
    # How many of my food names go to the models as hints.
    ai_hint_names: int = 150
    ai_log_days: int = 30  # how long /parse and /transcribe inputs and outputs are kept

    # «Шукати в інтернеті» (docs/adr/0010-web-search.md): SearXNG finds pages, the API reads
    # the values per 100 g from them (schema.org markup, else the LLM).
    searxng_url: str = "http://searxng:8080"
    web_search_per_minute: int = 6
    web_pages: int = 6  # search results opened per lookup
    web_page_timeout_s: float = 8.0
    web_page_max_bytes: int = 2 * 1024 * 1024
    # No new page is given to the LLM after this many seconds of a lookup (the app waits 90).
    web_llm_budget_s: float = 45.0
    web_max_finds: int = 3
    # Text given to the LLM per page: on the server's CPU it reads ~20 characters a second.
    web_window_chars: int = 600
    web_lookup_ttl_days: int = 30  # a lookup that found something is answered from cache
    web_empty_ttl_hours: int = 12  # …and one that found nothing, for this long


@lru_cache
def get_settings() -> Settings:
    return Settings()  # type: ignore[call-arg]  # values come from the environment
