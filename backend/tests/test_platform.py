"""
Free-tier platform pieces: storage, the light document parser, hybrid-search helpers,
research grounding, the Challenger fallback and the audit-style report export. Offline.
"""

import asyncio
import io

import pytest

from app.agents import challenger, researcher
from app.parsers import parse_bytes
from app.services.records import extract_records
from app.services.storage import LocalStorage, read_evidence_bytes
from app.services.vector_store import _terms, is_structured


# ── Storage ───────────────────────────────────────────────────────────────────

def test_local_storage_round_trip_and_containment(tmp_path):
    storage = LocalStorage(str(tmp_path))
    storage.save("usr_1/inv_1/a.pdf", b"%PDF")
    assert storage.read("usr_1/inv_1/a.pdf") == b"%PDF"
    with pytest.raises(ValueError):
        storage.save("../escape.txt", b"x")
    storage.delete_prefix("usr_1/inv_1")
    assert not (tmp_path / "usr_1" / "inv_1").exists()


def test_old_evidence_with_a_file_path_is_still_readable(tmp_path):
    path = tmp_path / "old.csv"
    path.write_bytes(b"a,b\n1,2\n")
    assert read_evidence_bytes({"file_path": str(path)}) == b"a,b\n1,2\n"
    with pytest.raises(FileNotFoundError):
        read_evidence_bytes({"file_path": str(tmp_path / "missing.csv")})


# ── Light document parser ─────────────────────────────────────────────────────

def _docx_bytes() -> bytes:
    from docx import Document

    document = Document()
    document.add_heading("Stock recount", level=1)
    document.add_paragraph("Counted on 22-Apr-2026 by Internal Audit.")
    table = document.add_table(rows=3, cols=3)
    for row, values in zip(table.rows, [("Item Code", "Book Balance", "Physical Count"),
                                         ("CS-GLV-065", "48", "4"), ("CS-GLV-070", "201", "6")]):
        for cell, value in zip(row.cells, values):
            cell.text = value
    buffer = io.BytesIO()
    document.save(buffer)
    return buffer.getvalue()


def test_docx_tables_become_structured_records():
    text = parse_bytes(_docx_bytes(), "recount.docx")
    assert text.startswith("[Document: recount.docx]") and "## Stock recount" in text
    assert "| Item Code | Book Balance | Physical Count |" in text
    records = extract_records("E-001", "recount.docx", text)
    assert len(records) == 2 and any("CS-GLV-070" in r.citation or "CS-GLV-070" in str(r.fields) for r in records)


def test_html_tables_and_headings():
    html = b"""<html><head><style>p{}</style></head><body><h1>Company record</h1>
      <p>Search result for <b>Kaveri Property Services LLP</b></p>
      <table><tr><th>Field</th><th>Value</th></tr><tr><td>LLPIN</td><td>ACF-7214</td></tr>
      <tr><td>Incorporated</td><td>06-May-2025</td></tr></table></body></html>"""
    text = parse_bytes(html, "record.html")
    assert "# Company record" in text and "Kaveri Property Services LLP" in text
    assert "| LLPIN | ACF-7214 |" in text and "p{}" not in text


def test_pptx_slides_keep_page_markers_and_tables():
    from pptx import Presentation
    from pptx.util import Inches

    deck = Presentation()
    slide = deck.slides.add_slide(deck.slide_layouts[5])
    slide.shapes.title.text = "Q3 highlights"
    table = slide.shapes.add_table(2, 2, Inches(1), Inches(2), Inches(4), Inches(1)).table
    for (r, c), value in {(0, 0): "Item", (0, 1): "Change", (1, 0): "Gloves", (1, 1): "+49%"}.items():
        table.cell(r, c).text = value
    buffer = io.BytesIO()
    deck.save(buffer)
    text = parse_bytes(buffer.getvalue(), "review.pptx")
    assert "[Page 1]" in text and "# Q3 highlights" in text and "| Gloves | +49% |" in text


def test_pdf_ruled_tables_are_read_as_markdown():
    from reportlab.lib.pagesizes import A4
    from reportlab.platypus import Paragraph, SimpleDocTemplate, Table, TableStyle
    from reportlab.lib.styles import getSampleStyleSheet

    buffer = io.BytesIO()
    table = Table([["Invoice", "Date", "Amount"], ["INV-SLS-0268", "02/02/2026", "97,910.40"],
                   ["INV-SLS-0268-D", "13/02/2026", "97,910.40"]])
    table.setStyle(TableStyle([("GRID", (0, 0), (-1, -1), 0.5, (0, 0, 0))]))
    SimpleDocTemplate(buffer, pagesize=A4).build([Paragraph("Payment register", getSampleStyleSheet()["Title"]), table])
    text = parse_bytes(buffer.getvalue(), "payments.pdf")
    assert "Payment register" in text
    assert "| INV-SLS-0268-D | 13/02/2026 | 97,910.40 |" in text
    assert len(extract_records("E-002", "payments.pdf", text)) == 2


