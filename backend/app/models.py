"""ORM models. The schema itself is owned by the Alembic migrations in
api/alembic/versions; these classes must match them, never replace them."""

from __future__ import annotations

from datetime import date, datetime, time
from decimal import Decimal
from enum import StrEnum

import uuid

from sqlalchemy import Boolean, Date, DateTime, Enum, ForeignKey, LargeBinary, Numeric, SmallInteger, String, Text, Time, func, text
from sqlalchemy.dialects.postgresql import ARRAY, UUID
from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column


class Base(DeclarativeBase):
    pass


class AccountType(StrEnum):
    student = "student"
    mentor = "mentor"


class User(Base):
    """Mirror of a Clerk user. Clerk owns identity; this row lets every other
    table reference a user by foreign key and lets queries filter by role
    without calling Clerk. Admin is a capability column, never inferred from
    account_type (docs/authentication.md)."""

    __tablename__ = "users"

    id: Mapped[str] = mapped_column(String(64), primary_key=True)  # Clerk user id
    email: Mapped[str | None] = mapped_column(String(320), unique=True)
    account_type: Mapped[AccountType] = mapped_column(
        Enum(AccountType, name="account_type", values_callable=lambda e: [m.value for m in e]),
        default=AccountType.student,
    )
    is_admin: Mapped[bool] = mapped_column(Boolean, default=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), onupdate=func.now()
    )
    last_seen_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))


class MentorProfile(Base):
    """One per mentor account. An empty name means "not filled in yet" and
    keeps the profile out of the public directory. The price is private:
    only app/mentors.py's private shape ever serialises it."""

    __tablename__ = "mentor_profiles"

    user_id: Mapped[str] = mapped_column(String(64), ForeignKey("users.id", ondelete="CASCADE"), primary_key=True)
    slug: Mapped[str] = mapped_column(String(80), unique=True)
    name: Mapped[str] = mapped_column(String(120), default="")
    university: Mapped[str] = mapped_column(String(200), default="")
    major: Mapped[str] = mapped_column(String(200), default="")
    country_region: Mapped[str] = mapped_column(String(120), default="")
    biography: Mapped[str] = mapped_column(Text, default="")
    services: Mapped[list[str]] = mapped_column(ARRAY(Text), default=list)
    subjects: Mapped[list[str]] = mapped_column(ARRAY(Text), default=list)
    education_systems: Mapped[list[str]] = mapped_column(ARRAY(Text), default=list)
    private_price_usd: Mapped[Decimal] = mapped_column(Numeric(8, 2), default=Decimal(0))
    avatar_key: Mapped[str | None] = mapped_column(Text)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), onupdate=func.now()
    )


class StudentProfile(Base):
    """One per student account. Never public; mentors see it attached to
    the requests a student sends them."""

    __tablename__ = "student_profiles"

    user_id: Mapped[str] = mapped_column(String(64), ForeignKey("users.id", ondelete="CASCADE"), primary_key=True)
    full_name: Mapped[str] = mapped_column(String(120), default="")
    school: Mapped[str] = mapped_column(String(200), default="")
    year_level: Mapped[str] = mapped_column(String(60), default="")
    education_system: Mapped[str | None] = mapped_column(String(20))
    subjects: Mapped[list[str]] = mapped_column(ARRAY(Text), default=list)
    biography: Mapped[str] = mapped_column(Text, default="")
    avatar_key: Mapped[str | None] = mapped_column(Text)
    # On the USA applications consulting package: gets the weekly check-in.
    consulting: Mapped[bool] = mapped_column(Boolean, server_default=text("false"))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), onupdate=func.now()
    )


class ConnectionRequest(Base):
    """A student's request to a mentor and, once accepted, the connection
    itself: same row, narrowed state. Lifecycle rules live in app/connections.py."""

    __tablename__ = "connection_requests"

    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, server_default=text("gen_random_uuid()"))
    mentor_id: Mapped[str] = mapped_column(String(64), ForeignKey("users.id", ondelete="CASCADE"))
    student_id: Mapped[str] = mapped_column(String(64), ForeignKey("users.id", ondelete="CASCADE"))
    purpose: Mapped[str] = mapped_column(String(40))
    message: Mapped[str] = mapped_column(Text)
    state: Mapped[str] = mapped_column(String(20), default="pending")
    archived_by_mentor: Mapped[bool] = mapped_column(Boolean, default=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), onupdate=func.now()
    )


