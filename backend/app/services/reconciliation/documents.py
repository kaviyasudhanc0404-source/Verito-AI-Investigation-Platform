"""
services/reconciliation/documents.py
------------------------------------
Document integrity adapter — runs on every case; it only reports when the evidence
contains both a dated fact and a document that contradicts it.

  before_registration     a document carries a registration number (tax, company, licence …)
                          but is dated before the registry says that number was issued
  before_recorded_change  a document dated before a recorded change of master data (e.g. a
                          vendor's new address) already shows the new value

Both are signs that a document was prepared after the date written on it. Each
document is judged by its own section — a PDF page, an e-mail, an attachment, an
archive member — and its own labelled date ("Invoice Date", "Date:", "Dated").
OCR'd scans can misread dates, so findings name the exact section to check.
"""

from __future__ import annotations

import re
from dataclasses import dataclass
from datetime import datetime

from app.services.case_model import Case
from app.services.reconciliation.base import Observation, day, join_words
from app.services.reconciliation.relationships import _find_address
from app.services.values import find_dates

NAME = "Document integrity"

_REGISTERED = re.compile(r"effective\s+date\s+of\s+registration|date\s+of\s+(?:registration|incorporation)|"
                         r"registration\s+date|incorporated\s+on|registered\s+on|date\s+of\s+issue\s+of\s+registration",
                         re.IGNORECASE)
_NUMBER_LABEL = re.compile(r"gstin|\buin\b|llpin|\bcin\b|\bpan\b|vat|\btin\b|\bein\b|registration\s+(?:no|number)|"
                           r"licen[cs]e\s+(?:no|number)|company\s+(?:no|number)", re.IGNORECASE)
_REG_NUMBER = re.compile(r"\b(?=[A-Z0-9-]*\d)(?=[A-Z0-9-]*[A-Z])[A-Z0-9](?:[A-Z0-9-]{6,20})[A-Z0-9]\b")
_SECTION = re.compile(r"^\[(?:Page \d+|Attachment: .+|Archive Member: .+|Email \d+\].*|Image Evidence: .+)\]?",
                      re.IGNORECASE)
# The document's own date: "Invoice Date:", "Date:", "Dated", "Printed on" — not "Date of Incorporation" or
# "Effective Date of Registration", which date something else.
_DOC_DATE_LABEL = re.compile(r"\b(?:(?:invoice|bill|challan|delivery|document|letter|memo|statement|issue)\s*date|"
                             r"date\s+of\s+(?:invoice|issue|letter)|dated|printed\s+on|date)\b(?!\s+of\b)\s*[:|.-]?",
                             re.IGNORECASE)
_RECORD_LINE = re.compile(r"^\s*(?:\[(?:Row|Record|Message|Event|Email) \d+\]|Columns:|Total (?:rows|records):)")
_DOC_NUMBER = re.compile(r"(?:invoice|bill|challan|dc|receipt)\s*(?:no\.?|number|#)\s*[:|.]?\s*\|?\s*([A-Z0-9][\w/-]{2,})",
                         re.IGNORECASE)


@dataclass
class _Section:
    evidence_id: str
    label: str
    text: str


def applies(case: Case) -> bool:
    return bool(case.evidence)


def _sections(case: Case) -> list[_Section]:
    sections = []
    for item in case.evidence:
        label, lines = "", []
        for line in item.text.split("\n"):
            if _SECTION.match(line.strip()):
                if lines:
                    sections.append(_Section(item.evidence_id, label, "\n".join(lines)))
                label, lines = line.strip().strip("[]")[:80], []
            lines.append(line)
        if lines:
            sections.append(_Section(item.evidence_id, label, "\n".join(lines)))
    return sections


def _document_date(text: str) -> datetime | None:
    """The date the document itself states ('Invoice Date: 01/08/2025', 'Date: 03/07/2025'). PDF and OCR text
    often put the label and the value on separate lines, so the next lines are read too."""
    lines = [line for line in text.split("\n")[:80] if line.strip()]
    for i, line in enumerate(lines):
        for match in _DOC_DATE_LABEL.finditer(line):
            following = [line[match.end(): match.end() + 40]] + [l[:40] for l in lines[i + 1: i + 3]]
            for candidate in following:
                dates = find_dates(candidate)
                if dates and not dates[0].timestamp.approximate:
                    return dates[0].when
                if candidate.strip() and not candidate.strip(" |:"):
                    continue
                if candidate is not following[0] and candidate.strip():
                    break                              # another value came first: the label was for something else
    return None


def _is_document(section: _Section) -> bool:
    """Narrative documents and forms have their own date; spreadsheets, logs and exports are judged per record."""
    lines = [line for line in section.text.split("\n") if line.strip()]
    return bool(lines) and sum(bool(_RECORD_LINE.match(line)) for line in lines) < 0.5 * len(lines)


def _unique(case: Case, early: list[tuple[_Section, datetime]]) -> tuple[list[tuple[_Section, datetime]], list[str]]:
    """One entry per document — the same invoice in a PDF and in an e-mail attachment is one document.
    Returns (unique documents in date order, every file that holds one of them)."""
    early.sort(key=lambda item: item[1])
    seen: dict[tuple, int] = {}
    unique: list[tuple[_Section, datetime]] = []
    for section, dated in early:
        number = _DOC_NUMBER.search(section.text)
        key = (number.group(1).upper() if number else re.sub(r"\W+", "", section.text.lower())[:160], dated.date())
        if key not in seen:
            seen[key] = len(unique)
            unique.append((section, dated))
    return unique, sorted({s.evidence_id for s, _ in early})


