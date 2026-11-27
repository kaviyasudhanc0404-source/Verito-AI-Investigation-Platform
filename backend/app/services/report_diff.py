"""
services/report_diff.py
-----------------------
What changed between two runs of the same case, and which analyst reviews still apply.

Finding IDs (F-01, F-02 …) are renumbered on every run, so findings are matched by a
stable key instead: their category plus their title with counts and amounts blanked
("19 purchase orders …" and "21 purchase orders …" are the same finding; identifiers
such as INV-SLS-0301 are kept). Hypotheses are matched by their statement.
"""

import re
from collections import Counter

_NUMBER = re.compile(r"(?<![\w-])\d[\d,.]*(?![\w-])")


def _key(finding: dict) -> str:
    title = _NUMBER.sub("#", str(finding.get("title", "")).lower())
    return f"{finding.get('category', '')}|{' '.join(title.split())}"


def _keyed(findings: list) -> dict[str, dict]:
    """Key → finding; repeated keys get a running suffix so every finding stays distinct."""
    seen: Counter = Counter()
    out = {}
    for finding in findings or []:
        if isinstance(finding, dict):
            key = _key(finding)
            seen[key] += 1
            out[f"{key}#{seen[key]}"] = finding
    return out


def _numbers(finding: dict) -> list[str]:
    return sorted(_NUMBER.findall(f"{finding.get('title', '')} {finding.get('detail', '')}"))


def _brief(finding: dict) -> dict:
    return {"id": finding.get("id", ""), "title": finding.get("title", ""), "severity": finding.get("severity", "")}


def _statement(hypothesis: dict) -> str:
    return " ".join(str(hypothesis.get("statement", "")).lower().split())


def diff_reports(old: dict, new: dict) -> dict:
    """Findings new / no longer reported / changed, hypothesis verdicts that flipped, files added or removed."""
    before, after = _keyed(old.get("findings")), _keyed(new.get("findings"))
    changed = []
    for key in before.keys() & after.keys():
        was, now = before[key], after[key]
        if was.get("severity") != now.get("severity"):
            note = f"priority {was.get('severity')} → {now.get('severity')}"
        elif _numbers(was) != _numbers(now):
            note = "figures updated"
        else:
            continue
        changed.append({**_brief(now), "was": was.get("severity", ""), "note": note})

    old_verdicts = {_statement(h): h for h in old.get("hypotheses") or [] if isinstance(h, dict)}
    verdicts = [
        {"id": h.get("id", ""), "statement": h.get("statement", ""),
         "was": old_verdicts[_statement(h)].get("verdict", ""), "now": h.get("verdict", "")}
        for h in new.get("hypotheses") or []
        if isinstance(h, dict) and _statement(h) in old_verdicts
        and old_verdicts[_statement(h)].get("verdict") != h.get("verdict")
    ]
    old_files = {e.get("name") for e in old.get("evidence") or [] if isinstance(e, dict)}
    new_files = {e.get("name") for e in new.get("evidence") or [] if isinstance(e, dict)}
    return {
        "since": old.get("generated_at", ""),
        "new": [_brief(after[k]) for k in after.keys() - before.keys()],
        "resolved": [_brief(before[k]) for k in before.keys() - after.keys()],
        "changed": sorted(changed, key=lambda c: c["id"]),
        "verdicts": verdicts,
        "files_added": sorted(new_files - old_files - {None}),
        "files_removed": sorted(old_files - new_files - {None}),
    }


def carry_reviews(old: dict, new: dict) -> dict:
    """Move each analyst review onto the same finding in the new report (dropping reviews of
    findings that are no longer reported), so a renumbered finding never inherits another's review."""
    reviews = old.get("reviews") or {}
    if not reviews:
        return {}
    old_ids = {f.get("id"): key for key, f in _keyed(old.get("findings")).items()}
    new_ids = {key: f.get("id") for key, f in _keyed(new.get("findings")).items()}
    carried = {}
    for finding_id, review in reviews.items():
        target = new_ids.get(old_ids.get(finding_id, ""))
        if target:
            carried[target] = review
    return carried
