"""
services/throttle.py
--------------------
Slows down password guessing and keeps the public assistant fair. Attempts are recorded in MongoDB (usage_events, which expire
on their own after two days), so the limits hold across every server instance.

    async with throttle.guard("login", email=email, ip=ip):
        user = await auth_service.login(email, password)   # a failure is counted

  login     8 failed sign-ins per email, 30 per address, in 15 minutes
  password  8 wrong "current password" checks per account, in 15 minutes
  signup    5 sign-ups per address, in an hour
  reset_request  3 reset emails per email address, 10 per address, in an hour (no inbox flooding)
  reset     20 failed reset-link uses per address, in 15 minutes
  assistant 30 home-page assistant questions per address, in an hour
  assistant_voice  20 spoken questions (transcriptions) per address, in an hour

The address comes from X-Forwarded-For, which a client can set: the per-email and per-account
limits are the real protection, the per-address limit a coarse backstop that can never lock
anyone else out.
"""

import math
from contextlib import asynccontextmanager
from dataclasses import dataclass
from datetime import timedelta
from typing import AsyncIterator

from app.core.exceptions import BadRequestException, TooManyRequestsException, UnauthorizedException
from app.database import collections
from app.utils.datetime_utils import as_utc, utcnow


@dataclass(frozen=True)
class Rule:
    window: timedelta
    limits: dict[str, int]          # key name → attempts allowed in the window
    failures_only: bool = True      # count only failed attempts (sign-up counts every attempt)
    message: str = "Too many attempts."


RULES = {
    "login": Rule(timedelta(minutes=15), {"email": 8, "ip": 30}),
    "password": Rule(timedelta(minutes=15), {"user": 8}),
    "signup": Rule(timedelta(hours=1), {"ip": 5}, failures_only=False),
    "reset_request": Rule(timedelta(hours=1), {"email": 3, "ip": 10}, failures_only=False,
                          message="Too many reset requests."),
    "reset": Rule(timedelta(minutes=15), {"ip": 20}),
    "assistant": Rule(timedelta(hours=1), {"ip": 30}, failures_only=False,
                      message="You have asked a lot of questions in a short time."),
    "assistant_voice": Rule(timedelta(hours=1), {"ip": 20}, failures_only=False,
                            message="You have sent a lot of voice questions in a short time."),
}


async def _check(action: str, rule: Rule, keys: dict[str, str]) -> None:
    since = utcnow() - rule.window
    for name, limit in rule.limits.items():
        if not keys.get(name):
            continue
        query = {"kind": f"throttle:{action}", f"key.{name}": keys[name], "at": {"$gte": since}}
        if await collections.usage_events().count_documents(query) >= limit:
            oldest = await collections.usage_events().find_one(query, sort=[("at", 1)])
            wait = (as_utc(oldest["at"]) + rule.window - utcnow()).total_seconds() if oldest else 60
            minutes = max(1, math.ceil(wait / 60))
            raise TooManyRequestsException(
                f"{rule.message} Please wait {minutes} minute{'s' if minutes != 1 else ''} and try again.")


async def _record(action: str, keys: dict[str, str]) -> None:
    await collections.usage_events().insert_one({"kind": f"throttle:{action}", "key": keys, "at": utcnow()})


@asynccontextmanager
async def guard(action: str, **keys: str | None) -> AsyncIterator[None]:
    """Refuse the attempt when a limit is reached; count it (or its failure) otherwise."""
    rule = RULES[action]
    keys = {name: str(value).strip().lower() for name, value in keys.items() if value}
    await _check(action, rule, keys)
    if not rule.failures_only:
        await _record(action, keys)
    try:
        yield
    except (UnauthorizedException, BadRequestException):
        if rule.failures_only:
            await _record(action, keys)
        raise
