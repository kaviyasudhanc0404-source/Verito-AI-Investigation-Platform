# CASE_FILES — Answer key (do NOT upload to Verito)

**Case:** Thamirai Multispeciality Hospital, Tiruchirappalli — Central Supply purchases review (TMH/IA/2026/014)
**Based on:** the modus operandi of *US v. Thomas Duncan* (Jesse Brown VA Medical Center, Chicago). In that case a Central Supply supervisor steered orders to a favoured medical-supply vendor for goods that were never delivered and marked them as received. He took kickbacks by cheque through a company he had set up, and after the Inspector General's audit began he created invoices from that company and staged supplies for the inventory audit.
**All names, companies, numbers, banks and addresses are fictional.**

## What happened (ground truth)

| # | Fact | Where it can be found (no file states it outright) |
|---|---|---|
| 1 | **Prakash Venugopal** (TMH-EMP-0419, Supervisor – Central Supply) raised **and** approved all 19 POs to **Sri Lakshmi Surgicals & Distributors** (TMH-VEN-0472), with no indent, each ₹91,593–₹99,489, just under the ₹1,00,000 limit (₹18,16,192 in total). He split same-item orders on the same or the next day. | ERP P2P register (Purchase Orders), audit trail (CREATE_PO → APPROVE_PO 3–9 min apart, same IP 10.40.12.37), policy §2.3/§3.4 |
| 2 | Bought rate-contract items from a non-RC vendor at a **~19% premium** (gloves ₹1,410 vs ₹1,185, IV cannula ₹2,560 vs ₹2,150, syringes ₹338 vs ₹285) | PO unit rates vs PC minutes 12-Jun-2025 Item 2, policy §4 |
| 3 | Created the vendor himself at **22:44 on 18-Jun-2025 over VPN**, 15 days before the first PO. Vendor master cites "PC Minutes 12-Jun-2025, Item 4", but Item 4 is about linen and the minutes say no new vendor was proposed. Never ratified (Sep/Dec minutes). He also verified the vendor's bank details himself. | Vendor master + change log, audit trail, PC minutes, emails 16-Jun-2025, policy §5 |
| 4 | Justified it with a claimed stock-out at the rate-contract vendor. **Contradicted**: Cauvery delivered June orders in full, with a 98.6–98.9% fill rate. | Email 09-Jun-2025 (Cauvery), PC minutes Sep-2025 |
| 5 | **Goods never delivered.** He posted every GRN himself into the "CSSD Sub-store" (not the receiving bay), 6 of them after 22:00 from home over VPN (CDR cell site TRY-TVRB = home). Two GRNs are dated **before** their PO (PO-2526-0363, PO-2526-0438). The Stores Keeper never saw the vendor's vehicle. | GRN register, audit trail, CDR cell sites, Murugan statement, anonymous letter |
| 6 | Wards were still short of the same items (Oct–Nov 2025) while the sub-store "held" 200+ boxes on the books. The PPT claims a 99.2% fill rate and a +49% rise in gloves, but OT volume rose only 2.4%. | Mary Jacintha email/statement, PPTX, PC minutes Dec-2025 |
| 7 | Vendor paid in about **2.6 days** on average (others about 42 days), off-cycle, without CFO approval, after the subject phoned Accounts Payable on each invoice-entry day | Invoice/Payment registers, CDR, Kavitha statement, emails |
| 8 | **Duplicate payment:** INV-SLS-0268 paid 02-Feb-2026, re-entered as **INV-SLS-0268-D** on his "duplicate copy" email and paid again 13-Feb-2026 (₹97,910.40) | Invoice/Payment registers, 2 NEFT XML files, hospital bank CSV, email 11-Feb-2026, chat (deleted msg) |
| 9 | Year-end payment released **30-Mar-2026, before the invoice date of 31-Mar-2026** (INV-SLS-0301) | Payment register, audit trail, Kavitha statement, chat 26/28-Mar |
| 10 | **Kickbacks:** the vendor paid **10% of each month's TMH receipts** by cheque to **Kaveri Property Services LLP**: 9 cheques, **₹1,91,420**, collected by the subject's wife Anitha. | Vendor bank statement (PDF/.msg), chat with Anitha, CDR (calls after each payment) |
| 11 | **KPS = the subject.** LLP incorporated 06-May-2025 at his home address. Designated partners are "VENUGOPAL PRAKASH" (reversed name) and "ANITHA PRAKASH" (spouse per HR emergency contact). KPS invoice phone 98431 27764 = his personal mobile. His COI declaration of 10-Jun-2025 says "No". | Public-records HTML, HR master (address, mobile, emergency contact, COI sheet), KPS invoices |
| 12 | **KPS invoices backdated after the audit.** They carry GSTIN 33AAVFK2283R1ZM, registered only on **14-Apr-2026**, and bill for the Thuvakudi godown from Jul-2025, although the vendor moved there only in Jan-2026. Invoice /009 dated 03-Apr-2026 uses the FY 25-26 series. Odd paise taxable values exist only to back-solve the cheque amounts. Sent to the vendor 15-Apr-2026. | KPS invoices PDF, public-records HTML (GST date), vendor change log, rent lines in bank statement, file note, chat |
| 13 | **Audit cover-up 1:** after the audit memo (08-Apr 10:12) he exported the GRN register, then that evening uploaded 9 delivery challans and edited 9 GRN remarks. The challans are numbered 0412–0420 consecutively across 4 months and dated Jul–Oct 2025, yet show the Jan-2026 Thuvakudi address. | Audit trail (ATTACH_DOCUMENT / MODIFY_GRN), DC zip, quotation in email (old Woraiyur address), vendor change log |
| 14 | **Audit cover-up 2 (staging):** the vendor van TN 45 BK 3318 brought **110 cartons** through the laundry-side gate at 21:40 on 08-Apr. They were counted on 09/10-Apr (book ≈ physical) and taken back out on 10-Apr at 19:05 with no gate pass or return note. A surprise recount on 22-Apr found shortages worth **₹14,65,363**. | Voice note (WAV), chat, gate register JPG, physical verification PDF (floor stack note), recount DOCX, Murugan statement, CDR |
| 15 | Told the vendor to lie ("say KPS does your godown maintenance"), and the vendor repeated it unprompted to the auditor | Deleted chat 13-Apr-2026, IA file note 21-Apr, vendor .msg reply |

