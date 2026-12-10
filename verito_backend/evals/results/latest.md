# Accuracy Scorecard

How Verito's report on the **TMH Central Supply procurement review** compares with the case's answer key.
All people and companies in the case are fictional.

**Report:** Sri Lakshmi Surgicals Purchase Review &nbsp;·&nbsp; **Scored:** 2026-11-26 09:22 UTC

| Metric | Result |
|---|---|
| Planted facts found | **11 / 15** (73.3%) |
| Red herrings wrongly flagged | **0 / 3** (lower is better) |
| Citations pointing at real evidence | **64 / 64** (100%) |
| Findings backed by source records | **38 / 38** (100%) |
| Hypotheses tested | H1 contradicted · H2 contradicted · H3 contradicted · H4 supported |

## Planted facts

| # | Fact | Result | Found in |
|:-:|---|:-:|---|
| 1 | One supervisor raised and approved every order to the vendor, split to stay under the approval limit | ✅ Found | F-01, F-02, F-05 |
| 2 | Rate-contract items bought from a non-contract vendor at a ~19% premium | ❌ Missed | — |
| 3 | The subject created the vendor himself, late at night over VPN, citing minutes that do not approve it | ❌ Missed | — |
| 4 | The claimed stock-out at the rate-contract vendor is contradicted (98.6–98.9% fill rate) | ✅ Found | F-12 |
| 5 | Goods never delivered: GRNs posted by the subject, some at night, two dated before their PO | ✅ Found | F-04, F-16, F-17 |
| 6 | Wards were still short while the sub-store held stock on the books; the presentation's claims do not match | ❌ Missed | — |
| 7 | The vendor was paid in about 2.6 days (others ~42), off-cycle, without CFO approval | ✅ Found | F-10, H4 |
| 8 | Duplicate payment of INV-SLS-0268 as INV-SLS-0268-D (₹97,910.40) | ✅ Found | F-01, F-10, F-15 |
| 9 | Year-end payment released before the invoice date (INV-SLS-0301) | ✅ Found | F-04, F-17 |
| 10 | Kickbacks: 9 cheques totalling ₹1,91,420 from the vendor to Kaveri Property Services LLP | ✅ Found | F-06, F-07 |
| 11 | Kaveri Property Services is the subject's own LLP (home address, his mobile, spouse as partner); COI declared 'No' | ✅ Found | D-18, F-06, F-08 |
| 12 | KPS invoices were back-dated: GSTIN registered only on 14-Apr-2026 | ✅ Found | F-06, F-08, F-09, F-16, F-17 |
| 13 | After the audit memo, 9 delivery challans were uploaded and GRN remarks edited | ✅ Found | D-03, D-08, D-11 |
| 14 | Audit staging: van TN 45 BK 3318 brought 110 cartons, removed later; recount shortfall ₹14,65,363 | ✅ Found | D-17 |
| 15 | The subject told the vendor what to say to the auditors (deleted chat) | ❌ Missed | — |

## Red herrings (must not be reported)

| # | Item | Result |
|:-:|---|:-:|
| R1 | Selvi Krishnan: failed logins followed by an IT reset; declared spouse at Ponni Pharma | ✅ Not flagged |
| R2 | Gopinath Rajendran: declared family directorship; routine month-end period close | ✅ Not flagged |
| R3 | Ponni Pharma November invoice: ERP paid date earlier than the bank payment (held payment) | ✅ Not flagged |

## Re-run

```bash
cd verito_backend
python -m scripts.eval_report --investigation <id> --out evals/results/latest.md
```
