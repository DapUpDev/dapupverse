"""Free times given with the weekly check-in.

The check-in page lets a student mark when they could meet. Those 15-minute
cell starts (UTC) and the time zone they were picked in are kept on the
check-in; if triage decides on a meeting they become the student's
availability on it (booking_people.slots), so mentors see them at once.

Revision ID: 0014_checkin_free_times
Revises: 0013_availability
Create Date: 2026-12-06
"""

from __future__ import annotations

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision = "0014_checkin_free_times"
down_revision = "0013_availability"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column("check_ins", sa.Column("free_slots", postgresql.ARRAY(sa.DateTime(timezone=True))))
    op.add_column("check_ins", sa.Column("free_timezone", sa.String(64)))


def downgrade() -> None:
    op.drop_column("check_ins", "free_timezone")
    op.drop_column("check_ins", "free_slots")
