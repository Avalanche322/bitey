"""drop food_translations: catalog search no longer asks the LLM for Polish names

Revision ID: 0008
Revises: 0007
Create Date: 2026-12-05

The LLM's Polish names were poor and slow («сосиска» → «sosiska»), so the translation was
taken out of catalog search (docs/adr/0008-local-llm-and-whisper.md); its cache goes too.
"""

from collections.abc import Sequence

import sqlalchemy as sa

from alembic import op

revision: str = "0008"
down_revision: str | None = "0007"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.drop_table("food_translations")


def downgrade() -> None:
    op.create_table(
        "food_translations",
        sa.Column("name", sa.Text(), nullable=False),
        sa.Column("polish", sa.Text(), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.PrimaryKeyConstraint("name", name=op.f("pk_food_translations")),
    )
