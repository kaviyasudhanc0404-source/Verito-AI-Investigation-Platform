"""
tests/test_emails.py
--------------------
Verito's emails: the branded templates, the password-reset flow (single-use, expiring,
hashed tokens that sign out old sessions), each email's trigger and the owner's alerts.
No email leaves the test run (see the `outbox` fixture in conftest.py).
"""

import hashlib
from datetime import datetime, timedelta, timezone
from unittest.mock import AsyncMock, MagicMock, patch

import pytest
from httpx import ASGITransport, AsyncClient

from app.core.exceptions import BadRequestException, UnauthorizedException
from app.core.security import create_access_token, verify_password
from app.dependencies.auth import get_current_user
from app.emails import templates
from app.main import app
from app.services import account_service, auth_service, mail_service
from app.utils.datetime_utils import utcnow

NOW = datetime(2026, 12, 8, 14, 5, tzinfo=timezone.utc)
ALL = {
    "welcome": templates.welcome("Asha Raman", "https://verito.app/app"),
    "reset": templates.password_reset("Asha Raman", "https://verito.app/reset-password#token=abc", 30),
    "changed": templates.password_changed("Asha Raman", "asha@x.io", NOW, "https://verito.app/reset-password"),
    "deleted": templates.account_deleted("Asha Raman", "asha@x.io", NOW, "https://verito.app"),
    "report": templates.report_ready("Asha Raman", "https://verito.app/app?case=inv_1&tab=report", NOW, "https://verito.app/app"),
    "alert": templates.alert("Verito monitor: qdrant failed", "These checks failed:\n  - qdrant: HTTP 503\n\nRun log: https://github.com/o/r/actions/runs/1"),
}


def _users(user: dict | None = None, modified: int = 1):
    users = MagicMock()
    users.find_one = AsyncMock(return_value=user)
    users.update_one = AsyncMock(return_value=MagicMock(modified_count=modified))
    users.insert_one = AsyncMock()
    return users


# ── Templates ────────────────────────────────────────────────────────────────

@pytest.mark.parametrize("name", ALL)
def test_every_email_has_the_layout_a_text_copy_and_its_link(name):
    email = ALL[name]
    assert email.subject and "VERITO" in email.html and "max-width:560px" in email.html
    assert '<meta name="color-scheme" content="dark">' in email.html and "@media (max-width:600px)" in email.html
    assert "<" not in email.text and email.text.strip()
    link = {"welcome": "/app", "reset": "#token=abc", "changed": "/reset-password", "deleted": "https://verito.app",
            "report": "case=inv_1", "alert": "actions/runs/1"}[name]
    assert link in email.html and link in email.text


def test_names_are_escaped_and_greeted_by_first_name():
    email = templates.welcome('<script>alert(1)</script> "Bob"', "https://verito.app/app")
    assert "<script>" not in email.html and "&lt;script&gt;" in email.html
    assert templates.welcome("", "u").text.count("Hi there") == 1
    assert "Hi Asha," in ALL["welcome"].text


def test_reset_email_states_the_expiry_and_the_alert_turns_its_log_link_into_a_button():
    assert "In 30 minutes" in ALL["reset"].html
    assert "Open the run log" in ALL["alert"].html and "Run log:" not in ALL["alert"].html
    assert templates.when(NOW) == "8 Dec 2026, 14:05 UTC"


# ── Password reset ───────────────────────────────────────────────────────────

@pytest.mark.asyncio
async def test_unknown_email_gets_no_link(outbox):
    users = _users(None)
    with patch("app.database.collections.users", return_value=users):
        await auth_service.request_password_reset("nobody@x.io")
    users.update_one.assert_not_awaited()
    assert outbox == []


