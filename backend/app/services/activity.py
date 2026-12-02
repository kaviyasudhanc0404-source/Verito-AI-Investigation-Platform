"""
services/activity.py
--------------------
The case's audit trail: who did what, and when (files added or removed, runs started,
plans approved, findings reviewed, reports exported or shared, shared links opened).

Logging never breaks the action it records — a failed write is only logged.
"""

import logging

from app.database import collections
from app.utils.datetime_utils import as_utc, utcnow

logger = logging.getLogger(__name__)

SYSTEM = "VERITO"


def actor(user: dict) -> str:
    return user.get("name") or user.get("email") or "Unknown user"


async def record(investigation_id: str, who: str, action: str, text: str) -> None:
    """action: a short code the UI picks an icon by (e.g. "review"); text: the sentence shown."""
    try:
        await collections.activity().insert_one(
            {"investigation_id": investigation_id, "actor": who, "action": action, "text": text[:500],
             "at": utcnow()})
    except Exception:
        logger.exception("Could not record activity for %s", investigation_id)


async def clear(investigation_id: str) -> int:
    """Permanently delete the case's activity log (the only place it is stored); returns how many entries."""
    result = await collections.activity().delete_many({"investigation_id": investigation_id})
    return result.deleted_count


async def recent(investigation_id: str, limit: int = 200) -> list[dict]:
    rows = await collections.activity().find(
        {"investigation_id": investigation_id}, sort=[("at", -1)], limit=limit).to_list(length=None)
    return [{"actor": r["actor"], "action": r["action"], "text": r["text"], "at": as_utc(r["at"]).isoformat()}
            for r in rows]
