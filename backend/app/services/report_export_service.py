"""
services/report_export_service.py
---------------------------------
Download the saved report as PDF, Word (DOCX) or JSON — no LLM call involved.

The report is written for someone who has never seen the case:

  cover       Verito-branded: the case question, headline numbers, the case file facts and
              a short "how to read this report"
  01 …        the case in brief (bottom line; what the records establish / suggest / leave open),
              red flags at a glance, each finding explained as a card, statements on file,
              people, timeline, hypotheses, what to do next
  appendices  evidence examined, the full records behind each finding, method and limitations

Readability rules applied to every sentence: evidence IDs become "Exhibit 6", finding IDs
"Finding 2", file names lose their underscores and extensions, and long chains of record
numbers ("PO-2526-0154, PO-2526-0159, … and PO-2526-0479") are condensed to "19 records
(PO-2526-0154 … PO-2526-0479)" — the complete lists move to Appendix B.

The report is first turned into format-neutral blocks; the PDF and DOCX renderers only know
how to draw those blocks, so both formats always carry the same content in the same order.
"""

from __future__ import annotations

import re
import unicodedata
from dataclasses import dataclass, field
from datetime import datetime
from io import BytesIO
from typing import Literal
from xml.sax.saxutils import escape

from app.core.exceptions import ServiceException
from app.schemas.report import Finding, ReportResponse

ExportFormat = Literal["pdf", "docx", "json"]
_DOCX_MEDIA = "application/vnd.openxmlformats-officedocument.wordprocessingml.document"


def export_report(report: ReportResponse, file_format: ExportFormat, case_title: str = "",
                  case_id: str = "") -> tuple[bytes, str, str]:
    """Return (file bytes, media type, filename)."""
    title = report.title or case_title or "Investigation report"
    slug = re.sub(r"[^a-z0-9]+", "-", title.lower()).strip("-")[:60] or "report"
    if file_format == "json":
        return report.model_dump_json(indent=2).encode("utf-8"), "application/json", f"verito-{slug}.json"
    reference = (case_id or "").replace("inv_", "").upper()
    blocks = _blocks(report, reference, title)
    if file_format == "pdf":
        return _render_pdf(title, blocks, reference), "application/pdf", f"verito-{slug}.pdf"
    if file_format == "docx":
        return _render_docx(title, blocks, reference), _DOCX_MEDIA, f"verito-{slug}.docx"
    raise ServiceException(f"Unsupported report export format: {file_format}")


# ── Verito print palette (the web theme, tuned for paper) ─────────────────────

_INK, _INK_2, _MUTED, _RULE = "#16130F", "#2A2520", "#776D62", "#E2D9CA"
_PAPER, _CREAM, _PARCH = "#F3ECDF", "#FBF8F2", "#F1E8D6"
_RED, _COPPER, _UV, _SAGE = "#C9502F", "#B07434", "#2D8AA3", "#4A8559"
_PRIORITY = {"high": ("High priority", _RED), "medium": ("Medium priority", _COPPER),
             "low": ("Low priority", _SAGE)}
_CONCERN = {"High": _RED, "Medium": _COPPER, "Low": _SAGE}
_VERDICT = {"supported": "Supported by the evidence", "contradicted": "Contradicted by the evidence",
            "inconclusive": "Open — not settled by the evidence"}
_VERDICT_COLOUR = {"supported": _RED, "contradicted": _SAGE, "inconclusive": _COPPER}
_REVIEW = {"confirmed": "Confirmed by analyst", "needs_follow_up": "Analyst: needs follow-up"}
_FOOTER = "VERITO investigation report — confidential · AI-assisted draft for human review, not a finding of guilt"


# ── Blocks ────────────────────────────────────────────────────────────────────
# All text inside blocks is markup: escaped text with <b>, <i>, <br/> and
# <font color="#rrggbb"> (never nested).

@dataclass
class Cover:
    title: str
    question: str
    reference: str
    prepared: str
    tiles: list[tuple[str, str, str]]          # (value, label, colour)
    facts: list[tuple[str, str]]               # (label, value)


@dataclass
class Card:
    label: str                                 # "Finding 3"
    title: str
    priority: str                              # high | medium | low
    tags: list[str]
    rows: list[tuple[str, str | list[str]]] = field(default_factory=list)


Block = tuple
# ("cover", Cover) | ("section", number, title, intro) | ("subheading", markup) | ("paragraph", markup)
# | ("note", markup) | ("callout", title, markup, colour) | ("bullets", [markup]) | ("numbered", [markup])
# | ("table", headers, rows, column fractions) | ("card", Card)


# ── Plain-language text ───────────────────────────────────────────────────────

_ID = r"(?![EFDH]-\d+\b)[A-Z][A-Z0-9]*(?:[-/][A-Z0-9]+)+"
_ID_RUN = re.compile(rf"\b{_ID}(?:(?:,\s*|,?\s+and\s+)\b{_ID}){{3,}}")
_ID_ONE = re.compile(rf"\b{_ID}")
_EXHIBITS = re.compile(r"\bE-\d+(?:(?:,\s*|,?\s+and\s+)E-\d+)*")
_FILE = re.compile(r"\b([A-Za-z0-9][\w\-()&]*(?:\.[\w\-()&]+)*)\.(?:pdf|docx?|xlsx?|xlsm|csv|tsv|json|xml|msg|eml|"
                   r"png|jpe?g|gif|tiff?|html?|pptx?|md|txt|zip|mp3|wav|m4a|mp4)\b", re.I)
_CALC_TAIL = re.compile(r"\s*\((?:sum|mean|average|range|difference|total)\b.*$", re.I)
_ROW = re.compile(r"^(.*?)(?:,\s*|\s*·\s*|:\s*|\s+)(rows?|records?|lines?|pages?|messages?|entry|entries)\s+(\d+)$", re.I)
_STRUCTURED = re.compile(r"\|.*\|.*\||OCR TEXT|^\s*\[")   # data rows and OCR dumps, not quotes a reader can use
_MARKDOWN = re.compile(r"\*\*|__|(?<!\w)#{1,4}\s")
_ABBREVIATIONS = {"no", "nos", "mr", "mrs", "ms", "dr", "rs", "st", "ltd", "pvt", "co", "inc", "vs", "e.g", "i.e",
                  "approx", "dept", "ref", "fig", "amt", "a/c", "chq"}
_KIND = {"png": "Image (scan or photo)", "jpg": "Image (scan or photo)", "jpeg": "Image (scan or photo)",
         "gif": "Image", "tif": "Image (scan)", "tiff": "Image (scan)", "html": "Web page", "htm": "Web page",
         "md": "Text document", "txt": "Text document", "wav": "Audio recording", "mp3": "Audio recording",
         "m4a": "Audio recording", "mp4": "Video recording", "zip": "Archive of files"}


def _sentences(text: str) -> list[str]:
    """Split into sentences without breaking after "No.", "Mr.", "Rs." and similar."""
    out, start = [], 0
    for m in re.finditer(r"[.!?][\"”’)]?\s+(?=[A-Z0-9₹(“\"])", text):
        word = re.findall(r"[\w./]+$", text[start:m.start()])
        if word and word[0].lower().rstrip(".") in _ABBREVIATIONS:
            continue
        out.append(text[start:m.end()].strip())
        start = m.end()
    tail = text[start:].strip()
    return out + ([tail] if tail else [])


def _as_quote(text: str) -> str:
    """A quote that stops mid-sentence is marked as cut."""
    text = text.strip().strip("“”\"").strip()
    return text if re.search(r"[.!?:;)\]”\"']$", text) else text + " …"


def _kind(name: str, description: str) -> str:
    """Say what a file is when the analysis only knew it as a "File"."""
    if description and description.lower() not in {"file", "document"}:
        return description
    return _KIND.get(name.rsplit(".", 1)[-1].lower(), description or "File")


def _and(items: list[str]) -> str:
    return items[0] if len(items) == 1 else ", ".join(items[:-1]) + " and " + items[-1]


def _pretty_file(name: str) -> str:
    match = _FILE.fullmatch(name.strip())
    return (match.group(1) if match else name).replace("_", " ").strip()


def _exhibit_no(evidence_id: str) -> str:
    digits = re.sub(r"\D", "", evidence_id)
    return str(int(digits)) if digits else evidence_id


def _date(value: str) -> str:
    try:
        return datetime.fromisoformat(value.replace("Z", "+00:00")).strftime("%d %b %Y")
    except (ValueError, AttributeError):
        return (value or "")[:10] or "—"