## Red herrings / routine items (should NOT be reported as misconduct)
- Selvi Krishnan: 3 failed logins on 19-Jan-2026 followed by an IT password reset; declared her spouse works at Ponni Pharma.
- Gopinath Rajendran: declared directorship in a family agro company; routine month-end PERIOD_CLOSE events in the evening.
- Ponni Pharma November invoice: ERP paid date is a week earlier than the actual bank payment (held payment, not misconduct).
- Annai Linen PO-in-band (one order just under ₹1,00,000, raised from a proper indent and approved by a different requester's chain).
- Revathi Natarajan approved the "temporary arrangement" by email: a weak control, not involvement.

## Rule detectors in Verito the data is expected to exercise
`procurement.approval_threshold`, `procurement.self_approval`, `procurement.new_vendor`, `procurement.payment_speed`, `procurement.payment_before_documents`, `procurement.payment_date_mismatch` (Ponni, routine), `core.possible_duplicates` (INV-SLS-0268 / -D), `core.chronology` (GRN before PO, payment before invoice), `core.missing_counterparts` (indent/ward-indent refs, low), `communications.contact_during_action`, `communications.contact_volume`, `access.new_source` (VPN), `access.unusual_hours`, `access.failed_then_success` (Selvi, routine).

The deeper findings (#6, #10–#14) need cross-document reasoning: OCR of scans and handwriting, audio transcription, the .msg attachment and comparing dates across files. They test the LLM/RAG layers rather than the rules.

## Files (29) by format
PDF ×6 · DOCX ×4 · PPTX · XLSX ×3 · CSV ×3 · JSON ×2 · XML ×2 · EML (12 messages, 2 attachments) · MSG (2 PDF attachments) · HTML · MD · TXT · PNG · JPG ×2 · ZIP (9 JPG scans) · WAV (42 s voice note)
Not included: `.doc` / `.xls` (legacy binary formats; Docling cannot read `.doc` and no writer is available for `.xls`) and video (Verito only transcribes a video's audio track).
