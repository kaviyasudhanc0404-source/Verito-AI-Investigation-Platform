"""
Robustness of ingestion and analysis on messy real-world data:

  • tables whose header is not the first row (bank / ERP / telecom exports), any delimiter
  • XML exports with repeating items, malformed XML, external entities
  • email attachments (.eml) read like any other evidence; Outlook .msg as an email record
  • identifiers with a revision suffix (INV-…-D)
  • OCR output kept in visual lines so tables and forms keep their rows
  • job titles / labels never become people or accounts; capitals and surname-first names resolve
  • reconciliation: one failing rule never stops the others; chronology and duplicate checks do not
    flag master data; the approval limit is read from policy text, not from repeated column names
  • conflict of interest: an employee's personal details in another firm's documents, and payments to it
  • LLM pacing helpers
"""

import email.message

from app.parsers import parse_bytes, split_table
from app.parsers.csv_parser import _delimiter
from app.services import ocr_service
from app.services.case_model import Case
from app.services.identities import IdentityRegistry, looks_like_person_name
from app.services.llm_service import _duration
from app.services.reconciliation import find_observations
from app.services.reconciliation.procurement import approval_threshold
from app.services.records import extract_records
from app.services.values import find_ids


# ── Tables ────────────────────────────────────────────────────────────────────

def test_header_below_title_rows_is_found():
    rows = [["Account Name: ACME LTD"], ["Statement Period: 01/01/2026 to 31/03/2026"], [],
            ["Txn Date", "Description", "Debit", "Credit", "Balance"],
            ["01/01/2026", "NEFT/ABC", "100.00", "", "900.00"],
            ["02/01/2026", "UPI/XYZ", "", "50.00", "950.00"]]
    preamble, header, data = split_table(rows)
    assert header == ["Txn Date", "Description", "Debit", "Credit", "Balance"] and len(data) == 2
    assert preamble[0] == "Account Name: ACME LTD"


def test_plain_table_keeps_first_row_as_header():
    preamble, header, data = split_table([["Name", "City"], ["Anita", "Chennai"], ["Ravi", "Madurai"]])
    assert preamble == [] and header == ["Name", "City"] and len(data) == 2


def test_csv_delimiter_is_detected_despite_title_lines():
    text = "Report: Calls\nGenerated: 2026-04-10\n\nCall ID;Date;Caller\nCALL-1001;2026-01-02;A. B\nCALL-1002;2026-01-03;C. D\n"
    assert _delimiter(text) == ";"
    parsed = parse_bytes(text.encode(), "calls.csv")
    assert "Columns: Call ID | Date | Caller" in parsed and "Report: Calls" in parsed
    assert [r.primary_id for r in extract_records("E-1", "calls.csv", parsed)] == ["CALL-1001", "CALL-1002"]


def test_repeated_header_names_keep_every_cell():
    text = "| Date | Amount | Amount |\n|---|---|---|\n| 2026-01-02 | 10 | 20 |"
    (record,) = extract_records("E-1", "t.pdf", text)
    assert record.fields == {"Date": "2026-01-02", "Amount": "10", "Amount 2": "20"}


# ── XML ───────────────────────────────────────────────────────────────────────

def test_xml_repeating_items_become_records():
    xml = (b'<Batch><Hdr><MsgId>B-0001</MsgId></Hdr>'
           b'<Txn><Id>TXN-2026-0001</Id><Amt Ccy="INR">100.00</Amt><Inv>INV-2026-0001</Inv></Txn>'
           b'<Txn><Id>TXN-2026-0002</Id><Amt Ccy="INR">250.00</Amt><Inv>INV-2026-0002</Inv></Txn></Batch>')
    text = parse_bytes(xml, "batch.xml")
    records = extract_records("E-1", "batch.xml", text)
    assert [(r.kind, r.primary_id) for r in records] == [("payment", "TXN-2026-0001"), ("payment", "TXN-2026-0002")]
    assert "Batch > Hdr > MsgId: B-0001" in text


def test_xml_nested_repeats_and_bad_input():
    xml = (b'<orders><order id="ORD-1001"><line><sku>A</sku></line><line><sku>B</sku></line></order>'
           b'<order id="ORD-1002"><line><sku>C</sku></line></order></orders>')
    first = extract_records("E-1", "o.xml", parse_bytes(xml, "o.xml"))[0]
    assert first.fields["sku 1"] == "A" and first.fields["sku 2"] == "B"
    assert "Parse warning" in parse_bytes(b"<broken><x>", "bad.xml")
    xxe = b'<?xml version="1.0"?><!DOCTYPE x [<!ENTITY e SYSTEM "file:///etc/passwd">]><x>&e;</x>'
    assert "root:" not in parse_bytes(xxe, "xxe.xml")


