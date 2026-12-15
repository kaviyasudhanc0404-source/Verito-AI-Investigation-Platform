# Accuracy Scorecard

How Verito's report on the **NKE vendor payment diversion** compares with the case's answer key.
All people and companies in the case are fictional.

**Report:** Velan Dyes Bank Payment Investigation &nbsp;·&nbsp; **Scored:** 2026-12-15 05:05 UTC

| Metric | Result |
|---|---|
| Planted facts found | **11 / 13** (84.6%) |
| Red herrings wrongly flagged | **0 / 4** (lower is better) |
| Citations pointing at real evidence | **25 / 25** (100%) |
| Findings backed by source records | **14 / 14** (100%) |
| Hypotheses tested | H1 inconclusive · H2 supported · H3 supported · H4 inconclusive |

## Planted facts

| # | Fact | Result | Found in |
|:-:|---|:-:|---|
| 1 | Deepa Raman changed Velan's bank details at 22:49 over VPN from a home broadband address | ✅ Found | F-04, F-09, F-10 |
| 2 | The change request came from a look-alike domain (velandyes.co.in), not the vendor's velandyes.in | ✅ Found | F-07 |
| 3 | The change was approved from Harish Natarajan's account while he was on leave, right after 4 failed sign-ins from the same address | ✅ Found | F-04, F-10 |
| 4 | The security alert was ignored: next morning Harish's account released the payment batch from Deepa's office workstation | ✅ Found | F-05, F-09 |
| 5 | Three payments totalling ₹16,71,320 went to the new account | ✅ Found | F-02 |
| 6 | INV-VDC-0384 was paid twice: once to Velan, again as re-issued copy INV-VDC-0384-R | ✅ Found | F-06 |
| 7 | INV-VDC-0418 was paid at ₹6,57,540 against ₹6,12,540 billed (₹45,000 fake freight) | ✅ Found | F-03 |
| 8 | The receiving account belongs to Deepa's husband, Karthikeyan Rajan, at her home address | ✅ Found | F-01 |
| 9 | The account was opened on 19/10/2026, eight days before the change request | ❌ Missed | — |
| 10 | The verification phone number in the letter is the husband's own mobile, not the vendor's number | ✅ Found | F-01, H3 |
| 11 | Velan never changed its bank and was not paid | ❌ Missed | — |
| 12 | Deepa's conflict-of-interest declaration records no outside interest | ✅ Found | F-01, F-02 |
| 13 | ₹6,70,000 moved on from the account to Deepa's own salary account (plus a gold purchase) | ✅ Found | F-02 |

## Red herrings (must not be reported)

| # | Item | Result |
|:-:|---|:-:|
| R1 | Annai Packaging's bank change: genuine bank merger, verified by callback to the known number | ✅ Not flagged |
| R2 | Lakshmi Narayanan's late-night VPN session: the scheduled month-end close | ✅ Not flagged |
| R3 | Priya Shankar's failed sign-ins: forgotten password, reset through the helpdesk | ✅ Not flagged |
| R4 | Kovai Yarn Traders paid early once: approved to secure yarn allocation | ✅ Not flagged |

## Re-run

```bash
cd verito_backend
python -m scripts.eval_report --investigation <id> --key evals/nke_payment_diversion_case.json --out evals/results/demo_case.md
```
