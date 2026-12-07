"""dish ingredients, optional: recipe_items and the cooked weight come back

Revision ID: 0014
Revises: 0013
Create Date: 2026-12-07

A dish may be put together from products (grams of each) and, if cooking changed its weight,
the weight of the cooked dish. Its values per 100 g stay required and are what is logged: the
ingredients only count them, and the user may still correct them. Like dishes, ingredients are
shared by all users (docs/adr/0011-shared-foods.md).
"""

from collections.abc import Sequence

import sqlalchemy as sa

from alembic import op

revision: str = "0014"
down_revision: str | None = "0013"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.add_column("recipes", sa.Column("cooked_weight_g", sa.Float(), nullable=True))
    op.create_check_constraint(
        op.f("ck_recipes_cooked_weight_positive"),
        "recipes",
        "cooked_weight_g IS NULL OR cooked_weight_g > 0",
    )
    op.create_table(
        "recipe_items",
        sa.Column("recipe_id", sa.Uuid(), nullable=False),
        sa.Column("product_id", sa.Uuid(), nullable=False),
        sa.Column("grams", sa.Float(), nullable=False),
        sa.Column("id", sa.Uuid(), nullable=False),
        sa.Column("user_id", sa.Uuid(), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("deleted_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("server_seq", sa.BigInteger(), server_default=sa.FetchedValue(), nullable=False),
        sa.CheckConstraint("grams > 0", name=op.f("ck_recipe_items_grams_positive")),
        sa.ForeignKeyConstraint(
            ["product_id"],
            ["products.id"],
            name=op.f("fk_recipe_items_product_id_products"),
            initially="DEFERRED",
            deferrable=True,
        ),
        sa.ForeignKeyConstraint(
            ["recipe_id"],
            ["recipes.id"],
            name=op.f("fk_recipe_items_recipe_id_recipes"),
            initially="DEFERRED",
            deferrable=True,
        ),
        sa.ForeignKeyConstraint(
            ["user_id"],
            ["users.id"],
            name=op.f("fk_recipe_items_user_id_users"),
            ondelete="CASCADE",
        ),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_recipe_items")),
        sa.UniqueConstraint("server_seq", name=op.f("uq_recipe_items_server_seq")),
    )
    for column in ("product_id", "recipe_id", "updated_at", "user_id"):
        op.create_index(op.f(f"ix_recipe_items_{column}"), "recipe_items", [column], unique=False)
    op.execute(
        "CREATE TRIGGER recipe_items_server_seq BEFORE INSERT OR UPDATE ON recipe_items "
        "FOR EACH ROW EXECUTE FUNCTION set_server_seq()"
    )


def downgrade() -> None:
    op.drop_table("recipe_items")
    op.drop_constraint(op.f("ck_recipes_cooked_weight_positive"), "recipes", type_="check")
    op.drop_column("recipes", "cooked_weight_g")
