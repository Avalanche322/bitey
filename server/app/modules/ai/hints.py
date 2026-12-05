"""My food names, given to the models so they spell foods the way my catalog does."""

import uuid

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.modules.foods import models


def my_food_names(session: Session, user_id: uuid.UUID, limit: int) -> list[str]:
    """Favourites first, then the most recently changed products, aliases and recipes."""
    rows: list[tuple[str, bool, object]] = []
    for model, column in (
        (models.Product, models.Product.name),
        (models.Recipe, models.Recipe.name),
    ):
        stmt = select(column, model.is_favorite, model.updated_at).where(
            model.user_id == user_id, model.deleted_at.is_(None)
        )
        rows.extend(session.execute(stmt).all())
    alias_stmt = select(models.ProductAlias.alias, models.ProductAlias.updated_at).where(
        models.ProductAlias.user_id == user_id, models.ProductAlias.deleted_at.is_(None)
    )
    rows.extend((alias, False, updated) for alias, updated in session.execute(alias_stmt).all())
    rows.sort(key=lambda r: (not r[1], -r[2].timestamp()))  # type: ignore[attr-defined]

    names: list[str] = []
    seen: set[str] = set()
    for name, _, _ in rows:
        key = " ".join(name.lower().split())
        if key and key not in seen:
            seen.add(key)
            names.append(name.strip())
        if len(names) >= limit:
            break
    return names
