"""
scripts/keepalive.py
--------------------
Keeps Verito's free-plan services in use, and emails an alert (Brevo) when something is wrong.
Run by GitHub Actions (.github/workflows/keepalive.yml):

    python -m scripts.keepalive qdrant            # every 3 days  (Qdrant suspends after 7 idle days)
    python -m scripts.keepalive backend mongodb   # twice a month
    python -m scripts.keepalive all               # every check (manual runs)
    python -m scripts.keepalive --test-email      # send one test alert (checks the Brevo setup)

Every check only READS: nothing is written to any service, and nothing it receives is kept,
shown or stored anywhere. A service whose settings are missing is skipped, not failed.

GitHub pauses scheduled workflows in public repositories after 60 days without commits, so from
day 50 each run also emails a reminder to make a commit (or run the workflow by hand).

Settings (GitHub repository secrets; for a local run they are read from backend/.env):
  QDRANT_URL, QDRANT_API_KEY      the Qdrant Cloud cluster
  MONGODB_URI                     the MongoDB Atlas connection string
  BACKEND_URL                     the deployed API, e.g. https://<your-api>.fastapicloud.dev
  BREVO_API_KEY, ALERT_EMAIL      Brevo key, and where alerts go
  BREVO_SENDER_EMAIL              optional verified Brevo sender (defaults to ALERT_EMAIL)
  LAST_COMMIT_AT                  set by the workflow: the latest commit's Unix time
"""

from __future__ import annotations

import json
import os
import sys
import time
import urllib.error
import urllib.request
from dataclasses import dataclass
from pathlib import Path
from typing import Callable

REMIND_AFTER_DAYS = 50          # GitHub pauses scheduled workflows at 60
TIMEOUT = 30                    # seconds per request
BACKEND_TIMEOUT = 90            # a scaled-to-zero API needs time to wake


@dataclass
class Result:
    name: str
    status: str                 # ok | skipped | failed
    detail: str


# ── Settings ─────────────────────────────────────────────────────────────────

def _load_local_env() -> None:
    """For a local run: fill missing settings from backend/.env (GitHub passes them as env vars)."""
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


# ── HTTP (standard library only) ─────────────────────────────────────────────

def _request(method: str, url: str, *, headers: dict | None = None, body: dict | None = None,
             timeout: int = TIMEOUT) -> dict:
    data = json.dumps(body).encode() if body is not None else None
    req = urllib.request.Request(url, data=data, method=method, headers={
        "Accept": "application/json", **({"Content-Type": "application/json"} if data else {}), **(headers or {})})
    try:
        with urllib.request.urlopen(req, timeout=timeout) as res:
            raw = res.read()
    except urllib.error.HTTPError as exc:
        raise RuntimeError(f"HTTP {exc.code} from {url.split('?')[0]}") from None
    except (urllib.error.URLError, TimeoutError) as exc:
        raise RuntimeError(f"no response from {url.split('?')[0]} ({getattr(exc, 'reason', exc)})") from None
    return json.loads(raw) if raw.strip() else {}


# ── Checks (read-only) ───────────────────────────────────────────────────────

def check_qdrant() -> str:
    """List the collections and read one point's ID (no payload, no vector): a real request."""
    url, key = env("QDRANT_URL").rstrip("/"), env("QDRANT_API_KEY")
    if not url or not key:
        raise LookupError("QDRANT_URL / QDRANT_API_KEY not set")
    headers = {"api-key": key}
    names = [c["name"] for c in _request("GET", f"{url}/collections", headers=headers)["result"]["collections"]]
    if not names:
        return "reachable (no collections yet)"
    name = next((n for n in names if n.startswith("verito")), names[0])
    _request("POST", f"{url}/collections/{name}/points/scroll", headers=headers,
             body={"limit": 1, "with_payload": False, "with_vector": False})
    return f"reachable, {len(names)} collection(s)"


def check_backend() -> str:
    """Wake the deployed API and confirm it reports healthy."""
    url = env("BACKEND_URL").rstrip("/")
    if not url:
        raise LookupError("BACKEND_URL not set")
    url = url.removesuffix("/api")
    last = ""
    for attempt in range(2):                     # the first call may only wake a sleeping instance
        try:
            health = _request("GET", f"{url}/health", timeout=BACKEND_TIMEOUT)
            return f"healthy (storage: {health.get('storage', '?')}, version {health.get('version', '?')})"
        except RuntimeError as exc:
            last = str(exc)
            time.sleep(10 * (attempt + 1))
    raise RuntimeError(last)


def check_mongodb() -> str:
    """Connect, ping and list the collection names (no documents are read)."""
    uri = env("MONGODB_URI")
    if not uri:
        raise LookupError("MONGODB_URI not set")
    from pymongo import MongoClient                 # only this check needs a driver

    client = MongoClient(uri, serverSelectionTimeoutMS=TIMEOUT * 1000, appname="verito-keepalive")
    try:
        client.admin.command("ping")
        database = env("MONGODB_DATABASE") or "verito"
        return f"reachable, {len(client[database].list_collection_names())} collection(s)"
    finally:
        client.close()


