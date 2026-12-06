"""drop favorites: is_favorite of products and recipes

Revision ID: 0011
Revises: 0010
Create Date: 2026-12-06

Products and dishes are one base for everyone (docs/adr/0011-shared-foods.md), so a favorite
flag in the row was everyone's at once. The feature is removed.
"""

from collections.abc import Sequence

import sqlalchemy as sa

from alembic import op

revision: str = "0011"
down_revision: str | None = "0010"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

TABLES = ("products", "recipes")


def upgrade() -> None:
    for table in TABLES:
        op.drop_column(table, "is_favorite")


def downgrade() -> None:
    for table in TABLES:
        op.add_column(
            table,
            sa.Column("is_favorite", sa.Boolean(), nullable=False, server_default=sa.false()),
        )
        op.alter_column(table, "is_favorite", server_default=None)
