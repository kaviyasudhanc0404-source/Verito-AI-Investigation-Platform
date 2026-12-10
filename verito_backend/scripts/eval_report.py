"""
scripts/eval_report.py
----------------------
Accuracy Scorecard — score a finished Verito report against a ground-truth case.

    # a report downloaded from the app (Report → JSON)
    python -m scripts.eval_report --report ~/Downloads/verito-report.json

    # or straight from MongoDB
    python -m scripts.eval_report --investigation inv_53844d94

    options: --key evals/tmh_procurement_case.json   --out evals/results/latest.md

Metrics
  recall          ground-truth facts found in the reported findings or supported hypotheses
  false positives red herrings named in a high/medium finding (lower is better)
  citation validity every evidence ID cited by a finding / hypothesis exists in the case
  grounding       findings that carry at least one source record or excerpt

Never upload the answer key as evidence: the scorecard is only meaningful when the
agents have not seen it.
"""

from __future__ import annotations

import argparse
import asyncio
import json
import re
import sys
from datetime import datetime, timezone
from pathlib import Path

BACKEND = Path(__file__).resolve().parents[1]


def _norm(text: str) -> str:
    return " ".join(str(text or "").lower().split())


def _texts(report: dict) -> tuple[list[tuple[str, str, str, str]], list[dict]]:
    """(label, severity, full text, headline) for every reported finding and supported hypothesis; and the
    findings. The headline (title + detail) is what a finding is ABOUT; the full text adds its quoted records."""
    reviews = report.get("reviews") or {}
    findings = [f for f in report.get("findings", []) if isinstance(f, dict)
                and (reviews.get(f.get("id")) or {}).get("decision") != "dismissed"]
    items = []
    for f in findings:
        excerpts = " ".join(x.get("text", "") for x in f.get("excerpts", []))
        items.append((f.get("id", "?"), f.get("severity", "low"),
                      _norm(" ".join([f.get("title", ""), f.get("detail", ""), f.get("why", ""), excerpts,
                                      (f.get("calculation") or {}).get("text", "")])),
                      _norm(f"{f.get('title', '')} {f.get('detail', '')}")))
    for h in report.get("hypotheses", []) or []:
        if h.get("verdict") == "supported":
            quotes = " ".join(c.get("text", c.get("quote", "")) for c in h.get("citations", []))
            items.append((h.get("id", "H?"), "hypothesis",
                          _norm(f"{h.get('statement', '')} {h.get('summary', '')} {quotes}"),
                          _norm(h.get("statement", ""))))
    return items, findings


def score(report: dict, key: dict) -> dict:
    items, findings = _texts(report)
    facts = []
    for fact in key["facts"]:
        hits = sorted({label for label, _, text, _ in items
                       for alternative in fact["any"] if all(term.lower() in text for term in alternative)})
        facts.append({"id": fact["id"], "fact": fact["fact"], "found": bool(hits), "matched_by": hits})

    false_positives = []
    for herring in key.get("red_herrings", []):
        # a red herring is flagged only when a high/medium finding is ABOUT it (named in its title or detail),
        # not when the name merely appears inside a quoted source record
        flagged = [label for label, severity, _, headline in items
                   if severity in {"high", "medium"} and any(name in headline for name in herring["names"])]
        false_positives.append({"id": herring["id"], "what": herring["what"], "flagged_by": flagged})

    known = {e.get("id") for e in report.get("evidence", []) if isinstance(e, dict)}
    cited = [r for f in findings for r in f.get("refs", [])] + \
            [c.get("ref") for h in report.get("hypotheses", []) or [] for c in h.get("citations", [])]
    valid = [r for r in cited if not known or r in known]
    grounded = [f for f in findings if f.get("records") or f.get("excerpts")]

    found = sum(f["found"] for f in facts)
    flagged = sum(bool(fp["flagged_by"]) for fp in false_positives)
    return {
        "case": key["name"],
        "report_title": report.get("title", ""),
        "scored_at": datetime.now(timezone.utc).isoformat(timespec="seconds"),
        "recall": {"found": found, "total": len(facts), "pct": round(100 * found / max(len(facts), 1), 1)},
        "false_positives": {"flagged": flagged, "total": len(false_positives)},
        "citation_validity": {"valid": len(valid), "total": len(cited),
                              "pct": round(100 * len(valid) / max(len(cited), 1), 1)},
        "grounding": {"grounded": len(grounded), "total": len(findings),
                      "pct": round(100 * len(grounded) / max(len(findings), 1), 1)},
        "facts": facts,
        "red_herrings": false_positives,
        "hypotheses": [{"id": h.get("id"), "verdict": h.get("verdict")} for h in report.get("hypotheses", []) or []],
    }