CHECKS: dict[str, Callable[[], str]] = {"qdrant": check_qdrant, "backend": check_backend, "mongodb": check_mongodb}


def run_check(name: str) -> Result:
    try:
        return Result(name, "ok", CHECKS[name]())
    except LookupError as exc:                      # not configured yet: skip, don't alarm
        return Result(name, "skipped", str(exc))
    except Exception as exc:                        # never print secrets: messages carry no credentials
        return Result(name, "failed", str(exc) or type(exc).__name__)


# ── The 60-day reminder ──────────────────────────────────────────────────────

def days_since_last_commit() -> float | None:
    stamp = env("LAST_COMMIT_AT")
    return (time.time() - int(stamp)) / 86400 if stamp.isdigit() else None


def commit_reminder(days: float | None) -> str:
    if days is None or days < REMIND_AFTER_DAYS:
        return ""
    left = max(0, 60 - int(days))
    return (f"The repository has had no commits for {int(days)} days. GitHub pauses scheduled workflows "
            f"in public repositories after 60 days ({left} day(s) left), which would stop these checks. "
            "Make any commit, or open GitHub → Actions → Keep services alive → Run workflow.")


# ── Brevo email ──────────────────────────────────────────────────────────────

def compose(results: list[Result], reminder: str) -> tuple[str, str] | None:
    """(subject, text) for the alert, or None when there is nothing to report."""
    failed = [r for r in results if r.status == "failed"]
    if not failed and not reminder:
        return None
    lines = []
    if failed:
        lines.append("These checks failed:")
        lines += [f"  - {r.name}: {r.detail}" for r in failed]
        lines.append("If Qdrant shows as suspended, resume the cluster in the Qdrant Cloud console "
                     "(a suspended free cluster is deleted after 4 weeks).")
    if reminder:
        lines += ["", reminder] if lines else [reminder]
    lines += ["", "All results:"] + [f"  - {r.name}: {r.status} — {r.detail}" for r in results]
    repo = env("GITHUB_REPOSITORY")
    if repo and env("GITHUB_RUN_ID"):
        lines += ["", f"Run log: https://github.com/{repo}/actions/runs/{env('GITHUB_RUN_ID')}"]
    subject = ("Verito monitor: " + ", ".join(r.name for r in failed) + " failed") if failed \
        else "Verito monitor: make a commit to keep the checks running"
    return subject, "\n".join(lines)


def send_email(subject: str, text: str) -> str:
    key, to = env("BREVO_API_KEY"), env("ALERT_EMAIL")
    if not key or not to:
        return "not sent (BREVO_API_KEY / ALERT_EMAIL not set)"
    sender = env("BREVO_SENDER_EMAIL") or to
    html = "<pre style=\"font:14px/1.5 ui-monospace,Consolas,monospace;white-space:pre-wrap\">" + \
        text.replace("&", "&amp;").replace("<", "&lt;").replace(">", "&gt;") + "</pre>"
    _request("POST", "https://api.brevo.com/v3/smtp/email", headers={"api-key": key}, body={
        "sender": {"name": "Verito monitor", "email": sender}, "to": [{"email": to}],
        "subject": subject, "textContent": text, "htmlContent": html})
    return f"sent to {to.split('@')[0][:2]}…@{to.split('@')[-1]}"


# ── Main ─────────────────────────────────────────────────────────────────────

def main(argv: list[str]) -> int:
    _load_local_env()
    if argv == ["--test-email"]:                    # confirm the Brevo setup without waiting for a failure
        try:
            print("Test email:", send_email("Verito monitor: test email",
                                            "Your Verito keep-alive alerts are set up correctly."))
            return 0
        except RuntimeError as exc:
            print("Test email failed:", exc)
            return 1
    wanted = list(CHECKS) if not argv or argv == ["all"] else argv
    unknown = [w for w in wanted if w not in CHECKS]
    if unknown:
        print(f"Unknown check(s): {', '.join(unknown)}. Choose from: {', '.join(CHECKS)} or all.")
        return 2

    results = [run_check(name) for name in wanted]
    for r in results:
        print(f"{r.name:8} {r.status.upper():8} {r.detail}")

    reminder = commit_reminder(days_since_last_commit())
    if reminder:
        print(reminder)
    message = compose(results, reminder)
    email_failed = False
    if message:
        try:
            print("Alert email:", send_email(*message))
        except RuntimeError as exc:                 # fail the run, so GitHub's own notice still reaches you
            print("Alert email failed:", exc)
            email_failed = True
    return 1 if email_failed or any(r.status == "failed" for r in results) else 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
