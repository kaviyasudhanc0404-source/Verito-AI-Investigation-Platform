"""
api/reports.py
--------------
Read the final report, record the analyst's review of each finding, or download
the report as PDF / DOCX / JSON (dismissed findings are left out of PDF and Word).
"""

from typing import Literal

from fastapi import APIRouter, Depends
from fastapi.responses import Response
from pydantic import BaseModel

from app.core.exceptions import NotFoundException
from app.dependencies.auth import get_current_user, get_owned_investigation
from app.schemas.report import ReportResponse
from app.services import activity
from app.services.report_export_service import ExportFormat, export_report
from app.services.report_service import get_report, review_finding

router = APIRouter(prefix="/reports", tags=["Reports"])
_DECISION = {"confirmed": "Confirmed", "dismissed": "Dismissed", "needs_follow_up": "Flagged for follow-up",
             "": "Cleared the review of"}


class ReviewRequest(BaseModel):
    decision: Literal["confirmed", "dismissed", "needs_follow_up", ""]
    note: str = ""


async def _saved_report(investigation_id: str) -> dict:
    report = await get_report(investigation_id)
    if not report:
        raise NotFoundException("Report not yet available for this investigation.")
    return report


@router.get("/{investigation_id}", response_model=ReportResponse)
async def get_report_endpoint(inv: dict = Depends(get_owned_investigation)) -> ReportResponse:
    return ReportResponse.from_document(await _saved_report(inv["_id"]))


@router.put("/{investigation_id}/findings/{finding_id}/review")
async def review_finding_endpoint(finding_id: str, body: ReviewRequest,
                                  inv: dict = Depends(get_owned_investigation),
                                  user: dict = Depends(get_current_user)) -> dict:
    report = await _saved_report(inv["_id"])
    if not any(f.get("id") == finding_id for f in report.get("findings", []) if isinstance(f, dict)):
        raise NotFoundException(f"Finding {finding_id} is not in this report.")
    who = activity.actor(user)
    review = await review_finding(inv["_id"], finding_id, body.decision, body.note, who)
    title = next(f.get("title", "") for f in report["findings"] if isinstance(f, dict) and f.get("id") == finding_id)
    note = f" — “{body.note.strip()[:200]}”" if body.decision and body.note.strip() else ""
    await activity.record(inv["_id"], who, "review",
                          f"{_DECISION[body.decision]} {finding_id} “{title[:120]}”{note}.")
    return {"finding_id": finding_id, "review": review}


@router.get("/{investigation_id}/export/{file_format}")
async def export_report_endpoint(file_format: ExportFormat, inv: dict = Depends(get_owned_investigation),
                                 user: dict = Depends(get_current_user)) -> Response:
    report = ReportResponse.from_document(await _saved_report(inv["_id"]))
    content, media_type, filename = export_report(report, file_format, case_title=inv.get("title", ""),
                                                  case_id=inv["_id"])
    await activity.record(inv["_id"], activity.actor(user), "export", f"Downloaded the report ({file_format.upper()}).")
    return Response(content=content, media_type=media_type,
                    headers={"Content-Disposition": f'attachment; filename="{filename}"'})
