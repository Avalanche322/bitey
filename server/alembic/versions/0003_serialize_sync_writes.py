"""serialize writes to synced tables

Revision ID: 0003
Revises: 0002
Create Date: 2026-12-04

Pull returns rows with server_seq > cursor. A sequence value is taken at write time but
becomes visible only at commit, so two overlapping transactions could commit out of order and
a client cursor could skip a row forever. The trigger now takes a transaction-level advisory
lock before taking the next sequence value: writers are serialized (seq order == commit
order) and /sync/pull waits on the same lock in shared mode (app/modules/sync/service.py).
"""

from collections.abc import Sequence

from alembic import op

revision: str = "0003"
down_revision: str | None = "0002"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

SYNC_LOCK_KEY = 727001  # keep in sync with app/modules/sync/service.py


def upgrade() -> None:
    op.execute(
        f"""
        CREATE OR REPLACE FUNCTION set_server_seq() RETURNS trigger LANGUAGE plpgsql AS $$
        BEGIN
            PERFORM pg_advisory_xact_lock({SYNC_LOCK_KEY});
            NEW.server_seq := nextval('sync_seq');
            RETURN NEW;
        END;
        $$
        """
    )


def downgrade() -> None:
    op.execute(
        """
        CREATE OR REPLACE FUNCTION set_server_seq() RETURNS trigger LANGUAGE plpgsql AS $$
        BEGIN
            NEW.server_seq := nextval('sync_seq');
            RETURN NEW;
        END;
        $$
        """
    )
