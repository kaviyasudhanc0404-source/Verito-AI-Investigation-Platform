"""
services/report_service.py
---------------------------
Store and retrieve the final investigation report in MongoDB (one per investigation).
A re-run's report records what changed since the previous one, and the analyst's finding
reviews move to the same findings in the new report (services/report_diff.py).
"""

from typing import Optional

from app.database import collections
from app.services.report_diff import carry_reviews, diff_reports
from app.utils.datetime_utils import utcnow


async def save_report(investigation_id: str, report: dict) -> None:
    """Insert or replace the investigation's report."""
    previous = await collections.reports().find_one(
        {"investigation_id": investigation_id},
        {"findings": 1, "hypotheses": 1, "evidence": 1, "reviews": 1, "generated_at": 1},
    )
    extra = {"changes": diff_reports(previous, report), "reviews": carry_reviews(previous, report)} \
        if previous else {"changes": {}, "reviews": {}}
    await collections.reports().replace_one(
        {"investigation_id": investigation_id},
        {"investigation_id": investigation_id, **report, **extra},
        upsert=True,
    )


async def update_report(investigation_id: str, **fields) -> None:
    """Set top-level fields on an existing report (e.g. the run diagnostics)."""
    await collections.reports().update_one({"investigation_id": investigation_id}, {"$set": fields})


async def get_report(investigation_id: str) -> Optional[dict]:
    return await collections.reports().find_one({"investigation_id": investigation_id})


async def review_finding(investigation_id: str, finding_id: str, decision: str, note: str, by: str) -> dict:
    """Record (or clear, with decision "") the analyst's decision on one finding."""
    if decision:
        review = {"decision": decision, "note": note.strip()[:1000], "by": by, "at": utcnow().isoformat()}
        await collections.reports().update_one({"investigation_id": investigation_id},
                                               {"$set": {f"reviews.{finding_id}": review}})
        return review
    await collections.reports().update_one({"investigation_id": investigation_id},
                                           {"$unset": {f"reviews.{finding_id}": ""}})
    return {}
