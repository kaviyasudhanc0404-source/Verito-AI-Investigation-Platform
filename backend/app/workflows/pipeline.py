"""
workflows/pipeline.py
---------------------
The Orchestrator — plans the investigation, dispatches the agents, checks their
results and decides what happens next. Every decision is logged with its reason
and streamed to the analyst ("orchestrator_decision" events).

    Collector → Analyzer → Planner ──(optional analyst approval)──┐
                                                                    ▼
             ┌──────────── Timeline ─┐                      (parallel)
             └──────────── Linker ───┴→ Validator → Researcher? → Challenger? → Subject → Report

  • Required stages (evidence, case model, report) stop the run if they fail; any
    other failure is reported as a limitation and the run continues.
  • Optional agents run only when the orchestrator decides they add value AND the
    run's token budget allows it (free LLM plans have daily limits). A skipped agent
    is shown as "skipped" with the reason.
  • The LLM never decides facts: agents use deterministic checks for matching,
    arithmetic and validation, and every AI statement is grounded before it is kept.
  • Every stage's status, duration, counts, fallbacks and LLM usage are recorded as
    diagnostics; the run's budget and decision log are attached to the report.

The run lifecycle (persisted events, heartbeats, resume, plan approval) lives in
app/workflows/runs.py; this module only runs one pass and emits events.
"""

from __future__ import annotations

import asyncio
import logging
import re
import time

from app.agents import (
    challenger, evidence_analyzer, evidence_collector, evidence_linker, finding_validator, planner,
    report_generator, researcher, subject_analyzer, timeline_builder,
)
from app.agents.base import AgentResult, AgentRun, PipelineContext, reset_agent_runs
from app.core.config import get_settings
from app.services import investigation_service, report_service
from app.services import usage as usage_service
from app.services.llm_service import budget_left, run_budget, track_usage, use_cache

logger = logging.getLogger(__name__)

STAGES = (
    ("collector", "Evidence Collector", evidence_collector.run),
    ("analyzer", "Evidence Analyzer", evidence_analyzer.run),
    ("planner", "Case Planner", planner.run),
    ("timeline", "Timeline Builder", timeline_builder.run),
    ("linker", "Evidence Linker", evidence_linker.run),
    ("validator", "Finding Validator", finding_validator.run),
    ("researcher", "Evidence Researcher", researcher.run),
    ("challenger", "Challenger", challenger.run),
    ("subject", "Subject Analyzer", subject_analyzer.run),
    ("report", "Report Generator", report_generator.run),
)
UNTITLED = "Untitled case"


def provisional_title(prompt: str) -> str:
    """A name for a case opened without a title — its question's first line, until the report names it."""
    first = re.split(r"[.?!\n]", (prompt or "").strip(), maxsplit=1)[0].strip()
    return (first[:70].rsplit(" ", 1)[0] + "…" if len(first) > 70 else first) or UNTITLED
# Stages every later stage depends on (evidence text, the case model) and the report itself.
_REQUIRED = {"collector", "analyzer", "report"}
# Execution order; stages in one group run concurrently.
_GROUPS = (("collector",), ("analyzer",), ("planner",), ("timeline", "linker"), ("validator",),
           ("researcher",), ("challenger",), ("subject",), ("report",))
# Tokens an optional agent is expected to need; it is skipped when the budget cannot cover it.
_OPTIONAL_COST = {"researcher": 30_000, "challenger": 6_000}


