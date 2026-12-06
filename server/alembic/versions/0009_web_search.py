"""web search: products from web pages, cache of lookups, their log

Revision ID: 0009
Revises: 0008
Create Date: 2026-12-06

«Шукати в інтернеті» (docs/adr/0010-web-search.md): a product whose values were read from a
web page has source 'web' and keeps the page's address; lookups are cached for everyone;
each lookup is logged with the model requests (kind 'web').
"""

from collections.abc import Sequence

import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

from alembic import op

revision: str = "0009"
down_revision: str | None = "0008"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.add_column("products", sa.Column("source_url", sa.Text(), nullable=True))
    op.drop_constraint(op.f("ck_products_source"), "products", type_="check")
    op.create_check_constraint(
        op.f("ck_products_source"), "products", "source IN ('manual', 'off', 'web')"
    )
    op.drop_constraint(op.f("ck_ai_requests_kind"), "ai_requests", type_="check")
    op.create_check_constraint(
        op.f("ck_ai_requests_kind"), "ai_requests", "kind IN ('parse', 'transcribe', 'web')"
    )
    op.create_table(
        "web_lookups",
        sa.Column("query", sa.Text(), nullable=False),
        sa.Column("items", postgresql.JSONB(astext_type=sa.Text()), nullable=False),
        sa.Column("fetched_at", sa.DateTime(timezone=True), nullable=False),
        sa.PrimaryKeyConstraint("query", name=op.f("pk_web_lookups")),
    )


def downgrade() -> None:
    op.drop_table("web_lookups")
    op.execute("DELETE FROM ai_requests WHERE kind = 'web'")
    op.drop_constraint(op.f("ck_ai_requests_kind"), "ai_requests", type_="check")
    op.create_check_constraint(
        op.f("ck_ai_requests_kind"), "ai_requests", "kind IN ('parse', 'transcribe')"
    )
    # Products read from the web stay, as typed by hand.
    op.execute("UPDATE products SET source = 'manual' WHERE source = 'web'")
    op.drop_constraint(op.f("ck_products_source"), "products", type_="check")
    op.create_check_constraint(
        op.f("ck_products_source"), "products", "source IN ('manual', 'off')"
    )
    op.drop_column("products", "source_url")
