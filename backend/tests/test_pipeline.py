"""
Orchestrator control flow, decisions, statuses and diagnostics, with MongoDB replaced by fakes.
"""

import asyncio
from datetime import timedelta

import pytest

from app.agents import base
from app.agents.base import AgentResult
from app.core.config import get_settings
from app.utils.datetime_utils import utcnow
from app.workflows import pipeline, runs


class FakeCollection:
    def __init__(self) -> None:
        self.updates: list[tuple[dict, dict]] = []

    async def update_one(self, query, update, upsert=False):
        self.updates.append((query, update))


@pytest.fixture
def fake_db(monkeypatch):
    agent_runs = FakeCollection()
    state = {"statuses": [], "diagnostics": None, "run": None}
    monkeypatch.setattr(base.collections, "agent_runs", lambda: agent_runs)

    async def set_status(_investigation_id, status):
        state["statuses"].append(status)

    async def get_investigation(_investigation_id):
        return {"title": "Untitled case"}

    async def update_investigation(_investigation_id, **_fields):
        return None

    async def update_report(_investigation_id, **fields):
        state["diagnostics"] = fields["diagnostics"]
        state["run"] = fields.get("run")

    monkeypatch.setattr(pipeline.investigation_service, "update_investigation_status", set_status)
    monkeypatch.setattr(pipeline.investigation_service, "get_investigation", get_investigation)
    monkeypatch.setattr(pipeline.investigation_service, "update_investigation", update_investigation)
    monkeypatch.setattr(pipeline.report_service, "update_report", update_report)
    return state


def _stages(fail_at: str | None = None, fallback_at: str | None = None, hypotheses: bool = True,
            high_findings: bool = True, overrides: dict | None = None):
    async def step(ctx, agent, agent_id):
        await agent.log("ok", f"{agent_id} ran")
        if agent_id == fail_at:
            raise RuntimeError("boom")
        if agent_id == fallback_at:
            await agent.fallback("AI unavailable; used rules.")
        output: dict = {}
        if agent_id == "collector":
            output = {"evidence_ids": ["E-001"], "files": {"E-001": {}}}
        if agent_id == "planner" and hypotheses:
            ctx.plan = {"case_type": "Test", "hypotheses": [{"id": "H1", "statement": "Something happened"}]}
            output = ctx.plan
        if agent_id == "validator":
            output = {"findings": [{"id": "F-01", "severity": "high" if high_findings else "low", "source": "rule",
                                    "title": "x"}], "rejected": []}
        if agent_id == "report":
            output = {"title": "A title"}
        return AgentResult(output, [agent_id], agent.status, counts={"items": 1})

    overrides = overrides or {}
    return tuple((agent_id, agent_id.title(),
                  overrides.get(agent_id) or (lambda ctx, agent, a=agent_id: step(ctx, agent, a)))
                 for agent_id in base.AGENT_IDS)


def _run(investigation_id: str, **options):
    events: list[tuple[str, dict]] = []

    async def emit(event, payload):
        events.append((event, payload))

    status = asyncio.run(pipeline.run_investigation_pipeline(investigation_id, "usr_1", "", emit, **options))
    return status, events


def _names(events):
    return [name for name, _ in events]


def _decisions(events):
    return [payload for name, payload in events if name == "orchestrator_decision"]


def test_failed_required_step_stops_the_run(fake_db, monkeypatch):
    monkeypatch.setattr(pipeline, "STAGES", _stages(fail_at="analyzer"))
    status, events = _run("inv_1")
    names = _names(events)
    assert status == "failed" and fake_db["statuses"] == ["processing", "failed"]
    assert names.count("agent_failed") == 1 and names.count("agent_blocked") == len(base.AGENT_IDS) - 2
    assert names[-1] == "investigation_completed"
    assert any(d["kind"] == "stop" and d["agent_id"] == "analyzer" for d in _decisions(events))
    assert fake_db["diagnostics"] is None                     # no report, nothing to attach


def test_failed_optional_step_is_recovered_and_the_report_still_written(fake_db, monkeypatch):
    monkeypatch.setattr(pipeline, "STAGES", _stages(fail_at="timeline"))
    status, events = _run("inv_4")
    names = _names(events)
    assert status == "complete" and fake_db["statuses"] == ["processing", "complete"]
    assert names.count("agent_failed") == 1 and names.count("agent_blocked") == 0
    assert any(d["kind"] == "recover" and d["agent_id"] == "timeline" for d in _decisions(events))
    diagnostics = fake_db["diagnostics"]
    assert diagnostics["timeline"]["status"] == "failed" and diagnostics["report"]["status"] == "done"
    assert fake_db["run"]["decisions"] and "budget" in fake_db["run"]


