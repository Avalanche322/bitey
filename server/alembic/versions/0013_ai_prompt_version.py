"""ai_requests.prompt: which prompt answered

Revision ID: 0013
Revises: 0012
Create Date: 2026-12-06

«qwen3:4b@1a2b3c4d»: the model and a hash of its system prompt and schema
(app/modules/ai/version.py), so a misread phrase can be tied to the prompt that read it.
Rows from before have none.
"""

from collections.abc import Sequence

import sqlalchemy as sa

from alembic import op

revision: str = "0013"
down_revision: str | None = "0012"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.add_column("ai_requests", sa.Column("prompt", sa.Text(), nullable=True))


def downgrade() -> None:
    op.drop_column("ai_requests", "prompt")
