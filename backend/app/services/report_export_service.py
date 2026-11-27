"""
services/report_export_service.py
---------------------------------
Download the saved report as PDF, Word (DOCX) or JSON — no LLM call involved.

The report is first turned into format-neutral blocks (heading, subheading,
paragraph, bullets, table); the PDF and DOCX renderers only know how to draw those
blocks, so both formats always contain the same sections in the same order, with
the same footer and page numbers. Sections with no content are left out.
"""

from __future__ import annotations

import re
import unicodedata
from io import BytesIO
from typing import Literal
from xml.sax.saxutils import escape

from app.core.exceptions import ServiceException
from app.schemas.report import ReportResponse

ExportFormat = Literal["pdf", "docx", "json"]

_CRIMSON = (185, 28, 53)
_DOCX_MEDIA = "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
_PDF_SAFE = {"₹": "Rs. ", "↔": "<->", "→": "->", "✓": "-", "\u2010": "-", "\u2011": "-", "\u2212": "-",
             "\u00a0": " ", "\u202f": " "}
_FOOTER = "VERITO investigation report — confidential"
_HEADER = "AI-assisted draft for human review — not a finding of guilt"

# ("heading", text) | ("subheading", text) | ("paragraph", markup) | ("bullets", [text]) | ("numbered", [text])
# | ("table", headers, rows)
# Paragraph markup is escaped text with optional <b>/<i> tags.
Block = tuple


def export_report(report: ReportResponse, file_format: ExportFormat, case_title: str = "",
                  case_id: str = "") -> tuple[bytes, str, str]:
    """Return (file bytes, media type, filename)."""
    title = report.title or case_title or "Investigation report"
    slug = re.sub(r"[^a-z0-9]+", "-", title.lower()).strip("-")[:60] or "report"
    if file_format == "json":
        return report.model_dump_json(indent=2).encode("utf-8"), "application/json", f"verito-{slug}.json"
    reference = (case_id or "").replace("inv_", "").upper()
    blocks = _blocks(report, reference)
    if file_format == "pdf":
        return _render_pdf(title, blocks, reference), "application/pdf", f"verito-{slug}.pdf"
    if file_format == "docx":
        return _render_docx(title, blocks, reference), _DOCX_MEDIA, f"verito-{slug}.docx"
    raise ServiceException(f"Unsupported report export format: {file_format}")


_VERDICT = {"supported": "Supported by the evidence", "contradicted": "Contradicted by the evidence",
            "inconclusive": "Open — not settled by the evidence"}
_REVIEW = {"confirmed": "Confirmed by analyst", "needs_follow_up": "Analyst: needs follow-up"}


