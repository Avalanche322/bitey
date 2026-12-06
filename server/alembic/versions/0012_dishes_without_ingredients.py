"""dishes without ingredients: drop recipe_items and the cooked weight

Revision ID: 0012
Revises: 0011
Create Date: 2026-12-06

A dish is a name and its values per 100 g (since 0010); ingredients are not used any more.
recipe_items and recipes.cooked_weight_g go, and the values become required like a product's.
When this was written the production base had no dishes and no ingredient rows at all, so a
dish still counted from ingredients only gets zeros in place of NULL.

Not reversible: to go back, restore the backup taken before this migration.
"""

from collections.abc import Sequence

from alembic import op

revision: str = "0012"
down_revision: str | None = "0011"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

REQUIRED = ("kcal_100g", "protein_100g", "fat_100g", "carbs_100g")


def upgrade() -> None:
    op.drop_table("recipe_items")
    op.drop_constraint(op.f("ck_recipes_cooked_weight_positive"), "recipes", type_="check")
    op.drop_constraint(op.f("ck_recipes_values_100g"), "recipes", type_="check")
    op.drop_column("recipes", "cooked_weight_g")
    op.execute(
        "UPDATE recipes SET kcal_100g = COALESCE(kcal_100g, 0),"
        " protein_100g = COALESCE(protein_100g, 0), fat_100g = COALESCE(fat_100g, 0),"
        " carbs_100g = COALESCE(carbs_100g, 0), updated_at = now()"
        " WHERE kcal_100g IS NULL OR protein_100g IS NULL OR fat_100g IS NULL"
        " OR carbs_100g IS NULL"
    )
    for name in REQUIRED:
        op.alter_column("recipes", name, nullable=False)
    op.create_check_constraint(
        op.f("ck_recipes_nutrients_non_negative"),
        "recipes",
        "kcal_100g >= 0 AND protein_100g >= 0 AND fat_100g >= 0 AND carbs_100g >= 0"
        " AND COALESCE(fiber_100g, 0) >= 0",
    )


def downgrade() -> None:
    raise NotImplementedError(
        "0012 dropped recipe_items: restore the backup taken before it (infra/scripts/restore.sh)"
    )
