"""profile: weight goal, pace and target weight

Revision ID: 0005
Revises: 0004
Create Date: 2026-12-05

The personal calorie norm (docs/adr/0009-calorie-norm.md) needs what the user aims for:
lose, maintain or gain weight, how fast (kg a week) and, optionally, the target weight.
All columns are nullable, so existing profiles stay valid.
"""

from collections.abc import Sequence

import sqlalchemy as sa

from alembic import op

revision: str = "0005"
down_revision: str | None = "0004"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.add_column("profile", sa.Column("goal", sa.Text(), nullable=True))
    op.add_column("profile", sa.Column("rate_kg_week", sa.Float(), nullable=True))
    op.add_column("profile", sa.Column("target_weight_kg", sa.Float(), nullable=True))
    op.create_check_constraint(
        op.f("ck_profile_goal"), "profile", "goal IS NULL OR goal IN ('lose', 'maintain', 'gain')"
    )
    op.create_check_constraint(
        op.f("ck_profile_rate_kg_week"),
        "profile",
        "rate_kg_week IS NULL OR (rate_kg_week >= 0 AND rate_kg_week <= 1)",
    )
    op.create_check_constraint(
        op.f("ck_profile_target_weight_kg"),
        "profile",
        "target_weight_kg IS NULL OR target_weight_kg > 0",
    )


def downgrade() -> None:
    op.drop_constraint(op.f("ck_profile_target_weight_kg"), "profile", type_="check")
    op.drop_constraint(op.f("ck_profile_rate_kg_week"), "profile", type_="check")
    op.drop_constraint(op.f("ck_profile_goal"), "profile", type_="check")
    op.drop_column("profile", "target_weight_kg")
    op.drop_column("profile", "rate_kg_week")
    op.drop_column("profile", "goal")
