"""
api/investigations.py
----------------------
Investigation CRUD, the sample case, the activity log, the run controls and the SSE stream.

  POST /investigations/sample              open the one-click sample case (copied on first use)
  GET  /investigations/{id}/activity       who did what to the case, newest first
  DELETE /investigations/{id}/activity     permanently clear that log
  POST /investigations/{id}/run            start the agents (case must have evidence; counts
                                           towards the user's daily run allowance)
  POST /investigations/{id}/run/resume     resume a stalled / failed / cancelled run
  POST /investigations/{id}/run/cancel     stop the run in progress
  POST /investigations/{id}/plan/approve   continue a run paused for plan review
  GET  /investigations/{id}/stream?after=N live events after sequence N (attach only —
                                           opening the stream never starts a run)
"""

import json
from typing import AsyncIterator

from fastapi import APIRouter, Depends, Query, Request
from fastapi.responses import StreamingResponse

from app.agents.base import AGENT_IDS
from app.core.exceptions import BadRequestException, ServiceException
from app.database import collections
from app.dependencies.auth import get_current_user, get_owned_investigation
from app.schemas.agent import AgentRunResponse
from app.schemas.chat import ChatMessageResponse
from app.schemas.evidence import EvidenceItemResponse
from app.schemas.investigation import (
    ApprovePlanRequest,
    CreateInvestigationRequest,
    InvestigationListItem,
    InvestigationResponse,
    RunInfo,
    StartRunRequest,
    UpdateInvestigationRequest,
)
from app.schemas.report import ReportResponse
from app.services import activity, investigation_service, sample_case, usage, vector_store
from app.services.evidence_service import get_evidence_for_investigation
from app.services.report_service import get_report
from app.workflows import pipeline, runs

router = APIRouter(prefix="/investigations", tags=["Investigations"])


async def _full_response(inv: dict) -> InvestigationResponse:
    agent_runs = {
        run["agent_id"]: run
        for run in await collections.agent_runs().find({"investigation_id": inv["_id"]}).to_list(length=None)
    }
    report = await get_report(inv["_id"])
    chat = await collections.chat_messages().find(
        {"investigation_id": inv["_id"]}, sort=[("created_at", 1)]
    ).to_list(length=None)
    return InvestigationResponse(
        id=inv["_id"],
        title=inv["title"],
        prompt=inv["prompt"],
        status=inv["status"],
        pinned=inv.get("pinned", False),
        sample=inv.get("sample", False),
        created_at=inv["created_at"],
        evidence=[EvidenceItemResponse.from_doc(e) for e in await get_evidence_for_investigation(inv["_id"])],
        runs=[AgentRunResponse.from_doc(agent_runs[a]) for a in AGENT_IDS if a in agent_runs],
        report=ReportResponse.from_document(report) if report else None,
        chat=[ChatMessageResponse.from_doc(m) for m in chat],
        run=RunInfo.from_doc(inv, runs.run_state(inv)),
    )


@router.get("", response_model=list[InvestigationListItem])
async def list_investigations(current_user: dict = Depends(get_current_user)) -> list[InvestigationListItem]:
    docs = await investigation_service.list_user_investigations(current_user["_id"])
    return [InvestigationListItem.from_doc(inv) for inv in docs]


@router.post("", response_model=InvestigationResponse, status_code=201)
async def create_investigation(
    body: CreateInvestigationRequest,
    current_user: dict = Depends(get_current_user),
) -> InvestigationResponse:
    title = body.title.strip()
    inv = await investigation_service.create_investigation(
        user_id=current_user["_id"],
        title=title or pipeline.provisional_title(body.prompt),
        prompt=body.prompt,
        title_auto=not title,
    )
    await activity.record(inv["_id"], activity.actor(current_user), "create", "Created the case.")
    return await _full_response(inv)


@router.post("/sample", response_model=InvestigationResponse)
async def open_sample_case(current_user: dict = Depends(get_current_user)) -> InvestigationResponse:
    """A finished example case with its report, so the platform can be explored without uploading files."""
    case_id = await sample_case.open_sample(current_user)
    return await _full_response(await investigation_service.get_investigation(case_id))


@router.get("/{investigation_id}", response_model=InvestigationResponse)
async def get_investigation(inv: dict = Depends(get_owned_investigation)) -> InvestigationResponse:
    return await _full_response(inv)


@router.get("/{investigation_id}/activity")
async def get_activity(inv: dict = Depends(get_owned_investigation)) -> list[dict]:
    return await activity.recent(inv["_id"])


@router.delete("/{investigation_id}/activity", status_code=204)
async def clear_activity(inv: dict = Depends(get_owned_investigation)) -> None:
    """Permanently delete the case's activity log. Nothing is recorded about the clearing itself."""
    await activity.clear(inv["_id"])


@router.patch("/{investigation_id}", response_model=InvestigationListItem)
async def update_investigation(
    body: UpdateInvestigationRequest,
    inv: dict = Depends(get_owned_investigation),
    user: dict = Depends(get_current_user),
) -> InvestigationListItem:
    """Rename, pin, or edit the case question."""
    title = (body.title.strip() or pipeline.UNTITLED) if body.title is not None else None
    updated = await investigation_service.update_investigation(inv["_id"], title=title, pinned=body.pinned,
                                                               prompt=body.prompt)
    if title is not None and title != inv["title"]:
        await activity.record(inv["_id"], activity.actor(user), "edit", f"Renamed the case to “{title}”.")
    if body.prompt is not None and body.prompt != inv.get("prompt"):
        await activity.record(inv["_id"], activity.actor(user), "edit", "Edited the case question.")
    return InvestigationListItem.from_doc(updated)


