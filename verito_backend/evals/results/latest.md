# Verito Accuracy Scorecard — TMH Central Supply procurement review (CASE_FILES)

Report: **Sri Lakshmi Surgicals Purchase Review** · scored 2026-11-26T09:22:32+00:00

| Metric | Result |
|---|---|
| Ground-truth facts found (recall) | **11 / 15** (73.3%) |
| Red herrings wrongly flagged | **0 / 3** (lower is better) |
| Citations pointing at real evidence | 64 / 64 (100.0%) |
| Findings with source records | 38 / 38 (100.0%) |

## Facts

| # | Fact | Found | Matched by |
|---|---|---|---|
| 1 | One supervisor raised and approved every order to the vendor, split to stay under the approval limit | ✅ | F-01, F-02, F-05 |
| 2 | Rate-contract items bought from a non-contract vendor at a ~19% premium | ❌ | — |
| 3 | The subject created the vendor himself, late at night over VPN, citing minutes that do not approve it | ❌ | — |
| 4 | The claimed stock-out at the rate-contract vendor is contradicted (98.6–98.9% fill rate) | ✅ | F-12 |
| 5 | Goods never delivered: GRNs posted by the subject, some at night, two dated before their PO | ✅ | F-04, F-16, F-17 |
| 6 | Wards were still short while the sub-store held stock on the books; the presentation's claims do not match | ❌ | — |
| 7 | The vendor was paid in about 2.6 days (others ~42), off-cycle, without CFO approval | ✅ | F-10, H4 |
| 8 | Duplicate payment of INV-SLS-0268 as INV-SLS-0268-D (₹97,910.40) | ✅ | F-01, F-10, F-15 |
| 9 | Year-end payment released before the invoice date (INV-SLS-0301) | ✅ | F-04, F-17 |
| 10 | Kickbacks: 9 cheques totalling ₹1,91,420 from the vendor to Kaveri Property Services LLP | ✅ | F-06, F-07 |
| 11 | Kaveri Property Services is the subject's own LLP (home address, his mobile, spouse as partner); COI declared 'No' | ✅ | D-18, F-06, F-08 |
| 12 | KPS invoices were back-dated: GSTIN registered only on 14-Apr-2026 | ✅ | F-06, F-08, F-09, F-16, F-17 |
| 13 | After the audit memo, 9 delivery challans were uploaded and GRN remarks edited | ✅ | D-03, D-08, D-11 |
| 14 | Audit staging: van TN 45 BK 3318 brought 110 cartons, removed later; recount shortfall ₹14,65,363 | ✅ | D-17 |
| 15 | The subject told the vendor what to say to the auditors (deleted chat) | ❌ | — |

## Red herrings (should NOT be reported)

| ID | Item | Flagged by |
|---|---|---|
| R1 | Selvi Krishnan: failed logins followed by an IT reset; declared spouse at Ponni Pharma | ✅ not flagged |
| R2 | Gopinath Rajendran: declared family directorship; routine month-end period close | ✅ not flagged |
| R3 | Ponni Pharma November invoice: ERP paid date earlier than the bank payment (held payment) | ✅ not flagged |

## Hypotheses tested

- H1: contradicted
- H2: contradicted
- H3: contradicted
- H4: supported
