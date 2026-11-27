"""
services/document_facts.py
--------------------------
Statements from narrative documents worth reporting alongside the rule-based
observations: sentences that report something missing, an instruction, or a
first-hand account. Deterministic, so every statement is quoted verbatim.

    select_document_facts(case, analyzer_output, observations) → [{"id": "D-01", "text", "evidence_id"}]

Candidates are only verbatim text: the quotes the analyzer picked (already checked
to appear in their chunk) plus every prose sentence with an investigative signal.
The analyzer's paraphrased findings are never presented as quotes. Candidates are
ranked, de-duplicated, capped per file, and statements that merely repeat an
observation are dropped.
"""

from __future__ import annotations

import re
from collections import Counter

from app.services.case_model import Case
from app.services.values import find_ids, prose_sentences

# Sentences that report something missing, an instruction, or a first-hand account.
SIGNAL = re.compile(
    r"\b(not (?:located|found|available|on file|verified)|(?:was|were) not|no [\w-]+(?: [\w-]+){0,6} (?:was|were) "
    r"(?:located|found)|without|missing|on priority|expedit\w*|directly|instruct\w*|asked|requests? that|"
    r"declaration of interest|conflict of interest|relationship|referred for|recall\w*|"
    r"did not (?:receive|verify|know|pursue))\b", re.IGNORECASE)
# Sentences about the document itself or disclaimers, which are not facts about the case.
_META = re.compile(
    r"^(the|this)\s+(exhibit|document|memorandum|file|report|investigation)\b|\blists\b|"
    r"\bdo(?:es)? not (?:establish|determine|constitute)\b|\bno (?:conclusion|determination|finding)\b",
    re.IGNORECASE)
# "Transaction ID: TXN-1" / "Submitted By: …" — a field label, not a statement.
_LABEL_LINE = re.compile(r"^[A-Z][\w ./()&-]{0,40}:\s")
_MAX_FACTS, _MAX_PER_FILE = 20, 3


def select_document_facts(case: Case, analyzer: dict, observations: list[dict]) -> list[dict]:
    candidates = [s for s in analyzer.get("statements", []) if not _in_description(case, s)]
    for item in case.evidence:
        candidates += [{"text": s, "evidence_id": item.evidence_id}
                       for s in prose_sentences(_without_descriptions(item.text)) if SIGNAL.search(s)]
    ranked = _rank(candidates, observations)
    return [{"id": f"D-{number:02d}", **fact} for number, fact in enumerate(ranked, start=1)]


# AI-written descriptions of images ("IMAGE DESCRIPTION:" from image files, "[Image Description]" inside
# documents) describe what a picture looks like; they are not statements made in the evidence.
_DESCRIPTION_START = re.compile(r"^(?:IMAGE DESCRIPTION:|\[Image Description\])", re.IGNORECASE)
_SECTION_START = re.compile(r"^(?:OCR TEXT:|\[Image OCR Text\]|\[(?:Archive Member|Attachment|Page|Image Evidence|"
                            r"Document|Email|Sheet)\b|#)", re.IGNORECASE)


def _without_descriptions(text: str) -> str:
    kept, skipping = [], False
    for line in (text or "").split("\n"):
        stripped = line.strip()
        if _DESCRIPTION_START.match(stripped):
            skipping = True
            continue
        if skipping and _SECTION_START.match(stripped):
            skipping = False
        if not skipping:
            kept.append(line)
    return "\n".join(kept)


def _in_description(case: Case, statement: dict) -> bool:
    """True when an analyzer quote only occurs inside an image description of its file."""
    text = case.text_of(statement.get("evidence_id", ""))
    quote = " ".join(str(statement.get("text", "")).split())
    return bool(quote) and quote in " ".join(text.split()) and quote not in " ".join(_without_descriptions(text).split())


def _rank(facts: list[dict], observations: list[dict]) -> list[dict]:
    """Keep statements that carry an investigative signal — those citing identifiers first; drop
    duplicates, labels, meta text and repeats of observations."""
    kept, seen = [], set()
    for index, fact in enumerate(facts):
        text = " ".join(str(fact.get("text", "")).split()).strip("'\"“”‘’ ")
        key = re.sub(r"\W+", " ", text.casefold()).strip()
        if not 40 <= len(text) <= 320 or key in seen or not SIGNAL.search(text) or _LABEL_LINE.match(text) \
                or _META.search(text) or _repeats_observation(text, observations):
            continue
        seen.add(key)
        kept.append((not find_ids(text), index, {"text": text, "evidence_id": fact["evidence_id"]}))
    chosen, per_file = [], Counter()
    for _, _, fact in sorted(kept, key=lambda entry: entry[:2]):
        if per_file[fact["evidence_id"]] < _MAX_PER_FILE:
            chosen.append(fact)
            per_file[fact["evidence_id"]] += 1
    return chosen[:_MAX_FACTS]


def _repeats_observation(text: str, observations: list[dict]) -> bool:
    """True when most of the text's key words already appear in one observation."""
    words = _stems(text)
    return bool(words) and any(
        len(words & _stems(f"{o['title']} {o['detail']}")) / len(words) >= 0.6 for o in observations
    )


def _stems(text: str) -> set[str]:
    return {word[:5] for word in re.findall(r"[a-z]{4,}", text.lower())}