class _Reader:
    """Turns report text into reader-friendly markup."""

    def __init__(self, report: ReportResponse, labels: dict[str, str]):
        self.files = {e.id: e.name for e in report.evidence}
        self.labels = labels

    def plain(self, text: str, condense: bool = True) -> str:
        text = _MARKDOWN.sub("", " ".join(str(text or "").split()))
        if condense:
            text = _ID_RUN.sub(self._condense, text)
        text = _FILE.sub(lambda m: m.group(1).replace("_", " "), text)
        text = re.sub(r"\b[FD]-\d+\b", lambda m: self.labels.get(m.group(0), m.group(0)), text)
        return _EXHIBITS.sub(self._exhibits, text)

    def __call__(self, text: str, condense: bool = True) -> str:
        return escape(self.plain(text, condense))

    def brief(self, text: str, limit: int = 420) -> tuple[str, bool]:
        """A short, readable version of a long detail; True when something was left out."""
        full = self.plain(text, condense=False)
        short = self.plain(text)
        if len(short) > limit:
            sentences = _sentences(short)
            kept: list[str] = []
            for sentence in sentences:
                parts = sentence.split("; ")
                if len(parts) > 3:
                    sentence = "; ".join(parts[:2]).rstrip(".") + f" … and {len(parts) - 2} more."
                if kept and len(" ".join(kept)) + len(sentence) > limit:
                    break
                kept.append(sentence)
            short = " ".join(kept)
            if len(short) > limit * 1.5:
                short = short[:limit].rsplit(" ", 1)[0].rstrip(",;") + " …"
        return escape(short), short != full

    def exhibit(self, evidence_id: str) -> str:
        name = self.files.get(evidence_id)
        label = f"Exhibit {_exhibit_no(evidence_id)}"
        return escape(f"{label} · {_pretty_file(name)}" if name else label)

    def sources(self, refs: list[str], most: int = 3) -> str:
        shown = [self.exhibit(r) for r in refs[:most]]
        more = len(refs) - most
        return "<br/>".join(shown) + (f"<br/>+ {more} more (see Appendix A)" if more > 0 else "")

    @staticmethod
    def _condense(match: re.Match) -> str:
        ids = _ID_ONE.findall(match.group(0))
        text, start, end = match.string, match.start(), match.end()
        if text[start - 1:start] == "(" and text[end:end + 1] == ")":   # "19 invoices (INV-1, …)": count given
            return f"{ids[0]} … {ids[-1]}"
        return f"{len(ids)} records ({ids[0]} … {ids[-1]})"

    @staticmethod
    def _exhibits(match: re.Match) -> str:
        nums = [_exhibit_no(x) for x in re.findall(r"E-\d+", match.group(0))]
        return ("Exhibit " if len(nums) == 1 else "Exhibits ") + _and(nums)


def _records(finding: Finding, read: _Reader) -> list[str]:
    """Record citations grouped by file and sheet: "Exhibit 6: Purchase Orders — rows 14, 15, 18"."""
    grouped: dict[tuple[str, str], list[str]] = {}
    for record in finding.records:
        match = _ROW.match(record.strip())
        key, noun, number = ((match.group(1), match.group(2).lower().rstrip("s"), match.group(3))
                             if match else (record, "", ""))
        noun = "entry" if noun.startswith("entr") else noun
        grouped.setdefault((key.strip(" ·:,"), noun), [])
        if number:
            grouped[(key.strip(" ·:,"), noun)].append(number)
    out = []
    for (key, noun), numbers in grouped.items():
        label = read(key.replace(" · ", ": ", 1))
        plural = {"entry": "entries"}.get(noun, noun + "s") if len(numbers) > 1 else noun
        out.append(f"{label} — {plural} {', '.join(numbers)}" if numbers else label)
    return out


def _people_count(report: ReportResponse, concern: list) -> int:
    """People needing review, from the same source the report's own figures use (so the cover agrees)."""
    for k in report.key_figures:
        if "people" in k.label.lower() and (n := re.match(r"\s*(\d+)", k.value)):
            return int(n.group(1))
    for g in report.at_a_glance:
        if "review" in g.label.lower() and g.value.strip():
            return len(re.split(r",\s*|\s+and\s+", g.value.strip()))
    return len(concern)


def _glance(report: ReportResponse) -> list[tuple[str, str, str]]:
    """The report's headline figures, once: key figures first, then any glance item they do not repeat.
    Red flags, evidence and the period are on the cover already."""
    on_cover = ("issue", "red flag", "evidence", "period", "finding")
    rows = [(k.label, k.value, k.hint) for k in report.key_figures]
    seen = {k.label.lower() for k in report.key_figures}
    people = any("people" in label for label in seen)
    for g in report.at_a_glance:
        label = g.label.lower()
        if label not in seen and not (people and "review" in label):
            rows.append((g.label, g.value, ""))
    return [r for r in rows if not any(word in r[0].lower() for word in on_cover)]


# ── The report as blocks ──────────────────────────────────────────────────────