def _where(case: Case, section: _Section) -> str:
    number = _DOC_NUMBER.search(section.text)
    name = f"{number.group(1)} " if number else ""
    place = f" ({section.label})" if section.label and not section.label.lower().startswith("email") else ""
    return f"{name}in {case.filename(section.evidence_id)}{place}"


def _before_registration(case: Case) -> list[Observation]:
    registrations: dict[str, tuple[datetime, str]] = {}
    for item in case.evidence:
        lines = item.text.split("\n")
        for i, line in enumerate(lines):
            if not _REGISTERED.search(line):
                continue
            dates = find_dates(line)
            if not dates:
                continue
            for j in range(i - 1, max(-1, i - 10), -1):          # the number is stated just above
                if _NUMBER_LABEL.search(lines[j]):
                    numbers = [n for n in _REG_NUMBER.findall(lines[j]) if not find_dates(n)]
                    if numbers:
                        registrations.setdefault(numbers[0], (dates[0].when, item.evidence_id))
                        break

    observations = []
    sections = [s for s in _sections(case) if _is_document(s)]
    for number, (registered, source) in registrations.items():
        early = []
        for section in sections:
            if section.evidence_id == source or number not in section.text:
                continue
            dated = _document_date(section.text)
            if dated and dated.date() < registered.date():
                early.append((section, dated))
        for record in case.records:                     # rows of exports and logs, by their own date
            if record.evidence_id != source and record.when and record.when.local.date() < registered.date() \
                    and any(number in value for value in record.fields.values()) \
                    and record.kind not in {"vendor", "employee", "bank_detail", "vendor_event"}:
                early.append((_Section(record.evidence_id, record.location, record.text()), record.when.local))
        if not early:
            continue
        early, files = _unique(case, early)
        lines = [f"{_where(case, s)} dated {day(d)}" for s, d in early[:10]]
        refs = sorted(set(files) | {source})
        observations.append(Observation(
            title=f"{len(early)} document{'s' if len(early) != 1 else ''} carry registration number {number} "
                  f"from before it was issued",
            detail=(f"{number} was registered with effect from {day(registered)} according to "
                    f"{case.filename(source)}, but it appears on documents dated earlier: " + "; ".join(lines)
                    + (f"; and {len(early) - 10} more" if len(early) > 10 else "") + "."),
            severity="high", category="Document integrity", extra_refs=refs, basis="documented",
            rule="documents.before_registration",
            why="A document cannot show a registration number that did not yet exist on its date; it was "
                "probably prepared or re-issued later and dated back.",
            question="When and by whom were these documents actually prepared?",
            verify=["Obtain the originals and their electronic file history (creation dates).",
                    "Check the registration certificate and the tax filings for the period the documents cover."],
            qualifiers=["Dates read from scanned images may contain OCR errors; check each listed document."],
            extra_excerpts=[{"ref": s.evidence_id, "location": _where(case, s), "text": _snippet(s.text, number)}
                            for s, _ in early[:4]],
        ))
    return observations


def _before_recorded_change(case: Case) -> list[Observation]:
    observations = []
    sections = [s for s in _sections(case) if _is_document(s)]
    for event in case.records_of_kind("vendor_event"):
        changed = event.value("fieldchanged").lower() or event.value("eventtype").lower()
        new, old = event.value("newvalue"), event.value("oldvalue")
        if "address" not in changed or not new or not old or not event.when:
            continue
        changed_on = event.when.local
        vendor = case.registry.resolve(event.value("vendorid"))
        early = []
        for section in sections:
            if section.evidence_id == event.evidence_id or _find_address(new, section.text) is None:
                continue
            dated = _document_date(section.text)
            if dated and dated.date() < changed_on.date():
                early.append((section, dated))
        if not early:
            continue
        early, refs = _unique(case, early)
        name = vendor.name if vendor else event.value("vendorid")
        lines = [f"{_where(case, s)} dated {day(d)}" for s, d in early[:10]]
        observations.append(Observation(
            title=f"{len(early)} document{'s' if len(early) != 1 else ''} dated before {name}'s address change "
                  f"already show the new address",
            detail=(f"{name}'s address was changed on {day(changed_on)} (from \"{old}\" to \"{new}\"), but the new "
                    "address already appears on documents dated earlier: " + "; ".join(lines)
                    + (f"; and {len(early) - 10} more" if len(early) > 10 else "") + "."),
            severity="high", category="Document integrity", records=[event], extra_refs=refs, basis="documented",
            subjects=[vendor.key] if vendor else [], rule="documents.before_recorded_change",
            why="A document dated before a change cannot already show the changed detail; it was probably "
                "prepared after the change and dated back.",
            question="When were these documents actually prepared, and by whom?",
            verify=["Obtain the originals (carbon copies, challan books) and compare their serial numbers and print dates.",
                    f"Confirm with {name} when it moved and when its stationery was printed."],
            qualifiers=["Dates and addresses read from scanned images may contain OCR errors; check each listed document."],
            extra_excerpts=[{"ref": s.evidence_id, "location": _where(case, s), "text": _snippet(s.text, "")}
                            for s, _ in early[:4]],
        ))
    return observations


RULES = (_before_registration, _before_recorded_change)


def _snippet(text: str, needle: str) -> str:
    flat = " ".join(text.split())
    index = flat.find(needle) if needle else 0
    start = max(0, index - 80)
    piece = flat[start: start + 220]
    return piece if len(piece) < 220 else piece[:219] + "…"
