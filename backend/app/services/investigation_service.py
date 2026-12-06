"""
services/investigation_service.py
-----------------------------------
CRUD operations for investigations in MongoDB.
"""

import asyncio
import shutil
from pathlib import Path
from typing import Optional

from pymongo import ReturnDocument

from app.core.config import get_settings
from app.core.exceptions import ServiceException
from app.database import collections
from app.utils.id_generator import new_investigation_id
from app.utils.datetime_utils import utcnow

settings = get_settings()


async def create_investigation(
    user_id: str,
    title: str,
    prompt: str,
    title_auto: bool = False,
) -> dict:
    """Insert a new investigation and return the document. `title_auto`: the analyst gave no
    title, so the finished report's title replaces this provisional one."""
    now = utcnow()
    doc = {
        "_id": new_investigation_id(),
        "user_id": user_id,
        "title": title,
        "title_auto": title_auto,
        "prompt": prompt,
        "status": "draft",                 # nothing runs until the analyst starts the investigation
        "pinned": False,
        "created_at": now,
        "updated_at": now,
    }
    await collections.investigations().insert_one(doc)
    return doc


async def get_investigation(investigation_id: str) -> Optional[dict]:
    """Fetch a single investigation by ID."""
    return await collections.investigations().find_one({"_id": investigation_id})


async def list_user_investigations(user_id: str) -> list[dict]:
    """Return all investigations for a user, newest first."""
    cursor = collections.investigations().find(
        {"user_id": user_id},
        sort=[("pinned", -1), ("created_at", -1)],
    )
    return await cursor.to_list(length=None)


async def update_investigation(
    investigation_id: str,
    *,
    title: str | None = None,
    pinned: bool | None = None,
    prompt: str | None = None,
    title_auto: bool = False,
) -> Optional[dict]:
    """Update editable investigation metadata and return the updated document.
    `title_auto` marks a title Verito chose; any other new title is the analyst's own and stays."""
    updates: dict = {"updated_at": utcnow()}
    if title is not None:
        updates["title"] = title
        updates["title_auto"] = title_auto
    if pinned is not None:
        updates["pinned"] = pinned
    if prompt is not None:
        updates["prompt"] = prompt.strip()[:4000]

    return await collections.investigations().find_one_and_update(
        {"_id": investigation_id},
        {"$set": updates},
        return_document=ReturnDocument.AFTER,
    )


async def update_investigation_status(
    investigation_id: str,
    status: str,
) -> None:
    """Update the status field of an investigation."""
    await collections.investigations().update_one(
        {"_id": investigation_id},
        {"$set": {"status": status, "updated_at": utcnow()}},
    )


def _delete_investigation_uploads(user_id: str, investigation_id: str, evidence_docs: list[dict]) -> None:
    """Remove files saved by older versions under UPLOAD_DIR, staying inside that folder."""
    upload_root = Path(settings.upload_dir).resolve()
    investigation_dir = (upload_root / user_id / investigation_id).resolve()

    if upload_root in investigation_dir.parents and investigation_dir.exists():
        shutil.rmtree(investigation_dir)
        return

    for ev in evidence_docs:
        raw_path = ev.get("file_path")
        if not raw_path:
            continue
        path = Path(raw_path).resolve()
        if upload_root in path.parents and path.exists() and path.is_file():
            path.unlink()


async def _delete_stored_files(user_id: str, investigation_id: str, evidence_docs: list[dict]) -> None:
    from app.services.evidence_service import delete_case_files

    try:
        await delete_case_files(user_id, investigation_id)
    except Exception as exc:
        # Keep the MongoDB records so the delete can be retried instead of orphaning files in the bucket.
        raise ServiceException("Could not delete this case's files from storage. Nothing else was removed; "
                               "please retry.") from exc
    _delete_investigation_uploads(user_id, investigation_id, evidence_docs)


async def delete_case(inv: dict) -> None:
    """
    Delete a case everywhere: its Qdrant vectors first (if that fails nothing else is removed,
    so the delete can be retried without orphaning vectors), then its files and records.
    Used by the case's own delete and by account deletion.
    """
    from app.services import vector_store

    try:
        await asyncio.to_thread(vector_store.delete_investigation_chunks, inv["_id"], inv["user_id"])
    except Exception as exc:
        raise ServiceException(
            "Could not delete this investigation's Qdrant chunks. No records were removed; please retry."
        ) from exc
    await delete_investigation(inv["_id"], inv["user_id"])


async def delete_investigation(investigation_id: str, user_id: str) -> None:
    """
    Permanently delete one user's investigation and everything stored for it.

      Backblaze B2 / local disk  original evidence files (every stored version)
      MongoDB                    investigation, evidence text, agent runs, run events,
                                 report, chat history, cached AI answers for the case,
                                 its read-only links and its activity log

    Stored files go first: if the bucket cannot be reached nothing else is removed, so the
    delete can be retried. The API route verifies ownership and deletes the Qdrant chunks
    before this runs.
    """
    evidence_docs = await collections.evidence().find(
        {"investigation_id": investigation_id, "user_id": user_id}
    ).to_list(length=None)
    await _delete_stored_files(user_id, investigation_id, evidence_docs)

    await collections.investigations().delete_one({"_id": investigation_id, "user_id": user_id})
    await collections.run_events().delete_many({"investigation_id": investigation_id})
    await collections.evidence().delete_many(
        {"investigation_id": investigation_id, "user_id": user_id}
    )
    await collections.agent_runs().delete_many({"investigation_id": investigation_id})
    await collections.reports().delete_many({"investigation_id": investigation_id})
    await collections.chat_messages().delete_many(
        {"investigation_id": investigation_id, "user_id": user_id}
    )
    await collections.llm_cache().delete_many({"investigation_id": investigation_id})
    await collections.shares().delete_many({"investigation_id": investigation_id})
    await collections.activity().delete_many({"investigation_id": investigation_id})
