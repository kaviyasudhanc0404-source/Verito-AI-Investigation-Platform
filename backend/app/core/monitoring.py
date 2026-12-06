"""
core/monitoring.py
------------------
Crash reports to Sentry, only when SENTRY_DSN is set. A report describes the failure, never the
case: no user details, cookies, request or AI bodies, query strings, database query values or
stack-frame variables are collected, and read-only share tokens are masked in URLs.
"""

from __future__ import annotations

import re

from app.core.config import Settings

SHARE_TOKEN = re.compile(r"(/shared/)[^/?#]+")

PRIVATE = {
    "user_info": False,
    "cookies": {"mode": "off"},
    "http_bodies": [],
    "url_query_params": {"mode": "off"},
    "gen_ai": {"inputs": False, "outputs": False},
    "database_query_data": False,
    "stack_frame_variables": False,
}


def mask_url(url: str) -> str:
    return SHARE_TOKEN.sub(r"\1[token]", url)


def scrub(event: dict, _hint: dict | None = None) -> dict:
    """Last pass before an event leaves the server: mask share tokens wherever a URL appears."""
    request = event.get("request") or {}
    if request.get("url"):
        request["url"] = mask_url(request["url"])
    for crumb in (event.get("breadcrumbs") or {}).get("values", []):
        data = crumb.get("data") or {}
        if isinstance(data.get("url"), str):
            data["url"] = mask_url(data["url"])
    return event


def init_monitoring(settings: Settings, release: str) -> bool:
    """Start Sentry if configured; returns whether it is on."""
    if not settings.sentry_dsn:
        return False
    import sentry_sdk

    sentry_sdk.init(
        dsn=settings.sentry_dsn,
        environment=settings.environment,
        release=f"verito-api@{release}",
        data_collection=PRIVATE,
        traces_sample_rate=0.0,          # errors only: the free plan's quota goes to crashes
        before_send=scrub,
    )
    return True
