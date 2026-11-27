"""
agents/planner.py
-----------------
Case Planner — the orchestrator's planning step.

After the evidence is read and the case model is built, the planner looks at what
the case actually contains (the question asked, the files, the kinds of records,
the parties) and writes an investigation plan:

  case_type     what kind of matter this is (procurement review, access incident …)
  objective     one sentence: what the investigation must establish
  hypotheses    3–5 testable statements, each with what would confirm or refute it
                and search queries the Evidence Researcher will run
  focus         the parties that matter most

The plan steers the later agents (the Researcher tests these hypotheses; the report
answers them) and is shown to the analyst, who can approve or edit it before the
run continues (plan review). Without the LLM a rule-based plan is written from the
record types, so a run never stops here.
"""

from __future__ import annotations

import json
from collections import Counter

from pydantic import BaseModel

from app.agents.base import AgentResult, AgentRun, PipelineContext
from app.services.llm_service import chat_completion_json, failure_reason
from app.services.records import kind_name
from app.services.reconciliation import adapters_used
from app.services.validation import ACCUSATORY

_SYSTEM_PROMPT = """You are the lead investigator planning an internal investigation. You receive an inventory of the evidence.

Write a short, neutral plan. Hypotheses must be testable against the evidence listed, phrased as neutral
statements that the records could confirm OR refute (never assume guilt or intent).

Return JSON:
{
  "case_type": "max 6 words",
  "objective": "one sentence: what this investigation must establish",
  "hypotheses": [
    {"statement": "neutral, testable statement",
     "confirm": "what in the evidence would support it",
     "refute": "what in the evidence would contradict it",
     "queries": ["2-3 short search queries to find relevant passages in the evidence"]}
  ],
  "focus": ["max 5 names of people / organisations that matter most"]
}
Give 3 to 5 hypotheses, most important first."""


class _Hypothesis(BaseModel):
    statement: str
    confirm: str = ""
    refute: str = ""
    queries: list[str] = []


class _Plan(BaseModel):
    case_type: str = ""
    objective: str = ""
    hypotheses: list[_Hypothesis] = []
    focus: list[str] = []


async def run(ctx: PipelineContext, agent: AgentRun) -> AgentResult:
    if ctx.approved_plan:
        ctx.plan = ctx.approved_plan
        await agent.log("ok", f"Using the plan approved by the analyst ({len(ctx.plan['hypotheses'])} hypotheses).")
        return AgentResult(ctx.plan, _summary(ctx.plan), agent.status, counts={"hypotheses": len(ctx.plan["hypotheses"])})

    inventory = _inventory(ctx)
    await agent.log("scan", f"Planning from {inventory['files']} file(s), {inventory['records']} record(s) and "
                            f"{len(inventory['parties'])} identified parties...")
    plan, problem = await _llm_plan(ctx.prompt, inventory)
    if problem:
        await agent.fallback(f"AI planning unavailable ({problem}) — plan written from the record types.")
        plan = _rule_plan(ctx.prompt, inventory)
    plan["source"] = "rules" if problem else "ai"
    for index, hypothesis in enumerate(plan["hypotheses"], start=1):
        hypothesis["id"] = f"H{index}"
    ctx.plan = plan
    await agent.log("ok", f"Case type: {plan['case_type']}.")
    for hypothesis in plan["hypotheses"]:
        await agent.log("info", f"{hypothesis['id']}: {hypothesis['statement']}")
    return AgentResult(plan, _summary(plan), agent.status, counts={"hypotheses": len(plan["hypotheses"])})


def _summary(plan: dict) -> list[str]:
    return [plan.get("case_type") or "Plan ready", f"{len(plan.get('hypotheses', []))} hypotheses"]


def _inventory(ctx: PipelineContext) -> dict:
    case = ctx.case
    files = ctx.outputs.get("collector", {}).get("files", {})
    kinds = Counter(r.kind for r in case.records if r.kind != "generic") if case else Counter()
    parties = []
    if case:
        mentions = case.mentions_by_entity()
        ranked = sorted(case.registry.entities.values(), key=lambda e: -len(mentions.get(e.key, ())))
        parties = [f"{e.name} ({e.kind}{', ' + e.title if e.title else ''})" for e in ranked
                   if e.kind in {"person", "organisation"}][:15]
    analyzer = ctx.outputs.get("analyzer", {})
    return {
        "files": len(files) or (len(case.evidence) if case else 0),
        "file_list": [f"{eid}: {info.get('filename', '')}" for eid, info in sorted(files.items())][:40],
        "records": len(case.records) if case else 0,
        "record_kinds": {kind_name(k, n): n for k, n in kinds.most_common(10)},
        "checks": adapters_used(case) if case else [],
        "parties": parties,
        "notes": [n["text"] for n in analyzer.get("findings", [])[:12]],
    }