class Orchestrator:
    def __init__(self, ctx: PipelineContext, review_plan: bool) -> None:
        self.ctx = ctx
        self.review_plan = review_plan
        self.stop_reason = ""

    async def decide(self, text: str, kind: str = "info", agent_id: str = "") -> None:
        decision = {"text": text, "kind": kind, "agent_id": agent_id, "at": round(time.time())}
        self.ctx.decisions.append(decision)
        await self.ctx.emit("orchestrator_decision", decision)

    async def run(self) -> str:
        ctx = self.ctx
        for group in _GROUPS:
            if self.stop_reason:
                for agent_id in group:
                    await self._finish_unrun(agent_id, "blocked", self.stop_reason)
                continue
            runnable = []
            for agent_id in group:
                reason = await self._should_skip(agent_id)
                if reason:
                    await self._finish_unrun(agent_id, "skipped", reason)
                else:
                    runnable.append(agent_id)
            if len(runnable) > 1:
                await self.decide(f"Running {' and '.join(_name(a) for a in runnable)} in parallel — "
                                  "they only depend on the case model.", "parallel")
            await asyncio.gather(*(self._stage(agent_id) for agent_id in runnable))
            await ctx.emit("budget", _budget_payload())
            if group == ("planner",) and self.review_plan and not ctx.approved_plan and not self.stop_reason:
                return "awaiting_approval"
        return "failed" if self.stop_reason else "complete"

    async def _should_skip(self, agent_id: str) -> str:
        """The orchestrator's policy for optional agents. Returns a reason to skip, or ''."""
        ctx = self.ctx
        left = budget_left()
        if agent_id == "researcher":
            hypotheses = ctx.plan.get("hypotheses", [])
            files = ctx.outputs.get("collector", {}).get("evidence_ids", [])
            if not hypotheses:
                return "No hypotheses were planned, so there is nothing to test."
            if not files:
                return "No indexed evidence to search."
            if left is not None and left < _OPTIONAL_COST["researcher"]:
                await self.decide(f"Skipping hypothesis research: only {left:,} AI tokens left in this run's budget.",
                                  "budget", agent_id)
                return f"Skipped to stay within the AI budget ({left:,} tokens left)."
            await self.decide(f"Testing {min(len(hypotheses), 4)} hypotheses against the evidence with the "
                              "Evidence Researcher.", "dispatch", agent_id)
        if agent_id == "challenger":
            findings = [f for f in ctx.outputs.get("validator", {}).get("findings", [])
                        if f.get("severity") in {"high", "medium"} and f.get("source") == "rule"]
            if not findings:
                return "No high or medium findings to challenge."
            if left is not None and left < _OPTIONAL_COST["challenger"]:
                await self.decide("Skipping the Challenger: the AI budget is nearly used up.", "budget", agent_id)
                return "Skipped to stay within the AI budget."
            await self.decide(f"{len(findings)} high/medium finding(s) — asking the Challenger for alternative "
                              "explanations before reporting.", "dispatch", agent_id)
        return ""

    async def _stage(self, agent_id: str) -> None:
        ctx = self.ctx
        name, step = _stage_fn(agent_id)
        agent = AgentRun(ctx, agent_id)
        await agent.start()
        started = time.perf_counter()
        with track_usage() as usage:
            try:
                result = await step(ctx, agent)
            except Exception as exc:
                logger.exception("%s failed for %s", name, ctx.investigation_id)
                result = AgentResult({}, ["Failed"], "failed", f"{name} stopped unexpectedly: {exc}")
                await agent.log("error", result.reason)
        await agent.finish(result)
        ctx.outputs[agent_id] = result.output
        ctx.diagnostics[agent_id] = {
            "name": name, "status": result.status, "reason": result.reason,
            "duration_ms": round((time.perf_counter() - started) * 1000),
            "warnings": agent.warnings, "fallbacks": agent.fallbacks, "counts": result.counts, "llm": usage.to_dict(),
        }
        await self._review(agent_id, name, result)

    async def _review(self, agent_id: str, name: str, result: AgentResult) -> None:
        """Check a finished stage and decide how the run continues."""
        if result.status == "blocked" or (result.status == "failed" and agent_id in _REQUIRED):
            self.stop_reason = f"Skipped because the {name} step did not complete."
            await self.decide(f"{name} did not complete ({result.reason or result.status}) — stopping the run.",
                              "stop", agent_id)
        elif result.status == "failed":
            logger.warning("%s failed for %s; continuing without it", name, self.ctx.investigation_id)
            await self.decide(f"{name} failed; continuing without it (noted in the report's limitations).",
                              "recover", agent_id)
        elif result.status == "completed_with_fallback":
            await self.decide(f"{name} used rule-based fallbacks where the AI service did not respond; "
                              "its results remain validated.", "recover", agent_id)
        if agent_id == "collector" and result.status not in {"failed", "blocked"}:
            counts = result.counts or {}
            if counts.get("failed"):
                await self.decide(f"{counts['failed']} file(s) could not be read; analysing the "
                                  f"{counts.get('indexed', 0)} that could.", "recover", agent_id)
        if agent_id == "planner" and self.ctx.plan:
            await self.ctx.emit("plan_ready", {"plan": self.ctx.plan, "review": self.review_plan
                                               and not self.ctx.approved_plan})
            if self.review_plan and not self.ctx.approved_plan:
                await self.decide("Plan ready — waiting for the analyst to approve or edit it.", "approval", agent_id)
        if agent_id == "validator":
            output = self.ctx.outputs.get("validator", {})
            accepted, rejected = len(output.get("findings", [])), len(output.get("rejected", []))
            if rejected:
                await self.decide(f"The Validator withheld {rejected} candidate finding(s) that failed evidence "
                                  f"checks; {accepted} go forward.", "quality", agent_id)

    async def _finish_unrun(self, agent_id: str, status: str, reason: str) -> None:
        agent = AgentRun(self.ctx, agent_id)
        await agent.finish(AgentResult({}, ["Skipped"] if status == "skipped" else ["Blocked"], status, reason))
        self.ctx.diagnostics[agent_id] = {"name": _name(agent_id), "status": status, "reason": reason,
                                          "duration_ms": 0, "warnings": 0, "fallbacks": 0, "counts": {},
                                          "llm": {"calls": 0, "failures": 0, "prompt_tokens": 0,
                                                  "completion_tokens": 0, "errors": []}}