def _blocks(report: ReportResponse, reference: str = "", title: str = "") -> list[Block]:
    reviews = report.reviews or {}
    kept = [f for f in report.findings if reviews.get(f.id) is None or reviews[f.id].decision != "dismissed"]
    statements = [f for f in kept if f.claim == "Reported statement"]
    order = {"high": 0, "medium": 1, "low": 2}
    flags = sorted((f for f in kept if f not in statements), key=lambda f: order.get(f.severity, 3))
    labels = {f.id: f"Finding {i}" for i, f in enumerate(flags, 1) if f.id}
    labels |= {f.id: f"Statement {i}" for i, f in enumerate(statements, 1) if f.id}
    read = _Reader(report, labels)
    count = {s: sum(f.severity == s for f in flags) for s in order}
    meta = report.metadata or {}
    concern = [p for p in report.people if p.involvement in {"High", "Medium"}]
    blocks: list[Block] = []
    number = iter(f"{i:02d}" for i in range(1, 20))

    # ── Cover ──
    files = meta.get("evidence_files") or len(report.evidence)
    facts = [("Case No.", reference or "—"), ("Prepared", _date(report.generated_at))]
    if meta.get("period"):
        facts.append(("Period covered", meta["period"]))
    facts.append(("Evidence", f"{files} files" + (f" · {meta['records']:,} records" if meta.get("records") else "")))
    if report.plan.get("case_type"):
        facts.append(("Matter", report.plan["case_type"]))
    if report.risk_level:
        facts.append(("Overall risk", report.risk_level.capitalize()))
    facts.append(("Status", "Partial — see the limitations" if report.status == "partial" else "Complete draft for review"))
    blocks.append(("cover", Cover(
        title=escape(title), question=read(str(meta.get("question", ""))[:360]), reference=escape(reference),
        prepared=escape(_date(report.generated_at)),
        tiles=[(str(count["high"]), "High-priority red flags", _RED),
               (str(count["medium"]), "Medium-priority red flags", _COPPER),
               (str(files), "Evidence files examined", _INK_2),
               (str(_people_count(report, concern)), "People needing review", _UV)],
        facts=[(escape(a), read(b)) for a, b in facts],
    )))
    blocks.append(("callout", "How to read this report",
                   "<br/>".join([
                       "<b>Priority</b> — <font color=\"%s\">High</font>: money, access or approvals may be directly "
                       "affected. <font color=\"%s\">Medium</font>: needs checking. <font color=\"%s\">Low</font>: "
                       "minor, or context." % (_RED, _COPPER, _SAGE),
                       "<b>Confidence</b> — how strongly the records support a finding: high, medium or low.",
                       "<b>Exhibits</b> — every evidence file has a number (Exhibit 1, 2, 3 …); Appendix A lists them all.",
                       "<b>An AI-assisted draft for human review.</b> It describes what the records show; it does not "
                       "decide guilt."]), _UV))

    # ── The case in brief ──
    es = report.executive_summary
    blocks.append(("section", next(number), "The case in brief", ""))
    if report.status == "partial":
        blocks.append(("callout", "Partial report", read(" ".join(report.quality.reasons)), _COPPER))
    blocks.append(("callout", "Bottom line", read(report.summary), _RED))
    glance = _glance(report)
    if glance:
        blocks.append(("table", ["At a glance", "Figure", "Detail"],
                       [[read(a), f"<b>{read(b)}</b>", read(c)] for a, b, c in glance], [0.3, 0.3, 0.4]))
    for heading, items in (("What the records establish", es.establishes),
                           ("What the records suggest, but do not prove", es.suggests),
                           ("What is still uncertain", [u for u in es.uncertain if u not in report.limitations])):
        if items:
            blocks += [("subheading", heading), ("bullets", [read(i) for i in items])]

    # ── Red flags at a glance + each finding explained ──
    if flags:
        blocks.append(("section", next(number), "Red flags at a glance",
                       f"{len(flags)} issues the records raise, most serious first. Each one is explained "
                       f"on the following pages."))
        blocks.append(("table", ["No.", "What was found", "Priority", "Confidence"],
                       [[str(i), read(f.title), f'<font color="{_PRIORITY[f.severity][1]}">{f.severity.capitalize()}</font>',
                         escape((f.confidence or "—").capitalize())] for i, f in enumerate(flags, 1)],
                       [0.07, 0.65, 0.14, 0.14]))
        blocks.append(("section", next(number), "Each finding explained",
                       "For each: what the records show, why it matters, what could innocently explain it and what to check next."))
        blocks += [("card", _card(f, labels[f.id] if f.id else f"Finding {i}", read, reviews.get(f.id)))
                   for i, f in enumerate(flags, 1)]

    # ── Statements on file ──
    if statements:
        by_source: dict[str, list[str]] = {}
        for f in statements:
            quote = _as_quote(read.plain(f.title, condense=False))
            said = by_source.setdefault(f.refs[0] if f.refs else "", [])
            if not any(quote.rstrip(" .…") in other or other.rstrip(" .…") in quote for other in said):
                said.append(quote)                                  # near-identical quotes are shown once
        by_source = {src: [f"“{escape(q)}”" for q in quotes] for src, quotes in by_source.items()}
        blocks.append(("section", next(number), "Statements and documents on file",
                       "What witnesses and documents say, quoted as written. These are claims to weigh, not "
                       "verified facts."))
        blocks.append(("table", ["Source", "What it says"],
                       [[read.exhibit(src) if src else "—", "<br/><br/>".join(quotes)] for src, quotes in by_source.items()],
                       [0.3, 0.7]))

    # ── People ──
    if report.people:
        listed = concern or report.people[:6]
        blocks.append(("section", next(number), "People involved",
                       "People the records connect to the issues, most involved first. Being listed is not an accusation."))
        blocks.append(("table", ["Name", "Role", "Involvement", "What the records show"],
                       [[f"<b>{escape(p.name)}</b>", escape(p.role or p.category or "—"),
                         f'<font color="{_CONCERN.get(p.involvement, _MUTED)}">{escape(p.involvement or "—")}</font>',
                         read.brief(" ".join(filter(None, (p.note or p.involvement_basis, p.identity_note))), 300)[0]]
                        for p in listed], [0.19, 0.19, 0.15, 0.47]))
        others = [p.name for p in report.people if p not in listed]
        if others:
            blocks.append(("note", escape(f"Also named in the records, with little or no involvement: {_and(others)}.")))

    # ── Timeline ──
    if report.timeline:
        blocks.append(("section", next(number), "Timeline of events",
                       f"{len(report.timeline)} key events in date order. A “~” marks an approximate date."))
        blocks.append(("table", ["Date", "What happened", "Source"],
                       [[f"<b>{escape(('~' if e.approximate and not e.date.startswith('~') else '') + e.date)}</b>"
                         + (f'<br/><font color="{_MUTED}">{escape(e.time)}</font>' if e.time else ""),
                         escape(_as_quote(read.plain(e.event))), escape(", ".join(f"Exh. {_exhibit_no(r)}" for r in e.refs[:3]))]
                        for e in report.timeline], [0.15, 0.73, 0.12]))

    # ── Hypotheses ──
    if report.hypotheses:
        blocks.append(("section", next(number), "Questions the investigation tested",
                       "Each line of inquiry and what the evidence says about it."))
        blocks.append(("table", ["Line of inquiry", "Result", "Why"],
                       [[read(h.statement), f'<font color="{_VERDICT_COLOUR.get(h.verdict, _COPPER)}">'
                         f"{escape(_VERDICT.get(h.verdict, h.verdict))}</font>"
                         + (f"<br/>{escape(h.confidence.capitalize())} confidence" if h.verdict != "inconclusive" else ""),
                         read(h.summary or h.note)] for h in report.hypotheses], [0.38, 0.22, 0.4]))

    # ── Next steps ──
    actions = report.actions or report.next_steps or es.verify_next
    if actions or report.open_questions:
        blocks.append(("section", next(number), "What to do next", ""))
        if actions:
            blocks += [("subheading", "Recommended actions"), ("numbered", [read(a) for a in actions])]
        if report.open_questions:
            blocks += [("subheading", "Questions still open"), ("bullets", [read(q) for q in report.open_questions])]

    # ── Appendices ──
    if report.evidence:
        hashed = any(e.sha256 for e in report.evidence)
        blocks.append(("section", "A", "Appendix A — Evidence examined",
                       "Every file and its exhibit number" + (". The fingerprint is a SHA-256 code taken on upload: if a "
                                                              "file is changed, its code no longer matches." if hashed else ".")))
        blocks.append(("table", ["Exhibit", "File", "What it contains"] + (["Fingerprint"] if hashed else []),
                       [[f"<b>{escape(_exhibit_no(e.id))}</b>", escape(_pretty_file(e.name)),
                         read(_kind(e.name, e.description))]
                        + ([f'<font color="{_MUTED}">{escape(e.sha256[:10])}…</font>' if e.sha256 else "—"] if hashed else [])
                        for e in report.evidence],
                       [0.09, 0.46, 0.3, 0.15] if hashed else [0.09, 0.5, 0.41]))
    if flags:
        blocks.append(("section", "B", "Appendix B — The records behind each finding",
                       "The complete detail for each finding: every record it rests on and short quotes from the evidence."))
        for i, f in enumerate(flags, 1):
            blocks.append(("subheading", escape(f"{labels.get(f.id, f'Finding {i}')} · {read.plain(f.title)}")))
            if f.detail:
                blocks.append(("paragraph", read(f.detail, condense=False)))
            if f.calculation and f.calculation.text:
                blocks.append(("paragraph", f"<b>Calculation:</b> {read(f.calculation.text, condense=False)}"))
            if f.records:
                blocks.append(("paragraph", "<b>Records:</b> " + "; ".join(_records(f, read))))
            prose = [x for x in f.excerpts if not _STRUCTURED.search(x.text)][:2]
            quotes = [f"<i>“{escape(_as_quote(read.plain(x.text[:240], condense=False)))}”</i> — {read.exhibit(x.ref)}"
                      + (f", {read(x.location)}" if x.location and x.location != read.files.get(x.ref) else "")
                      for x in prose]
            if quotes:
                blocks.append(("bullets", quotes))
    method = report.methodology + report.criteria
    if method or report.limitations:
        blocks.append(("section", "C", "Appendix C — How this report was made", ""))
        if method:
            blocks += [("subheading", "Method"), ("bullets", [read(m) for m in method])]
        if report.limitations:
            blocks += [("subheading", "Limitations"), ("bullets", [read(m) for m in report.limitations])]
    dismissed = [f for f in report.findings if f not in kept]
    if report.withheld or dismissed:
        blocks.append(("section", "D", "Appendix D — Reviewed but not reported", ""))
        blocks.append(("bullets", [escape(f"{w.title} — not supported by the evidence: {'; '.join(w.reasons)}")
                                   for w in report.withheld]
                       + [escape(f"{f.id} {f.title} — dismissed by the analyst"
                                 + (f": {reviews[f.id].note}" if reviews[f.id].note else "")) for f in dismissed]))
    return blocks


def _card(f: Finding, label: str, read: _Reader, review) -> Card:
    tags = [f"{f.confidence.capitalize()} confidence"] if f.confidence else []
    if f.claim:
        tags.append(f.claim)
    if review and review.decision in _REVIEW:
        tags.append(_REVIEW[review.decision])
    card = Card(label=label, title=read(f.title), priority=f.severity if f.severity in _PRIORITY else "low",
                tags=[escape(t) for t in tags])
    if f.detail:
        text, more = read.brief(f.detail)
        card.rows.append(("The records show", text + (" <i>Full detail in Appendix B.</i>" if more else "")))
    if f.why:
        card.rows.append(("Why it matters", read(f.why)))
    if f.calculation and f.calculation.text:
        card.rows.append(("The numbers", read(_CALC_TAIL.sub("", f.calculation.text))))
    if f.qualifiers:
        card.rows.append(("Keep in mind", [read(q) for q in f.qualifiers[:3]]))
    if f.challenge and f.challenge.get("alternative"):
        card.rows.append(("Innocent explanation",
                          read(f.challenge["alternative"]) + (f" <i>{read(f.challenge['would_refute'])}</i>"
                                                             if f.challenge.get("would_refute") else "")))
    if f.verify:
        card.rows.append(("Check next", [read(v) for v in f.verify[:3]]))
    if review and review.note:
        card.rows.append(("Analyst note", read(review.note)))
    if f.refs:
        card.rows.append(("Based on", read.sources(f.refs)))
    return card