def test_fallback_status_and_diagnostics_are_recorded(fake_db, monkeypatch):
    monkeypatch.setattr(pipeline, "STAGES", _stages(fallback_at="analyzer"))
    status, events = _run("inv_3")
    assert status == "complete" and _names(events).count("agent_completed_with_fallback") == 1
    diagnostics = fake_db["diagnostics"]
    assert set(diagnostics) == set(base.AGENT_IDS)
    analyzer = diagnostics["analyzer"]
    assert analyzer["status"] == "completed_with_fallback" and analyzer["fallbacks"] == 1
    assert analyzer["counts"] == {"items": 1} and analyzer["llm"]["calls"] == 0 and analyzer["duration_ms"] >= 0


def test_orchestrator_dispatches_optional_agents_only_when_useful(fake_db, monkeypatch):
    monkeypatch.setattr(pipeline, "STAGES", _stages(hypotheses=False, high_findings=False))
    status, events = _run("inv_5")
    assert status == "complete"
    skipped = {payload["agent_id"] for name, payload in events if name == "agent_skipped"}
    assert skipped == {"researcher", "challenger"}
    assert fake_db["diagnostics"]["researcher"]["status"] == "skipped"

    monkeypatch.setattr(pipeline, "STAGES", _stages())
    _, events = _run("inv_6")
    started = {payload["agent_id"] for name, payload in events if name == "agent_started"}
    assert {"researcher", "challenger"} <= started
    assert sum(d["kind"] == "dispatch" for d in _decisions(events)) == 2


def test_low_budget_skips_optional_agents(fake_db, monkeypatch):
    monkeypatch.setattr(pipeline, "STAGES", _stages())
    monkeypatch.setattr(get_settings(), "run_token_budget", 1_000)
    _, events = _run("inv_7")
    assert any(d["kind"] == "budget" for d in _decisions(events))
    skipped = {payload["agent_id"] for name, payload in events if name == "agent_skipped"}
    assert {"researcher", "challenger"} <= skipped


def test_plan_review_pauses_after_planning(fake_db, monkeypatch):
    monkeypatch.setattr(pipeline, "STAGES", _stages())
    status, events = _run("inv_8", review_plan=True)
    started = [payload["agent_id"] for name, payload in events if name == "agent_started"]
    assert status == "awaiting_approval" and started == ["collector", "analyzer", "planner"]
    assert fake_db["statuses"] == ["processing", "awaiting_approval"]
    plan = next(payload for name, payload in events if name == "plan_ready")
    assert plan["review"] is True and plan["plan"]["hypotheses"]

    status, events = _run("inv_8", review_plan=True, approved_plan={"hypotheses": [{"id": "H1", "statement": "s"}]})
    assert status == "complete"                     # an approved plan runs to the end


def test_timeline_and_linker_run_in_parallel(fake_db, monkeypatch):
    linker_started = asyncio.Event()

    async def timeline(ctx, agent):
        await asyncio.wait_for(linker_started.wait(), timeout=2)   # deadlocks if run one after the other
        return AgentResult({}, ["timeline"], "done")

    async def linker(ctx, agent):
        linker_started.set()
        return AgentResult({}, ["linker"], "done")

    monkeypatch.setattr(pipeline, "STAGES", _stages(overrides={"timeline": timeline, "linker": linker}))
    status, events = _run("inv_9")
    assert status == "complete" and fake_db["diagnostics"]["timeline"]["status"] == "done"
    assert any(d["kind"] == "parallel" for d in _decisions(events))


def test_run_state_detects_a_stalled_run():
    fresh = {"_id": "inv_x", "run": {"status": "running", "heartbeat_at": utcnow()}}
    stale = {"_id": "inv_x", "run": {"status": "running", "heartbeat_at": utcnow() - timedelta(minutes=30)}}
    assert runs.run_state(fresh) == "running"
    assert runs.run_state(stale) == "stalled"
    assert runs.run_state({"_id": "inv_x"}) == "none"
    assert runs.run_state({"_id": "inv_x", "run": {"status": "awaiting_approval"}}) == "awaiting_approval"


def test_api_schema_lists_every_agent():
    import typing

    from app.schemas.agent import AgentRunResponse

    assert set(typing.get_args(AgentRunResponse.model_fields["id"].annotation)) == set(base.AGENT_IDS)