class MessageThread(Base):
    """Exists only for an accepted connection; created in the same
    transaction as the accept."""

    __tablename__ = "message_threads"

    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, server_default=text("gen_random_uuid()"))
    connection_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("connection_requests.id", ondelete="CASCADE"), unique=True
    )
    mentor_id: Mapped[str] = mapped_column(String(64), ForeignKey("users.id", ondelete="CASCADE"))
    student_id: Mapped[str] = mapped_column(String(64), ForeignKey("users.id", ondelete="CASCADE"))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())


class Message(Base):
    __tablename__ = "messages"

    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, server_default=text("gen_random_uuid()"))
    thread_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), ForeignKey("message_threads.id", ondelete="CASCADE"))
    sender_id: Mapped[str] = mapped_column(String(64), ForeignKey("users.id", ondelete="CASCADE"))
    text: Mapped[str] = mapped_column(Text)
    sent_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())


class ThreadRead(Base):
    """When each participant last read a thread; the unread count is
    "messages from the other side after this"."""

    __tablename__ = "thread_reads"

    thread_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("message_threads.id", ondelete="CASCADE"), primary_key=True
    )
    user_id: Mapped[str] = mapped_column(String(64), ForeignKey("users.id", ondelete="CASCADE"), primary_key=True)
    last_read_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())


class CheckIn(Base):
    """One weekly check-in per student. Created by the weekly job before the
    email goes out; the unique (student_id, week_start) pair makes a second
    run a no-op. Lifecycle: sent -> answered | expired (app/checkins.py)."""

    __tablename__ = "check_ins"

    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, server_default=text("gen_random_uuid()"))
    student_id: Mapped[str] = mapped_column(String(64), ForeignKey("users.id", ondelete="CASCADE"))
    week_start: Mapped[date] = mapped_column(Date)
    status: Mapped[str] = mapped_column(String(20), server_default="sent")
    sent_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())
    reminded_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    # The student's answer (app/checkins.py routes); empty until answered.
    progress: Mapped[str] = mapped_column(Text, server_default="")
    blockers: Mapped[str] = mapped_column(Text, server_default="")
    confidence: Mapped[int | None] = mapped_column(SmallInteger)
    help_wanted: Mapped[str] = mapped_column(Text, server_default="")
    answered_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    # When the student could meet, given with the answer: 15-minute cell
    # starts (UTC) and the zone they were picked in. Copied onto the meeting.
    free_slots: Mapped[list[datetime] | None] = mapped_column(ARRAY(DateTime(timezone=True)))
    free_timezone: Mapped[str | None] = mapped_column(String(64))


class Document(Base):
    """One student-history file in S3 that the ingestion job has loaded
    (app/history.py). Its chunks live in document_chunks, which has a
    pgvector column and is only touched with SQL in app/history.py."""

    __tablename__ = "documents"

    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, server_default=text("gen_random_uuid()"))
    student_id: Mapped[str] = mapped_column(String(64), ForeignKey("users.id", ondelete="CASCADE"))
    s3_key: Mapped[str] = mapped_column(Text, unique=True)
    kind: Mapped[str] = mapped_column(String(40))
    ingested_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())


class Task(Base):
    """A student's task, optionally with a deadline. Read by the triage agent
    (open = not done). Filled by the app later and by importing old sheets."""

    __tablename__ = "tasks"

    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, server_default=text("gen_random_uuid()"))
    student_id: Mapped[str] = mapped_column(String(64), ForeignKey("users.id", ondelete="CASCADE"))
    title: Mapped[str] = mapped_column(Text)
    due_on: Mapped[date | None] = mapped_column(Date)
    done: Mapped[bool] = mapped_column(Boolean, server_default=text("false"))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())


class Meeting(Base):
    """A held mentor meeting and its notes; the triage agent reads the last one."""

    __tablename__ = "meetings"

    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, server_default=text("gen_random_uuid()"))
    student_id: Mapped[str] = mapped_column(String(64), ForeignKey("users.id", ondelete="CASCADE"))
    mentor_id: Mapped[str | None] = mapped_column(String(64), ForeignKey("users.id", ondelete="SET NULL"))
    held_on: Mapped[date] = mapped_column(Date)
    minutes: Mapped[int | None] = mapped_column()
    notes: Mapped[str] = mapped_column(Text, server_default="")