# ── Email ─────────────────────────────────────────────────────────────────────

def test_eml_attachments_are_parsed_and_their_rows_are_records():
    msg = email.message.EmailMessage()
    msg["From"], msg["To"], msg["Subject"] = "a@x.example", "b@x.example", "Ledger"
    msg["Date"] = "Mon, 02 Feb 2026 10:00:00 +0530"
    msg.set_content("Please find the ledger attached.")
    msg.add_attachment(b"Invoice Number,Invoice Date,Total Amount\nINV-2026-0101,2026-01-05,1000\n",
                       maintype="text", subtype="csv", filename="ledger.csv")
    text = parse_bytes(msg.as_bytes(), "mail.eml")
    records = extract_records("E-1", "mail.eml", text)
    assert "[Attachment: ledger.csv]" in text
    assert [r.kind for r in records] == ["email", "invoice"]
    assert records[0].body.startswith("Please find") and "INV-2026-0101" not in records[0].body
    assert records[1].source == "Attachment ledger.csv"


# ── Identifiers / OCR ─────────────────────────────────────────────────────────

def test_identifier_revision_suffix():
    assert find_ids("INV-SLS-0268-D and PO-2526-0154-A") == ["INV-SLS-0268-D", "PO-2526-0154-A"]
    assert find_ids("PO-2026-0342, 0349 and 0355") == ["PO-2026-0342", "PO-2026-0349", "PO-2026-0355"]


def test_ocr_lines_keep_table_rows():
    box = lambda x, y, w=60, h=20: [[x, y], [x + w, y], [x + w, y + h], [x, y + h]]  # noqa: E731
    results = [(box(400, 101), "09:10", 0.9), (box(10, 100), "412", 0.9), (box(150, 102), "06/04/26", 0.9),
               (box(10, 160), "413", 0.9), (box(400, 160), "11:20", 0.9), (box(10, 300), "noise", 0.01),
               (box(10, 220, 40), "Sri", 0.9), (box(55, 221, 60), "Lakshmi", 0.9)]       # close words: one cell
    assert ocr_service._to_lines(results) == "412 | 06/04/26 | 09:10\n413 | 11:20\nSri Lakshmi"


# ── Identities ────────────────────────────────────────────────────────────────

def test_titles_and_labels_are_not_people_or_accounts():
    assert not looks_like_person_name("Senior Internal Auditor")
    assert not looks_like_person_name("Kavitha Accounts")
    assert looks_like_person_name("Anitha Prakash") and looks_like_person_name("K. Senthil Nathan")
    registry = IdentityRegistry()
    assert registry._add_account("Address") is None and registry._add_account("Proprietor") is None
    assert registry._add_account("j.doe") is not None and registry._add_account("svc_backup") is not None


def test_capitals_surname_first_and_initial_forms_resolve():
    registry = IdentityRegistry()
    person = registry._merge("person", "Prakash Venugopal", ids=["EMP-0419"])
    assert registry.resolve("VENUGOPAL PRAKASH") is person
    assert registry.add_person_mention("ANITHA PRAKASH").name == "Anitha Prakash"
    assert registry.resolve("M. Prakash") is person and "M. Prakash" in registry.uncertain_aliases[person.key]
    assert registry.mentions("Mr. Prakash asked for it") == {person.key}         # not Anitha Prakash


# ── Reconciliation ────────────────────────────────────────────────────────────

def _case(*docs: tuple[str, str]) -> Case:
    return Case.build([{"evidence_id": f"E-{i:03d}", "filename": name, "content": text}
                       for i, (name, text) in enumerate(docs, start=1)])


def test_a_failing_rule_is_reported_and_the_others_still_run(meridian_case, monkeypatch):
    from app.services.reconciliation import core

    def broken(case, covered):
        raise KeyError("unexpected layout")

    monkeypatch.setattr(core, "RULES", (broken, *core.RULES))
    errors: list[str] = []
    observations = find_observations(meridian_case, errors)
    assert observations and errors and "KeyError" in errors[0]