async def _llm_plan(prompt: str, inventory: dict) -> tuple[dict, str]:
    context = {
        "question": prompt or "Not specified — find anything in the evidence that needs attention.",
        "evidence_files": inventory["file_list"],
        "record_types": inventory["record_kinds"],
        "automatic_checks_available": inventory["checks"],
        "parties": inventory["parties"],
        "notes_from_documents": inventory["notes"],
    }
    try:
        reply = await chat_completion_json(
            [{"role": "system", "content": _SYSTEM_PROMPT},
             {"role": "user", "content": json.dumps(context, ensure_ascii=False)}],
            temperature=0.2, max_tokens=1400, reasoning_effort="medium", purpose="planner.plan", schema=_Plan,
        )
    except Exception as exc:
        return {}, failure_reason(exc)
    hypotheses = [h for h in reply["hypotheses"] if h["statement"].strip() and not ACCUSATORY.search(h["statement"])]
    if len(hypotheses) < 2:
        return {}, "the plan did not contain enough neutral, testable hypotheses"
    return {
        "case_type": _clip(reply["case_type"], 60) or "Evidence review",
        "objective": _clip(reply["objective"], 300),
        "hypotheses": [{"statement": _clip(h["statement"], 240), "confirm": _clip(h["confirm"], 240),
                        "refute": _clip(h["refute"], 240),
                        "queries": [_clip(q, 120) for q in h["queries"] if q.strip()][:3] or [_clip(h["statement"], 120)]}
                       for h in hypotheses[:5]],
        "focus": [_clip(name, 80) for name in reply["focus"] if name.strip()][:5],
    }, ""


_RULE_HYPOTHESES = {
    "procurement": [
        ("Purchases from one vendor were raised and approved without the required separation of duties.",
         "the same person creating and approving orders", "different requesters and approvers"),
        ("Goods that were paid for were not physically received.",
         "receipts without delivery evidence, stock shortfalls", "matching deliveries, gate entries and stock"),
        ("Payments to the vendor were faster or larger than the normal process allows.",
         "payments outside the usual cycle or approval", "payments following the standard cycle"),
        ("A person involved in the purchases has an undeclared link to the vendor or a related company.",
         "shared addresses, phones, family names or payments", "no shared identifiers"),
    ],
    "access": [
        ("Accounts were accessed from unusual locations or at unusual times.",
         "sign-ins outside normal hours or places", "activity matching normal patterns"),
        ("Privileged actions were taken without a matching change request.",
         "administrative actions with no approval", "approvals for each action"),
        ("Data left the organisation through an unapproved channel.",
         "large exports or transfers", "no unusual transfers"),
    ],
    "general": [
        ("The records contain conflicting values for the same transactions or events.",
         "the same ID with different values across files", "consistent values"),
        ("Key events happened in an order that the stated process does not allow.",
         "approvals before requests, payments before invoices", "a normal sequence"),
        ("One party is connected to the matter in more ways than their role explains.",
         "repeated appearances across unrelated records", "appearances that match the role"),
    ],
}


def _rule_plan(prompt: str, inventory: dict) -> dict:
    kinds = " ".join(inventory["record_kinds"]).lower()
    checks = " ".join(inventory["checks"]).lower()
    if any(word in kinds + checks for word in ("invoice", "order", "payment", "vendor", "procure")):
        family, case_type = "procurement", "Procurement and payments review"
    elif any(word in kinds + checks for word in ("sign-in", "login", "access", "alert", "session")):
        family, case_type = "access", "Access and security incident"
    else:
        family, case_type = "general", "Evidence review"
    return {
        "case_type": case_type,
        "objective": _clip(prompt, 300) if prompt else "Establish what the evidence shows and what still needs confirming.",
        "hypotheses": [{"statement": s, "confirm": c, "refute": r, "queries": [s]} for s, c, r in _RULE_HYPOTHESES[family]],
        "focus": [p.split(" (")[0] for p in inventory["parties"][:3]],
    }


def _clip(value: object, limit: int) -> str:
    text = " ".join(str(value or "").split())
    return text if len(text) <= limit else text[: limit - 1].rstrip() + "…"
