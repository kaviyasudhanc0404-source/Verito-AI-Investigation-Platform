"""
workflows/runs.py
-----------------
Run lifecycle: start, persist, stream, resume, approve, cancel.

Free cloud plans scale to zero and may run several replicas, so nothing about a run
lives only in memory:

  • Every event (agent activity, orchestrator decisions, budget) is written to the
    `run_events` collection with a sequence number. The SSE stream reads from there,
    so a page refresh, a second tab or a request that lands on another replica sees
    the same run, and a client reconnects with ?after=<last seq> without gaps.
  • The run's state lives on the investigation (`run`): id, status, heartbeat,
    decisions, plan, token budget. A run whose heartbeat stops (server restarted or
    scaled down) is reported as stalled and can be resumed: files already indexed and
    LLM replies already received are reused, so a resume costs little.
  • Plan review: a run started with review_plan pauses after the Case Planner
    (status awaiting_approval) until the analyst approves or edits the plan.
"""

from __future__ import annotations

import asyncio
import logging
import time
import uuid
from datetime import timedelta

from app.core.config import get_settings
from app.core.exceptions import BadRequestException, ConflictException
from app.database import collections
from app.services import activity, mail_service
from app.utils.datetime_utils import utcnow
from app.workflows import pipeline

logger = logging.getLogger(__name__)

_HEARTBEAT_SECONDS = 10
_TASKS: dict[str, asyncio.Task] = {}
_OUTCOME = {
    "completed": "The investigation finished — the report is ready.",
    "awaiting_approval": "The plan is ready for review.",
    "failed": "The investigation stopped before finishing.",
    "cancelled": "The investigation was stopped.",
}
_LISTENERS: dict[str, set[asyncio.Event]] = {}


# ── Emitting ──────────────────────────────────────────────────────────────────

class RunEmitter:
    """Writes each event to MongoDB (ordered by seq) and wakes local stream listeners."""

    def __init__(self, investigation_id: str, run_id: str, seq: int) -> None:
        self.investigation_id = investigation_id
        self.run_id = run_id
        self.seq = seq
        self._last_beat = 0.0
        self._cancel_checked = 0.0

    async def emit(self, event: str, payload: dict) -> None:
        self.seq += 1
        doc = {"investigation_id": self.investigation_id, "run_id": self.run_id, "seq": self.seq,
               "event": event, "payload": payload, "at": utcnow()}
        try:
            await collections.run_events().insert_one(doc)
        except Exception:
            logger.exception("Could not persist run event %s", event)
        update: dict = {}
        if event == "orchestrator_decision":
            update["$push"] = {"run.decisions": {"$each": [payload], "$slice": -200}}
        elif event == "plan_ready":
            update["$set"] = {"run.plan": payload.get("plan", {})}
        elif event == "budget":
            update["$set"] = {"run.budget": payload}
        now = time.monotonic()
        if update or now - self._last_beat > _HEARTBEAT_SECONDS / 2:
            update.setdefault("$set", {}).update({"run.heartbeat_at": utcnow(), "run.last_seq": self.seq})
            self._last_beat = now
        if update:
            try:
                await collections.investigations().update_one({"_id": self.investigation_id}, update)
            except Exception:
                logger.exception("Could not update run state")
        _wake(self.investigation_id)
        if now - self._cancel_checked > 3:
            self._cancel_checked = now
            await self._check_cancel()

    async def _check_cancel(self) -> None:
        inv = await collections.investigations().find_one({"_id": self.investigation_id}, {"run": 1})
        run = (inv or {}).get("run") or {}
        if run.get("run_id") == self.run_id and run.get("cancel_requested"):
            raise asyncio.CancelledError("cancelled by the analyst")


def _wake(investigation_id: str) -> None:
    for event in _LISTENERS.get(investigation_id, set()):
        event.set()


# ── Starting and resuming ─────────────────────────────────────────────────────

def _stale(run: dict) -> bool:
    beat = run.get("heartbeat_at")
    if not beat:
        return True
    if beat.tzinfo is None:
        from datetime import timezone
        beat = beat.replace(tzinfo=timezone.utc)
    return utcnow() - beat > timedelta(seconds=get_settings().run_stale_seconds)


def run_state(inv: dict) -> str:
    """The run's effective status: running | stalled | awaiting_approval | completed | failed | cancelled | none."""
    run = inv.get("run") or {}
    status = run.get("status", "none")
    if status == "running" and _stale(run) and inv["_id"] not in _TASKS:
        return "stalled"
    return status


async def start_run(inv: dict, *, review_plan: bool = False, approved_plan: dict | None = None,
                    reason: str = "start") -> str:
    investigation_id = inv["_id"]
    state = run_state(inv)
    if state == "running":
        raise ConflictException("An investigation run is already in progress for this case.")
    evidence = await collections.evidence().count_documents({"investigation_id": investigation_id})
    if not evidence:
        raise BadRequestException("Add at least one evidence file before starting the investigation.")

    last = await collections.run_events().find_one({"investigation_id": investigation_id}, sort=[("seq", -1)])
    seq = int(last["seq"]) if last else 0
    run_id = f"run_{uuid.uuid4().hex[:10]}"
    await collections.run_events().delete_many({"investigation_id": investigation_id})
    previous = inv.get("run") or {}
    keep = approved_plan is not None
    await collections.investigations().update_one({"_id": investigation_id}, {"$set": {
        "status": "processing",
        "run": {
            "run_id": run_id, "status": "running", "reason": reason, "review_plan": review_plan,
            "started_at": utcnow(), "heartbeat_at": utcnow(), "finished_at": None, "last_seq": seq,
            "decisions": previous.get("decisions", []) if keep else [],
            "plan": approved_plan or (previous.get("plan", {}) if keep else {}),
            "budget": {}, "cancel_requested": False,
        },
        "updated_at": utcnow(),
    }})
    emitter = RunEmitter(investigation_id, run_id, seq)
    task = asyncio.create_task(_execute(inv, emitter, review_plan, approved_plan, reason))
    _TASKS[investigation_id] = task
    task.add_done_callback(lambda _t: _TASKS.pop(investigation_id, None) if _TASKS.get(investigation_id) is task else None)
    return run_id


