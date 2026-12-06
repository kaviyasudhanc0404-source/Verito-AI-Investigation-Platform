"""
tests/test_production.py
------------------------
Production hardening: unsafe settings are named before the server starts, login and
sign-up are throttled, and the API docs are only served while developing.
"""

from app.core.config import Settings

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