# ── Hybrid search helpers ─────────────────────────────────────────────────────

def test_keyword_terms_keep_identifiers_whole_and_split():
    terms = _terms("Paid INV-SLS-0268-D to the vendor")
    assert "inv-sls-0268-d" in terms and "0268" in terms and "the" not in terms
    assert is_structured("[Row 1] A: 1 | B: 2\n[Row 2] A: 3") and not is_structured("Dear Sir, as discussed.")


# ── Researcher grounding ──────────────────────────────────────────────────────

def test_research_verdict_needs_a_verifiable_quote():
    hypothesis = {"id": "H1", "statement": "The invoice was paid twice."}
    passages = [{"evidence_id": "E-004", "filename": "bank.csv", "text": "13/02/2026 NEFT 97,910.40 INV-SLS-0268-D"}]
    grounded = researcher._ground(hypothesis, {
        "verdict": "supported", "confidence": "high", "summary": "Paid again.",
        "citations": [{"ref": "E-004", "quote": "NEFT 97,910.40 INV-SLS-0268-D"},
                      {"ref": "E-004", "quote": "invented quote that is not in the file"}],
        "findings": ["F-99"]}, passages, {"F-01"})
    assert grounded["verdict"] == "supported" and grounded["dropped"] == 1 and grounded["findings"] == []
    invented = researcher._ground(hypothesis, {"verdict": "supported", "citations": [
        {"ref": "E-004", "quote": "nothing like this"}]}, passages, set())
    assert invented["verdict"] == "inconclusive" and invented["note"]


def test_challenger_falls_back_to_category_alternatives(monkeypatch):
    from app.agents.base import PipelineContext
    from tests.conftest import FakeAgent

    async def no_llm(*_a, **_k):
        raise RuntimeError("offline")

    monkeypatch.setattr(challenger, "chat_completion_json", no_llm)
    ctx = PipelineContext("inv", "usr", "", emit=None)
    ctx.outputs["validator"] = {"findings": [
        {"id": "F-01", "severity": "high", "source": "rule", "category": "Duplicates", "title": "Paid twice"},
        {"id": "F-02", "severity": "low", "source": "rule", "category": "Other", "title": "Minor"}]}
    agent = FakeAgent()
    result = asyncio.run(challenger.run(ctx, agent))
    challenges = result.output["challenges"]
    assert set(challenges) == {"F-01"} and "reversed" in challenges["F-01"]["alternative"]
    assert agent.fallbacks == 1


# ── Report export ─────────────────────────────────────────────────────────────

def test_export_leads_with_reader_sections_and_drops_dismissed_findings():
    from app.schemas.report import ReportResponse
    from app.services.report_export_service import _blocks, export_report

    report = ReportResponse.model_validate({
        "title": "Review", "risk_level": "high", "summary": "Bottom line.",
        "key_figures": [{"label": "Issues found", "value": "2", "hint": "1 high"}],
        "findings": [{"id": "F-01", "title": "Paid twice", "severity": "high", "refs": ["E-001"],
                      "challenge": {"alternative": "A correction.", "would_refute": "A reversal."}},
                     {"id": "F-02", "title": "Typo", "severity": "low"}],
        "hypotheses": [{"id": "H1", "statement": "Paid twice", "verdict": "supported", "confidence": "high"}],
        "evidence": [{"id": "E-001", "name": "bank.csv", "sha256": "ab" * 32}],
        "reviews": {"F-02": {"decision": "dismissed", "note": "data entry"}},
        "processing_notes": ["internal only"],
    })
    blocks = _blocks(report, "ABC")
    assert blocks[0][0] == "cover"
    sections = [b[2] for b in blocks if b[0] == "section"]
    assert sections[:3] == ["The case in brief", "Red flags at a glance", "Each finding explained"]
    text = str(blocks)
    assert "Innocent explanation" in text and "internal only" not in text
    assert "F-02 Typo — dismissed by the analyst: data entry" in text
    assert [b[1].title for b in blocks if b[0] == "card"] == ["Paid twice"]
    pdf, media, _ = export_report(report, "pdf", case_id="inv_abc")
    docx, _, _ = export_report(report, "docx", case_id="inv_abc")
    assert pdf.startswith(b"%PDF") and media == "application/pdf" and docx[:2] == b"PK"


