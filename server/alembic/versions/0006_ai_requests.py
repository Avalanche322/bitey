"""ai_requests: what was sent to the models and what came back

Revision ID: 0006
Revises: 0005
Create Date: 2026-12-05

To see why a phrase was misread: the phrase and the model's items (parse), the recording's
length and the text (transcribe). Rows older than AI_LOG_DAYS are deleted as new ones come in.
"""

from collections.abc import Sequence

import sqlalchemy as sa

from alembic import op

revision: str = "0006"
down_revision: str | None = "0005"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.create_table(
        "ai_requests",
        sa.Column("id", sa.Uuid(), nullable=False),
        sa.Column("user_id", sa.Uuid(), nullable=False),
        sa.Column("kind", sa.Text(), nullable=False),
        sa.Column("input", sa.Text(), nullable=False),
        sa.Column("output", sa.Text(), nullable=True),
        sa.Column("error", sa.Text(), nullable=True),
        sa.Column("ms", sa.Integer(), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.CheckConstraint("kind IN ('parse', 'transcribe')", name=op.f("ck_ai_requests_kind")),
        sa.ForeignKeyConstraint(
            ["user_id"], ["users.id"], name=op.f("fk_ai_requests_user_id_users"), ondelete="CASCADE"
        ),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_ai_requests")),
    )
    op.create_index(op.f("ix_ai_requests_user_id"), "ai_requests", ["user_id"])
    op.create_index(op.f("ix_ai_requests_created_at"), "ai_requests", ["created_at"])


def downgrade() -> None:
    op.drop_table("ai_requests")