@pytest.mark.asyncio
async def test_reset_link_carries_a_token_whose_hash_alone_is_stored(outbox):
    user = {"_id": "u1", "name": "Asha Raman", "email": "asha@x.io", "password_hash": "h"}
    users = _users(user)
    with patch("app.database.collections.users", return_value=users):
        await auth_service.request_password_reset("asha@x.io")
    (to, email), = outbox
    token = email.text.split("#token=")[1].split()[0]
    stored = users.update_one.await_args.args[1]["$set"]["password_reset"]
    assert to == "asha@x.io" and email.subject == "Reset your Verito password"
    assert stored["token_hash"] == hashlib.sha256(token.encode()).hexdigest() and token not in str(stored)
    assert timedelta(minutes=29) < stored["expires_at"] - utcnow() <= timedelta(minutes=30)


@pytest.mark.asyncio
async def test_a_valid_token_sets_the_password_once_signs_out_sessions_and_confirms(outbox):
    token = "t" * 43
    user = {"_id": "u1", "name": "Asha", "email": "asha@x.io", "password_hash": "old",
            "password_reset": {"token_hash": hashlib.sha256(token.encode()).hexdigest(),
                               "expires_at": utcnow() + timedelta(minutes=5)}}
    users = _users(user)
    with patch("app.database.collections.users", return_value=users):
        await auth_service.reset_password(token, "brand-new-pass")
    query, update = users.update_one.await_args.args
    assert query == {"_id": "u1", "password_reset.token_hash": user["password_reset"]["token_hash"]}
    assert verify_password("brand-new-pass", update["$set"]["password_hash"])
    assert update["$set"]["sessions_valid_after"] and update["$unset"] == {"password_reset": ""}
    (to, email), = outbox
    assert email.subject == "Your Verito password was changed"


@pytest.mark.asyncio
@pytest.mark.parametrize("expires_in, modified", [(-1, 1), (5, 0)])   # expired; already used (race)
async def test_expired_or_used_links_are_refused(outbox, expires_in, modified):
    user = {"_id": "u1", "email": "a@x.io", "password_reset": {
        "token_hash": hashlib.sha256(b"tok").hexdigest(), "expires_at": utcnow() + timedelta(minutes=expires_in)}}
    with patch("app.database.collections.users", return_value=_users(user, modified)):
        with pytest.raises(BadRequestException, match="expired or was already used"):
            await auth_service.reset_password("tok", "brand-new-pass")
    assert outbox == []


@pytest.mark.asyncio
async def test_sessions_issued_before_a_reset_are_signed_out():
    old_token = create_access_token({"sub": "u1"})
    user = {"_id": "u1", "sessions_valid_after": utcnow() + timedelta(seconds=2)}
    credentials = MagicMock(credentials=old_token)
    with patch("app.dependencies.auth.get_user_by_id", new=AsyncMock(return_value=user)):
        with pytest.raises(UnauthorizedException, match="password was reset"):
            await get_current_user(credentials)
        user["sessions_valid_after"] = utcnow() - timedelta(minutes=1)
        assert await get_current_user(credentials) is user


@pytest.mark.asyncio
async def test_forgot_password_answers_the_same_for_any_email_and_is_rate_limited():
    async def post(email):
        async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as ac:
            return await ac.post("/api/auth/forgot-password", json={"email": email},
                                 headers={"X-Forwarded-For": "4.4.4.4"})

    with patch("app.services.auth_service.request_password_reset", new=AsyncMock()) as request:
        known, unknown = await post("asha@x.io"), await post("nobody@x.io")
        assert known.status_code == unknown.status_code == 202 and known.json() == unknown.json()
        await post("asha@x.io"), await post("asha@x.io")
        assert (await post("asha@x.io")).status_code == 429          # 3 per email per hour
    assert request.await_count == 4


@pytest.mark.asyncio
async def test_reset_password_endpoint_rejects_a_short_password():
    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as ac:
        response = await ac.post("/api/auth/reset-password", json={"token": "x", "password": "short"})
    assert response.status_code == 422


# ── The other emails ─────────────────────────────────────────────────────────

@pytest.mark.asyncio
async def test_sign_up_sends_the_welcome_email(outbox):
    with patch("app.database.collections.users", return_value=_users(None)):
        await auth_service.signup("Asha Raman", "asha@x.io", "long-enough-1")
    (to, email), = outbox
    assert to == "asha@x.io" and email.subject == "Welcome to Verito"