def _stage_fn(agent_id: str):
    for stage_id, name, step in STAGES:
        if stage_id == agent_id:
            return name, step
    raise KeyError(agent_id)


def _name(agent_id: str) -> str:
    return next((name for stage_id, name, _ in STAGES if stage_id == agent_id), agent_id)


def _budget_payload() -> dict:
    from app.services.llm_service import _run_budget

    budget = _run_budget.get()
    return budget.to_dict() if budget else {}


async def run_investigation_pipeline(investigation_id: str, user_id: str, prompt: str, emit, *,
                                     review_plan: bool = False, approved_plan: dict | None = None) -> str:
    """One orchestrated pass. Returns "complete", "failed" or "awaiting_approval"."""
    settings = get_settings()
    ctx = PipelineContext(investigation_id, user_id, prompt, emit)
    ctx.approved_plan = approved_plan
    orchestrator = Orchestrator(ctx, review_plan)
    await reset_agent_runs(investigation_id)
    await investigation_service.update_investigation_status(investigation_id, "processing")

    with run_budget(settings.run_token_budget) as budget, use_cache(investigation_id):
        await orchestrator.decide(
            "Starting the investigation" + (" with the approved plan" if approved_plan else "")
            + f" — AI budget for this run: {settings.run_token_budget:,} tokens.", "start")
        status = await orchestrator.run()
        run_summary = {"budget": budget.to_dict(), "decisions": ctx.decisions, "plan": ctx.plan}
    try:
        await usage_service.record_tokens(user_id, budget.used)
    except Exception:                       # usage bookkeeping never breaks a run
        logger.exception("Could not record token usage for %s", investigation_id)

    if status == "awaiting_approval":
        await investigation_service.update_investigation_status(investigation_id, "awaiting_approval")
        await emit("investigation_completed", {"investigation_id": investigation_id, "status": status})
        return status

    if "report" in ctx.diagnostics and ctx.diagnostics["report"]["status"] not in {"failed", "blocked"}:
        await report_service.update_report(investigation_id, diagnostics=ctx.diagnostics, run=run_summary)
    await orchestrator.decide("Investigation complete — report ready." if status == "complete"
                              else "Investigation stopped before the report could be written.",
                              "done" if status == "complete" else "stop")
    await investigation_service.update_investigation_status(investigation_id, status)
    title = ctx.outputs.get("report", {}).get("title")
    if title:
        inv = await investigation_service.get_investigation(investigation_id)
        # a case opened without a title takes the report's (the analyst's own title always stays)
        if inv and (inv.get("title_auto") or inv.get("title", "").strip() in {"", UNTITLED}):
            await investigation_service.update_investigation(investigation_id, title=title)
    await emit("investigation_completed", {"investigation_id": investigation_id, "status": status})
    return status
