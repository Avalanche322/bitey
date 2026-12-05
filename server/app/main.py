"""The API: each feature lives in app/modules/<feature> (router, service, models, schemas);
app/core holds what they share (config, database, the synced-table building blocks)."""

from typing import Any, Literal

from fastapi import APIRouter, FastAPI
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel
from sqlalchemy import text

from app.core.config import get_settings
from app.core.deps import SessionDep
from app.modules.ai.router import router as ai_router
from app.modules.auth.router import router as auth_router
from app.modules.catalog.router import router as catalog_router
from app.modules.foods.router import router as foods_router
from app.modules.log.router import router as log_router
from app.modules.sync.router import router as sync_router


class Health(BaseModel):
    status: Literal["ok"]
    database: Literal["ok"]


health_router = APIRouter(tags=["health"])


@health_router.get("/health", response_model=Health)
def health(session: SessionDep) -> Any:
    session.execute(text("SELECT 1"))
    return {"status": "ok", "database": "ok"}


# /health and /api/v1/auth/{register,login} are open; every other endpoint takes the
# signed-in user (CurrentUser) and sees only that user's rows (docs/adr/0007).
api_router = APIRouter(prefix="/api/v1")
for _router in (log_router, foods_router, auth_router, catalog_router, ai_router, sync_router):
    api_router.include_router(_router)


def create_app() -> FastAPI:
    app = FastAPI(
        title="Traking Calories API",
        version="0.1.0",
        description="Personal calorie tracker: data, sync and Open Food Facts catalog.",
    )
    origins = get_settings().cors_origins
    if origins:  # development only, see Settings.cors_origins
        app.add_middleware(
            CORSMiddleware,
            allow_origins=origins,
            allow_methods=["GET", "POST", "PATCH", "DELETE"],
            allow_headers=["Authorization", "Content-Type"],
        )
    app.include_router(health_router)
    app.include_router(api_router)
    return app


app = create_app()
