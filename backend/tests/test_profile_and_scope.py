"""
tests/test_profile_and_scope.py
-------------------------------
Profile details and password rules, and Ask Verito staying inside one case.
"""

from datetime import date
from unittest.mock import AsyncMock, MagicMock, patch

import pytest
from pydantic import ValidationError

from app.core.exceptions import BadRequestException
from app.core.security import hash_password
from app.schemas.auth import UpdateProfileRequest, UserResponse
from app.services import auth_service, rag_service


def _users():
    users = MagicMock()
    users.update_one = AsyncMock()
    users.find_one = AsyncMock(return_value=None)
    return users


# ── profile ──────────────────────────────────────────────────────────────────

def test_profile_fields_validate():
    ok = UpdateProfileRequest(date_of_birth="1990-04-12", phone="+60 12-345 6789", role="Forensic accountant")
    assert ok.date_of_birth == date(1990, 4, 12) and ok.phone == "+60 12-345 6789"
    assert UpdateProfileRequest(phone="  ", role="").phone is None
    for bad in ({"phone": "call me"}, {"phone": "12"}, {"role": "Wizard"},
                {"date_of_birth": date.today().isoformat()}):
        with pytest.raises(ValidationError):
            UpdateProfileRequest(**bad)


def test_user_response_reports_password_state():
    google = {"_id": "u1", "name": "A", "email": "a@x.io", "password_hash": None, "google_uid": "g1"}
    out = UserResponse.from_doc({**google, "date_of_birth": "1990-04-12", "role": "Other"})
    assert out.has_password is False and out.google_linked is True
    assert out.date_of_birth == date(1990, 4, 12)


@pytest.mark.asyncio
async def test_details_saved_only_when_sent():
    users = _users()
    user = {"_id": "u1", "name": "A", "email": "a@x.io", "phone": "+601234567", "role": "Other"}
    with patch("app.database.collections.users", return_value=users):
        body = UpdateProfileRequest(date_of_birth="1990-04-12", role=None)
        out = await auth_service.update_profile(user, **body.model_dump(exclude_unset=True))
    assert users.update_one.await_args.args[1] == {"$set": {"date_of_birth": "1990-04-12", "role": None}}
    assert out["phone"] == "+601234567"          # not sent, left alone


@pytest.mark.asyncio
async def test_password_change_needs_current_but_google_account_can_set_one():
    users = _users()
    with patch("app.database.collections.users", return_value=users):
        with_pw = {"_id": "u1", "name": "A", "email": "a@x.io", "password_hash": hash_password("old-pass-1")}
        with pytest.raises(BadRequestException):
            await auth_service.update_profile(with_pw, current_password="wrong-pass", new_password="new-pass-1")
        await auth_service.update_profile(with_pw, current_password="old-pass-1", new_password="new-pass-1")

        google = {"_id": "u2", "name": "B", "email": "b@x.io", "password_hash": None, "google_uid": "g"}
        out = await auth_service.update_profile(google, new_password="first-pass-1")
    assert out["password_hash"]


def test_check_password():
    user = {"password_hash": hash_password("right-pass-1")}
    auth_service.check_password(user, "right-pass-1")
    with pytest.raises(BadRequestException):
        auth_service.check_password(user, "wrong")
    with pytest.raises(BadRequestException):
        auth_service.check_password({"password_hash": None}, "anything")


# ── Ask Verito scope ─────────────────────────────────────────────────────────

@pytest.mark.asyncio
async def test_answers_use_only_this_cases_excerpts():
    chunks = [
        {"evidence_id": "E-001", "filename": "a.pdf", "text": "Case A invoice", "investigation_id": "inv_a"},
        {"evidence_id": "E-001", "filename": "b.pdf", "text": "Case B ledger", "investigation_id": "inv_b"},
    ]
    with patch.object(rag_service.vector_store, "query_evidence", return_value=chunks) as query:
        messages = await rag_service._messages("What was paid?", "inv_a", "u1", [], {"title": "Case A"})
    assert query.call_args.kwargs["investigation_id"] == "inv_a"
    assert query.call_args.kwargs["user_id"] == "u1"
    prompt = messages[-1]["content"]
    assert prompt.startswith("THIS CASE: Case A (case ID inv_a)")
    assert "Case A invoice" in prompt and "Case B ledger" not in prompt
    assert "ONE case" in messages[0]["content"]


def test_phone_country_is_a_two_letter_code():
    assert UpdateProfileRequest(phone_country="my").phone_country == "MY"
    assert UpdateProfileRequest(phone_country="").phone_country is None
    with pytest.raises(ValidationError):
        UpdateProfileRequest(phone_country="Malaysia")


# ── Activity log ─────────────────────────────────────────────────────────────

@pytest.mark.asyncio
async def test_clearing_activity_deletes_every_entry_of_that_case_only():
    from app.services import activity

    log = MagicMock()
    log.delete_many = AsyncMock(return_value=MagicMock(deleted_count=9))
    with patch("app.database.collections.activity", return_value=log):
        assert await activity.clear("inv_a") == 9
    log.delete_many.assert_awaited_once_with({"investigation_id": "inv_a"})


@pytest.mark.asyncio
async def test_each_runs_tokens_are_recorded_for_the_usage_panel():
    from app.services import usage

    events = MagicMock()
    events.insert_one = AsyncMock()
    with patch("app.database.collections.usage_events", return_value=events):
        await usage.record_tokens("u1", 0)                 # nothing spent: nothing written
        await usage.record_tokens("u1", 48_200)
    doc = events.insert_one.await_args.args[0]
    assert events.insert_one.await_count == 1
    assert (doc["user_id"], doc["kind"], doc["amount"]) == ("u1", "tokens", 48_200)
