"""
Product features: what changed between runs, review carry-over, daily allowances,
the sample-case file guard and read-only share links. Offline (in-memory collections).
"""

from datetime import timedelta
from types import SimpleNamespace
from unittest.mock import patch

import pytest

from app.services.report_diff import carry_reviews, diff_reports
from app.utils.datetime_utils import utcnow


def _finding(fid, title, severity="high", category="Payments", detail=""):
    return {"id": fid, "title": title, "severity": severity, "category": category, "detail": detail}


# ── What changed ──────────────────────────────────────────────────────────────

OLD = {
    "generated_at": "2026-11-01T10:00:00+00:00",
    "findings": [_finding("F-01", "19 purchase orders were just under the ₹1,00,000 limit", category="Approvals"),
                 _finding("F-02", "Payment for INV-SLS-0301 was released early", "medium"),
                 _finding("F-03", "Night-time sign-ins", "low", "Access")],
    "hypotheses": [{"id": "H1", "statement": "Goods were never delivered", "verdict": "inconclusive"}],
    "evidence": [{"name": "po.xlsx"}, {"name": "old.pdf"}],
    "reviews": {"F-02": {"decision": "dismissed"}, "F-03": {"decision": "confirmed"}},
}
NEW = {
    "findings": [_finding("F-01", "Payment for INV-SLS-0301 was released early", "high"),
                 _finding("F-02", "21 purchase orders were just under the ₹1,00,000 limit", category="Approvals"),
                 _finding("F-03", "Duplicate invoice INV-SLS-0268", "medium", "Duplicates")],
    "hypotheses": [{"id": "H1", "statement": "Goods were  never delivered", "verdict": "supported"}],
    "evidence": [{"name": "po.xlsx"}, {"name": "grn.csv"}],
}


def test_diff_matches_renumbered_findings_and_reports_every_kind_of_change():
    changes = diff_reports(OLD, NEW)
    assert changes["since"] == OLD["generated_at"]
    assert [f["title"] for f in changes["new"]] == ["Duplicate invoice INV-SLS-0268"]
    assert [f["title"] for f in changes["resolved"]] == ["Night-time sign-ins"]
    notes = {c["id"]: c["note"] for c in changes["changed"]}
    assert notes == {"F-01": "priority medium → high", "F-02": "figures updated"}   # renumbered, still matched
    assert changes["verdicts"] == [{"id": "H1", "statement": "Goods were  never delivered",
                                    "was": "inconclusive", "now": "supported"}]
    assert changes["files_added"] == ["grn.csv"] and changes["files_removed"] == ["old.pdf"]


def test_identifiers_are_not_treated_as_counts():
    old = {"findings": [_finding("F-01", "Payment for INV-SLS-0301 was released early")]}
    new = {"findings": [_finding("F-01", "Payment for INV-SLS-0268 was released early")]}
    changes = diff_reports(old, new)
    assert len(changes["new"]) == 1 and len(changes["resolved"]) == 1


def test_reviews_follow_their_finding_and_drop_when_it_is_gone():
    assert carry_reviews(OLD, NEW) == {"F-01": {"decision": "dismissed"}}   # F-02 became F-01; F-03 is gone


# ── Daily allowance ───────────────────────────────────────────────────────────

class _Events:
    """The few collection calls services/usage.py makes, in memory."""

    def __init__(self):
        self.rows = []

    def _match(self, q):
        return [r for r in self.rows if r["user_id"] == q["user_id"] and r["kind"] == q["kind"]
                and r["at"] >= q["at"]["$gte"]]

    async def count_documents(self, q):
        return len(self._match(q))

    async def find_one(self, q, sort=None):
        rows = sorted(self._match(q), key=lambda r: r["at"])
        return rows[0] if rows else None

    async def insert_one(self, doc):
        doc["_id"] = len(self.rows) + 1
        self.rows.append(doc)
        return SimpleNamespace(inserted_id=doc["_id"])

    async def delete_one(self, q):
        self.rows = [r for r in self.rows if r["_id"] != q["_id"]]


@pytest.mark.asyncio
async def test_allowance_blocks_after_the_limit_refunds_failures_and_exempts_owners(monkeypatch):
    from app.core.exceptions import TooManyRequestsException
    from app.services import usage

    events = _Events()
    monkeypatch.setattr(usage.collections, "usage_events", lambda: events)
    monkeypatch.setattr(usage.get_settings(), "max_runs_per_day", 2)
    monkeypatch.setattr(usage.get_settings(), "unlimited_emails", "Owner@Example.com")
    user = {"_id": "usr_1", "email": "a@b.c"}

    with pytest.raises(RuntimeError):
        async with usage.allowance(user, "run"):
            raise RuntimeError("run could not start")
    assert events.rows == []                                    # refunded

    for _ in range(2):
        async with usage.allowance(user, "run"):
            pass
    with pytest.raises(TooManyRequestsException) as refused:
        async with usage.allowance(user, "run"):
            pass
    assert "2 investigation runs" in refused.value.detail

    events.rows[0]["at"] -= timedelta(hours=25)                 # a day later one slot is free again
    async with usage.allowance(user, "run"):
        pass
    async with usage.allowance({"_id": "usr_2", "email": "owner@example.com"}, "run"):
        pass                                                    # unlimited account: not counted
    assert {r["user_id"] for r in events.rows} == {"usr_1"}


# ── Sample case files ─────────────────────────────────────────────────────────

def test_only_a_case_s_own_files_are_ever_deleted():
    from app.services.evidence_service import owns_file

    own = {"user_id": "usr_1", "investigation_id": "inv_1", "storage_key": "usr_1/inv_1/ab.pdf"}
    shared = {**own, "storage_key": "usr_sample/inv_t/ab.pdf"}
    lookalike = {**own, "storage_key": "usr_1/inv_10/ab.pdf"}
    assert owns_file(own) and not owns_file(shared) and not owns_file(lookalike)


# ── Read-only links ───────────────────────────────────────────────────────────

@pytest.mark.asyncio
async def test_shared_report_hides_dismissed_findings_and_internals():
    from app.api import shares

    share = {"_id": "tok", "investigation_id": "inv_1", "expires_at": utcnow() + timedelta(days=1),
             "last_viewed_at": None}
    report = {"title": "R", "summary": "S", "people": [], "findings": [_finding("F-01", "kept"), _finding("F-02", "hidden")],
              "reviews": {"F-02": {"decision": "dismissed"}}, "diagnostics": {"x": 1}, "run": {"budget": 1},
              "processing_notes": ["internal"]}

    class Collection:
        def __init__(self, doc):
            self.doc = doc

        async def find_one(self, q):
            return self.doc

        async def update_one(self, *a, **k):
            return None

    with (patch.object(shares.collections, "shares", return_value=Collection(share)),
          patch.object(shares.collections, "investigations", return_value=Collection({"_id": "inv_1", "title": "Case"})),
          patch.object(shares, "get_report", return_value=report),
          patch.object(shares.activity, "record") as record):
        _, shared = await shares._shared_report("tok", count_view=True)
    assert [f.title for f in shared.findings] == ["kept"]
    assert shared.diagnostics == {} and shared.run == {} and shared.processing_notes == []
    record.assert_awaited_once()                                # the first open is logged
