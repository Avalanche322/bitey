"""log_entries.parts: a dish made another way this time keeps what it was made of

Revision ID: 0015
Revises: 0014
Create Date: 2026-12-10

A dish logged once with other ingredients or amounts keeps them (JSON text), so the entry can be
changed again later; the dish itself stays as it is.
"""

from collections.abc import Sequence

import sqlalchemy as sa

from alembic import op

revision: str = "0015"
down_revision: str | None = "0014"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.add_column("log_entries", sa.Column("parts", sa.Text(), nullable=True))


def downgrade() -> None:
    op.drop_column("log_entries", "parts")
