"""
api/shares.py
-------------
Read-only report links for people without an account (a manager, a reviewer).

  POST   /reports/{id}/shares            create a link (expires after 1–30 days)
  GET    /reports/{id}/shares            the case's active links
  DELETE /reports/{id}/shares/{token}    revoke a link
  GET    /shared/{token}                 the report, read-only (no sign-in)
  GET    /shared/{token}/export/{fmt}    the report as PDF / Word / JSON (no sign-in)

The token is 32 random bytes (unguessable) and is the link's only credential. Expired links
stop working at once and MongoDB removes them (TTL index). The shared copy leaves out
dismissed findings and the run internals; evidence files are never reachable through it.
"""

import secrets
from datetime import timedelta

from fastapi import APIRouter, Depends
from fastapi.responses import Response
from pydantic import BaseModel, Field

from app.core.config import get_settings
from app.core.exceptions import BadRequestException, NotFoundException
from app.database import collections
from app.dependencies.auth import get_current_user, get_owned_investigation
from app.schemas.report import ReportResponse
from app.services import activity
from app.services.report_export_service import ExportFormat, export_report
from app.services.report_service import get_report
from app.utils.datetime_utils import as_utc, utcnow

router = APIRouter(tags=["Shared reports"])
_MAX_ACTIVE = 10
_VIEW_LOG_GAP = timedelta(minutes=30)       # repeated opens of one link are logged at most this often


class CreateShareRequest(BaseModel):
    days: int = Field(7, ge=1)


def _public(share: dict) -> dict:
    return {"token": share["_id"], "created_by": share.get("created_by", ""),
            "created_at": as_utc(share["created_at"]).isoformat(),
            "expires_at": as_utc(share["expires_at"]).isoformat(), "views": share.get("views", 0)}


def _active(investigation_id: str) -> dict:
    return {"investigation_id": investigation_id, "expires_at": {"$gt": utcnow()}}


@router.post("/reports/{investigation_id}/shares", status_code=201)
async def create_share(body: CreateShareRequest, inv: dict = Depends(get_owned_investigation),
                       user: dict = Depends(get_current_user)) -> dict:
    max_days = get_settings().share_max_days
    if body.days > max_days:
        raise BadRequestException(f"Links can last at most {max_days} days.")
    if not await get_report(inv["_id"]):
        raise BadRequestException("The report is not ready yet.")
    if await collections.shares().count_documents(_active(inv["_id"])) >= _MAX_ACTIVE:
        raise BadRequestException(f"A case can have {_MAX_ACTIVE} active links. Revoke one first.")
    now = utcnow()
    share = {"_id": secrets.token_urlsafe(32), "investigation_id": inv["_id"], "user_id": inv["user_id"],
             "created_by": activity.actor(user), "created_at": now, "expires_at": now + timedelta(days=body.days),
             "views": 0}
    await collections.shares().insert_one(share)
    await activity.record(inv["_id"], share["created_by"], "share",
                          f"Created a read-only report link valid for {body.days} day{'s' * (body.days > 1)}.")
    return _public(share)


@router.get("/reports/{investigation_id}/shares")
async def list_shares(inv: dict = Depends(get_owned_investigation)) -> list[dict]:
    rows = await collections.shares().find(_active(inv["_id"]), sort=[("created_at", -1)]).to_list(length=None)
    return [_public(s) for s in rows]


@router.delete("/reports/{investigation_id}/shares/{token}", status_code=204)
async def revoke_share(token: str, inv: dict = Depends(get_owned_investigation),
                       user: dict = Depends(get_current_user)) -> None:
    result = await collections.shares().delete_one({"_id": token, "investigation_id": inv["_id"]})
    if not result.deleted_count:
        raise NotFoundException("This link no longer exists.")
    await activity.record(inv["_id"], activity.actor(user), "share", "Revoked a read-only report link.")


async def _shared_report(token: str, *, count_view: bool) -> tuple[dict, ReportResponse]:
    share = await collections.shares().find_one({"_id": token, "expires_at": {"$gt": utcnow()}})
    inv = await collections.investigations().find_one({"_id": share["investigation_id"]}) if share else None
    doc = await get_report(inv["_id"]) if inv else None
    if not doc:
        raise NotFoundException("This link has expired or was revoked.")
    reviews = doc.get("reviews") or {}
    doc = {**doc, "findings": [f for f in doc.get("findings", [])
                               if isinstance(f, dict) and (reviews.get(f.get("id")) or {}).get("decision") != "dismissed"],
           "diagnostics": {}, "run": {}, "processing_notes": []}
    if count_view:
        last = share.get("last_viewed_at")
        await collections.shares().update_one({"_id": token}, {"$inc": {"views": 1}, "$set": {"last_viewed_at": utcnow()}})
        if not last or utcnow() - as_utc(last) > _VIEW_LOG_GAP:
            await activity.record(inv["_id"], "Shared link", "view", "The report was opened through a shared link.")
    return {**inv, "share": share}, ReportResponse.from_document(doc)


@router.get("/shared/{token}")
async def open_shared(token: str) -> dict:
    inv, report = await _shared_report(token, count_view=True)
    return {"case_title": inv.get("title", ""), "expires_at": as_utc(inv["share"]["expires_at"]).isoformat(),
            "shared_by": inv["share"].get("created_by", ""), "report": report.model_dump()}


@router.get("/shared/{token}/export/{file_format}")
async def export_shared(token: str, file_format: ExportFormat) -> Response:
    inv, report = await _shared_report(token, count_view=False)
    content, media_type, filename = export_report(report, file_format, case_title=inv.get("title", ""),
                                                  case_id=inv["_id"])
    return Response(content=content, media_type=media_type,
                    headers={"Content-Disposition": f'attachment; filename="{filename}"'})
