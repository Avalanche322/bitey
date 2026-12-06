"""Food names of the shared base (docs/adr/0011), given to the models so they spell foods
the way the base does."""

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.modules.foods import models


def food_names(session: Session, limit: int) -> list[str]:
    """The most recently changed products, aliases and recipes first."""
    rows: list[tuple[str, object]] = []
    for model, column in (
        (models.Product, models.Product.name),
        (models.Recipe, models.Recipe.name),
    ):
        stmt = select(column, model.updated_at).where(model.deleted_at.is_(None))
        rows.extend(session.execute(stmt).all())
    alias_stmt = select(models.ProductAlias.alias, models.ProductAlias.updated_at).where(
        models.ProductAlias.deleted_at.is_(None)
    )
    rows.extend(session.execute(alias_stmt).all())
    rows.sort(key=lambda r: -r[1].timestamp())  # type: ignore[attr-defined]

    names: list[str] = []
    seen: set[str] = set()
    for name, _ in rows:
        key = " ".join(name.lower().split())
        if key and key not in seen:
            seen.add(key)
            names.append(name.strip())
        if len(names) >= limit:
            break
    return names