class TriageDecision(Base):
    """The triage agent's answer for one check-in (app/triage.py)."""

    __tablename__ = "triage_decisions"

    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, server_default=text("gen_random_uuid()"))
    student_id: Mapped[str] = mapped_column(String(64), ForeignKey("users.id", ondelete="CASCADE"))
    check_in_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), ForeignKey("check_ins.id", ondelete="CASCADE"), unique=True)
    status: Mapped[str] = mapped_column(String(20))  # decided | needs_mentor
    decision: Mapped[str | None] = mapped_column(String(20))  # NO_MEETING | 15 | 30 | 45 | 60
    reason: Mapped[str] = mapped_column(Text, server_default="")
    blockers: Mapped[str] = mapped_column(Text, server_default="")
    agenda: Mapped[list[str]] = mapped_column(ARRAY(Text), server_default="{}")
    error: Mapped[str] = mapped_column(Text, server_default="")
    model: Mapped[str] = mapped_column(String(120), server_default="")
    attempts: Mapped[int] = mapped_column()
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())


class ConsultingMentor(Base):
    """One mentor on a consulting student's team (up to 3, enforced by the API)."""

    __tablename__ = "consulting_mentors"

    student_id: Mapped[str] = mapped_column(String(64), ForeignKey("users.id", ondelete="CASCADE"), primary_key=True)
    mentor_id: Mapped[str] = mapped_column(String(64), ForeignKey("users.id", ondelete="CASCADE"), primary_key=True)


class ProgramSettings(Base):
    """The one row (id = 1) of program-wide settings, edited on /admin."""

    __tablename__ = "program_settings"

    id: Mapped[int] = mapped_column(SmallInteger, primary_key=True)
    checkin_weekday: Mapped[int] = mapped_column(SmallInteger)  # Monday = 0
    checkin_time: Mapped[time] = mapped_column(Time)
    timezone: Mapped[str] = mapped_column(String(64))


class GoogleConnection(Base):
    """A person's Google Calendar link (app/calendar.py). refresh_token is
    Fernet-encrypted; only app/calendar.py decrypts it."""

    __tablename__ = "google_connections"

    user_id: Mapped[str] = mapped_column(String(64), ForeignKey("users.id", ondelete="CASCADE"), primary_key=True)
    google_email: Mapped[str] = mapped_column(String(320))
    refresh_token: Mapped[bytes] = mapped_column(LargeBinary)
    connected_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())


class Booking(Base):
    """A proposed or confirmed meeting (app/scheduling.py)."""

    __tablename__ = "bookings"

    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, server_default=text("gen_random_uuid()"))
    kind: Mapped[str] = mapped_column(String(10))  # triage | manual
    check_in_id: Mapped[uuid.UUID | None] = mapped_column(UUID(as_uuid=True), ForeignKey("check_ins.id", ondelete="CASCADE"), unique=True)
    requested_by: Mapped[str | None] = mapped_column(String(64), ForeignKey("users.id", ondelete="CASCADE"))
    student_id: Mapped[str | None] = mapped_column(String(64), ForeignKey("users.id", ondelete="CASCADE"))
    status: Mapped[str] = mapped_column(String(20))  # collecting | confirmed | no_meeting | needs_mentor | ...
    minutes: Mapped[int | None] = mapped_column(SmallInteger)
    starts_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    options: Mapped[list[datetime]] = mapped_column(ARRAY(DateTime(timezone=True)), server_default="{}")
    title: Mapped[str] = mapped_column(Text, server_default="")
    note: Mapped[str] = mapped_column(Text, server_default="")
    reason: Mapped[str] = mapped_column(Text, server_default="")
    agenda: Mapped[list[str]] = mapped_column(ARRAY(Text), server_default="{}")
    google_event_id: Mapped[str | None] = mapped_column(Text)
    # 'collecting': the 7-day window people mark their free 15-minute cells in.
    window_start: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    window_end: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    # One-to-one: the times the mentor offered; status is 'proposed' until the student picks one.
    offered: Mapped[list[datetime] | None] = mapped_column(ARRAY(DateTime(timezone=True)))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now(), onupdate=func.now())


class BookingPerson(Base):
    __tablename__ = "booking_people"

    booking_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), ForeignKey("bookings.id", ondelete="CASCADE"), primary_key=True)
    user_id: Mapped[str] = mapped_column(String(64), ForeignKey("users.id", ondelete="CASCADE"), primary_key=True)
    role: Mapped[str] = mapped_column(String(10))  # student | mentor
    response: Mapped[str] = mapped_column(String(10), server_default="pending")  # pending | accepted | declined
    slots: Mapped[list[datetime] | None] = mapped_column(ARRAY(DateTime(timezone=True)))  # free cells; None = not filled in
    filled_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    reminded_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    timezone: Mapped[str | None] = mapped_column(String(64))  # where they marked their times from
