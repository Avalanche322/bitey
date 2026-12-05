"""Rows reference parents (product_id, recipe_id) by id. Foreign keys only prove the parent
exists; these checks make sure it also belongs to the same user (docs/adr/0007)."""

import uuid
from collections.abc import Mapping
from typing import Any

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.modules.foods.models import Product, Recipe

_PARENTS = {"product_id": Product, "recipe_id": Recipe}


def foreign_parent(session: Session, user_id: uuid.UUID, values: Mapping[str, Any]) -> str | None:
    """Name of the first parent field that points at another user's row, else None.
    A parent that does not exist at all is left to the foreign key."""
    for field, model in _PARENTS.items():
        parent_id = values.get(field)
        if parent_id is None:
            continue
        owner = session.scalar(select(model.user_id).where(model.id == parent_id))
        if owner is not None and owner != user_id:
            return field
    return None
