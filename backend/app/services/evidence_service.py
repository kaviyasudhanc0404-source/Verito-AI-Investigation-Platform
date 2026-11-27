"""
services/evidence_service.py
------------------------------
Store uploaded evidence files and their metadata.

The original file goes to the configured storage backend (services/storage.py);
MongoDB keeps the metadata, including a SHA-256 fingerprint so anyone can later
prove the file analysed is the file that was uploaded. Parsing, cleaning,
chunking and embedding are owned by the Evidence Collector agent so their
progress can be streamed to the frontend.
"""

import asyncio
import hashlib
import mimetypes

from pymongo import ReturnDocument

from app.core.config import get_settings
from app.core.exceptions import BadRequestException
from app.database import collections
from app.services.storage import get_storage, new_key
from app.services.usage import stored_bytes
from app.utils.datetime_utils import utcnow
from app.utils.file_detector import detect_file_type, detect_kind
from app.utils.id_generator import format_evidence_id, new_evidence_db_id


async def _next_evidence_number(investigation_id: str) -> int:
    """Atomically allocate the next evidence number (E-001, E-002, …).

    Never reuses a number, even after deletions or concurrent uploads. Older
    investigations without a counter start after their highest existing ID.
    """
    existing = await collections.evidence().find(
        {"investigation_id": investigation_id}, {"evidence_id": 1}
    ).to_list(length=None)
    highest = max((int(doc["evidence_id"].split("-")[-1]) for doc in existing), default=0)
    inv = await collections.investigations().find_one_and_update(
        {"_id": investigation_id},
        [{"$set": {"evidence_seq": {"$add": [{"$max": [{"$ifNull": ["$evidence_seq", 0]}, highest]}, 1]}}}],
        return_document=ReturnDocument.AFTER,
    )
    return int(inv["evidence_seq"])


async def check_quota(user_id: str, investigation_id: str, incoming_bytes: int) -> None:
    """Keep each case and each account within its storage limit (protects the free storage plan)."""
    settings = get_settings()
    if await stored_bytes(user_id, investigation_id) + incoming_bytes > settings.max_case_upload_mb * 1024 * 1024:
        raise BadRequestException(
            f"This case would exceed its {settings.max_case_upload_mb} MB evidence limit. "
            "Remove some files or start a new case."
        )
    if await stored_bytes(user_id) + incoming_bytes > settings.max_user_storage_mb * 1024 * 1024:
        raise BadRequestException(
            f"Your account would exceed its {settings.max_user_storage_mb} MB storage limit. "
            "Delete cases you no longer need to free space."
        )


def owns_file(doc: dict) -> bool:
    """True when the stored original belongs to this case (sample cases share the template's files)."""
    return bool(doc.get("storage_key", "").startswith(f"{doc['user_id']}/{doc['investigation_id']}/"))


async def store_upload(*, file_bytes: bytes, filename: str, user_id: str, investigation_id: str) -> dict:
    """Save one uploaded file to storage and register it. Returns the evidence document."""
    storage = get_storage()
    key = new_key(user_id, investigation_id, filename)
    content_type = mimetypes.guess_type(filename)[0] or "application/octet-stream"
    await asyncio.to_thread(storage.save, key, file_bytes, content_type)
    doc = {
        "_id": new_evidence_db_id(),
        "investigation_id": investigation_id,
        "user_id": user_id,
        "evidence_id": format_evidence_id(await _next_evidence_number(investigation_id)),
        "filename": filename,
        "kind": detect_kind(filename),
        "file_type": detect_file_type(filename),
        "storage_backend": storage.name,
        "storage_key": key,
        "sha256": hashlib.sha256(file_bytes).hexdigest(),
        "size_bytes": len(file_bytes),
        "content": "",
        "created_at": utcnow(),
    }
    await collections.evidence().insert_one(doc)
    return doc


async def get_evidence_for_investigation(investigation_id: str) -> list[dict]:
    """All evidence documents of an investigation, oldest first."""
    return await collections.evidence().find(
        {"investigation_id": investigation_id}, sort=[("created_at", 1)]
    ).to_list(length=None)


async def delete_case_files(user_id: str, investigation_id: str) -> None:
    """Remove every stored original file of one investigation."""
    await asyncio.to_thread(get_storage().delete_prefix, f"{user_id}/{investigation_id}")