def test_export_reads_in_plain_language():
    from app.schemas.report import ReportResponse
    from app.services.report_export_service import _blocks

    orders = ", ".join(f"PO-2526-{n:04d}" for n in range(1, 9))
    report = ReportResponse.model_validate({
        "summary": "S", "evidence": [{"id": "E-006", "name": "ERP_P2P_Register.xlsx"}],
        "findings": [{"id": "F-07", "title": "Orders split", "severity": "high", "refs": ["E-006"],
                      "detail": f"{orders} were each under the limit (E-006).",
                      "records": ["E-006 · Purchase Orders, row 14", "E-006 · Purchase Orders, row 15"]},
                     {"id": "D-01", "title": "I was told it was urgent", "claim": "Reported statement",
                      "severity": "low", "refs": ["E-006"]}],
        "executive_summary": {"establishes": ["Orders were split (F-07)"]},
    })
    blocks = _blocks(report)
    card = next(b[1] for b in blocks if b[0] == "card")
    shown = dict(card.rows)["The records show"]
    assert "8 records (PO-2526-0001 … PO-2526-0008)" in shown and "(Exhibit 6)" in shown
    assert "Appendix B" in shown and "PO-2526-0004" not in shown
    assert dict(card.rows)["Based on"] == "Exhibit 6 · ERP P2P Register"
    text = str(blocks)
    assert "Orders were split (Finding 1)" in text                              # IDs become readable labels
    assert "Exhibit 6: Purchase Orders — rows 14, 15" in text                    # records grouped for the appendix
    assert "PO-2526-0004" in text                                                # the full list is kept there
    assert any(b[0] == "section" and b[2] == "Statements and documents on file" for b in blocks)


def test_export_text_rules():
    from app.services.report_export_service import _as_quote, _kind, _Reader, _sentences
    from app.schemas.report import ReportResponse

    # sentences never break after an abbreviation such as "No." or "Rs."
    assert _sentences('Moved to "Shed No. 7, SIDCO". Paid Rs. 500 later. Done.') == [
        'Moved to "Shed No. 7, SIDCO".', "Paid Rs. 500 later.", "Done."]
    # a count already given outside the brackets is not repeated
    read = _Reader(ReportResponse(summary="S"), {})
    ids = ", ".join(f"INV-SLS-{n:04d}" for n in range(1, 6))
    assert read.plain(f"5 invoices ({ids}) were paid.") == "5 invoices (INV-SLS-0001 … INV-SLS-0005) were paid."
    assert read.plain("**Conflict of interest** 9.1 Every employee") == "Conflict of interest 9.1 Every employee"
    assert _as_quote("I do not recall any proposal for") == "I do not recall any proposal for …"
    assert _as_quote("He said it was urgent.") == "He said it was urgent."
    assert _kind("scan.jpg", "File") == "Image (scan or photo)" and _kind("a.pdf", "PDF document") == "PDF document"


# ── Accuracy scorecard ────────────────────────────────────────────────────────

def test_scorecard_counts_facts_red_herrings_and_citations():
    from scripts.eval_report import score

    key = {"name": "t", "facts": [{"id": 1, "fact": "dup", "any": [["inv-1-d"], ["paid", "twice"]]},
                                  {"id": 2, "fact": "kick", "any": [["kaveri property"]]}],
           "red_herrings": [{"id": "R1", "what": "x", "names": ["selvi"]}]}
    report = {"title": "r", "evidence": [{"id": "E-001"}],
              "findings": [{"id": "F-01", "severity": "high", "title": "Invoice INV-1-D paid", "refs": ["E-001"],
                            "records": ["E-001 row 2"]},
                           {"id": "F-02", "severity": "medium", "title": "Selvi failed logins", "refs": ["E-009"]}],
              "hypotheses": [{"id": "H1", "verdict": "supported", "statement": "Cheques to Kaveri Property",
                              "citations": [{"ref": "E-001", "text": "q"}]}],
              "reviews": {}}
    result = score(report, key)
    assert result["recall"]["found"] == 2 and result["false_positives"]["flagged"] == 1
    assert result["citation_validity"] == {"valid": 2, "total": 3, "pct": 66.7}
    report["reviews"] = {"F-02": {"decision": "dismissed"}}            # analyst dismissed the red herring
    assert score(report, key)["false_positives"]["flagged"] == 0


