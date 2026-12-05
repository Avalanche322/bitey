"""food_translations: Polish names of Ukrainian search phrases

Revision ID: 0007
Revises: 0006
Create Date: 2026-12-05

Catalog search asks the LLM for a Polish name («печериці» → «pieczarki») to find Polish
products. The answer is kept here, so a repeated search never waits for the model, which may
be busy parsing a long phrase.
"""

from collections.abc import Sequence

import sqlalchemy as sa

from alembic import op

revision: str = "0007"
down_revision: str | None = "0006"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.create_table(
        "food_translations",
        sa.Column("name", sa.Text(), nullable=False),
        sa.Column("polish", sa.Text(), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.PrimaryKeyConstraint("name", name=op.f("pk_food_translations")),
    )


def downgrade() -> None:
    op.drop_table("food_translations")
