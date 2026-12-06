"""recipe values per 100 g: a dish without ingredients

Revision ID: 0010
Revises: 0009
Create Date: 2026-12-06

A dish can be just a name and its values per 100 g, typed from a menu or a label, without
ingredients. With ingredients the values stay NULL and are counted from them, as before.
"""

from collections.abc import Sequence

import sqlalchemy as sa

from alembic import op

revision: str = "0010"
down_revision: str | None = "0009"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

COLUMNS = ("kcal_100g", "protein_100g", "fat_100g", "carbs_100g", "fiber_100g")


def upgrade() -> None:
    for name in COLUMNS:
        op.add_column("recipes", sa.Column(name, sa.Float(), nullable=True))
    op.create_check_constraint(
        op.f("ck_recipes_values_100g"),
        "recipes",
        "(kcal_100g IS NULL AND protein_100g IS NULL AND fat_100g IS NULL"
        " AND carbs_100g IS NULL AND fiber_100g IS NULL)"
        " OR (kcal_100g IS NOT NULL AND kcal_100g >= 0 AND COALESCE(protein_100g, 0) >= 0"
        " AND COALESCE(fat_100g, 0) >= 0 AND COALESCE(carbs_100g, 0) >= 0"
        " AND COALESCE(fiber_100g, 0) >= 0)",
    )


def downgrade() -> None:
    op.drop_constraint(op.f("ck_recipes_values_100g"), "recipes", type_="check")
    for name in reversed(COLUMNS):
        op.drop_column("recipes", name)
