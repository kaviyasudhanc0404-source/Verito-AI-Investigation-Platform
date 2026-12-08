"""
agents/researcher.py
--------------------
Evidence Researcher — tests the plan's hypotheses against the evidence.

A small tool-using loop per hypothesis:

  1. search   the planner's queries run against the case's hybrid index
              (keyword + semantic, services/vector_store.py)
  2. assess   the LLM weighs the passages and the validated findings and returns a
              verdict — supported | contradicted | inconclusive — with verbatim quotes
  3. reflect  when the verdict is inconclusive, the LLM proposes follow-up searches and
              the loop runs again (MAX_RESEARCH_ROUNDS, within the run's token budget)
  4. ground   every quote must appear word-for-word in a retrieved passage of the file
              it cites; a verdict left without grounded support is downgraded to
              "inconclusive". The LLM can therefore never invent support.

The output feeds the report's "Hypotheses tested" section.
"""

from __future__ import annotations

import asyncio
import json
import re

from pydantic import BaseModel

from app.agents.base import AgentResult, AgentRun, PipelineContext
from app.core.config import get_settings
from app.services import vector_store
from app.services.llm_service import budget_left, chat_completion_json, failure_reason
from app.services.validation import ACCUSATORY

_SYSTEM_PROMPT = """You test ONE hypothesis of an internal investigation against evidence passages and validated findings.

verdict:
  "supported"     the passages/findings clearly support the statement
  "contradicted"  they clearly contradict it
  "inconclusive"  not enough evidence either way
Quote evidence word-for-word (max 160 characters per quote) and cite the file ID in brackets, e.g. E-004.
Never state that anyone is guilty, corrupt or acted intentionally — say what the records show.

Return JSON:
{"verdict": "...", "confidence": "high|medium|low",
 "summary": "2-3 plain sentences explaining the verdict",
 "citations": [{"ref": "E-004", "quote": "exact words from that passage"}],
 "findings": ["IDs of validated findings that bear on it, e.g. F-02"],
 "next_queries": ["if inconclusive: up to 3 new searches that could settle it"]}"""

_MAX_HYPOTHESES = 4
_PASSAGES = 8
_MIN_BUDGET = 12_000


class _Citation(BaseModel):
    ref: str
    quote: str


class _Assessment(BaseModel):
    verdict: str = "inconclusive"
    confidence: str = "low"
    summary: str = ""
    citations: list[_Citation] = []
    findings: list[str] = []
    next_queries: list[str] = []


async def run(ctx: PipelineContext, agent: AgentRun) -> AgentResult:
    hypotheses = ctx.plan.get("hypotheses", [])[:_MAX_HYPOTHESES]
    findings = ctx.outputs.get("validator", {}).get("findings", [])
    if not hypotheses:
        return AgentResult({"hypotheses": []}, ["No hypotheses to test"], "done")

    results, searches, fallbacks = [], 0, 0
    for hypothesis in hypotheses:
        left = budget_left()
        if left is not None and left < _MIN_BUDGET:
            await agent.log("warn", f"Token budget low ({left:,} left) — remaining hypotheses not tested.")
            results.append(_untested(hypothesis, "Not tested: the run's AI budget was used up."))
            continue
        await agent.log("scan", f"{hypothesis['id']}: {hypothesis['statement']}")
        queries = hypothesis.get("queries") or [hypothesis["statement"]]
        passages = await _search(ctx, queries)
        searches += len(queries)
        assessment, problem = await _assess(hypothesis, passages, findings)
        for _ in range(get_settings().max_research_rounds):
            follow_up = [q for q in assessment.get("next_queries", []) if q not in queries][:3]
            if assessment["verdict"] != "inconclusive" or not follow_up or problem:
                break
            await agent.log("info", f"{hypothesis['id']}: inconclusive — follow-up searches: " + "; ".join(follow_up))
            queries += follow_up
            passages = _merge(passages, await _search(ctx, follow_up))
            searches += len(follow_up)
            assessment, problem = await _assess(hypothesis, passages, findings)
        if problem:
            fallbacks += 1
            await agent.fallback(f"{hypothesis['id']}: assessment unavailable ({problem}).")
            results.append(_untested(hypothesis, f"Not assessed: the AI service was unavailable ({problem})."))
            continue
        result = _ground(hypothesis, assessment, passages, {f["id"] for f in findings})
        results.append(result)
        kind = "ok" if result["verdict"] != "inconclusive" else "info"
        await agent.log(kind, f"{hypothesis['id']}: {result['verdict'].upper()} ({result['confidence']} confidence)"
                              f" — {len(result['citations'])} grounded quote(s)"
                              + (f", {result['dropped']} unverifiable quote(s) dropped" if result["dropped"] else ""))

    verdicts = [r["verdict"] for r in results]
    summary = [f"{verdicts.count('supported')} supported", f"{verdicts.count('contradicted')} contradicted",
               f"{verdicts.count('inconclusive')} open"]
    counts = {"hypotheses": len(results), "searches": searches, "fallbacks": fallbacks,
              "supported": verdicts.count("supported"), "contradicted": verdicts.count("contradicted")}
    return AgentResult({"hypotheses": results}, summary, agent.status, counts=counts)


