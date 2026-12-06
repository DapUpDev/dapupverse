"""Times a mentor offers the student in a one-to-one meeting.

With one mentor and one student the mentor offers up to three times
(bookings.offered, UTC) and the booking waits as 'proposed' until the
student picks one. Groups still book from the planner.

Revision ID: 0015_offered_times
Revises: 0014_checkin_free_times
Create Date: 2026-12-06
"""

from __future__ import annotations

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision = "0015_offered_times"
down_revision = "0014_checkin_free_times"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column("bookings", sa.Column("offered", postgresql.ARRAY(sa.DateTime(timezone=True))))


def downgrade() -> None:
    op.drop_column("bookings", "offered")
