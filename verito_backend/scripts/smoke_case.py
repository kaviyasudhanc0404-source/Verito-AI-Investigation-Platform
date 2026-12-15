"""
scripts/smoke_case.py
---------------------
End-to-end smoke test: create a case, upload a folder of evidence through the real
storage layer, run the orchestrator with the live LLM / vision / vector services,
print the orchestrator's decisions, and score the report with the Accuracy Scorecard.
The case title, the brief and the answer key come from the key file.

    cd verito_backend
    python -m scripts.smoke_case <case folder> --key evals/nke_payment_diversion_case.json --keep
    python -m scripts.smoke_case <case folder> --key evals/tmh_procurement_case.json --out evals/results/latest.md

  --key     answer key (JSON with name, case_title, brief, facts, red_herrings)
  --keep    keep the case so it can be opened in the app (default: delete it afterwards)
  --email   owner account (default: the oldest user)
"""

from __future__ import annotations

import argparse
import asyncio
import json
import sys
import time
from pathlib import Path

from app.database import collections
from app.database.mongodb import connect, disconnect, ensure_indexes
from app.services import investigation_service, vector_store
from app.services.evidence_service import store_upload
from app.services.report_service import get_report
from app.utils.file_detector import is_supported
from app.workflows.pipeline import run_investigation_pipeline
from scripts.eval_report import BACKEND, markdown, score

async def main(folder: Path, key_path: Path, email: str | None, keep: bool, out: Path | None) -> None:
    key = json.loads(key_path.read_text(encoding="utf-8"))
    title, brief = f"[Smoke test] {key['case_title']}", key["brief"]
    await connect()
    await ensure_indexes()
    try:
        users = collections.users()
        user = await (users.find_one({"email": email}) if email else users.find_one(sort=[("created_at", 1)]))
        if not user:
            raise SystemExit("No user found — sign up in the app first, or pass --email.")
        inv = await investigation_service.create_investigation(user["_id"], title, brief)
        print(f"Case {inv['_id']} for user {user['_id']}")
        files = [p for p in sorted(folder.iterdir()) if p.is_file() and is_supported(p.name)]
        for path in files:
            await store_upload(file_bytes=path.read_bytes(), filename=path.name, user_id=user["_id"],
                               investigation_id=inv["_id"])
        print(f"Uploaded {len(files)} files\n")

        started = time.perf_counter()

        async def emit(event: str, payload: dict) -> None:
            stamp = f"{time.perf_counter() - started:6.0f}s"
            if event == "orchestrator_decision":
                print(f"{stamp}  ◆ {payload['text']}")
            elif event in {"agent_started", "agent_completed", "agent_completed_with_warnings",
                           "agent_completed_with_fallback", "agent_skipped", "agent_failed", "agent_blocked"}:
                extra = payload.get("reason") or payload.get("error") or ""
                print(f"{stamp}  {event.replace('agent_', ''):28} {payload['agent_id']:10} {extra}")
            elif event == "budget" and payload:
                print(f"{stamp}  budget: {payload.get('used', 0):,} / {payload.get('limit', 0):,} tokens "
                      f"({payload.get('cached', 0)} cached)")

        status = await run_investigation_pipeline(inv["_id"], user["_id"], brief, emit)
        print(f"\nRun finished: {status} in {time.perf_counter() - started:.0f}s")
        report = await get_report(inv["_id"])
        if report:
            report.pop("_id", None)
            result = score(report, key)
            text = markdown(result)
            print("\n" + text)
            if out:
                out.parent.mkdir(parents=True, exist_ok=True)
                out.write_text(text, encoding="utf-8")
                out.with_suffix(".json").write_text(json.dumps(result, indent=2, ensure_ascii=False), encoding="utf-8")
        if not keep:
            await asyncio.to_thread(vector_store.delete_investigation_chunks, inv["_id"], user["_id"])
            await investigation_service.delete_investigation(inv["_id"], user["_id"])
            print("Smoke-test case deleted (use --keep to keep it).")
        else:
            print(f"Kept: open the app and select “{title}” ({inv['_id']}).")
    finally:
        await disconnect()


if __name__ == "__main__":
    sys.stdout.reconfigure(encoding="utf-8")
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("folder", type=Path)
    parser.add_argument("--key", type=Path, default=BACKEND / "evals" / "nke_payment_diversion_case.json")
    parser.add_argument("--email")
    parser.add_argument("--keep", action="store_true")
    parser.add_argument("--out", type=Path)
    args = parser.parse_args()
    asyncio.run(main(args.folder, args.key, args.email, args.keep, args.out))