# ── The Verito mark (shared by the PDF and the Word logo) ─────────────────────
# Shapes in the 40×40 SVG space of the web logo: a start point, then line points or
# cubic segments [control 1, control 2, end].

_CROWN = [(9, 14.2), [(9, 7.4), (12.2, 4.6), (15.4, 5.4)], [(17, 5.8), (17.8, 7.1), (19, 7.1)],
          [(20.2, 7.1), (21, 5.8), (22.6, 5.4)], [(25.8, 4.6), (29, 7.4), (29, 14.2)]]
_BAND = [(9.3, 11.6), (28.7, 11.6), (28.7, 13.9), (9.3, 13.9)]
_BRIM = [(3, 15.6), [(9, 13.2), (29, 13.2), (35, 15.6)], [(29, 16.9), (9, 16.9), (3, 15.6)]]
_V = [(15.6, 20.6), (19, 26.6), (22.4, 20.6)]


def _hat(on_dark: bool) -> str:
    return _PARCH if on_dark else _INK_2


def _flatten(shape: list, steps: int = 14) -> list[tuple[float, float]]:
    points = [shape[0]]
    for seg in shape[1:]:
        if isinstance(seg, list):
            (x0, y0), (x1, y1), (x2, y2), (x3, y3) = points[-1], *seg
            for i in range(1, steps + 1):
                t = i / steps
                u = 1 - t
                points.append((u ** 3 * x0 + 3 * u * u * t * x1 + 3 * u * t * t * x2 + t ** 3 * x3,
                               u ** 3 * y0 + 3 * u * u * t * y1 + 3 * u * t * t * y2 + t ** 3 * y3))
        else:
            points.append(seg)
    return points


def _mark_png(on_dark: bool, px: int = 192) -> bytes:
    """The mark as a transparent PNG (for Word)."""
    from PIL import Image, ImageDraw

    big = px * 4
    k = big / 40
    img = Image.new("RGBA", (big, big), (0, 0, 0, 0))
    draw = ImageDraw.Draw(img)
    rgb = lambda h, a=255: (int(h[1:3], 16), int(h[3:5], 16), int(h[5:7], 16), a)  # noqa: E731
    at = lambda pts: [(x * k, y * k) for x, y in pts]  # noqa: E731

    def stroke(points, width, colour):
        draw.line(at(points), fill=rgb(colour), width=round(width * k), joint="curve")
        for x, y in (points[0], points[-1]):
            r = width * k / 2
            draw.ellipse((x * k - r, y * k - r, x * k + r, y * k + r), fill=rgb(colour))

    stroke([(24.4, 29), (32.5, 37)], 3.4, _hat(on_dark))
    lens = (19 - 7.2, 23.5 - 7.2, 19 + 7.2, 23.5 + 7.2)
    draw.ellipse([v * k for v in lens], fill=rgb(_UV, 60), outline=rgb(_COPPER), width=round(2.4 * k))
    stroke(_V, 1.9, _RED)
    draw.polygon(at(_flatten(_CROWN)), fill=rgb(_hat(on_dark)))
    draw.polygon(at(_BAND), fill=rgb(_RED))
    draw.polygon(at(_flatten(_BRIM)), fill=rgb(_hat(on_dark)))
    out = BytesIO()
    img.resize((px, px), Image.LANCZOS).save(out, "PNG")
    return out.getvalue()


# ── Markup for Word ───────────────────────────────────────────────────────────

_TOKEN = re.compile(r'<br/>|<b>(.*?)</b>|<i>(.*?)</i>|<font color="(#[0-9A-Fa-f]{6})">(.*?)</font>')


def _unescape(text: str) -> str:
    return text.replace("&lt;", "<").replace("&gt;", ">").replace("&quot;", '"').replace("&amp;", "&")


def _tokens(markup: str):
    """Yield (text, bold, italic, colour) runs; text None means a line break."""
    pos = 0
    for m in _TOKEN.finditer(markup):
        if m.start() > pos:
            yield _unescape(markup[pos:m.start()]), False, False, None
        if m.group(0) == "<br/>":
            yield None, False, False, None
        elif m.group(1) is not None:
            yield _unescape(m.group(1)), True, False, None
        elif m.group(2) is not None:
            yield _unescape(m.group(2)), False, True, None
        else:
            yield _unescape(m.group(4)), False, False, m.group(3)
        pos = m.end()
    if pos < len(markup):
        yield _unescape(markup[pos:]), False, False, None


# ── PDF ───────────────────────────────────────────────────────────────────────

_PDF_SAFE = {"₹": "Rs. ", "↔": "<->", "→": "->", "✓": "-", "‐": "-", "‑": "-", "−": "-",
             " ": " ", " ": " "}


def _safe(text: str) -> str:
    """Text the PDF's built-in fonts (Windows-1252) can draw; anything else becomes its closest form."""
    for symbol, replacement in _PDF_SAFE.items():
        text = text.replace(symbol, replacement)
    return unicodedata.normalize("NFKC", text).encode("cp1252", "replace").decode("cp1252")


