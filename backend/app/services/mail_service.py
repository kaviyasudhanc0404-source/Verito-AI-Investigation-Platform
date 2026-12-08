"""
services/mail_service.py
------------------------
Verito's emails to its users (templates: emails/templates.py, delivery: emails/brevo.py).

    welcome(user)                     after sign-up (email or Google)
    password_reset(user, token)       the "Forgot password" link
    password_changed(user, added=)    after a password change, reset or first password
    account_deleted(user)             after the account and its data are removed
    report_ready(user, case_id)       when a run completes (unless the user turned it off)

Sending never blocks or fails a request: each email goes out on a worker thread in the
background, and a delivery problem is only logged (with the address masked). With no Brevo
key configured nothing is sent. No case content is ever put in an email.
"""

from __future__ import annotations

import asyncio
import logging

from app.core.config import get_settings
from app.emails import brevo, templates
from app.emails.templates import Email
from app.utils.datetime_utils import utcnow

logger = logging.getLogger(__name__)
_PENDING: set[asyncio.Task] = set()       # keeps background sends alive until they finish


def _mask(address: str) -> str:
    name, _, domain = address.partition("@")
    return f"{name[:2]}…@{domain}"


def _link(path: str = "") -> str:
    return get_settings().frontend_url.rstrip("/") + path


def _deliver(to: str, email: Email) -> None:
    settings = get_settings()
    try:
        brevo.send(email, to=to, api_key=settings.brevo_api_key, sender=settings.mail_sender,
                   sender_name=settings.mail_sender_name)
        logger.info("Email sent: %r to %s", email.subject, _mask(to))
    except Exception as exc:
        logger.warning("Email not sent: %r to %s (%s)", email.subject, _mask(to), exc)


def send(to: str | None, email: Email) -> None:
    """Send `email` to `to` in the background. Must be called from the running event loop."""
    settings = get_settings()
    if not (to and settings.brevo_api_key and settings.mail_sender):
        logger.info("Email skipped (Brevo not configured or no address): %r", email.subject)
        return
    task = asyncio.get_running_loop().create_task(asyncio.to_thread(_deliver, to, email))
    _PENDING.add(task)
    task.add_done_callback(_PENDING.discard)


# ── The emails ────────────────────────────────────────────────────────────────

def welcome(user: dict) -> None:
    send(user.get("email"), templates.welcome(user.get("name", ""), _link("/app")))


def password_reset(user: dict, token: str) -> None:
    # The token travels in the fragment (#), which browsers never send to a server or a Referer.
    send(user.get("email"), templates.password_reset(
        user.get("name", ""), _link(f"/reset-password#token={token}"), get_settings().password_reset_minutes))


def password_changed(user: dict, *, added: bool = False) -> None:
    send(user.get("email"), templates.password_changed(
        user.get("name", ""), user.get("email", ""), utcnow(), _link("/reset-password"), added=added))


def account_deleted(user: dict) -> None:
    send(user.get("email"), templates.account_deleted(user.get("name", ""), user.get("email", ""), utcnow(), _link()))


def report_ready(user: dict, case_id: str) -> None:
    if user.get("email_reports", True):
        send(user.get("email"), templates.report_ready(
            user.get("name", ""), _link(f"/app?case={case_id}&tab=report"), utcnow(), _link("/app")))
