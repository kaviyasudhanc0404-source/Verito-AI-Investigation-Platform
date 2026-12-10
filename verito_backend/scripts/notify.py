"""
scripts/notify.py
-----------------
Shared by the maintenance scripts that GitHub Actions runs (keepalive.py, backup_db.py):
settings from the environment (or verito_backend/.env for a local run), small JSON requests with the
standard library, and alert emails through Brevo in the Verito layout (app/emails, which is
standard-library only too, so the workflows need no extra packages).

Settings: BREVO_API_KEY, ALERT_EMAIL, BREVO_SENDER_EMAIL (optional verified sender; defaults
to ALERT_EMAIL).
"""

from __future__ import annotations

import json
import os
import urllib.error
import urllib.request
from pathlib import Path

from app.emails import brevo, templates

TIMEOUT = 30  # seconds per request
# The backend sits behind Cloudflare, which refuses Python's default "Python-urllib" agent (error 1010).
USER_AGENT = "Verito-maintenance/1.0"


def load_local_env() -> None:
    """For a local run: fill missing settings from verito_backend/.env (GitHub passes them as env vars)."""
    path = Path(__file__).resolve().parents[1] / ".env"
    if not path.is_file():
        return
    for line in path.read_text(encoding="utf-8-sig").splitlines():
        key, sep, value = line.partition("=")
        key = key.strip()
        if sep and key and not key.startswith("#") and key not in os.environ:
            os.environ[key] = value.strip().strip('"').strip("'")


def env(name: str) -> str:
    return os.environ.get(name, "").strip()


def request_json(method: str, url: str, *, headers: dict | None = None, body: dict | None = None,
                 timeout: int = TIMEOUT) -> dict:
    """A JSON request; failures raise RuntimeError with no credentials in the message."""
    data = json.dumps(body).encode() if body is not None else None
    req = urllib.request.Request(url, data=data, method=method, headers={
        "Accept": "application/json", "User-Agent": USER_AGENT, **({"Content-Type": "application/json"} if data else {}), **(headers or {})})
    try:
        with urllib.request.urlopen(req, timeout=timeout) as res:
            raw = res.read()
    except urllib.error.HTTPError as exc:
        raise RuntimeError(f"HTTP {exc.code} from {url.split('?')[0]}") from None
    except (urllib.error.URLError, TimeoutError) as exc:
        raise RuntimeError(f"no response from {url.split('?')[0]} ({getattr(exc, 'reason', exc)})") from None
    return json.loads(raw) if raw.strip() else {}


def run_log_link() -> str:
    """The GitHub Actions run, when running there."""
    repo, run = env("GITHUB_REPOSITORY"), env("GITHUB_RUN_ID")
    return f"Run log: https://github.com/{repo}/actions/runs/{run}" if repo and run else ""


def send_email(subject: str, text: str) -> str:
    """Send an alert in the Verito email layout; returns a short note for the log (address masked)."""
    key, to = env("BREVO_API_KEY"), env("ALERT_EMAIL")
    if not key or not to:
        return "not sent (BREVO_API_KEY / ALERT_EMAIL not set)"
    brevo.send(templates.alert(subject, text), to=to, api_key=key,
               sender=env("BREVO_SENDER_EMAIL") or to, sender_name="Verito monitor")
    return f"sent to {to.split('@')[0][:2]}…@{to.split('@')[-1]}"
