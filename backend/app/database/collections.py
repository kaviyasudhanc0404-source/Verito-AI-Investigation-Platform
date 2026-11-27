"""
database/collections.py
------------------------
Typed accessors for each MongoDB collection.
Import from here instead of hardcoding collection names.
"""

from motor.motor_asyncio import AsyncIOMotorCollection

from app.database.mongodb import get_database


def users() -> AsyncIOMotorCollection:
    return get_database()["users"]


def investigations() -> AsyncIOMotorCollection:
    return get_database()["investigations"]


def evidence() -> AsyncIOMotorCollection:
    return get_database()["evidence"]


def agent_runs() -> AsyncIOMotorCollection:
    return get_database()["agent_runs"]


def reports() -> AsyncIOMotorCollection:
    return get_database()["reports"]


def chat_messages() -> AsyncIOMotorCollection:
    return get_database()["chat_messages"]


def run_events() -> AsyncIOMotorCollection:
    """Every live event of every run, in order — the source of the SSE stream (survives restarts)."""
    return get_database()["run_events"]


def llm_cache() -> AsyncIOMotorCollection:
    """Replies to identical pipeline prompts, so a resumed or repeated run spends no tokens twice."""
    return get_database()["llm_cache"]


def usage_events() -> AsyncIOMotorCollection:
    """One row per metered action (run started, question asked) — the daily fair-use allowance."""
    return get_database()["usage_events"]


def shares() -> AsyncIOMotorCollection:
    """Read-only report links (the _id is the secret token); expired links are removed by a TTL index."""
    return get_database()["shares"]


def activity() -> AsyncIOMotorCollection:
    """Who did what to a case, and when — the case's audit trail."""
    return get_database()["activity"]