def test_master_data_is_not_checked_for_chronology_or_duplicates():
    employees = ("[Row 1] Employee ID: EMP-0001 | Full Name: Anita Rao | Date of Joining: 2010-01-01 | "
                 "Reporting To: EMP-0002\n[Row 2] Employee ID: EMP-0002 | Full Name: Ravi Kumar | Date of Joining: 2015-01-01")
    log = ("[Row 1] Vendor ID: VEN-0001 | Event Date: 2020-01-01 | Event Type: Vendor Registration\n"
           "[Row 2] Vendor ID: VEN-0001 | Event Date: 2024-05-01 | Event Type: Address Update\n"
           "[Row 3] Vendor ID: VEN-0001 | Event Date: 2025-05-01 | Event Type: Bank Detail Update")
    invoices = ("[Row 1] Invoice Number: INV-2025-0001 | Invoice Date: 2025-01-10 | Vendor ID: VEN-0001 | "
                "GRN Number: GRN-2025-0001 | Total Amount: 100\n"
                "[Row 2] GRN Number: GRN-2025-0001 | GRN Date: 2025-01-11 | Received By: Ravi Kumar")
    case = _case(("hr.xlsx", employees), ("vendors.xlsx", "[Row 1] Vendor ID: VEN-0001 | Vendor Name: Acme Traders\n" + log),
                 ("erp.xlsx", invoices))
    rules = {o.rule for o in find_observations(case)}
    assert "core.chronology" not in rules and "core.duplicate_entries" not in rules


def test_payment_before_its_vendor_existed_is_flagged():
    vendors = ("[Row 1] Vendor ID: VEN-0001 | Vendor Name: Acme Traders | Code Creation Date: 2025-06-01\n"
               "[Row 2] Vendor ID: VEN-0001 | Event Date: 2025-09-01 | Event Type: Address Update")
    payments = "[Row 1] Payment ID: TXN-2025-0001 | Transaction Date: 2025-05-01 | Vendor ID: VEN-0001 | Amount: 100"
    titles = [o.title for o in find_observations(_case(("v.xlsx", vendors), ("p.xlsx", payments)))]
    assert any("before the vendor" in t for t in titles)


def test_approval_limit_ignores_repeated_column_names():
    hr = "".join(f"[Row {i}] Employee ID: EMP-000{i} | Full Name: Anita Rao{i} | Gifts Above Rs.2000: No\n" for i in range(1, 6))
    policy = "Purchase orders up to ₹1,00,000 may be approved by the supervisor."
    case = _case(("hr.xlsx", hr), ("policy.docx", policy),
                 ("po.xlsx", "[Row 1] PO Number: PO-2025-0001 | PO Date: 2025-01-01 | Vendor: VEN-0001 | Total Amount: 95000"))
    assert approval_threshold(case)[0] == 100000.0


def test_employee_details_in_another_firms_documents_and_payments_to_it():
    hr = ("[Row 1] Employee ID: EMP-0419 | Full Name: Prakash Venugopal | Designation: Supervisor | "
          "Personal Mobile: 98431 27764 | Residential Address: 14, 3rd Cross, Bharathi Nagar, Thiruverumbur, Trichy - 620013 | "
          "Emergency Contact: Anitha Prakash (Spouse) - 98946 50213\n"
          "[Row 2] Employee ID: EMP-0420 | Full Name: Ravi Kumar | Designation: Medical Director")
    invoice = ("KAVERI PROPERTY SERVICES LLP\nNo. 14, 3rd Cross Street, Bharathi Nagar, Thiruverumbur, Tiruchirappalli - 620013\n"
               "Mob: 98431 27764\nTAX INVOICE")
    registry = ("LLP Name: KAVERI PROPERTY SERVICES LLP\n| 1 | 10947731 | VENUGOPAL PRAKASH | Designated Partner |\n"
                "| 2 | 10947732 | ANITHA PRAKASH | Designated Partner |\nPresent: Ravi Kumar, Medical Director; others")
    statement = ("| Date | Narration | Withdrawal Amt. | Deposit Amt. |\n|---|---|---|---|\n"
                 "| 04/08/2025 | CTS CHQ PAID-KAVERI PROPERTY SER | 37,840.00 | |\n"
                 "| 08/09/2025 | CTS CHQ PAID-KAVERI PROPERTY SER | 19,270.00 | |\n"
                 "| 09/09/2025 | NEFT CR-ACME HOSPITAL | | 1,00,000.00 |")
    case = _case(("hr.xlsx", hr), ("invoice.pdf", invoice), ("registry.html", registry), ("bank.pdf", statement))
    observations = {o.rule: o for o in find_observations(case)}
    link = observations["relationships.shared_personal_details"]
    assert link.subjects == ["EMP-0419"] and link.severity == "high"
    assert "98431 27764" in link.detail and "Anitha Prakash (spouse) listed as designated partner" in link.detail
    assert "Kaveri Property Services LLP" in link.detail
    paid = observations["relationships.payments_to_linked_firm"]
    assert paid.calculation["result"] == 57110.0 and "2 payments" in paid.title
    assert not any("Ravi Kumar" in o.title for o in observations.values())      # own job title is not an outside role