@router.delete("/{investigation_id}", status_code=204)
async def delete_investigation(inv: dict = Depends(get_owned_investigation)) -> None:
    """Delete an investigation, its vectors, stored files and all related MongoDB data."""
    if runs.run_state(inv) == "running":
        raise BadRequestException("Stop the running investigation before deleting the case.")
    try:
        import asyncio

        await asyncio.to_thread(vector_store.delete_investigation_chunks, inv["_id"], inv["user_id"])
    except Exception as exc:
        # Keep MongoDB metadata so the deletion can be retried without orphaning vectors.
        raise ServiceException(
            "Could not delete this investigation's Qdrant chunks. No records were removed; please retry."
        ) from exc
    await investigation_service.delete_investigation(inv["_id"], inv["user_id"])


# ── Run controls ──────────────────────────────────────────────────────────────

@router.post("/{investigation_id}/run", response_model=RunInfo, status_code=202)
async def start_run(body: StartRunRequest | None = None, inv: dict = Depends(get_owned_investigation),
                    user: dict = Depends(get_current_user)) -> RunInfo:
    """Start the agents. Re-running a finished case starts a fresh run (indexed files are reused)."""
    review = bool(body and body.review_plan)
    reason = "rerun" if inv.get("run") else "start"
    async with usage.allowance(user, "run"):
        await runs.start_run(inv, review_plan=review, reason=reason)
    await activity.record(inv["_id"], activity.actor(user), "run",
                          ("Re-ran" if reason == "rerun" else "Started") + " the investigation"
                          + (" with plan review." if review else "."))
    return await _run_info(inv["_id"])


@router.post("/{investigation_id}/run/resume", response_model=RunInfo, status_code=202)
async def resume_run(inv: dict = Depends(get_owned_investigation), user: dict = Depends(get_current_user)) -> RunInfo:
    state = runs.run_state(inv)
    if state not in {"stalled", "failed", "cancelled"}:
        raise BadRequestException(f"There is nothing to resume (the run is {state}).")
    run = inv.get("run") or {}
    await runs.start_run(inv, review_plan=False, approved_plan=run.get("plan") or None, reason="resume")
    await activity.record(inv["_id"], activity.actor(user), "run", "Resumed the investigation.")
    return await _run_info(inv["_id"])


@router.post("/{investigation_id}/run/cancel", response_model=RunInfo)
async def cancel_run(inv: dict = Depends(get_owned_investigation), user: dict = Depends(get_current_user)) -> RunInfo:
    await runs.request_cancel(inv)
    await activity.record(inv["_id"], activity.actor(user), "run", "Stopped the investigation.")
    return await _run_info(inv["_id"])


@router.post("/{investigation_id}/plan/approve", response_model=RunInfo, status_code=202)
async def approve_plan(body: ApprovePlanRequest, inv: dict = Depends(get_owned_investigation),
                       user: dict = Depends(get_current_user)) -> RunInfo:
    if runs.run_state(inv) != "awaiting_approval":
        raise BadRequestException("This investigation is not waiting for plan approval.")
    plan = dict((inv.get("run") or {}).get("plan") or {})
    if body.hypotheses is not None:
        statements = [h.strip() for h in body.hypotheses if h.strip()][:6]
        if not statements:
            raise BadRequestException("Keep at least one hypothesis.")
        previous = {h.get("statement"): h for h in plan.get("hypotheses", [])}
        plan["hypotheses"] = [
            {**previous.get(text, {"confirm": "", "refute": "", "queries": [text]}), "statement": text, "id": f"H{i}"}
            for i, text in enumerate(statements, start=1)
        ]
        plan["edited"] = True
    if body.objective is not None and body.objective.strip():
        plan["objective"] = body.objective.strip()[:300]
    await runs.start_run(inv, approved_plan=plan, reason="approved")
    await activity.record(inv["_id"], activity.actor(user), "plan",
                          f"{'Edited and approved' if plan.get('edited') else 'Approved'} the investigation plan "
                          f"({len(plan.get('hypotheses', []))} hypotheses).")
    return await _run_info(inv["_id"])


async def _run_info(investigation_id: str) -> RunInfo:
    inv = await investigation_service.get_investigation(investigation_id)
    return RunInfo.from_doc(inv, runs.run_state(inv))


@router.get("/{investigation_id}/stream")
async def stream_investigation(
    request: Request,
    after: int = Query(0, ge=0),
    inv: dict = Depends(get_owned_investigation),
) -> StreamingResponse:
    """SSE stream of the run's events after sequence number `after` (or the Last-Event-ID header).

    Attach-only: it never starts a run. It ends with "stream_end" once the run finishes, is paused for
    plan approval, or has stalled ("run_stalled" first, so the client can offer to resume)."""
    header = request.headers.get("last-event-id", "")
    start = max(after, int(header)) if header.isdigit() else after

    async def events() -> AsyncIterator[str]:
        async for seq, event, payload in runs.stream(inv["_id"], start):
            if event == "keepalive":
                yield ": keep-alive\n\n"
                continue
            yield f"id: {seq}\ndata: {json.dumps({'event': event, 'seq': seq, **payload}, default=str)}\n\n"
        yield f"data: {json.dumps({'event': 'stream_end'})}\n\n"

    return StreamingResponse(
        events(),
        media_type="text/event-stream",
        headers={"Cache-Control": "no-cache", "Connection": "keep-alive", "X-Accel-Buffering": "no"},
    )