@pytest.mark.asyncio
async def test_changing_or_adding_a_password_is_confirmed(outbox):
    from app.core.security import hash_password

    with patch("app.database.collections.users", return_value=_users(None)):
        await auth_service.update_profile({"_id": "u1", "name": "A", "email": "a@x.io", "password_hash": hash_password("old-pass-1")},
                                          current_password="old-pass-1", new_password="new-pass-22")
        await auth_service.update_profile({"_id": "u2", "name": "B", "email": "b@x.io", "password_hash": None},
                                          new_password="first-pass-1")
        await auth_service.update_profile({"_id": "u3", "name": "C", "email": "c@x.io"}, name="Cee")
    assert [e.subject for _, e in outbox] == ["Your Verito password was changed",
                                              "A password was added to your Verito account"]


@pytest.mark.asyncio
async def test_deleting_the_account_sends_a_confirmation_last(outbox):
    user = {"_id": "u1", "name": "Asha", "email": "asha@x.io"}
    found = MagicMock()
    found.to_list = AsyncMock(return_value=[])
    cases = MagicMock(find=MagicMock(return_value=found))
    many = MagicMock(delete_many=AsyncMock(), delete_one=AsyncMock())
    with patch("app.database.collections.investigations", return_value=cases), \
         patch("app.database.collections.chat_messages", return_value=many), \
         patch("app.database.collections.usage_events", return_value=many), \
         patch("app.database.collections.users", return_value=many):
        await account_service.delete_account(user)
    many.delete_one.assert_awaited_once()
    (to, email), = outbox
    assert to == "asha@x.io" and email.subject == "Your Verito account has been deleted"


@pytest.mark.parametrize("setting, sent", [(None, True), (True, True), (False, False)])
def test_report_ready_respects_the_users_setting(outbox, setting, sent):
    user = {"_id": "u1", "name": "Asha", "email": "asha@x.io", **({} if setting is None else {"email_reports": setting})}
    mail_service.report_ready(user, "inv_9")
    assert bool(outbox) is sent
    if sent:
        assert "case=inv_9&tab=report" in outbox[0][1].text


def test_profile_reports_and_saves_the_report_email_setting():
    from app.schemas.auth import UpdateProfileRequest, UserResponse

    assert UserResponse.from_doc({"_id": "u", "name": "A", "email": "a@x.io"}).email_reports is True
    assert UpdateProfileRequest(email_reports=False).model_dump(exclude_unset=True) == {"email_reports": False}


# ── Delivery ─────────────────────────────────────────────────────────────────

@pytest.mark.asyncio
async def test_without_a_brevo_key_nothing_is_sent(monkeypatch):
    monkeypatch.undo()                                   # the real send(), with brevo still blocked
    from app.emails import brevo

    calls = []
    monkeypatch.setattr(brevo, "send", lambda *a, **k: calls.append(a))
    monkeypatch.setattr(mail_service.get_settings(), "brevo_api_key", "")
    mail_service.send("asha@x.io", ALL["welcome"])
    assert calls == []


def test_owner_alerts_use_the_verito_layout(monkeypatch):
    from app.emails import brevo
    from scripts import notify

    sent = []
    monkeypatch.setenv("BREVO_API_KEY", "key")
    monkeypatch.setenv("ALERT_EMAIL", "owner@x.io")
    monkeypatch.setenv("BREVO_SENDER_EMAIL", "")
    monkeypatch.setattr(brevo, "send", lambda email, **kw: sent.append((email, kw)))
    assert notify.send_email("Verito monitor: backup failed", "Backup failed: timeout") == "sent to ow…@x.io"
    (email, kw), = sent
    assert "Verito monitor" in email.html and "Backup failed: timeout" in email.html
    assert kw["to"] == kw["sender"] == "owner@x.io" and kw["sender_name"] == "Verito monitor"