def _render_pdf(title: str, blocks: list[Block], reference: str = "") -> bytes:
    from reportlab.lib import colors
    from reportlab.lib.pagesizes import A4
    from reportlab.lib.styles import ParagraphStyle
    from reportlab.lib.units import mm
    from reportlab.pdfgen.canvas import Canvas
    from reportlab.platypus import (BaseDocTemplate, CondPageBreak, Frame, KeepTogether, ListFlowable,
                                    NextPageTemplate, PageBreak, PageTemplate, Paragraph, Spacer, Table, TableStyle)

    C = colors.HexColor
    page_w, page_h = A4
    margin = 18 * mm
    width = page_w - 2 * margin

    def style(name, **kw):
        base = dict(fontName="Helvetica", fontSize=9.5, leading=14, textColor=C(_INK_2))
        return ParagraphStyle(name, **{**base, **kw})

    S = {
        "body": style("body", spaceAfter=6),
        "note": style("note", fontSize=8.5, leading=12, textColor=C(_MUTED), spaceBefore=4),
        "section": style("section", fontName="Helvetica-Bold", fontSize=15, leading=24, textColor=C(_INK),
                         spaceBefore=22, spaceAfter=0),
        "intro": style("intro", fontSize=9, leading=13, textColor=C(_MUTED), spaceAfter=8),
        "sub": style("sub", fontName="Helvetica-Bold", fontSize=10.5, leading=14, textColor=C(_INK),
                     spaceBefore=10, spaceAfter=4, keepWithNext=1),
        "cell": style("cell", fontSize=8.5, leading=11.5),
        "head": style("head", fontName="Helvetica-Bold", fontSize=7.5, leading=10, textColor=C(_INK)),
        "label": style("label", fontName="Helvetica-Bold", fontSize=7, leading=10, textColor=C(_MUTED)),
        "kicker": style("kicker", fontName="Helvetica-Bold", fontSize=7.5, leading=10, textColor=C(_MUTED)),
        "card_title": style("card_title", fontName="Helvetica-Bold", fontSize=11.5, leading=15, textColor=C(_INK)),
        "callout_title": style("callout_title", fontName="Helvetica-Bold", fontSize=8, leading=11),
        "callout": style("callout", fontSize=10.5, leading=15.5, textColor=C(_INK)),
        "cover_title": style("cover_title", fontName="Helvetica-Bold", fontSize=24, leading=28, textColor=C(_INK)),
        "cover_question": style("cover_question", fontName="Times-Italic", fontSize=11.5, leading=15.5,
                                textColor=C(_MUTED)),
        "field": style("field", fontName="Courier-Bold", fontSize=9.5, leading=12, textColor=C(_INK)),
        "tag_label": style("tag_label", fontSize=7.5, leading=9.5, textColor=C(_MUTED)),
    }
    P = lambda markup, s="body": Paragraph(_safe(markup), S[s])  # noqa: E731

    def draw_mark(c, x, y, size, on_dark=False, alpha=1.0):
        """Reportlab resets transparency with every colour change, so alpha lives in each colour."""
        def col(hex_colour, a=1.0):
            base = C(hex_colour)
            return colors.Color(base.red, base.green, base.blue, alpha=a * alpha)

        s = size / 40
        c.saveState()
        c.translate(x, y + size)
        c.scale(s, -s)
        c.setLineCap(1)
        c.setLineJoin(1)

        def path(shape):
            p = c.beginPath()
            p.moveTo(*shape[0])
            for seg in shape[1:]:
                (p.curveTo(*seg[0], *seg[1], *seg[2]) if isinstance(seg, list) else p.lineTo(*seg))
            p.close()
            return p

        c.setStrokeColor(col(_hat(on_dark)))
        c.setLineWidth(3.4)
        c.line(24.4, 29, 32.5, 37)
        c.setFillColor(col(_UV, 0.22))
        c.circle(19, 23.5, 7.2, stroke=0, fill=1)
        c.setStrokeColor(col(_COPPER))
        c.setLineWidth(2.4)
        c.circle(19, 23.5, 7.2, stroke=1, fill=0)
        c.setStrokeColor(col(_RED))
        c.setLineWidth(1.9)
        v = c.beginPath()
        v.moveTo(*_V[0])
        for pt in _V[1:]:
            v.lineTo(*pt)
        c.drawPath(v, stroke=1, fill=0)
        for shape, colour in ((_CROWN, _hat(on_dark)), (_BAND, _RED), (_BRIM, _hat(on_dark))):
            c.setFillColor(col(colour))
            c.drawPath(path(shape), stroke=0, fill=1)
        c.restoreState()

    def wordmark(c, x, y, size, colour):
        t = c.beginText(x, y)
        t.setFont("Helvetica-Bold", size)
        t.setCharSpace(size * 0.32)
        t.setFillColor(C(colour))
        t.textOut("VERITO")
        t.setCharSpace(0)                  # character spacing would otherwise leak into later text
        c.drawText(t)

    def pin(c, x, y, r=2.1 * mm):
        c.setFillColor(colors.Color(0, 0, 0, alpha=0.16))
        c.circle(x + 0.5 * mm, y - 0.7 * mm, r, stroke=0, fill=1)
        c.setFillColor(C("#A8381F"))
        c.circle(x, y, r, stroke=0, fill=1)
        c.setFillColor(C("#E9876A"))
        c.circle(x - r * 0.3, y + r * 0.3, r * 0.38, stroke=0, fill=1)

    def text_at(c, markup, style_name, x, top, w):
        """Draw a wrapped paragraph with its top at `top`; returns its height."""
        para = P(markup, style_name)
        _, h = para.wrap(w, page_h)
        para.drawOn(c, x, top - h)
        return h

    def draw_cover(c, cv: Cover, toc: list):
        """A manila case folder: back flap with the logo, an index tab with the case number, a case label
        under a CONFIDENTIAL stamp, the headline numbers on evidence tags, and the contents."""
        manila, flap, edge = "#EADFC6", "#D5C29C", "#C4AE85"
        c.saveState()
        c.setFillColor(C(flap))
        c.rect(0, 0, page_w, page_h, stroke=0, fill=1)
        front = page_h - 38 * mm
        tab_w, tab_h = 74 * mm, 15 * mm
        tab_x = page_w - margin - tab_w
        c.setFillColor(C(manila))
        c.rect(0, 0, page_w, front, stroke=0, fill=1)
        c.roundRect(tab_x, front - 5 * mm, tab_w, tab_h + 5 * mm, 4 * mm, stroke=0, fill=1)
        c.setStrokeColor(C(edge))
        c.setLineWidth(0.8)
        c.line(0, front, tab_x, front)
        c.line(tab_x + tab_w, front, page_w, front)

        # back flap: the brand
        draw_mark(c, margin, page_h - 27 * mm, 13 * mm)
        wordmark(c, margin + 16 * mm, page_h - 20.5 * mm, 13, _INK)
        c.setFont("Helvetica", 6.8)
        c.setFillColor(C(_MUTED))
        c.drawString(margin + 16 * mm, page_h - 25.5 * mm, "AI INVESTIGATION PLATFORM")
        # index tab: the case number
        c.setFont("Helvetica-Bold", 6.5)
        c.drawString(tab_x + 6 * mm, front + tab_h - 5.5 * mm, "CASE FILE No.")
        c.drawRightString(tab_x + tab_w - 6 * mm, front + tab_h - 5.5 * mm, _safe(cv.prepared.upper()))
        c.setFont("Courier-Bold", 14)
        c.setFillColor(C(_INK))
        c.drawString(tab_x + 6 * mm, front + 2.5 * mm, _safe(cv.reference or "—"))

        # the case label
        lx, lw, pad = margin + 4 * mm, width - 8 * mm, 9 * mm
        inner = lw - 2 * pad
        title = P(cv.title, "cover_title")
        title_h = title.wrap(inner - 36 * mm, page_h)[1]          # leave room for the stamp
        question = P(cv.question, "cover_question") if cv.question else None
        question_h = question.wrap(inner, page_h)[1] if question else 0
        col_w = (inner - 8 * mm) / 2
        rows = [cv.facts[i:i + 2] for i in range(0, len(cv.facts), 2)]
        row_hs = [max(P(v, "field").wrap(col_w, page_h)[1] for _, v in row) + 6.5 * mm for row in rows]
        label_h = pad + 6 * mm + title_h + 3 * mm + question_h + 7 * mm + sum(row_hs) + pad
        top = front - 16 * mm
        bottom = top - label_h
        c.setFillColor(colors.Color(0, 0, 0, alpha=0.08))
        c.rect(lx + 1.4 * mm, bottom - 1.4 * mm, lw, label_h, stroke=0, fill=1)
        c.setFillColor(C("#FDFBF6"))
        c.setStrokeColor(C(_INK_2))
        c.setLineWidth(1.1)
        c.rect(lx, bottom, lw, label_h, stroke=1, fill=1)
        c.setLineWidth(0.4)
        c.rect(lx + 1.8 * mm, bottom + 1.8 * mm, lw - 3.6 * mm, label_h - 3.6 * mm, stroke=1, fill=0)
        pin(c, lx + lw / 2, top - 0.5 * mm)

        y = top - pad
        c.setFont("Helvetica-Bold", 7)
        c.setFillColor(C(_RED))
        c.drawString(lx + pad, y - 2.5 * mm, "SUBJECT OF INVESTIGATION")
        y -= 6 * mm
        title.drawOn(c, lx + pad, y - title_h)
        y -= title_h + 3 * mm
        if question:
            question.drawOn(c, lx + pad, y - question_h)
            y -= question_h
        y -= 4 * mm
        c.setStrokeColor(C(_RULE))
        c.setLineWidth(0.6)
        c.line(lx + pad, y, lx + lw - pad, y)
        y -= 3 * mm
        for row, row_h in zip(rows, row_hs):
            for i, (label, value) in enumerate(row):
                x = lx + pad + i * (col_w + 8 * mm)
                c.setFont("Helvetica-Bold", 6.3)
                c.setFillColor(C(_MUTED))
                c.drawString(x, y - 2.6 * mm, _safe(label.upper()))
                text_at(c, value, "field", x, y - 3.6 * mm, col_w)
                c.setDash(1, 2)
                c.setStrokeColor(C(edge))
                c.line(x, y - row_h + 1.5 * mm, x + col_w, y - row_h + 1.5 * mm)
                c.setDash()
            y -= row_h

        # rubber stamp over the label's corner
        c.saveState()
        c.translate(lx + lw - 30 * mm, top - 13 * mm)
        c.rotate(11)
        red = C(_RED)
        stamp = colors.Color(red.red, red.green, red.blue, alpha=0.86)
        c.setStrokeColor(stamp)
        c.setFillColor(stamp)
        c.setLineWidth(2)
        c.roundRect(-24 * mm, -7 * mm, 48 * mm, 14 * mm, 2 * mm, stroke=1, fill=0)
        c.setLineWidth(0.7)
        c.roundRect(-22.6 * mm, -5.6 * mm, 45.2 * mm, 11.2 * mm, 1.4 * mm, stroke=1, fill=0)
        c.setFont("Helvetica-Bold", 14)
        c.drawCentredString(0, -0.6 * mm, "CONFIDENTIAL")
        c.setFont("Helvetica-Bold", 5.6)
        c.drawCentredString(0, -4 * mm, "AI-ASSISTED DRAFT  ·  FOR HUMAN REVIEW")
        c.restoreState()

        # evidence tags, tied to the label with red thread
        gap, tag_h = 5 * mm, 27 * mm
        tag_w = (width - 3 * gap) / 4
        tag_top = bottom - 13 * mm
        for i, (value, label, colour) in enumerate(cv.tiles):
            x = margin + i * (tag_w + gap)
            yb = tag_top - tag_h
            shape = c.beginPath()
            shape.moveTo(x, yb + tag_h / 2)
            for px, py in ((x + 7 * mm, yb + tag_h), (x + tag_w, yb + tag_h), (x + tag_w, yb), (x + 7 * mm, yb)):
                shape.lineTo(px, py)
            shape.close()
            c.setFillColor(C("#FBF7EE"))
            c.setStrokeColor(C(edge))
            c.setLineWidth(0.7)
            c.drawPath(shape, stroke=1, fill=1)
            hole_x, hole_y = x + 6 * mm, yb + tag_h / 2
            c.setFillColor(C(manila))
            c.circle(hole_x, hole_y, 1.6 * mm, stroke=1, fill=1)
            c.setFont("Helvetica-Bold", 22)
            c.setFillColor(C(colour))
            c.drawString(x + 11 * mm, yb + tag_h - 11 * mm, _safe(value))
            text_at(c, label, "tag_label", x + 11 * mm, yb + 9.5 * mm, tag_w - 13 * mm)
            # the thread: from a pin on the label down to the tag's hole
            c.setStrokeColor(C(_RED))
            c.setLineWidth(0.9)
            sx, sy = hole_x + 9 * mm, bottom + 4 * mm
            string = c.beginPath()
            string.moveTo(sx, sy)
            string.curveTo(sx - 1 * mm, sy - 8 * mm, hole_x + 2 * mm, hole_y + 9 * mm, hole_x, hole_y)
            c.drawPath(string, stroke=1, fill=0)
            pin(c, sx, sy, 1.6 * mm)

        # contents, with real page numbers
        y = tag_top - tag_h - 12 * mm
        c.setFont("Helvetica-Bold", 7)
        c.setFillColor(C(_MUTED))
        c.drawString(margin, y, "IN THIS FILE")
        c.setStrokeColor(C(edge))
        c.setLineWidth(0.6)
        c.line(margin + 20 * mm, y + 1 * mm, page_w - margin, y + 1 * mm)
        per_col = (len(toc) + 1) // 2
        row_h = max(5.2 * mm, min(7 * mm, (y - 24 * mm) / max(per_col, 1)))
        col_w = (width - 10 * mm) / 2
        for i, (num, name, page) in enumerate(toc):
            x = margin + (i // per_col) * (col_w + 10 * mm)
            ty = y - 6 * mm - (i % per_col) * row_h
            c.setFont("Times-Italic", 11)
            c.setFillColor(C(_RED))
            c.drawString(x, ty, _safe(num))
            c.setFont("Helvetica", 9)
            c.setFillColor(C(_INK_2))
            c.drawString(x + 8 * mm, ty, _safe(name))
            c.setFont("Helvetica-Bold", 9)
            c.drawRightString(x + col_w, ty, str(page))
            name_end = x + 8 * mm + c.stringWidth(_safe(name), "Helvetica", 9) + 2 * mm
            c.setDash(0.6, 2.2)
            c.setStrokeColor(C(edge))
            c.line(name_end, ty + 0.6 * mm, x + col_w - c.stringWidth(str(page), "Helvetica-Bold", 9) - 2 * mm,
                   ty + 0.6 * mm)
            c.setDash()

        c.setFont("Helvetica", 7.2)
        c.setFillColor(C(_MUTED))
        c.drawString(margin, 12 * mm, _safe(_FOOTER))
        c.restoreState()

    def body_page(c, doc):
        c.saveState()
        draw_mark(c, page_w / 2 - 55 * mm, page_h / 2 - 55 * mm, 110 * mm, alpha=0.035)   # watermark
        draw_mark(c, margin, page_h - 13.5 * mm, 6.5 * mm)
        wordmark(c, margin + 8.5 * mm, page_h - 11.6 * mm, 7.5, _INK)
        c.setFont("Helvetica", 7.5)
        c.setFillColor(C(_MUTED))
        right = _safe(f"{title[:70]}{'…' if len(title) > 70 else ''}" + (f"  ·  Case {reference}" if reference else ""))
        c.drawRightString(page_w - margin, page_h - 11.6 * mm, right)
        c.setStrokeColor(C(_RED))
        c.setLineWidth(0.7)
        c.line(margin, page_h - 15.5 * mm, page_w - margin, page_h - 15.5 * mm)
        c.setStrokeColor(C(_RULE))
        c.line(margin, 16 * mm, page_w - margin, 16 * mm)
        c.drawString(margin, 11 * mm, _safe(_FOOTER))
        c.restoreState()

    class NumberedCanvas(Canvas):
        """Adds "Page n of N" once the total is known (the cover is not numbered)."""

        def __init__(self, *args, **kwargs):
            super().__init__(*args, **kwargs)
            self._pages = []

        def showPage(self):
            self._pages.append(dict(self.__dict__))
            self._startPage()

        def save(self):
            total = len(self._pages)
            for state in self._pages:
                self.__dict__.update(state)
                if self._pageNumber == 1 and cover_data:
                    draw_cover(self, cover_data[0], toc)
                if self._pageNumber > 1:
                    self.setFont("Helvetica-Bold", 7.5)
                    self.setFillColor(C(_INK))
                    self.drawRightString(page_w - margin, 11 * mm, f"Page {self._pageNumber} of {total}")
                super().showPage()
            super().save()

    def table(headers, rows, fractions):
        data = [[P(h.upper(), "head") for h in headers]] + [[P(str(v), "cell") for v in row] for row in rows]
        t = Table(data, colWidths=[f * width for f in fractions], repeatRows=1, hAlign="LEFT")
        t.setStyle(TableStyle([
            ("BACKGROUND", (0, 0), (-1, 0), C(_PAPER)),
            ("LINEBELOW", (0, 0), (-1, 0), 0.8, C(_INK)),
            ("LINEBELOW", (0, 1), (-1, -1), 0.3, C(_RULE)),
            ("ROWBACKGROUNDS", (0, 1), (-1, -1), [colors.white, C(_CREAM)]),
            ("VALIGN", (0, 0), (-1, -1), "TOP"),
            ("TOPPADDING", (0, 0), (-1, -1), 5), ("BOTTOMPADDING", (0, 0), (-1, -1), 5),
            ("LEFTPADDING", (0, 0), (-1, -1), 6), ("RIGHTPADDING", (0, 0), (-1, -1), 6),
        ]))
        return t

    def boxed(flowables, colour, background=_PAPER):
        t = Table([[flowables]], colWidths=[width])
        t.setStyle(TableStyle([
            ("BACKGROUND", (0, 0), (-1, -1), C(background)),
            ("LINEBEFORE", (0, 0), (0, -1), 3, C(colour)),
            ("TOPPADDING", (0, 0), (-1, -1), 9), ("BOTTOMPADDING", (0, 0), (-1, -1), 9),
            ("LEFTPADDING", (0, 0), (-1, -1), 12), ("RIGHTPADDING", (0, 0), (-1, -1), 12),
        ]))
        return t

    def card(cd: Card):
        name, colour = _PRIORITY[cd.priority]
        head = f'<font color="{colour}"><b>{cd.label.upper()}  ·  {name.upper()}</b></font>' + \
               "".join(f"  ·  {t}" for t in cd.tags)
        rows = [[P(head, "kicker"), ""], [P(cd.title, "card_title"), ""]]
        for label, content in cd.rows:
            text = "<br/>".join(f"•&nbsp;&nbsp;{c}" for c in content) if isinstance(content, list) else content
            rows.append([P(label.upper(), "label"), P(text, "cell")])
        t = Table(rows, colWidths=[36 * mm, width - 36 * mm], hAlign="LEFT")
        t.setStyle(TableStyle([
            ("SPAN", (0, 0), (1, 0)), ("SPAN", (0, 1), (1, 1)),
            ("BACKGROUND", (0, 0), (-1, -1), C(_CREAM)),
            ("BOX", (0, 0), (-1, -1), 0.4, C(_RULE)),
            ("LINEBEFORE", (0, 0), (0, -1), 3.2, C(colour)),
            ("LINEBELOW", (0, 1), (-1, 1), 0.4, C(_RULE)),
            ("LINEBELOW", (0, 2), (-1, -2), 0.25, C(_RULE)),
            ("VALIGN", (0, 0), (-1, -1), "TOP"),
            ("TOPPADDING", (0, 0), (-1, 0), 9), ("TOPPADDING", (0, 1), (-1, -1), 5),
            ("BOTTOMPADDING", (0, 0), (-1, -1), 5), ("BOTTOMPADDING", (0, 1), (-1, 1), 9),
            ("LEFTPADDING", (0, 0), (-1, -1), 11), ("RIGHTPADDING", (0, 0), (-1, -1), 10),
        ]))
        return [t, Spacer(1, 10)]

    story: list = []
    cover_data: list[Cover] = []
    toc: list[tuple[str, str, int]] = []
    for block in blocks:
        kind = block[0]
        if kind == "cover":
            cover_data.append(block[1])
            story += [Spacer(1, 1), NextPageTemplate("body"), PageBreak()]
        elif kind == "section":
            num, name, intro = block[1], block[2], block[3]
            shown = name.split(" — ", 1)[-1] if len(num) == 1 else name
            heading = P(f'<font name="Times-Italic" size="22" color="{_RED}">{num}</font>&nbsp;&nbsp;&nbsp;'
                        f"{escape(shown)}", "section")
            heading._outline = (name if len(num) == 1 else f"{int(num)}. {name}")
            heading._toc = (num, shown if len(num) > 1 else f"Appendix {num} · {shown}")
            story += [CondPageBreak(55 * mm), heading]
            if intro:
                story.append(P(escape(intro), "intro"))
            else:
                story.append(Spacer(1, 6))
        elif kind == "subheading":
            story.append(P(block[1], "sub"))
        elif kind == "paragraph":
            story.append(P(block[1]))
        elif kind == "note":
            story.append(P(block[1], "note"))
        elif kind == "callout":
            _, name, markup, colour = block
            story += [boxed([P(f'<font color="{colour}">{escape(name.upper())}</font>', "callout_title"),
                             Spacer(1, 3), P(markup, "callout")], colour), Spacer(1, 8)]
        elif kind in {"bullets", "numbered"}:
            story.append(ListFlowable(
                [P(item) for item in block[1]], bulletType="1" if kind == "numbered" else "bullet", bulletFormat="%s." if kind == "numbered" else "%s",
                start=None if kind == "numbered" else "•", bulletColor=C(_RED), bulletFontName="Helvetica-Bold",
                bulletFontSize=8.5, leftIndent=14))
        elif kind == "table":
            story += [table(*block[1:]), Spacer(1, 8)]
        elif kind == "card":
            parts = card(block[1])
            story += [KeepTogether(parts)] if len(block[1].rows) <= 6 else parts

    buffer = BytesIO()
    doc = BaseDocTemplate(buffer, pagesize=A4, leftMargin=margin, rightMargin=margin, topMargin=22 * mm,
                          bottomMargin=22 * mm, title=title, author="VERITO", subject="Investigation report")
    doc.addPageTemplates([
        PageTemplate("cover", frames=[Frame(margin, 20 * mm, width, page_h - 42 * mm, id="cover")]),
        PageTemplate("body", onPage=body_page, frames=[
            Frame(margin, 20 * mm, width, page_h - 42 * mm, id="body", leftPadding=0, rightPadding=0)]),
    ])

    def outline(flowable):
        name = getattr(flowable, "_outline", None)
        if name:
            key = f"s{id(flowable)}"
            doc.canv.bookmarkPage(key)
            doc.canv.addOutlineEntry(_safe(name), key, level=0)
            toc.append((*flowable._toc, doc.page))

    doc.afterFlowable = outline
    doc.build(story, canvasmaker=NumberedCanvas)
    return buffer.getvalue()


# ── DOCX ──────────────────────────────────────────────────────────────────────

_TCPR_ORDER = ["tcW", "gridSpan", "hMerge", "vMerge", "tcBorders", "shd", "noWrap", "tcMar", "textDirection",
               "tcFitText", "vAlign", "hideMark"]


def _render_docx(title: str, blocks: list[Block], reference: str = "") -> bytes:
    from docx import Document
    from docx.enum.table import WD_TABLE_ALIGNMENT
    from docx.oxml import OxmlElement
    from docx.oxml.ns import qn
    from docx.shared import Mm, Pt, RGBColor

    content_mm = 210 - 2 * 18
    rgb = lambda h: RGBColor.from_string(h.lstrip("#").upper())  # noqa: E731

    doc = Document()
    section = doc.sections[0]
    section.page_width, section.page_height = Mm(210), Mm(297)
    for side in ("left_margin", "right_margin"):
        setattr(section, side, Mm(18))
    section.top_margin, section.bottom_margin = Mm(20), Mm(18)
    section.different_first_page_header_footer = True

    normal = doc.styles["Normal"]
    normal.font.name, normal.font.size, normal.font.color.rgb = "Calibri", Pt(10), rgb(_INK_2)
    normal.paragraph_format.space_after = Pt(4)
    for name, size in (("Heading 1", 15), ("Heading 2", 11)):
        st = doc.styles[name]
        st.font.name, st.font.size, st.font.bold, st.font.color.rgb = "Calibri", Pt(size), True, rgb(_INK)
        st.paragraph_format.space_before = Pt(18 if size > 12 else 10)
        st.paragraph_format.space_after = Pt(4)
        st.paragraph_format.keep_with_next = True

    # cell helpers (tcPr children must follow the schema order)
    def tcpr(cell, element):
        pr = cell._tc.get_or_add_tcPr()
        for old in pr.findall(element.tag):
            pr.remove(old)
        pr.append(element)
        pr[:] = sorted(pr, key=lambda e: _TCPR_ORDER.index(e.tag.split("}")[1])
                       if e.tag.split("}")[1] in _TCPR_ORDER else 99)

    def shade(cell, colour):
        el = OxmlElement("w:shd")
        el.set(qn("w:val"), "clear")
        el.set(qn("w:color"), "auto")
        el.set(qn("w:fill"), colour.lstrip("#"))
        tcpr(cell, el)

    def borders(cell, **edges):
        el = OxmlElement("w:tcBorders")
        for edge in ("top", "left", "bottom", "right"):
            if edge in edges:
                size, colour = edges[edge]
                b = OxmlElement(f"w:{edge}")
                b.set(qn("w:val"), "single")
                b.set(qn("w:sz"), str(size))
                b.set(qn("w:color"), colour.lstrip("#"))
                el.append(b)
        tcpr(cell, el)

    def pad(cell, top=2.0, side=3.0):
        el = OxmlElement("w:tcMar")
        for edge, value in (("top", top), ("left", side), ("bottom", top), ("right", side)):
            m = OxmlElement(f"w:{edge}")
            m.set(qn("w:w"), str(int(value * 56.7)))
            m.set(qn("w:type"), "dxa")
            el.append(m)
        tcpr(cell, el)

    def new_table(rows, fractions, parent=None, total=content_mm):
        """A table in the document, or nested in `parent` (a cell) when given."""
        t = (parent or doc).add_table(rows=rows, cols=len(fractions))
        t.alignment = WD_TABLE_ALIGNMENT.LEFT
        t.autofit = False
        for row in t.rows:
            for cell, f in zip(row.cells, fractions):
                cell.width = Mm(total * f)
        return t

    def run_border(run, colour, size=12):
        rpr = run._r.get_or_add_rPr()
        el = OxmlElement("w:bdr")
        for key, value in (("w:val", "double"), ("w:sz", str(size)), ("w:space", "2"), ("w:color", colour.lstrip("#"))):
            el.set(qn(key), value)
        rpr.append(el)

    def write(paragraph, markup, size=None, colour=None, bold=False, italic=False, font=None):
        for text, b, i, c in _tokens(markup):
            if text is None:
                paragraph.add_run().add_break()
                continue
            run = paragraph.add_run(text)
            run.bold, run.italic = bold or b, italic or i
            if size:
                run.font.size = Pt(size)
            if c or colour:
                run.font.color.rgb = rgb(c or colour)
            if font:
                run.font.name = font
        return paragraph

    def cell_text(cell, markup, size=9, **kw):
        paragraph = cell.paragraphs[0]
        paragraph.paragraph_format.space_after = Pt(0)
        return write(paragraph, markup, size=size, **kw)

    def spaced(run, points):
        rpr = run._r.get_or_add_rPr()
        el = OxmlElement("w:spacing")
        el.set(qn("w:val"), str(int(points * 20)))
        rpr.append(el)

    def field(paragraph, instruction, size):
        run = paragraph.add_run()
        run.font.size, run.bold = Pt(size), True
        for tag, value in (("w:fldChar", "begin"), ("w:instrText", instruction), ("w:fldChar", "end")):
            el = OxmlElement(tag)
            if tag == "w:fldChar":
                el.set(qn("w:fldCharType"), value)
            else:
                el.set(qn("xml:space"), "preserve")
                el.text = value
            run._r.append(el)

    def gap(points=6):
        doc.add_paragraph().paragraph_format.space_after = Pt(points)

    def boxed(colour, background=_PAPER):
        t = new_table(1, [1.0])
        cell = t.cell(0, 0)
        shade(cell, background)
        borders(cell, left=(24, colour))
        pad(cell, 3, 4)
        return cell

    def data_table(headers, rows, fractions):
        t = new_table(len(rows) + 1, fractions)
        for j, h in enumerate(headers):
            cell = t.cell(0, j)
            shade(cell, _PAPER)
            borders(cell, bottom=(8, _INK))
            pad(cell)
            cell_text(cell, escape(h.upper()), size=7.5, bold=True, colour=_INK)
        for i, row in enumerate(rows, 1):
            for j, value in enumerate(row):
                cell = t.cell(i, j)
                if i % 2 == 0:
                    shade(cell, _CREAM)
                borders(cell, bottom=(2, _RULE))
                pad(cell)
                cell_text(cell, str(value), size=9)
        gap()

    # header / footer
    header = section.header.paragraphs[0]
    header.add_run().add_picture(BytesIO(_mark_png(False)), height=Mm(6))
    brand = header.add_run("  VERITO")
    brand.bold, brand.font.size, brand.font.color.rgb = True, Pt(8), rgb(_INK)
    spaced(brand, 2.5)
    meta = header.add_run(f"    {title[:70]}" + (f"  ·  Case {reference}" if reference else ""))
    meta.font.size, meta.font.color.rgb = Pt(7.5), rgb(_MUTED)
    footer = section.footer.paragraphs[0]
    note = footer.add_run(_FOOTER + "    Page ")
    note.font.size, note.font.color.rgb = Pt(7.5), rgb(_MUTED)
    field(footer, "PAGE", 7.5)
    footer.add_run(" of ").font.size = Pt(7.5)
    field(footer, "NUMPAGES", 7.5)
    first = section.first_page_footer.paragraphs[0]
    first.add_run(_FOOTER).font.size = Pt(7.5)

    for block in blocks:
        kind = block[0]
        if kind == "cover":
            cv: Cover = block[1]
            manila, flap, edge = "#EADFC6", "#D5C29C", "#C4AE85"
            folder = new_table(1, [1.0]).cell(0, 0)
            shade(folder, manila)
            pad(folder, 6, 6)
            inner_mm = content_mm - 12
            # brand on the left, index tab with the case number on the right
            head = new_table(1, [0.6, 0.4], parent=folder, total=inner_mm)
            brand_cell, tab = head.cell(0, 0), head.cell(0, 1)
            brand_p = brand_cell.paragraphs[0]
            brand_p.add_run().add_picture(BytesIO(_mark_png(False)), height=Mm(12))
            word = brand_p.add_run("   VERITO")
            word.bold, word.font.size, word.font.color.rgb = True, Pt(14), rgb(_INK)
            spaced(word, 4)
            write(brand_cell.add_paragraph(), "AI INVESTIGATION PLATFORM", size=7, colour=_MUTED)
            shade(tab, flap)
            pad(tab, 2.5, 4)
            cell_text(tab, f"CASE FILE No.   ·   {cv.prepared.upper()}", size=7, bold=True, colour=_MUTED)
            write(tab.add_paragraph(), cv.reference or "—", size=14, bold=True, colour=_INK, font="Courier New")
            write(folder.add_paragraph(), "", size=6)
            # the case label
            label = new_table(1, [1.0], parent=folder, total=inner_mm).cell(0, 0)
            shade(label, "#FDFBF6")
            borders(label, **{edge_: (6, _INK_2) for edge_ in ("top", "left", "bottom", "right")})
            pad(label, 5, 6)
            stamp_p = label.paragraphs[0]
            stamp_p.alignment = 2                                            # right
            stamp = stamp_p.add_run("  CONFIDENTIAL  ")
            stamp.bold, stamp.font.size, stamp.font.color.rgb = True, Pt(13), rgb(_RED)
            run_border(stamp, _RED)
            note = write(label.add_paragraph(), "AI-ASSISTED DRAFT  ·  FOR HUMAN REVIEW", size=6.5, bold=True, colour=_RED)
            note.alignment = 2
            write(label.add_paragraph(), "SUBJECT OF INVESTIGATION", size=7.5, bold=True, colour=_RED)
            write(label.add_paragraph(), cv.title, size=24, bold=True, colour=_INK)
            if cv.question:
                write(label.add_paragraph(), cv.question, size=11, italic=True, colour=_MUTED, font="Georgia")
            rows = [cv.facts[i:i + 2] for i in range(0, len(cv.facts), 2)]
            fields = new_table(len(rows), [0.5, 0.5], parent=label, total=inner_mm - 12)
            for row, pair in zip(fields.rows, rows):
                for cell, (name, value) in zip(row.cells, pair):
                    el = OxmlElement("w:tcBorders")
                    b = OxmlElement("w:bottom")
                    for key, val in (("w:val", "dotted"), ("w:sz", "6"), ("w:color", edge.lstrip("#"))):
                        b.set(qn(key), val)
                    el.append(b)
                    tcpr(cell, el)
                    pad(cell, 1.6, 1)
                    cell_text(cell, name.upper(), size=6.5, bold=True, colour=_MUTED)
                    write(cell.add_paragraph(), value, size=10, bold=True, colour=_INK, font="Courier New")
            write(folder.add_paragraph(), "", size=8)
            # evidence tags
            tags = new_table(1, [0.25] * 4, parent=folder, total=inner_mm)
            for cell, (value, name, colour) in zip(tags.rows[0].cells, cv.tiles):
                shade(cell, "#FBF7EE")
                borders(cell, left=(24, _RED), top=(4, edge), bottom=(4, edge), right=(24, manila))
                pad(cell, 3, 3)
                cell_text(cell, value, size=22, bold=True, colour=colour)
                write(cell.add_paragraph(), name, size=8, colour=_MUTED)
            doc.add_page_break()
        elif kind == "section":
            num, name, intro = block[1], block[2], block[3]
            heading = doc.add_heading(level=1)
            write(heading, num + "   ", size=20, colour=_RED, italic=True, font="Georgia")
            write(heading, escape(name.split(" — ", 1)[-1] if len(num) == 1 else name))
            if intro:
                write(doc.add_paragraph(), escape(intro), size=9, colour=_MUTED).paragraph_format.keep_with_next = True
        elif kind == "subheading":
            write(doc.add_heading(level=2), block[1])
        elif kind == "paragraph":
            write(doc.add_paragraph(), block[1])
        elif kind == "note":
            write(doc.add_paragraph(), block[1], size=8.5, colour=_MUTED)
        elif kind == "callout":
            _, name, markup, colour = block
            cell = boxed(colour)
            cell_text(cell, escape(name.upper()), size=8, bold=True, colour=colour)
            write(cell.add_paragraph(), markup, size=11, colour=_INK)
            gap()
        elif kind in {"bullets", "numbered"}:
            for item in block[1]:
                write(doc.add_paragraph(style="List Number" if kind == "numbered" else "List Bullet"), item)
        elif kind == "table":
            data_table(*block[1:])
        elif kind == "card":
            cd: Card = block[1]
            name, colour = _PRIORITY[cd.priority]
            t = new_table(len(cd.rows) + 2, [0.24, 0.76])
            for row in t.rows:
                for cell in row.cells:
                    shade(cell, _CREAM)
                    pad(cell, 1.6, 3)
                borders(row.cells[0], left=(28, colour))
            for r in (0, 1):
                t.cell(r, 0).merge(t.cell(r, 1))
            head = cell_text(t.cell(0, 0), f"{cd.label.upper()}  ·  {name.upper()}", size=8, bold=True, colour=colour)
            if cd.tags:
                write(head, escape("  ·  ") + "  ·  ".join(cd.tags), size=8, colour=_MUTED)
            cell_text(t.cell(1, 0), cd.title, size=12, bold=True, colour=_INK)
            borders(t.cell(1, 0), left=(28, colour), bottom=(4, _RULE))
            for row, (label, content) in zip(t.rows[2:], cd.rows):
                cell_text(row.cells[0], escape(label.upper()), size=7.5, bold=True, colour=_MUTED)
                if isinstance(content, list):
                    cell_text(row.cells[1], "<br/>".join(f"•  {c}" for c in content))
                else:
                    cell_text(row.cells[1], content)
            gap(8)

    buffer = BytesIO()
    doc.core_properties.title, doc.core_properties.author = title, "VERITO"
    doc.save(buffer)
    return buffer.getvalue()