def _blocks(report: ReportResponse, reference: str = "") -> list[Block]:
    """The report as an ordered list of blocks: what a reader needs first, detail in appendices."""
    names = {e.id: e.name for e in report.evidence}
    src = lambda refs: ", ".join(f"{r} ({names[r]})" if r in names else r for r in refs)  # noqa: E731
    reviews = report.reviews or {}
    findings = [f for f in report.findings if reviews.get(f.id) is None or reviews[f.id].decision != "dismissed"]
    blocks: list[Block] = []

    # ── Cover facts ──
    meta = [["Case reference", reference or "—"],
            ["Prepared", report.generated_at[:10] if report.generated_at else "—"],
            ["Overall risk", (report.risk_level or "none").upper()],
            ["Report status", "Partial — see limitations" if report.status == "partial" else "Final draft for review"]]
    if report.plan.get("case_type"):
        meta.insert(1, ["Matter", report.plan["case_type"]])
    blocks.append(("table", ["", ""], meta))
    if report.status == "partial":
        blocks.append(("paragraph", "<b>Partial report.</b> " + escape(" ".join(report.quality.reasons))))

    # ── 1. Bottom line ──
    blocks += [("heading", "1. Bottom line"), ("paragraph", escape(report.summary))]
    if report.key_figures:
        blocks.append(("table", ["Measure", "Value", "Detail"], [[k.label, k.value, k.hint] for k in report.key_figures]))

    # ── 2. Key findings ──
    if findings:
        blocks.append(("heading", "2. Key findings"))
        for f in findings:
            label = f"{f.severity.upper()} priority" + (f" · {f.confidence} confidence" if f.confidence else "")
            review = reviews.get(f.id)
            if review and review.decision in _REVIEW:
                label += f" · {_REVIEW[review.decision]}"
            blocks.append(("subheading", f"{f.id}  {f.title}"))
            blocks.append(("paragraph", f"<i>{escape(label)}</i>"))
            if f.detail:
                blocks.append(("paragraph", escape(f.detail)))
            if f.why:
                blocks.append(("paragraph", f"<b>Why it matters:</b> {escape(f.why)}"))
            if f.calculation and f.calculation.text:
                blocks.append(("paragraph", f"<b>Calculation:</b> {escape(f.calculation.text)}"))
            if f.challenge and f.challenge.get("alternative"):
                blocks.append(("paragraph", f"<b>Other explanation to rule out:</b> {escape(f.challenge['alternative'])} "
                                            f"<i>{escape(f.challenge.get('would_refute', ''))}</i>"))
            if f.verify:
                blocks.append(("paragraph", f"<b>How to verify:</b> {escape(' '.join(f.verify[:2]))}"))
            if review and review.note:
                blocks.append(("paragraph", f"<b>Analyst note:</b> {escape(review.note)}"))
            if f.refs:
                blocks.append(("paragraph", f"<i>Sources: {escape(src(f.refs))}</i>"))

    # ── 3. Hypotheses tested ──
    if report.hypotheses:
        blocks += [("heading", "3. Hypotheses tested"),
                   ("table", ["Hypothesis", "Result", "Basis"],
                    [[f"{h.id} {h.statement}", _VERDICT.get(h.verdict, h.verdict).replace("_", " ")
                      + (f" ({h.confidence})" if h.verdict != "inconclusive" else ""),
                      (h.summary or h.note) + (f" [{src(h.refs)}]" if h.refs else "")] for h in report.hypotheses])]

    # ── 4. People of interest ──
    people = [p for p in report.people if p.involvement in {"High", "Medium"}] or report.people[:6]
    if people:
        blocks += [("heading", "4. People of interest"),
                   ("table", ["Name", "Role", "Involvement", "What the evidence shows"],
                    [[p.name, p.role or p.category, p.involvement or "—", " ".join(filter(None, (p.note, p.identity_note)))]
                     for p in people])]

    # ── 5. Key events ──
    if report.timeline:
        blocks += [("heading", "5. Key events"),
                   ("table", ["Date", "Event", "Source"],
                    [[" ".join(filter(None, (e.date, e.time))), e.event, ", ".join(e.refs)] for e in report.timeline[:25]])]

    # ── 6. Actions and open questions ──
    actions = report.actions or report.next_steps
    if actions:
        blocks += [("heading", "6. Recommended actions"), ("numbered", actions)]
    if report.open_questions:
        blocks += [("heading", "7. Open questions"), ("bullets", report.open_questions)]

    # ── Appendices ──
    if report.evidence:
        blocks += [("heading", "Appendix A — Evidence analysed"),
                   ("table", ["ID", "File", "Contents", "SHA-256 fingerprint"],
                    [[e.id, e.name, e.description + (f" — {'; '.join(e.notes[:1])}" if e.notes else ""),
                      (e.sha256[:16] + "…") if e.sha256 else "—"] for e in report.evidence])]
    with_excerpts = [f for f in findings if f.excerpts]
    if with_excerpts:
        blocks.append(("heading", "Appendix B — Source records for each finding"))
        for f in with_excerpts:
            blocks += [("subheading", f"{f.id} {f.title}"),
                       ("bullets", [f"{x.ref} · {x.location}: {x.text}" for x in f.excerpts])]
    method = report.methodology + report.limitations
    if method:
        blocks += [("heading", "Appendix C — Method and limitations"), ("bullets", method)]
    if report.criteria:
        blocks += [("subheading", "How findings are graded"), ("bullets", report.criteria)]
    dismissed = [f for f in report.findings if f not in findings]
    if report.withheld or dismissed:
        blocks.append(("heading", "Appendix D — Items reviewed but not reported"))
        blocks.append(("bullets", [f"{w.id} {w.title} — not supported by the evidence: {'; '.join(w.reasons)}"
                                   for w in report.withheld]
                       + [f"{f.id} {f.title} — dismissed by the analyst"
                          + (f": {reviews[f.id].note}" if reviews[f.id].note else "") for f in dismissed]))
    return blocks


def _plain(text: str) -> str:
    return re.sub(r"<[^>]+>", "", text)


# ── PDF ───────────────────────────────────────────────────────────────────────