def test_copies_of_a_statement_are_counted_once_and_the_share_of_receipts_is_shown():
    hr = ("[Row 1] Employee ID: EMP-0419 | Full Name: Prakash Venugopal | Personal Mobile: 98431 27764")
    invoice = "KAVERI PROPERTY SERVICES LLP\nMob: 98431 27764\nTAX INVOICE"
    rows = "".join(f"| 0{m}/0{m}/2025 | NEFT CR-ACME HEALTHCARE PVT LTD-INV {m} | | {m * 1000}.00 |\n"
                   f"| 0{m + 1}/0{m + 1}/2025 | CTS CHQ PAID-KAVERI PROPERTY SER | {m * 100}.00 | |\n" for m in (1, 3, 5, 7))
    statement = "| Date | Narration | Withdrawal Amt. | Deposit Amt. |\n|---|---|---|---|\n" + rows
    case = _case(("hr.xlsx", hr), ("invoice.pdf", invoice), ("bank.pdf", statement),
                 ("mail.eml", "[Attachment: bank.pdf]\n" + statement))
    paid = next(o for o in find_observations(case) if o.rule == "relationships.payments_to_linked_firm")
    assert "4 payments" in paid.title and paid.calculation["result"] == 1600.0
    assert "10.0%" in paid.detail and "Acme Healthcare" in paid.detail


def test_documents_dated_before_a_registration_or_a_recorded_change():
    registry = ("| GSTIN/UIN | 33AAVFK2283R1ZM |\n| Legal Name | KAVERI PROPERTY SERVICES LLP |\n"
                "| Effective Date of Registration | 14/04/2026 |\n| Date of Incorporation | 06/05/2025 |\n"
                "Printed on: 20/04/2026")
    invoices = "\n".join(f"[Page {n}]\nKAVERI PROPERTY SERVICES LLP\nGSTIN: 33AAVFK2283R1ZM\nInvoice No:\n\nKPS/25-26/00{n}\n"
                         f"\nInvoice Date:\n\n0{n}/0{n + 6}/2025\nBill To: Acme Traders, Shed No. 7, SIDCO Industrial Estate, "
                         "Thuvakudi, Tiruchirappalli - 620015" for n in (1, 2))
    change = ("[Row 1] Vendor ID: VEN-0001 | Vendor Name: Acme Traders | Code Creation Date: 2025-06-18\n"
              "[Row 2] Vendor ID: VEN-0001 | Event Date: 2026-01-12 | Event Type: Address Update | Field Changed: Address | "
              "Old Value: 22/4, Salai Road, Woraiyur, Tiruchirappalli - 620003 | "
              "New Value: Shed No. 7, SIDCO Industrial Estate, Thuvakudi, Tiruchirappalli - 620015")
    case = _case(("registry.html", registry), ("kps.pdf", invoices), ("mail.eml", "[Attachment: kps.pdf]\n" + invoices),
                 ("vendors.xlsx", change))
    found = {o.rule: o for o in find_observations(case)}
    registration = found["documents.before_registration"]
    assert registration.title.startswith("2 documents carry registration number 33AAVFK2283R1ZM")
    assert "KPS/25-26/001" in registration.detail and set(registration.refs) == {"E-001", "E-002", "E-003"}
    assert found["documents.before_recorded_change"].title.startswith("2 documents dated before Acme Traders")


# ── LLM helpers ───────────────────────────────────────────────────────────────

def test_rate_limit_reset_durations():
    assert _duration("45.885s") == 45.885 and _duration("2m59.5s") == 179.5 and _duration("120ms") == 0.12
    assert _duration("") is None
