"""
emails/brevo.py
---------------
Sends one email through Brevo's transactional API (https://api.brevo.com/v3/smtp/email).
Blocking (urllib): the app calls it from a worker thread, the scripts call it directly.
"""

from __future__ import annotations

import json
import urllib.error
import urllib.request

from app.emails.templates import Email

API_URL = "https://api.brevo.com/v3/smtp/email"
TIMEOUT = 30  # seconds


def send(email: Email, *, to: str, api_key: str, sender: str, sender_name: str = "Verito") -> None:
    """Deliver `email` to `to`. Raises RuntimeError on failure; the message never carries the key."""
    body = json.dumps({
        "sender": {"name": sender_name, "email": sender},
        "to": [{"email": to}],
        "subject": email.subject,
        "htmlContent": email.html,
        "textContent": email.text,
    }).encode()
    request = urllib.request.Request(API_URL, data=body, method="POST", headers={
        "api-key": api_key, "Accept": "application/json", "Content-Type": "application/json"})
    try:
        with urllib.request.urlopen(request, timeout=TIMEOUT):
            pass
    except urllib.error.HTTPError as exc:
        raise RuntimeError(f"Brevo refused the email (HTTP {exc.code})") from None
    except (urllib.error.URLError, TimeoutError) as exc:
        raise RuntimeError(f"Brevo did not respond ({getattr(exc, 'reason', exc)})") from None
