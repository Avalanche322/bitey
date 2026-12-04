from datetime import date
from typing import Any

from fastapi import APIRouter, Depends
from sqlalchemy import select, text

from app import models, schemas
from app.api import catalog, sync
from app.api.crud import crud_router
from app.api.deps import SessionDep, require_token

# /health is open (used by Docker healthcheck and to test connectivity); everything else
# needs the bearer token.
health_router = APIRouter(tags=["health"])


@health_router.get("/health", response_model=schemas.Health)
def health(session: SessionDep) -> Any:
    session.execute(text("SELECT 1"))
    return {"status": "ok", "database": "ok"}


api_router = APIRouter(prefix="/api/v1", dependencies=[Depends(require_token)])

_RESOURCES = (
    (models.Product, schemas.PRODUCT, "/products", "products"),
    (models.ProductAlias, schemas.PRODUCT_ALIAS, "/product-aliases", "products"),
    (models.Recipe, schemas.RECIPE, "/recipes", "recipes"),
    (models.RecipeItem, schemas.RECIPE_ITEM, "/recipe-items", "recipes"),
    (models.Portion, schemas.PORTION, "/portions", "portions"),
    (models.LogEntry, schemas.LOG_ENTRY, "/log-entries", "log"),
    (models.Goal, schemas.GOAL, "/goals", "goals"),
    (models.Profile, schemas.PROFILE, "/profile", "profile"),
)


@api_router.get(
    "/log-entries/by-day/{day}", response_model=list[schemas.LOG_ENTRY.read], tags=["log"]
)
def log_entries_for_day(day: date, session: SessionDep) -> Any:
    stmt = (
        select(models.LogEntry)
        .where(models.LogEntry.day == day, models.LogEntry.deleted_at.is_(None))
        .order_by(models.LogEntry.created_at)
    )
    return session.scalars(stmt).all()


for _model, _schemas, _prefix, _tag in _RESOURCES:
    api_router.include_router(crud_router(_model, _schemas, _prefix, _tag))

api_router.include_router(catalog.router)
api_router.include_router(sync.router)
