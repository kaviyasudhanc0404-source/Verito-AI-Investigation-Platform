"""
services/usage.py
-----------------
Fair use on a public deployment: every user shares the same free Groq / Gemini quotas, so
each account gets a rolling 24-hour allowance of investigation runs and Ask Verito questions,
and a storage cap across all of its cases.

  async with allowance(user, "run"):  ...   # 429 when the day's allowance is used; refunded on error
  await summary(user)                       # what the UI shows: used / limit / resets_at, storage

Accounts listed in UNLIMITED_EMAILS (the owner, reviewers) have no daily limits.
"""

from contextlib import asynccontextmanager
from datetime import timedelta
from typing import AsyncIterator, Literal

from app.core.config import get_settings
from app.core.exceptions import TooManyRequestsException
from app.database import collections
from app.utils.datetime_utils import as_utc, utcnow

Kind = Literal["run", "question"]
_WINDOW = timedelta(hours=24)
_NOUN = {"run": "investigation runs", "question": "questions"}


def _limit(kind: Kind) -> int:
    settings = get_settings()
    return settings.max_runs_per_day if kind == "run" else settings.max_questions_per_day


def unlimited(user: dict) -> bool:
    emails = {e.strip().lower() for e in get_settings().unlimited_emails.split(",") if e.strip()}
    return (user.get("email") or "").lower() in emails


async def _window(user_id: str, kind: Kind) -> tuple[int, object]:
    """(actions in the last 24 h, time the oldest of them leaves the window)."""
    since = utcnow() - _WINDOW
    query = {"user_id": user_id, "kind": kind, "at": {"$gte": since}}
    used = await collections.usage_events().count_documents(query)
    oldest = await collections.usage_events().find_one(query, sort=[("at", 1)])
    return used, (as_utc(oldest["at"]) + _WINDOW if oldest else None)


@asynccontextmanager
async def allowance(user: dict, kind: Kind) -> AsyncIterator[None]:
    """Spend one unit of the user's daily allowance for the enclosed action (refunded if it fails)."""
    limit = _limit(kind)
    if not limit or unlimited(user):
        yield
        return
    used, resets_at = await _window(user["_id"], kind)
    if used >= limit:
        when = resets_at.strftime("%H:%M UTC") if resets_at else "in 24 hours"
        raise TooManyRequestsException(
            f"You have used today's {limit} {_NOUN[kind]}. More become available at {when}.")
    event = await collections.usage_events().insert_one({"user_id": user["_id"], "kind": kind, "at": utcnow()})
    try:
        yield
    except BaseException:
        await collections.usage_events().delete_one({"_id": event.inserted_id})
        raise


async def record_tokens(user_id: str, tokens: int) -> None:
    """Note the AI tokens one investigation run spent (shown to the user as "used in the last 24 h")."""
    if tokens > 0:
        await collections.usage_events().insert_one(
            {"user_id": user_id, "kind": "tokens", "amount": int(tokens), "at": utcnow()})


async def _tokens_today(user_id: str) -> int:
    rows = await collections.usage_events().aggregate([
        {"$match": {"user_id": user_id, "kind": "tokens", "at": {"$gte": utcnow() - _WINDOW}}},
        {"$group": {"_id": None, "total": {"$sum": "$amount"}}},
    ]).to_list(length=1)
    return int(rows[0]["total"]) if rows else 0


async def stored_bytes(user_id: str, investigation_id: str | None = None) -> int:
    """Evidence bytes the user stores (shared sample files do not count)."""
    match = {"user_id": user_id, "shared_storage": {"$ne": True}}
    if investigation_id:
        match["investigation_id"] = investigation_id
    rows = await collections.evidence().aggregate([
        {"$match": match}, {"$group": {"_id": None, "total": {"$sum": "$size_bytes"}}},
    ]).to_list(length=1)
    return int(rows[0]["total"]) if rows else 0


async def summary(user: dict) -> dict:
    settings = get_settings()
    free = unlimited(user)
    out: dict = {"unlimited": free}
    for kind in ("run", "question"):
        limit = 0 if free else _limit(kind)
        used, resets_at = await _window(user["_id"], kind) if limit else (0, None)
        out[f"{kind}s"] = {"used": used, "limit": limit, "left": max(limit - used, 0) if limit else None,
                           "resets_at": resets_at.isoformat() if resets_at and used >= limit else None}
    out["tokens"] = {"used_today": await _tokens_today(user["_id"]), "per_run": settings.run_token_budget}
    out["storage"] = {
        "used_bytes": await stored_bytes(user["_id"]),
        "limit_bytes": settings.max_user_storage_mb * 1024 * 1024,
        "case_limit_bytes": settings.max_case_upload_mb * 1024 * 1024,
        "file_limit_bytes": settings.max_upload_mb * 1024 * 1024,
    }
    return out