async def _search(ctx: PipelineContext, queries: list[str]) -> list[dict]:
    found: list[dict] = []
    for query in queries:
        try:
            hits = await asyncio.to_thread(vector_store.query_evidence, query=query,
                                           investigation_id=ctx.investigation_id, user_id=ctx.user_id, n_results=4)
        except Exception:
            hits = []
        found = _merge(found, hits)
    return found[:_PASSAGES * 2]


def _merge(a: list[dict], b: list[dict]) -> list[dict]:
    seen = {(p["evidence_id"], p["text"][:200]) for p in a}
    return a + [p for p in b if (p["evidence_id"], p["text"][:200]) not in seen]


async def _assess(hypothesis: dict, passages: list[dict], findings: list[dict]) -> tuple[dict, str]:
    related = _related(hypothesis, findings)
    context = {
        "hypothesis": hypothesis["statement"],
        "would_support": hypothesis.get("confirm", ""),
        "would_contradict": hypothesis.get("refute", ""),
        "passages": [f"[{p['evidence_id']}] {p['filename']}: {_clip(p['text'], 900)}" for p in passages[:_PASSAGES]],
        "validated_findings": [f"{f['id']} ({f['severity']}): {f['title']} [{', '.join(f.get('refs', []))}]"
                               for f in related],
    }
    try:
        reply = await chat_completion_json(
            [{"role": "system", "content": _SYSTEM_PROMPT},
             {"role": "user", "content": json.dumps(context, ensure_ascii=False)}],
            temperature=0.1, max_tokens=1200, reasoning_effort="medium", purpose="researcher.assess",
            schema=_Assessment,
        )
    except Exception as exc:
        return {}, failure_reason(exc)
    return reply, ""


def _related(hypothesis: dict, findings: list[dict], limit: int = 8) -> list[dict]:
    words = set(_words(f"{hypothesis['statement']} {hypothesis.get('confirm', '')}"))
    scored = sorted(((len(words & set(_words(f"{f['title']} {f.get('detail', '')}"))), i, f)
                     for i, f in enumerate(findings)), key=lambda item: (-item[0], item[1]))
    return [f for score, _, f in scored if score >= 2][:limit] or findings[:3]


def _ground(hypothesis: dict, reply: dict, passages: list[dict], finding_ids: set[str]) -> dict:
    texts: dict[str, list[str]] = {}
    for passage in passages:
        texts.setdefault(passage["evidence_id"], []).append(_norm(passage["text"]))
    citations, dropped = [], 0
    for citation in reply.get("citations", []):
        quote = _clip(citation["quote"], 200)
        ref = citation["ref"].strip("[] ")
        if quote and any(_norm(quote) in text for text in texts.get(ref, [])):
            citations.append({"ref": ref, "quote": quote})
        else:
            dropped += 1
    linked = [f for f in reply.get("findings", []) if f in finding_ids]
    verdict = reply.get("verdict", "inconclusive").lower()
    verdict = verdict if verdict in {"supported", "contradicted", "inconclusive"} else "inconclusive"
    summary = _clip(reply.get("summary", ""), 600)
    note = ""
    if verdict != "inconclusive" and not citations and not linked:
        verdict, note = "inconclusive", "The AI's verdict was not backed by a verifiable quote, so it is reported as open."
    if ACCUSATORY.search(summary):
        summary = "The evidence bears on this hypothesis; see the cited passages."
    confidence = reply.get("confidence", "low").lower()
    return {
        "id": hypothesis["id"], "statement": hypothesis["statement"], "verdict": verdict,
        "confidence": confidence if confidence in {"high", "medium", "low"} else "low",
        "summary": summary, "citations": citations[:6], "findings": linked[:6],
        "refs": sorted({c["ref"] for c in citations}), "note": note, "dropped": dropped,
    }


def _untested(hypothesis: dict, note: str) -> dict:
    return {"id": hypothesis["id"], "statement": hypothesis["statement"], "verdict": "inconclusive",
            "confidence": "low", "summary": "", "citations": [], "findings": [], "refs": [], "note": note,
            "dropped": 0}


def _norm(text: str) -> str:
    return re.sub(r"[^a-z0-9]+", " ", text.lower()).strip()


def _words(text: str) -> list[str]:
    return [w for w in re.findall(r"[a-z0-9]{4,}", text.lower())]


def _clip(value: object, limit: int) -> str:
    text = " ".join(str(value or "").split())
    return text if len(text) <= limit else text[: limit - 1].rstrip() + "…"
