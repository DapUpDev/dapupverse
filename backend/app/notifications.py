"""Email notifications through Amazon SES.

Two moments only (decided 2026-09-12):
  - a student sent a request  -> email the mentor,
  - a mentor accepted          -> email the student.
New chat messages are NOT emailed; the app shows an unread badge instead.

The email is sent after the HTTP response has gone out (FastAPI
BackgroundTasks), so a slow or failing SES never slows the site. A failure
is logged and dropped: the request or acceptance already happened, and
losing one email is better than undoing that.

Sandbox note: until AWS grants production access, SES only delivers to
addresses verified in the SES console; everything else is rejected with
MessageRejected, which lands in the log as a warning.
"""

from __future__ import annotations

import html
import logging
import os
from dataclasses import dataclass
from functools import lru_cache
from typing import Protocol

log = logging.getLogger("dapup.notifications")


@dataclass(frozen=True)
class Email:
    to: str
    subject: str
    text: str
    html: str


class Mailer(Protocol):
    def send(self, email: Email) -> None: ...


class SesMailer:
    def __init__(self, sender: str, region: str, client=None) -> None:
        import boto3

        self.sender = sender
        self.client = client or boto3.client("sesv2", region_name=region)

    def send(self, email: Email) -> None:
        self.client.send_email(
            FromEmailAddress=self.sender,
            Destination={"ToAddresses": [email.to]},
            Content={"Simple": {
                "Subject": {"Data": email.subject, "Charset": "UTF-8"},
                "Body": {
                    "Text": {"Data": email.text, "Charset": "UTF-8"},
                    "Html": {"Data": email.html, "Charset": "UTF-8"},
                },
            }},
        )


@lru_cache
def get_mailer() -> Mailer | None:
    """None when EMAIL_FROM is unset: nothing is sent, nothing breaks."""
    sender = os.getenv("EMAIL_FROM")
    if not sender:
        return None
    return SesMailer(sender=sender, region=os.getenv("SES_REGION", "us-east-2"))


def deliver(mailer: Mailer, email: Email) -> bool:
    """Runs as a background task; never raises. True when SES took it."""
    try:
        mailer.send(email)
        log.info("sent %r to %s", email.subject, email.to)
        return True
    except Exception as exc:  # noqa: BLE001 - see module docstring
        log.warning("could not send %r to %s: %s", email.subject, email.to, exc)
        return False


def app_url(path: str) -> str:
    return os.getenv("APP_BASE_URL", "https://www.dapup.space").rstrip("/") + path


# ---- the DapUp look, in email-safe inline styles ------------------------------
# Warm canvas, one white sheet, a serif headline, spaced caps labels and an
# ink pill button: the site's design language (DESIGN.md). Web fonts don't
# load in most mail apps, so the serif is Georgia.
INK, MUTED, SUBTLE, CANVAS, LINE, MARK = "#0f1218", "#4b5260", "#868c97", "#faf8f5", "#ece8e1", "#b6eaff"
SERIF = "Georgia,'Times New Roman',serif"
SANS = "-apple-system,BlinkMacSystemFont,'Segoe UI',Helvetica,Arial,sans-serif"


def _esc(value: str) -> str:
    return html.escape(value)


def _shell(inner: str) -> str:
    return (
        f'<div style="background:{CANVAS};padding:32px 12px;font-family:{SANS};color:{INK};line-height:1.55">'
        f'<div style="max-width:560px;margin:0 auto;background:#ffffff;border-radius:12px;padding:32px 28px;'
        f'box-shadow:0 1px 2px rgba(15,18,24,0.06),0 8px 24px rgba(15,18,24,0.05)">{inner}</div>'
        f'<p style="max-width:560px;margin:18px auto 0;font-family:{SERIF};font-size:16px;color:{MUTED}">DapUp</p>'
        "</div>"
    )


def _label(text: str) -> str:
    return (f'<p style="margin:0 0 4px;font-size:11px;font-weight:500;letter-spacing:0.14em;'
            f'text-transform:uppercase;color:{SUBTLE}">{_esc(text)}</p>')


def _button(text: str, url: str) -> str:
    return (f'<p style="margin:28px 0 0"><a href="{_esc(url)}" style="display:inline-block;padding:12px 22px;'
            f'background:{INK};color:#ffffff;text-decoration:none;border-radius:999px;font-size:14px;'
            f'font-weight:500">{_esc(text)}</a></p>')


