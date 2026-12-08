"""
tests/test_production.py
------------------------
Production hardening: unsafe settings are named before the server starts, login and
sign-up are throttled, and the API docs are only served while developing.
"""

import pytest

from app.core.config import Settings
from app.core.exceptions import TooManyRequestsException, UnauthorizedException
from app.services import throttle

SAFE = dict(environment="production", storage_backend="s3", s3_bucket="verito-evidence",
            jwt_secret="x" * 64, frontend_url="https://verito.vercel.app")


def settings(**overrides) -> Settings:
    return Settings.model_construct(**{**SAFE, **overrides})


def test_safe_production_settings_pass():
    assert settings().is_production and settings().production_problems() == []


def test_unsafe_production_settings_are_named():
    problems = settings(storage_backend="local", jwt_secret="short",
                        frontend_url="http://localhost:3000").production_problems()
    assert len(problems) == 3
    assert any("STORAGE_BACKEND" in p for p in problems)
    assert any("JWT_SECRET" in p for p in problems)
    assert any("FRONTEND_URL" in p for p in problems)


def test_development_is_the_default():
    assert not Settings.model_construct().is_production


# ── Throttling ───────────────────────────────────────────────────────────────

async def fail_login(email="a@x.io", ip="1.2.3.4"):
    with pytest.raises(UnauthorizedException):
        async with throttle.guard("login", email=email, ip=ip):
            raise UnauthorizedException("Invalid email or password.")


@pytest.mark.asyncio
async def test_login_locks_an_email_after_eight_failures(usage_events):
    for _ in range(8):
        await fail_login()
    with pytest.raises(TooManyRequestsException, match="wait 15 minutes"):
        async with throttle.guard("login", email="A@X.io", ip="9.9.9.9"):   # same email, any case or address
            pass
    async with throttle.guard("login", email="other@x.io", ip="9.9.9.9"):  # other accounts are unaffected
        pass


@pytest.mark.asyncio
async def test_successful_attempts_are_not_counted(usage_events):
    for _ in range(20):
        async with throttle.guard("login", email="a@x.io", ip="1.2.3.4"):
            pass
    assert usage_events.docs == []


@pytest.mark.asyncio
async def test_signup_counts_every_attempt(usage_events):
    for _ in range(5):
        async with throttle.guard("signup", ip="5.6.7.8"):
            pass
    with pytest.raises(TooManyRequestsException):
        async with throttle.guard("signup", ip="5.6.7.8"):
            pass