async def _execute(inv: dict, emitter: RunEmitter, review_plan: bool, approved_plan: dict | None, reason: str) -> None:
    investigation_id = inv["_id"]
    await emitter.emit("run_started", {"run_id": emitter.run_id, "reason": reason})
    heartbeat = asyncio.create_task(_heartbeat(investigation_id, emitter.run_id))
    status = "failed"
    try:
        status = await pipeline.run_investigation_pipeline(
            investigation_id, inv["user_id"], inv.get("prompt", ""), emitter.emit,
            review_plan=review_plan, approved_plan=approved_plan,
        )
    except asyncio.CancelledError:
        status = "cancelled"
        await collections.investigations().update_one({"_id": investigation_id}, {"$set": {"status": "failed"}})
        await collections.agent_runs().update_many({"investigation_id": investigation_id, "status": "running"},
                                                   {"$set": {"status": "failed", "reason": "Cancelled"}})
    except Exception:
        logger.exception("Run crashed for %s", investigation_id)
        await collections.investigations().update_one({"_id": investigation_id}, {"$set": {"status": "failed"}})
    finally:
        heartbeat.cancel()
    run_status = {"complete": "completed"}.get(status, status)
    await collections.investigations().update_one(
        {"_id": investigation_id, "run.run_id": emitter.run_id},
        {"$set": {"run.status": run_status, "run.finished_at": utcnow(), "run.heartbeat_at": utcnow()}},
    )
    await activity.record(investigation_id, activity.SYSTEM, "run", _OUTCOME.get(run_status, "The run ended."))
    if run_status == "completed":
        await _email_report_ready(inv)
    try:
        await emitter.emit("run_finished", {"status": run_status})
    except asyncio.CancelledError:
        pass


async def _email_report_ready(inv: dict) -> None:
    """Tell the owner the report is ready (mail_service respects their setting)."""
    try:
        user = await collections.users().find_one({"_id": inv["user_id"]})
        if user:
            mail_service.report_ready(user, inv["_id"])
    except Exception:                              # an email must never break finishing a run
        logger.exception("Could not queue the report-ready email")


async def _heartbeat(investigation_id: str, run_id: str) -> None:
    while True:
        await asyncio.sleep(_HEARTBEAT_SECONDS)
        try:
            await collections.investigations().update_one(
                {"_id": investigation_id, "run.run_id": run_id}, {"$set": {"run.heartbeat_at": utcnow()}})
        except Exception:
            pass


async def request_cancel(inv: dict) -> None:
    if run_state(inv) not in {"running", "stalled"}:
        raise BadRequestException("No run is in progress.")
    await collections.investigations().update_one({"_id": inv["_id"]}, {"$set": {"run.cancel_requested": True}})
    task = _TASKS.get(inv["_id"])
    if task:
        task.cancel()
    elif run_state(inv) == "stalled":
        await collections.investigations().update_one(
            {"_id": inv["_id"]}, {"$set": {"run.status": "cancelled", "status": "failed"}})


# ── Streaming ─────────────────────────────────────────────────────────────────

async def stream(investigation_id: str, after: int):
    """Yield (seq, event, payload) from `after`, then live events until the run ends.

    Yields ("", "keepalive", {}) every ~15 s of silence and stops after "run_finished",
    when no run is active, or with "run_stalled" when the run's heartbeat stopped."""
    wake = asyncio.Event()
    _LISTENERS.setdefault(investigation_id, set()).add(wake)
    quiet, checked = 0.0, 0.0
    try:
        while True:
            docs = await collections.run_events().find(
                {"investigation_id": investigation_id, "seq": {"$gt": after}}, sort=[("seq", 1)], limit=500,
            ).to_list(length=None)
            for doc in docs:
                after = doc["seq"]
                yield doc["seq"], doc["event"], doc.get("payload", {})
                if doc["event"] == "run_finished":
                    return
            if docs:
                quiet = 0.0
                continue
            now = time.monotonic()
            if now - checked > 2:
                checked = now
                inv = await collections.investigations().find_one({"_id": investigation_id}, {"run": 1})
                state = run_state(inv or {"_id": investigation_id})
                if state == "stalled":
                    yield after, "run_stalled", {"reason": "The server running this investigation stopped responding."}
                    return
                if state != "running":
                    return
            wake.clear()
            try:
                await asyncio.wait_for(wake.wait(), timeout=1.0)
            except asyncio.TimeoutError:
                quiet += 1.0
                if quiet >= 15:
                    quiet = 0.0
                    yield "", "keepalive", {}
    finally:
        _LISTENERS.get(investigation_id, set()).discard(wake)