def test_collector_parses_bytes_read_from_storage(tmp_path, monkeypatch):
    """The collector reads bytes from storage and hands them to parse_evidence (regression)."""
    from app.agents import evidence_collector
    from app.parsers import parse_evidence

    text = asyncio.run(parse_evidence(b"Invoice,Amount\nINV-1,100\n", "ledger.csv"))
    assert "INV-1" in text

    async def no_store(*_a, **_k):
        return 1

    async def no_update(*_a, **_k):
        return None

    class _Evidence:
        update_one = staticmethod(no_update)

    storage = LocalStorage(str(tmp_path))
    storage.save("u/i/a.csv", b"Invoice,Amount\nINV-1,100\n")
    monkeypatch.setattr(evidence_collector, "read_evidence_bytes", lambda doc: storage.read(doc["storage_key"]))
    monkeypatch.setattr(evidence_collector, "_store", no_store)
    monkeypatch.setattr(evidence_collector.collections, "evidence", lambda: _Evidence())
    monkeypatch.setattr(evidence_collector, "collection_name", lambda: "test")
    from app.agents.base import PipelineContext

    report = asyncio.run(evidence_collector._ingest(PipelineContext("i", "u", "", emit=None),
                                                    {"_id": "x", "filename": "a.csv", "storage_key": "u/i/a.csv",
                                                     "sha256": "abc"}))
    assert report["status"].startswith("indexed") and report["records"] == 1 and report["sha256"] == "abc"


# ── Red-herring regressions (from the CASE_FILES scorecard) ──────────────────

def test_same_town_is_not_a_shared_home_address():
    from app.services.reconciliation.relationships import _find_address

    home = "6, Gandhi Street, Woraiyur, Tiruchirappalli - 620003"
    branch = "Woraiyur Branch, 31 Salai Road, Woraiyur, Tiruchirappalli - 620003 | IFSC: PMCB0000107 | Page 6"
    assert _find_address(home, branch) is None
    invoice = "Bill from: No. 14, 3rd Cross Street, Bharathi Nagar, Thiruverumbur, Tiruchirappalli - 620013"
    assert _find_address("No. 14, 3rd Cross Street, Bharathi Nagar, Thiruverumbur, Tiruchirappalli 620013",
                         invoice) is not None


def test_failed_sign_ins_resolved_by_a_password_reset_are_low_priority():
    from app.services.case_model import Case
    from app.services.reconciliation.access import _failed_then_success
    from app.services.text_cleaner import clean

    log = ("User,Action,Outcome,Timestamp,IP\n"
           "selvi.k,LOGIN,FAILED,2026-01-19 09:12:01,10.40.11.21\n"
           "selvi.k,LOGIN,FAILED,2026-01-19 09:12:40,10.40.11.21\n"
           "selvi.k,LOGIN,FAILED,2026-01-19 09:13:05,10.40.11.21\n"
           "selvi.k,PASSWORD_RESET,SUCCESS,2026-01-19 09:16:00,10.40.11.21\n"
           "ravi.m,LOGIN,FAILED,2026-01-20 22:01:00,203.0.113.9\n"
           "ravi.m,LOGIN,FAILED,2026-01-20 22:01:30,203.0.113.9\n"
           "ravi.m,LOGIN,FAILED,2026-01-20 22:02:00,203.0.113.9\n"
           "ravi.m,LOGIN,SUCCESS,2026-01-20 22:02:30,203.0.113.9\n")
    case = Case.build([{"evidence_id": "E-001", "filename": "audit.csv", "content": clean(parse_bytes(log.encode(), "audit.csv"))}])
    found = {o.title: o.severity for o in _failed_then_success(case)}
    assert any("password reset" in t and s == "low" for t, s in found.items())
    assert any("successful one" in t and s == "medium" for t, s in found.items())


# ── LLM cache ─────────────────────────────────────────────────────────────────

def test_llm_cache_keeps_only_validated_json_replies(monkeypatch):
    from app.services import llm_service

    store: dict[str, str] = {}
    replies = iter(["not json at all", '{"ok": true}'])
    calls = {"n": 0}

    async def fake_get(key):
        return store.get(key, "")

    async def fake_put(key, reply, purpose):
        store[key] = reply

    async def fake_completion(messages, **kwargs):
        calls["n"] += 1
        return next(replies)

    monkeypatch.setattr(llm_service, "_cache_get", fake_get)
    monkeypatch.setattr(llm_service, "_cache_put", fake_put)
    monkeypatch.setattr(llm_service, "chat_completion", fake_completion)
    messages = [{"role": "user", "content": "x"}]

    async def scenario():
        with llm_service.use_cache("inv_test"), llm_service.run_budget(10_000) as budget:
            with pytest.raises(llm_service.LLMResponseError):
                await llm_service.chat_completion_json(messages)
            assert store == {}                                   # the invalid reply was not cached
            assert await llm_service.chat_completion_json(messages) == {"ok": True}
            assert await llm_service.chat_completion_json(messages) == {"ok": True}   # from the cache
            return budget.cached

    assert asyncio.run(scenario()) == 1 and calls["n"] == 2 and len(store) == 1