def _render(greeting: str, lines: list[str], button_text: str, button_url: str) -> tuple[str, str]:
    text = "\n".join([greeting, "", *lines, "", f"{button_text}: {button_url}", "", "DapUp"])
    paragraphs = "".join(f'<p style="margin:0 0 12px;font-size:15px">{_esc(line)}</p>' for line in lines)
    body = _shell(f'<p style="margin:0 0 16px;font-size:15px">{_esc(greeting)}</p>{paragraphs}'
                  + _button(button_text, button_url))
    return text, body


def render_summary(*, eyebrow: str, heading: str, highlight: str | None,
                   rows: list[tuple[str, str | list[str]]], notes: list[str],
                   button_text: str, button_url: str) -> tuple[str, str]:
    """A titled summary: eyebrow label, serif heading, an optional highlighted
    line, then labelled rows (a list value becomes bullets). The plain-text
    part keeps "Label: value" lines for mail apps without HTML."""
    text_rows = [f"{label}: {item}" for label, value in rows
                 for item in (value if isinstance(value, list) else [value])]
    text = "\n".join([heading, "", *([highlight, ""] if highlight else []), *text_rows, "",
                      *notes, "", f"{button_text}: {button_url}", "", "DapUp"])

    def cell(value: str | list[str]) -> str:
        if isinstance(value, list):
            items = "".join(f'<li style="margin:0 0 4px">{_esc(v)}</li>' for v in value)
            return f'<ul style="margin:0;padding-left:20px;font-size:15px">{items}</ul>'
        return f'<p style="margin:0;font-size:15px">{_esc(value)}</p>'

    blocks = "".join(f'<div style="padding:14px 0;border-top:1px solid {LINE}">{_label(label)}{cell(value)}</div>'
                     for label, value in rows)
    chip = (f'<p style="margin:0 0 20px"><span style="display:inline-block;background:{MARK};border-radius:999px;'
            f'padding:4px 12px;font-size:14px;font-weight:500">{_esc(highlight)}</span></p>') if highlight else ""
    note_html = "".join(f'<p style="margin:14px 0 0;font-size:14px;color:{MUTED}">{_esc(n)}</p>' for n in notes)
    body = _shell(
        _label(eyebrow)
        + f'<h1 style="margin:0 0 14px;font-family:{SERIF};font-size:30px;line-height:1.15;font-weight:400;'
          f'letter-spacing:-0.01em">{_esc(heading)}</h1>'
        + chip + blocks + note_html + _button(button_text, button_url)
    )
    return text, body


def request_sent_email(*, to: str, mentor_name: str, student_name: str, purpose: str, message: str) -> Email:
    who = student_name or "A student"
    text, body = _render(
        f"Hi {mentor_name or 'there'},",
        [f"{who} sent you a connection request on DapUp.", f"What they need: {purpose}.", f"Their message: {message}"],
        "Open your requests", app_url("/app/requests"),
    )
    return Email(to=to, subject=f"{who} wants to connect with you on DapUp", text=text, html=body)


def request_accepted_email(*, to: str, student_name: str, mentor_name: str) -> Email:
    text, body = _render(
        f"Hi {student_name or 'there'},",
        [f"{mentor_name} accepted your request on DapUp. You can message each other now."],
        "Start the conversation", app_url("/app/messages"),
    )
    return Email(to=to, subject=f"{mentor_name} accepted your request on DapUp", text=text, html=body)


def checkin_email(*, to: str, student_name: str, check_in_id: str, closes: str) -> Email:
    """`closes` is a ready-made phrase, e.g. "Saturday 18 October at 8:00 AM PDT"."""
    text, body = _render(
        f"Hi {student_name or 'there'},",
        ["How did this week go? Your weekly check-in takes about two minutes: "
         "what you got done, and anything blocking you or that you'd like help with.",
         f"It closes {closes}."],
        "Do this week's check-in", app_url(f"/app/check-ins/{check_in_id}"),
    )
    return Email(to=to, subject="Your DapUp check-in for this week", text=text, html=body)


def checkin_reminder_email(*, to: str, student_name: str, check_in_id: str, closes: str) -> Email:
    text, body = _render(
        f"Hi {student_name or 'there'},",
        [f"Your check-in for this week is still open. It closes {closes}, "
         "so there's still time to tell your mentors how things are going."],
        "Do this week's check-in", app_url(f"/app/check-ins/{check_in_id}"),
    )
    return Email(to=to, subject="Reminder: your DapUp check-in closes soon", text=text, html=body)
