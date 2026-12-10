"""ai_requests: the chat's requests (kind 'act')

Revision ID: 0016
Revises: 0015
Create Date: 2026-12-08

With a server the chat asks the model what a message wants done (log, change, remove, create)
through /act; those requests are logged with the others.
"""

from collections.abc import Sequence

from alembic import op

revision: str = "0016"
down_revision: str | None = "0015"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.drop_constraint(op.f("ck_ai_requests_kind"), "ai_requests", type_="check")
    op.create_check_constraint(
        op.f("ck_ai_requests_kind"),
        "ai_requests",
        "kind IN ('parse', 'transcribe', 'web', 'act')",
    )


def downgrade() -> None:
    op.execute("DELETE FROM ai_requests WHERE kind = 'act'")
    op.drop_constraint(op.f("ck_ai_requests_kind"), "ai_requests", type_="check")
    op.create_check_constraint(
        op.f("ck_ai_requests_kind"), "ai_requests", "kind IN ('parse', 'transcribe', 'web')"
    )
