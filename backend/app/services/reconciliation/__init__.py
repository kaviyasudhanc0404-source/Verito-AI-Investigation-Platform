"""
services/reconciliation
-----------------------
Rule-based cross-checks over the case model ("red flags").

    observations = find_observations(case)      # numbered F-01, F-02 … most severe first
    adapters_used(case)                         # names of the domain adapters that applied

Rules are grouped into domain adapters that run only when their kind of data is
present, plus generic core checks that run on every case:

  procurement.py      purchase orders, invoices, payments, vendor onboarding
  communications.py   calls, chats and emails around actions
  access.py           sign-in and activity logs
  core.py             conflicting values, duplicates, chronology, missing records

Adapters run first; the core checks skip anything an adapter observation already
explains, so the same issue is never reported twice.
"""

from __future__ import annotations

import logging

from app.services.case_model import Case
from app.services.reconciliation import access, communications, core, documents, procurement, relationships
from app.services.reconciliation.base import SEVERITY_CRITERIA, SEVERITY_ORDER, Observation

ADAPTERS = (procurement, communications, access, relationships, documents)

__all__ = ["ADAPTERS", "SEVERITY_CRITERIA", "Observation", "adapters_used", "find_observations"]


logger = logging.getLogger(__name__)

# Which adapter rules already report the problem a core check would raise for the same records.
_EXPLAINED_BY: dict[str, set[str]] = {
    "chronology": {"procurement.payment_before_documents"},
    "conflicting_values": {"procurement.payment_date_mismatch"},
    "amount_mismatch": set(),
    "duplicate_entries": set(),
    "missing_counterparts": set(),
}


def adapters_used(case: Case) -> list[str]:
    return [adapter.NAME for adapter in ADAPTERS if _applies(adapter, case)]


def find_observations(case: Case, errors: list[str] | None = None) -> list[Observation]:
    """Run every applicable rule. A rule that fails on unexpected data is skipped and named in
    `errors`; it never stops the other rules (or the pipeline)."""
    errors = errors if errors is not None else []
    found = [o for adapter in ADAPTERS if _applies(adapter, case)
             for rule in adapter.RULES for o in _run(rule, errors, case)]
    adapter_found = list(found)
    for rule in core.RULES:
        # A core check is suppressed only by adapter observations about the same kind of problem — a broad
        # pattern (e.g. fast payments) that happens to cite the same rows must not hide a duplicate payment.
        related = _EXPLAINED_BY.get(rule.__name__.lstrip("_"), set())
        covered = [o.record_keys for o in adapter_found if o.rule in related]
        found += _run(rule, errors, case, covered)
    found.sort(key=lambda o: SEVERITY_ORDER.get(o.severity, 3))
    for number, observation in enumerate(found, start=1):
        observation.id = f"F-{number:02d}"
    return found


def _applies(adapter, case: Case) -> bool:
    try:
        return bool(adapter.applies(case))
    except Exception:
        logger.exception("Adapter %s could not decide whether it applies", adapter.NAME)
        return False


def _run(rule, errors: list[str], *args) -> list[Observation]:
    try:
        return list(rule(*args))
    except Exception as exc:
        name = f"{rule.__module__.rsplit('.', 1)[-1]}.{rule.__name__.lstrip('_')}"
        logger.exception("Reconciliation rule %s failed", name)
        errors.append(f"{name}: {exc.__class__.__name__}: {' '.join(str(exc).split())[:160]}")
        return []
