"""
services/rag_service.py
------------------------
Answer follow-up questions about an investigation.

question → hybrid search over the case's evidence chunks (keyword + semantic,
           services/vector_store.py)
         → LLM answer grounded in a compact CASE BRIEF (the finished report: risk, key
           figures, people of interest, findings, hypotheses, open questions, file index),
           those excerpts and the recent conversation
         → cited evidence IDs extracted from the answer; only IDs that exist in the
           case are kept

`answer_question` returns the whole answer; `stream_answer` yields it as it is
written (the chat shows it live).
"""

import asyncio
import re

from app.services import vector_store
from app.services.llm_service import chat_completion, chat_completion_stream

_SYSTEM_PROMPT = """You are VERITO, an assistant that helps an analyst understand one investigation. \
Answer from the CASE BRIEF (the finished report) and the EVIDENCE EXCERPTS in the user's message.

How to answer:
- Open with a direct answer in one or two sentences, then the supporting points.
- Cite evidence IDs in square brackets after each claim, e.g. [E-006] or [E-006, E-007]. \
Use only IDs that appear in the brief or the excerpts.
- Use the brief's findings, people and hypotheses even when the excerpts do not mention them.
- "Who is the criminal / culprit / guilty / suspect?": say in one sentence that VERITO does not decide \
guilt, then name the people of interest from the brief, what the records show about each, and what \
still needs to be checked.
- "Who are the victims / who lost out?": name who bears the loss or risk according to the findings \
(for example the organisation that paid, or people affected), with the amount at stake when known, \
and say what is not yet established.
- Only when neither the brief nor the excerpts address the question, say the records do not show it \
and name the record that would answer it.
- Never invent facts, names, amounts or citations. Describe what the records show; never call anyone \
guilty or a criminal.
- Plain English for a non-specialist, under 250 words unless asked for more. Format with short \
paragraphs, "- " bullets and **bold** labels only (no tables or # headings)."""

_CITATION = re.compile(r"\bE-\d{3,}\b")
_HYPHENS = str.maketrans({"‐": "-", "‑": "-"})
_HISTORY = 6                 # recent messages sent with each question
_EXCERPTS = 8
_MAX_FINDINGS = 12


def _clip(text, limit: int) -> str:
    text = " ".join(str(text or "").split())
    return text if len(text) <= limit else text[: limit - 1].rstrip() + "…"


async def _messages(question: str, investigation_id: str, user_id: str, chat_history: list[dict],
                    report: dict | None) -> list[dict]:
    try:
        chunks = await asyncio.to_thread(
            vector_store.query_evidence, query=question, investigation_id=investigation_id, user_id=user_id,
            n_results=_EXCERPTS,
        )
    except Exception:
        chunks = []
    excerpts = "\n\n".join(f"[{c['evidence_id']}] {c['filename']}\n{c['text'][:1000]}" for c in chunks) \
        or "(No matching excerpts.)"
    brief = _case_brief(report) if report else "(The report is not available.)"
    messages = [{"role": "system", "content": _SYSTEM_PROMPT}]
    messages += [
        {"role": "assistant" if m["role"] == "verito" else "user", "content": _clip(m["content"], 800)}
        for m in chat_history[-_HISTORY:]
    ]
    messages.append({"role": "user", "content": f"CASE BRIEF:\n{brief}\n\nEVIDENCE EXCERPTS:\n{excerpts}\n\n"
                                                f"QUESTION: {question}"})
    return messages


def _tidy(text: str) -> str:
    """Models sometimes write IDs with typographic hyphens (E‑006); use plain ones so citations link."""
    return text.translate(_HYPHENS)


def citations(answer: str, known: set[str] | None = None) -> list[str]:
    refs = sorted(set(_CITATION.findall(answer)))
    return [r for r in refs if known is None or r in known]


async def answer_question(
    question: str,
    investigation_id: str,
    user_id: str,
    chat_history: list[dict],
    report: dict | None = None,
) -> tuple[str, list[str]]:
    """Return (answer, cited evidence IDs)."""
    messages = await _messages(question, investigation_id, user_id, chat_history, report)
    answer = _tidy(await chat_completion(messages, temperature=0.2, max_tokens=1024, purpose="chat.answer"))
    return answer, citations(answer, _known_ids(report))


async def stream_answer(question: str, investigation_id: str, user_id: str, chat_history: list[dict],
                        report: dict | None = None):
    """Yield the answer in pieces as it is written."""
    messages = await _messages(question, investigation_id, user_id, chat_history, report)
    async for piece in chat_completion_stream(messages, temperature=0.2, max_tokens=1024, purpose="chat.stream"):
        yield _tidy(piece)


def _known_ids(report: dict | None) -> set[str] | None:
    if not report or not report.get("evidence"):
        return None
    return {e.get("id") for e in report.get("evidence", []) if isinstance(e, dict)}


def _refs(item: dict) -> str:
    refs = item.get("refs") or []
    return f" [{', '.join(refs)}]" if refs else ""


def _case_brief(report: dict) -> str:
    """The report condensed to what a follow-up answer needs (about 2k tokens)."""
    out = [f"Case: {report.get('title', '')} · overall risk: {report.get('risk_level') or 'not rated'}",
           _clip(report.get("summary"), 900)]
    if figures := report.get("key_figures"):
        out.append("Key figures: " + "; ".join(
            f"{f.get('label')}: {f.get('value')}" + (f" ({f['hint']})" if f.get("hint") else "") for f in figures))
    if people := report.get("people"):
        out.append("People of interest:")
        out += [f"- {p.get('name')} ({p.get('role') or p.get('category') or 'role unknown'}) — involvement "
                f"{p.get('involvement') or 'unclear'}: {_clip(p.get('involvement_basis'), 200)}"
                for p in people[:8] if isinstance(p, dict)]
    if findings := [f for f in report.get("findings", []) if isinstance(f, dict)]:
        out.append("Findings (most serious first):")
        for f in findings[:_MAX_FINDINGS]:
            line = f"- {f.get('id')} [{f.get('severity', '')}] {f.get('title')}: {_clip(f.get('detail'), 320)}{_refs(f)}"
            alternative = (f.get("challenge") or {}).get("alternative")
            out.append(line + (f" Possible innocent explanation: {_clip(alternative, 160)}" if alternative else ""))
    if hypotheses := [h for h in report.get("hypotheses", []) if isinstance(h, dict)]:
        out.append("Hypotheses tested:")
        out += [f"- {h.get('id')} {h.get('statement')} → {h.get('verdict')}: {_clip(h.get('summary'), 220)}{_refs(h)}"
                for h in hypotheses[:5]]
    if questions := report.get("open_questions"):
        out.append("Still open: " + " | ".join(_clip(q, 140) for q in questions[:5]))
    if evidence := report.get("evidence"):
        out.append("Evidence files: " + "; ".join(f"{e.get('id')} {e.get('name')}" for e in evidence
                                                   if isinstance(e, dict)))
    return "\n".join(line for line in out if line)