def markdown(result: dict) -> str:
    """The scorecard as a short, readable Markdown page (evals/results/latest.md)."""
    r, fp, cv, gr = result["recall"], result["false_positives"], result["citation_validity"], result["grounding"]
    scored = result["scored_at"].replace("T", " ")[:16] + " UTC"

    def pct(value: float) -> str:  # 73.3 → "73.3%", 100.0 → "100%"
        return f"{value:g}%"

    lines = [
        "# Accuracy Scorecard",
        "",
        f"How Verito's report on the **{result['case']}** compares with the case's answer key.",
        "All people and companies in the case are fictional.",
        "",
        f"**Report:** {result['report_title']} &nbsp;·&nbsp; **Scored:** {scored}",
        "",
        "| Metric | Result |",
        "|---|---|",
        f"| Planted facts found | **{r['found']} / {r['total']}** ({pct(r['pct'])}) |",
        f"| Red herrings wrongly flagged | **{fp['flagged']} / {fp['total']}** (lower is better) |",
        f"| Citations pointing at real evidence | **{cv['valid']} / {cv['total']}** ({pct(cv['pct'])}) |",
        f"| Findings backed by source records | **{gr['grounded']} / {gr['total']}** ({pct(gr['pct'])}) |",
    ]
    if result["hypotheses"]:
        verdicts = " · ".join(f"{h['id']} {h['verdict']}" for h in result["hypotheses"])
        lines.append(f"| Hypotheses tested | {verdicts} |")
    lines += ["", "## Planted facts", "", "| # | Fact | Result | Found in |", "|:-:|---|:-:|---|"]
    lines += [f"| {f['id']} | {f['fact']} | {'✅ Found' if f['found'] else '❌ Missed'} | "
              f"{', '.join(f['matched_by']) or '—'} |" for f in result["facts"]]
    lines += ["", "## Red herrings (must not be reported)", "", "| # | Item | Result |", "|:-:|---|:-:|"]
    lines += [f"| {h['id']} | {h['what']} | "
              f"{'❌ Flagged in ' + ', '.join(h['flagged_by']) if h['flagged_by'] else '✅ Not flagged'} |"
              for h in result["red_herrings"]]
    lines += [
        "", "## Re-run", "",
        "```bash",
        "cd verito_backend",
        "python -m scripts.eval_report --investigation <id> --out evals/results/latest.md",
        "```",
    ]
    return "\n".join(lines) + "\n"


async def _from_mongo(investigation_id: str) -> dict:
    sys.path.insert(0, str(BACKEND))
    from app.database.mongodb import connect, disconnect
    from app.services.report_service import get_report

    await connect()
    try:
        report = await get_report(investigation_id)
    finally:
        await disconnect()
    if not report:
        raise SystemExit(f"No report found for {investigation_id}.")
    report.pop("_id", None)
    return report


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    source = parser.add_mutually_exclusive_group(required=True)
    source.add_argument("--report", type=Path, help="report JSON exported from the app")
    source.add_argument("--investigation", help="investigation ID to read from MongoDB")
    parser.add_argument("--key", type=Path, default=BACKEND / "evals" / "tmh_procurement_case.json")
    parser.add_argument("--out", type=Path, help="write the scorecard (Markdown) here; a .json copy is written next to it")
    args = parser.parse_args()

    report = json.loads(args.report.read_text(encoding="utf-8")) if args.report \
        else asyncio.run(_from_mongo(args.investigation))
    result = score(report, json.loads(args.key.read_text(encoding="utf-8")))
    text = markdown(result)
    sys.stdout.reconfigure(encoding="utf-8")
    print(text)
    if args.out:
        args.out.parent.mkdir(parents=True, exist_ok=True)
        args.out.write_text(text, encoding="utf-8")
        args.out.with_suffix(".json").write_text(json.dumps(result, indent=2, ensure_ascii=False), encoding="utf-8")
        print(f"Saved {args.out} and {args.out.with_suffix('.json').name}")


if __name__ == "__main__":
    main()
