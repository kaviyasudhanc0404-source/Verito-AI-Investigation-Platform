"""
tests/test_keepalive.py
-----------------------
The keep-alive script: skips what is not configured, reports failures, reminds before
GitHub's 60-day pause and emails only when there is something to say. No network calls.
"""

import time

import pytest

from scripts import keepalive


@pytest.fixture(autouse=True)
def clean_env(monkeypatch):
    for name in ("QDRANT_URL", "QDRANT_API_KEY", "MONGODB_URI", "BACKEND_URL", "BREVO_API_KEY",
                 "ALERT_EMAIL", "BREVO_SENDER_EMAIL", "LAST_COMMIT_AT", "GITHUB_REPOSITORY", "GITHUB_RUN_ID"):
        monkeypatch.setenv(name, "")
    monkeypatch.setattr(keepalive, "_load_local_env", lambda: None)
    sent: list = []
    monkeypatch.setattr(keepalive, "send_email", lambda subject, text: sent.append((subject, text)) or "sent")
    return sent


def test_unconfigured_services_are_skipped_not_failed():
    results = [keepalive.run_check(name) for name in keepalive.CHECKS]
    assert {r.status for r in results} == {"skipped"}
    assert keepalive.main(["all"]) == 0


def test_a_failing_check_fails_the_run_and_sends_one_alert(monkeypatch, clean_env):
    def broken() -> str:
        raise RuntimeError("HTTP 503 from https://cluster.qdrant.io/collections")
    monkeypatch.setitem(keepalive.CHECKS, "qdrant", broken)
    monkeypatch.setitem(keepalive.CHECKS, "mongodb", lambda: "reachable")

    assert keepalive.main(["qdrant", "mongodb"]) == 1
    (subject, text), = clean_env
    assert subject == "Verito monitor: qdrant failed"
    assert "HTTP 503" in text and "resume the cluster" in text and "mongodb: ok" in text


def test_healthy_run_sends_nothing(monkeypatch, clean_env):
    monkeypatch.setitem(keepalive.CHECKS, "qdrant", lambda: "reachable")
    monkeypatch.setenv("LAST_COMMIT_AT", str(int(time.time()) - 10 * 86400))
    assert keepalive.main(["qdrant"]) == 0 and clean_env == []


def test_reminder_starts_at_day_50(monkeypatch, clean_env):
    assert keepalive.commit_reminder(49.9) == "" and keepalive.commit_reminder(None) == ""
    assert "10 day(s) left" in keepalive.commit_reminder(50.2)

    monkeypatch.setitem(keepalive.CHECKS, "qdrant", lambda: "reachable")
    monkeypatch.setenv("LAST_COMMIT_AT", str(int(time.time()) - 53 * 86400))
    assert keepalive.main(["qdrant"]) == 0                     # a reminder is not a failure
    (subject, text), = clean_env
    assert subject == "Verito monitor: make a commit to keep the checks running"
    assert "no commits for 53 days" in text


def test_a_failed_alert_fails_the_run(monkeypatch):
    def broken() -> str:
        raise RuntimeError("down")

    def no_mail(subject, text):
        raise RuntimeError("HTTP 401 from https://api.brevo.com/v3/smtp/email")
    monkeypatch.setitem(keepalive.CHECKS, "qdrant", broken)
    monkeypatch.setattr(keepalive, "send_email", no_mail)
    assert keepalive.main(["qdrant"]) == 1


def test_unknown_check_is_rejected():
    assert keepalive.main(["qdrnt"]) == 2


def test_test_email_sends_one_message(clean_env):
    assert keepalive.main(["--test-email"]) == 0
    (subject, _), = clean_env
    assert subject == "Verito monitor: test email"