def _render_pdf(title: str, blocks: list[Block], reference: str = "") -> bytes:
    from reportlab.lib import colors
    from reportlab.lib.pagesizes import A4
    from reportlab.lib.styles import ParagraphStyle, getSampleStyleSheet
    from reportlab.lib.units import mm
    from reportlab.platypus import ListFlowable, Paragraph, SimpleDocTemplate, Spacer, Table, TableStyle

    def safe(text: str) -> str:
        """Text the PDF's built-in fonts (Windows-1252) can draw; anything else becomes its closest form."""
        for symbol, replacement in _PDF_SAFE.items():
            text = text.replace(symbol, replacement)
        text = unicodedata.normalize("NFKC", text)
        return text.encode("cp1252", "replace").decode("cp1252")

    styles = getSampleStyleSheet()
    crimson = colors.Color(*(c / 255 for c in _CRIMSON))
    heading = ParagraphStyle("H", parent=styles["Heading2"], textColor=crimson, spaceBefore=12, spaceAfter=6)
    subheading = ParagraphStyle("S", parent=styles["Heading4"], spaceBefore=6, spaceAfter=3)
    body = ParagraphStyle("B", parent=styles["BodyText"], fontSize=9.5, leading=13)
    cell = ParagraphStyle("C", parent=body, fontSize=8.5, leading=11)

    story = [Paragraph("VERITO · INVESTIGATION REPORT", ParagraphStyle("K", parent=body, textColor=crimson, fontName="Helvetica-Bold")),
             Paragraph(escape(safe(title)), styles["Title"]), Spacer(1, 4)]
    for block in blocks:
        kind = block[0]
        if kind == "heading":
            story.append(Paragraph(escape(block[1]), heading))
        elif kind == "subheading":
            story.append(Paragraph(escape(safe(block[1])), subheading))
        elif kind == "paragraph":
            story.append(Paragraph(safe(block[1]), body))
        elif kind in {"bullets", "numbered"}:
            story.append(ListFlowable([Paragraph(escape(safe(item)), body) for item in block[1]],
                                      bulletType="1" if kind == "numbered" else "bullet"))
        elif kind == "table":
            headers, rows = block[1], block[2]
            data = ([[Paragraph(f"<b>{escape(h)}</b>", cell) for h in headers]] if any(headers) else []) + \
                   [[Paragraph(escape(safe(str(value))), cell) for value in row] for row in rows]
            table = Table(data, repeatRows=1 if any(headers) else 0, hAlign="LEFT")
            table.setStyle(TableStyle([
                ("GRID", (0, 0), (-1, -1), 0.3, colors.lightgrey),
                ("VALIGN", (0, 0), (-1, -1), "TOP"),
                ("BACKGROUND", (0, 0), (-1, 0), colors.whitesmoke if any(headers) else colors.white),
            ]))
            story.append(table)

    def footer(canvas, doc) -> None:
        canvas.saveState()
        canvas.setFont("Helvetica", 7.5)
        canvas.setFillColor(colors.grey)
        canvas.drawString(45, 818, _HEADER)
        canvas.drawRightString(550, 818, f"Case {reference}" if reference else "")
        canvas.setFont("Helvetica", 8)
        canvas.drawString(45, 24, _FOOTER)
        canvas.drawRightString(550, 24, f"Page {doc.page}")
        canvas.restoreState()

    buffer = BytesIO()
    SimpleDocTemplate(buffer, pagesize=A4, leftMargin=16 * mm, rightMargin=16 * mm, topMargin=16 * mm,
                      bottomMargin=16 * mm, title=title).build(story, onFirstPage=footer, onLaterPages=footer)
    return buffer.getvalue()


# ── DOCX ──────────────────────────────────────────────────────────────────────

def _render_docx(title: str, blocks: list[Block], reference: str = "") -> bytes:
    from docx import Document
    from docx.shared import Pt, RGBColor

    doc = Document()
    brand = doc.add_paragraph().add_run("VERITO · INVESTIGATION REPORT")
    brand.bold, brand.font.size, brand.font.color.rgb = True, Pt(9), RGBColor(*_CRIMSON)
    doc.add_heading(title, level=0)
    for block in blocks:
        kind = block[0]
        if kind == "heading":
            doc.add_heading(block[1], level=1)
        elif kind == "subheading":
            doc.add_heading(block[1], level=3)
        elif kind == "paragraph":
            _docx_rich_paragraph(doc, block[1])
        elif kind in {"bullets", "numbered"}:
            for item in block[1]:
                doc.add_paragraph(item, style="List Number" if kind == "numbered" else "List Bullet")
        elif kind == "table":
            headers, rows = block[1], block[2]
            table = doc.add_table(rows=0, cols=len(headers))
            table.style = "Light Grid Accent 1"
            if any(headers):
                for cell, header in zip(table.add_row().cells, headers):
                    cell.text = header
            for row in rows:
                for cell, value in zip(table.add_row().cells, row):
                    cell.text = str(value)
    _docx_footer(doc)
    header = doc.sections[0].header.paragraphs[0]
    header.add_run(_HEADER + (f"    Case {reference}" if reference else "")).font.size = Pt(8)
    buffer = BytesIO()
    doc.save(buffer)
    return buffer.getvalue()


def _docx_footer(doc) -> None:
    """Same footer as the PDF: the confidentiality note and the page number (a Word PAGE field)."""
    from docx.oxml import OxmlElement
    from docx.oxml.ns import qn
    from docx.shared import Pt

    paragraph = doc.sections[0].footer.paragraphs[0]
    paragraph.add_run(f"{_FOOTER}    Page ").font.size = Pt(8)
    run = paragraph.add_run()
    run.font.size = Pt(8)
    for tag, value in (("w:fldChar", "begin"), ("w:instrText", "PAGE"), ("w:fldChar", "end")):
        element = OxmlElement(tag)
        if tag == "w:fldChar":
            element.set(qn("w:fldCharType"), value)
        else:
            element.set(qn("xml:space"), "preserve")
            element.text = value
        run._r.append(element)


def _docx_rich_paragraph(doc, markup: str) -> None:
    """Render the small <b>/<i> subset used in paragraph blocks."""
    paragraph = doc.add_paragraph()
    for token in re.split(r"(<b>.*?</b>|<i>.*?</i>)", markup):
        if not token:
            continue
        run = paragraph.add_run(_unescape(_plain(token)))
        run.bold, run.italic = token.startswith("<b>"), token.startswith("<i>")


def _unescape(text: str) -> str:
    return text.replace("&amp;", "&").replace("&lt;", "<").replace("&gt;", ">")
