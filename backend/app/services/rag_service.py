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

Scope: this conversation covers ONE case, named on the first line of the user's message.
- Use nothing from other cases, general knowledge or the internet.
- If the question is about another case, or names a person, company, file or event that does not appear \
in this case's brief or excerpts, say plainly that it is not in this case file and that every case is \
investigated separately. Do not guess, and never compare or combine cases.

Answer exactly the question asked, like a clear, well-structured chat answer:
- Start with the direct answer in one or two sentences, with no heading. Put the key name, amount or \
date in **bold**.
- Then add only the support that question needs: one to three short "### " sections (for example \
"### Why", "### What the records show", "### Still to verify"), each with two to four "- " bullets of \
one or two sentences, or "1." steps for actions. A simple factual question needs only the direct answer \
and, if useful, a few bullets.
- Leave out everything that does not help answer the question: no recap of the whole case, no findings \
that do not bear on it, and no closing paragraph that repeats the answer.
- Cite evidence IDs in square brackets at the end of the bullet they support, e.g. [E-006] or \
[E-006, E-007]. Use only IDs that appear in the brief or the excerpts. Never write finding or \
hypothesis IDs such as F-02 or H1; describe the finding in words instead.
- Format with Markdown headings, bullets, numbered steps and **bold** only. No tables unless the user \
asks for a table or a side-by-side comparison, and never HTML such as <br>.
- Plain English for a non-specialist, under 250 words unless the user asks for more.
- Use the brief's findings, people and hypotheses even when the excerpts do not mention them.

Particular questions:
- "Who is the criminal / culprit / guilty / main suspect?": open with one sentence that VERITO does not \
decide guilt, then name the one person the records point to most strongly, in bold, with their role. \
Then "### Why the records point to them" (three or four bullets), "### Others connected" (one bullet \
per other person of interest: who they are and what links them) and "### What would settle it" (two \
or three bullets).
- "Who are the victims / who lost out?": name who bears the loss or risk according to the findings \
(for example the organisation that paid, or people affected), with the amount at stake when known, \
and say what is not yet established.
- Only when neither the brief nor the excerpts address the question, say the records do not show it \
and name the record that would answer it.
- Never invent facts, names, amounts or citations. Describe what the records show; never call anyone \
guilty or a criminal."""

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
    # The search is already filtered to this case; never let another case's text through regardless.
    chunks = [c for c in chunks if c.get("investigation_id", investigation_id) == investigation_id]
    excerpts = "\n\n".join(f"[{c['evidence_id']}] {c['filename']}\n{c['text'][:1000]}" for c in chunks) \
        or "(No matching excerpts.)"
    brief = _case_brief(report) if report else "(The report is not available.)"
    messages = [{"role": "system", "content": _SYSTEM_PROMPT}]
    messages += [
        {"role": "assistant" if m["role"] == "verito" else "user", "content": _clip(m["content"], 800)}
        for m in chat_history[-_HISTORY:]
    ]
    title = (report or {}).get("title") or "Untitled case"
    messages.append({"role": "user", "content": f"THIS CASE: {title} (case ID {investigation_id})\n\n"
                                                f"CASE BRIEF:\n{brief}\n\nEVIDENCE EXCERPTS:\n{excerpts}\n\n"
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