# ── Permanent deletion ────────────────────────────────────────────────────────

class _FakeS3:
    """Bucket that keeps versions, like Backblaze B2: a plain delete would only hide a file."""

    def __init__(self, versions):
        self.versions = versions               # [(key, version_id)]
        self.deleted = []

    def get_paginator(self, _name):
        bucket = self

        class Paginator:
            def paginate(self, Bucket, Prefix):
                rows = [{"Key": k, "VersionId": v} for k, v in bucket.versions if k.startswith(Prefix)]
                yield {"Versions": rows[:1], "DeleteMarkers": rows[1:]}

        return Paginator()

    def delete_objects(self, Bucket, Delete):
        self.deleted += [(o["Key"], o["VersionId"]) for o in Delete["Objects"]]


def test_s3_delete_removes_every_version_of_only_the_matching_files():
    from app.services.storage import S3Storage

    storage = S3Storage.__new__(S3Storage)
    storage.bucket = "b"
    storage.client = _FakeS3([("u/i/a.pdf", "1"), ("u/i/a.pdf", "2"), ("u/i/a.pdf.bak", "3"), ("u/other/x", "4")])
    storage.delete("u/i/a.pdf")
    assert storage.client.deleted == [("u/i/a.pdf", "1"), ("u/i/a.pdf", "2")]

    storage.client.deleted = []
    storage.delete_prefix("u/i")
    assert {k for k, _ in storage.client.deleted} == {"u/i/a.pdf", "u/i/a.pdf.bak"}


def test_qdrant_delete_covers_every_verito_collection(monkeypatch):
    from types import SimpleNamespace

    from app.services import vector_store

    calls = []
    names = ["verito_evidence_hybrid_gemini768", "verito_evidence_hybrid_local384", "someone_else"]
    client = SimpleNamespace(
        get_collections=lambda: SimpleNamespace(collections=[SimpleNamespace(name=n) for n in names]),
        delete=lambda collection_name, points_selector: calls.append((collection_name, points_selector)),
    )
    monkeypatch.setattr(vector_store, "_get_client", lambda: client)
    monkeypatch.setattr(vector_store.settings, "qdrant_collection", "verito_evidence")
    vector_store.delete_investigation_chunks("inv_1", "usr_1", "E-002")
    assert sorted(name for name, _ in calls) == names[:2]
    keys = {c.key for c in calls[0][1].must}
    assert keys == {"investigation_id", "user_id", "evidence_id"}


# ── Ask Verito ────────────────────────────────────────────────────────────────

def test_chat_brief_carries_people_figures_and_open_points():
    from app.services.rag_service import _case_brief, _tidy, citations

    report = {
        "title": "Vendor review", "risk_level": "high", "summary": "Orders were split below the limit.",
        "key_figures": [{"label": "Value of purchase orders", "value": "₹18,16,192", "hint": "19 orders"}],
        "people": [{"name": "P. Venugopal", "role": "Supervisor", "involvement": "High",
                    "involvement_basis": "named in F-02"}],
        "findings": [{"id": "F-02", "severity": "high", "title": "Self-approval", "detail": "x " * 400,
                      "refs": ["E-006"], "challenge": {"alternative": "Approver on leave"}}],
        "hypotheses": [{"id": "H1", "statement": "Goods not received", "verdict": "contradicted",
                        "summary": "Challans show receipt", "refs": ["E-005"]}],
        "open_questions": ["Were the goods delivered?"],
        "evidence": [{"id": "E-006", "name": "PO_Register.xlsx"}],
    }
    brief = _case_brief(report)
    for expected in ("risk: high", "₹18,16,192", "P. Venugopal (Supervisor)", "Approver on leave",
                     "contradicted", "Were the goods delivered?", "E-006 PO_Register.xlsx"):
        assert expected in brief
    assert len(brief) < 2000                                   # long details are clipped
    answer = _tidy("Shown in [E‑006] and (E‐005).")
    assert citations(answer, {"E-005", "E-006"}) == ["E-005", "E-006"]


def test_cases_opened_without_a_title_are_named_for_the_report():
    from app.workflows.pipeline import UNTITLED, provisional_title

    assert provisional_title("Were goods paid for but never delivered? And who approved?") == \
        "Were goods paid for but never delivered"
    assert provisional_title("") == UNTITLED
    long = provisional_title("Review " + "very " * 30 + "long question")
    assert len(long) <= 71 and long.endswith("…")
