"""
scripts/publish_sample_case.py
------------------------------
Publish a finished case as the one-click sample case ("Try a sample case" in the app).

    cd verito_backend
    python -m scripts.publish_sample_case <investigation_id> [--title "Sample · Hospital procurement review"]

Copies the case — original files into the configured storage, report, agent results, run
history and indexed chunks — into a template owned by no user, removes the previous
template when no user's sample copy still reads its files, and prints the SAMPLE_CASE_ID to set (verito_backend/.env locally, `fastapi cloud env
set SAMPLE_CASE_ID …` in production). Users then get their own copy in seconds, with no AI calls.
"""

from __future__ import annotations

import argparse
import asyncio
import sys

from app.core.config import get_settings
from app.database import collections
from app.database.mongodb import connect, disconnect, ensure_indexes
from app.services import investigation_service, vector_store
from app.services.sample_case import SAMPLE_OWNER, clone_case


async def main(source_id: str, title: str) -> None:
    await connect()
    await ensure_indexes()
    try:
        template = await clone_case(source_id, SAMPLE_OWNER, copy_files=True, title=title)
        old = get_settings().sample_case_id
        if old and old != template and await collections.investigations().find_one({"_id": old, "user_id": SAMPLE_OWNER}):
            in_use = await collections.investigations().count_documents({"sample_source": old})
            if in_use:      # users' sample copies read its files — keep it
                print(f"kept the previous template {old}: {in_use} user sample case(s) still use its files")
            else:
                await asyncio.to_thread(vector_store.delete_investigation_chunks, old, SAMPLE_OWNER)
                await investigation_service.delete_investigation(old, SAMPLE_OWNER)
                print(f"removed the previous template {old}")
        print(f"✅ sample template ready: {template}\n\nSet it on the server:\n  SAMPLE_CASE_ID={template}")
    finally:
        await disconnect()


if __name__ == "__main__":
    sys.stdout.reconfigure(encoding="utf-8")
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("investigation_id")
    parser.add_argument("--title", default="Sample case · Hospital procurement review")
    args = parser.parse_args()
    asyncio.run(main(args.investigation_id, args.title))
