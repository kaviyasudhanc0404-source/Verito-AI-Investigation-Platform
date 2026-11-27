"""
agents/challenger.py
--------------------
Challenger ("devil's advocate") — argues the other side of every serious finding.

Investigations go wrong when an unusual-looking pattern is read as misconduct without
checking the ordinary explanations (an approved exception, a correction, a data-entry
error, a routine process). For each high- and medium-severity finding the Challenger
writes:

  alternative     the strongest benign explanation consistent with the facts stated
  would_confirm   what evidence would confirm the concern
  would_refute    what evidence would support the benign explanation

The report shows this next to each finding, so a reader sees both sides before
acting. Without the LLM, category-based alternatives are used.
"""

from __future__ import annotations

import json

from pydantic import BaseModel

from app.agents.base import AgentResult, AgentRun, PipelineContext
from app.services.llm_service import chat_completion_json, failure_reason
from app.services.validation import ACCUSATORY

_SYSTEM_PROMPT = """You are a careful reviewer who challenges findings before an investigation report is issued.

For each finding give the strongest INNOCENT or ordinary explanation that is consistent with the facts stated
(an approved exception, correction, timing or data-entry issue, routine process), then what evidence would confirm
the concern and what would support the innocent explanation. Be specific to the finding; no generic advice.
Never state or imply guilt or intent.

Return JSON: {"items": [{"id": "F-01", "alternative": "1-2 sentences",
                         "would_confirm": "1 sentence", "would_refute": "1 sentence"}]}"""

_MAX = 20                      # high/medium findings reviewed (one LLM call)

_RULE_ALTERNATIVES = {
    "Duplicates": ("The repeat may be a correction or re-submission that was later reversed or credited.",
                   "No reversal or credit note exists and both amounts left the account.",
                   "A reversal, credit note or refund for the second amount."),
    "Chronology": ("The dates may have been entered late or back-filled for a legitimate reason.",
                   "System logs show the record was created after the event it authorises.",
                   "A documented, approved reason for the late or back-dated entry."),
    "Record consistency": ("The sources may have been exported at different times, before a correction.",
                           "Both versions were final and used for payment or approval.",
                           "A later corrected version that matches the other source."),
}
_DEFAULT = ("There may be an approved exception or an ordinary business reason that the records do not show.",
            "No approval, exception or business reason is on file.",
            "A documented approval or exception covering it.")


class _Item(BaseModel):
    id: str
    alternative: str = ""
    would_confirm: str = ""
    would_refute: str = ""


class _Reply(BaseModel):
    items: list[_Item] = []


async def run(ctx: PipelineContext, agent: AgentRun) -> AgentResult:
    findings = [f for f in ctx.outputs.get("validator", {}).get("findings", [])
                if f.get("severity") in {"high", "medium"} and f.get("source") == "rule"][:_MAX]
    if not findings:
        return AgentResult({"challenges": {}}, ["Nothing to challenge"], "done")
    await agent.log("scan", f"Challenging {len(findings)} high/medium finding(s) with alternative explanations...")
    challenges, problem = await _llm(findings)
    if problem:
        await agent.fallback(f"AI review unavailable ({problem}) — standard alternatives used.", units=len(findings))
    for finding in findings:
        if finding["id"] not in challenges:
            alternative, confirm, refute = _RULE_ALTERNATIVES.get(finding.get("category", ""), _DEFAULT)
            challenges[finding["id"]] = {"alternative": alternative, "would_confirm": confirm,
                                         "would_refute": refute, "source": "rules"}
        await agent.log("info", f"{finding['id']}: {challenges[finding['id']]['alternative']}")
    await agent.log("ok", f"{len(challenges)} finding(s) given an alternative explanation.")
    return AgentResult({"challenges": challenges}, [f"{len(challenges)} findings challenged"], agent.status,
                       counts={"challenged": len(challenges)})


async def _llm(findings: list[dict]) -> tuple[dict, str]:
    context = [{"id": f["id"], "title": f["title"], "detail": _clip(f.get("detail", ""), 400),
                "category": f.get("category", ""), "context": f.get("qualifiers", [])[:2]} for f in findings]
    try:
        reply = await chat_completion_json(
            [{"role": "system", "content": _SYSTEM_PROMPT},
             {"role": "user", "content": json.dumps({"findings": context}, ensure_ascii=False)}],
            temperature=0.3, max_tokens=3200, reasoning_effort="low", purpose="challenger.review", schema=_Reply,
        )
    except Exception as exc:
        return {}, failure_reason(exc)
    ids = {f["id"] for f in findings}
    out = {}
    for item in reply["items"]:
        texts = (item["alternative"], item["would_confirm"], item["would_refute"])
        if item["id"] in ids and item["alternative"].strip() and not ACCUSATORY.search(" ".join(texts)):
            out[item["id"]] = {"alternative": _clip(texts[0], 300), "would_confirm": _clip(texts[1], 220),
                               "would_refute": _clip(texts[2], 220), "source": "ai"}
    return out, ""


def _clip(value: object, limit: int) -> str:
    text = " ".join(str(value or "").split())
    return text if len(text) <= limit else text[: limit - 1].rstrip() + "…"
