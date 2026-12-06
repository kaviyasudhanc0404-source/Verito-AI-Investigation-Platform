"""
tests/test_monitoring.py
------------------------
Crash reports: off without SENTRY_DSN, and when on, a real crash's report carries no case data
(body, query, cookies, variables) and no share token. Events are captured in memory, never sent.
"""

import sentry_sdk
from fastapi import FastAPI, Request
from fastapi.testclient import TestClient
from sentry_sdk.transport import Transport

from app.core.config import get_settings
from app.core.monitoring import init_monitoring, mask_url

SECRET = "the-suspect-was-at-the-warehouse"


class Capture(Transport):
    def __init__(self, options=None):
        super().__init__(options)
        self.events: list[dict] = []

    def capture_envelope(self, envelope):
        self.events += [item.payload.json for item in envelope.items if item.type == "event"]


def test_off_without_a_dsn():
    assert init_monitoring(get_settings().model_copy(update={"sentry_dsn": ""}), "test") is False


def test_share_tokens_are_masked():
    assert mask_url("https://api.example.com/api/shared/abc123?x=1") == "https://api.example.com/api/shared/[token]?x=1"
    assert mask_url("https://app.example.com/investigations/inv_1") == "https://app.example.com/investigations/inv_1"


def test_a_crash_report_carries_no_case_data(monkeypatch):
    capture = Capture()
    real_init = sentry_sdk.init
    monkeypatch.setattr(sentry_sdk, "init", lambda **options: real_init(**options, transport=capture))
    settings = get_settings().model_copy(update={"sentry_dsn": "https://public@o0.ingest.sentry.io/0"})

    app = FastAPI()

    @app.post("/api/shared/{token}")
    async def crash(token: str, request: Request):
        case_text = (await request.json())["note"]          # a local variable holding case data
        raise RuntimeError(f"report failed for {len(case_text)} characters")

    try:
        assert init_monitoring(settings, "test") is True
        TestClient(app, raise_server_exceptions=False, cookies={"session": SECRET}).post(
            f"/api/shared/tok_{SECRET}?q={SECRET}", json={"note": SECRET})
        sentry_sdk.flush()
    finally:
        sentry_sdk.get_client().close()
        real_init()                                          # back to a client that sends nothing

    (event,) = capture.events
    assert event["exception"]["values"][-1]["value"] == "report failed for 32 characters"
    assert event["request"]["url"].endswith("/api/shared/[token]")
    assert SECRET not in str(event)                          # not in the URL, body, query, cookies or frames
