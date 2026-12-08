"""
services/sample_case.py
-----------------------
The one-click sample case: a finished investigation (report, agent results, run history,
indexed evidence) copied into the user's account in a few seconds, with no AI calls.

  Template   a finished case owned by SAMPLE_OWNER (nobody can sign in as it), created once with
             `python -m scripts.publish_sample_case <investigation_id>`; SAMPLE_CASE_ID names it.
  User copy  its own investigation, evidence metadata, agent runs, report, run events and Qdrant
             chunks (copied just after the case opens). The original files are not copied:
             the copy reads the template's files (flagged `shared_storage`), so a sample costs
             no storage and deleting it never touches them (deletes only remove files under
             the case's own storage prefix).
"""

import asyncio
import logging

from app.core.config import get_settings
from app.core.exceptions import NotFoundException
from app.database import collections
from app.services import activity, investigation_service, vector_store
from app.services.storage import get_storage, new_key, read_evidence_bytes
from app.utils.datetime_utils import utcnow
from app.utils.id_generator import new_evidence_db_id, new_investigation_id

SAMPLE_OWNER = "usr_sample"
_PENDING: set[asyncio.Task] = set()     # background chunk copies (kept referenced until they finish)
logger = logging.getLogger(__name__)


async def clone_case(source_id: str, user_id: str, *, copy_files: bool, title: str | None = None) -> str:
    """Copy a finished case into `user_id`'s account and return the new investigation ID.

    All-or-nothing: if any part fails, whatever was already copied is removed again."""
    source = await collections.investigations().find_one({"_id": source_id})
    if not source or source.get("status") != "complete":
        raise NotFoundException("The sample case is not available.")
    new_id, now = new_investigation_id(), utcnow()
    try:
        await _copy_parts(source_id, user_id, new_id, copy_files)
    except Exception:
        await asyncio.to_thread(vector_store.delete_investigation_chunks, new_id, user_id)
        await investigation_service.delete_investigation(new_id, user_id)
        raise
    await collections.investigations().insert_one({   # the case appears only once every part is in place
        **source, "_id": new_id, "user_id": user_id, "title": title or source["title"], "pinned": False,
        "sample": not copy_files, "sample_source": None if copy_files else source_id,
        "created_at": now, "updated_at": now,
    })
    return new_id


async def _copy_parts(source_id: str, user_id: str, new_id: str, copy_files: bool) -> None:
    evidence = []
    for doc in await collections.evidence().find({"investigation_id": source_id}).to_list(length=None):
        copy = {**doc, "_id": new_evidence_db_id(), "investigation_id": new_id, "user_id": user_id}
        copy.pop("file_path", None)
        if copy_files:
            storage = get_storage()
            data = await asyncio.to_thread(read_evidence_bytes, doc)
            copy |= {"storage_backend": storage.name, "storage_key": new_key(user_id, new_id, doc["filename"])}
            await asyncio.to_thread(storage.save, copy["storage_key"], data)
            copy.pop("shared_storage", None)
        else:
            copy["shared_storage"] = True
        evidence.append(copy)

    def rehome(docs: list[dict], **extra) -> list[dict]:
        return [{**{k: v for k, v in d.items() if k != "_id"}, "investigation_id": new_id, **extra} for d in docs]

    runs = await collections.agent_runs().find({"investigation_id": source_id}).to_list(length=None)
    events = await collections.run_events().find({"investigation_id": source_id}).to_list(length=None)
    report = await collections.reports().find_one({"investigation_id": source_id})

    def chunks():
        return asyncio.to_thread(vector_store.copy_investigation_chunks, source_id, user_id, new_id)

    writes = [chunks()] if copy_files else []
    if evidence:
        writes.append(collections.evidence().insert_many(evidence))
    if runs:
        writes.append(collections.agent_runs().insert_many(
            [{**d, "_id": f"{new_id}_{d['agent_id']}"} for d in rehome(runs)]))
    if events:
        writes.append(collections.run_events().insert_many(rehome(events)))
    if report:
        writes.append(collections.reports().insert_one(rehome([report], reviews={}, changes={})[0]))
    await asyncio.gather(*writes)
    if not copy_files:          # only Ask Verito needs the chunks: open the case now, copy them right after
        task = asyncio.create_task(chunks())
        _PENDING.add(task)
        task.add_done_callback(_finished)


def _finished(task: asyncio.Task) -> None:
    _PENDING.discard(task)
    if not task.cancelled() and task.exception():
        logger.error("Copying the sample case's search index failed", exc_info=task.exception())


async def open_sample(user: dict) -> str:
    """The user's sample case — the existing copy, or a fresh one."""
    template = get_settings().sample_case_id
    if not template:
        raise NotFoundException("No sample case is configured on this server.")
    existing = await collections.investigations().find_one({"user_id": user["_id"], "sample": True})
    if existing:
        return existing["_id"]
    new_id = await clone_case(template, user["_id"], copy_files=False)
    await activity.record(new_id, activity.actor(user), "sample", "Opened the sample case.")
    return new_id
