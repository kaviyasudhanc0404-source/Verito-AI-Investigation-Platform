"""
api/evidence.py
---------------
Evidence upload, listing, viewing and deletion.

Uploads are stored (services/storage.py) and registered quickly; parsing, chunking
and embedding run in the Evidence Collector so progress streams to the UI.

  POST   /evidence/upload/{id}                 add files (per-file and per-case size limits)
  GET    /evidence/{id}                        list
  GET    /evidence/{id}/{evidence_id}          extracted text + a short-lived download link
  GET    /evidence/{id}/{evidence_id}/file     the original file (local storage)
  DELETE /evidence/{id}/{evidence_id}          remove one file
  DELETE /evidence/{id}                        remove all files
"""

import asyncio
import mimetypes

from fastapi import APIRouter, Depends, File, UploadFile
from fastapi.responses import Response

from app.core.config import get_settings
from app.core.exceptions import BadRequestException, NotFoundException, ServiceException
from app.database import collections
from app.dependencies.auth import get_current_user, get_owned_investigation
from app.schemas.evidence import EvidenceItemResponse, EvidenceTextResponse
from app.services import activity
from app.services.evidence_service import check_quota, get_evidence_for_investigation, owns_file, store_upload
from app.services.storage import get_storage, read_evidence_bytes
from app.services.vector_store import delete_investigation_chunks
from app.utils.file_detector import SUPPORTED_EXTENSIONS, is_supported
from app.utils.file_utils import safe_display_name
from app.workflows.runs import run_state

settings = get_settings()
router = APIRouter(prefix="/evidence", tags=["Evidence"])

_VIEW_LIMIT = 400_000          # characters of extracted text returned to the viewer


def _not_running(inv: dict) -> None:
    if run_state(inv) == "running":
        raise BadRequestException("Evidence cannot change while the investigation is running.")


@router.post("/upload/{investigation_id}", response_model=list[EvidenceItemResponse], status_code=201)
async def upload_evidence(
    files: list[UploadFile] = File(...),
    inv: dict = Depends(get_owned_investigation),
    user: dict = Depends(get_current_user),
) -> list[EvidenceItemResponse]:
    _not_running(inv)
    max_bytes = settings.max_upload_mb * 1024 * 1024
    names = [safe_display_name(upload.filename) for upload in files]
    for filename in names:
        if not is_supported(filename):
            raise BadRequestException(
                f"File type of '{filename}' is not supported. Allowed: {', '.join(sorted(SUPPORTED_EXTENSIONS))}"
            )
    payloads = []
    for upload, filename in zip(files, names):
        file_bytes = await upload.read(max_bytes + 1)
        if len(file_bytes) > max_bytes:
            raise BadRequestException(f"File '{filename}' exceeds the {settings.max_upload_mb} MB limit.")
        if not file_bytes:
            raise BadRequestException(f"File '{filename}' is empty.")
        payloads.append((filename, file_bytes))
    await check_quota(inv["user_id"], inv["_id"], sum(len(data) for _, data in payloads))
    stored = []
    for filename, file_bytes in payloads:
        doc = await store_upload(file_bytes=file_bytes, filename=filename, user_id=inv["user_id"],
                                 investigation_id=inv["_id"])
        stored.append(EvidenceItemResponse.from_doc(doc))
    await activity.record(inv["_id"], activity.actor(user), "evidence",
                          f"Added {_files(names)}.")
    return stored


@router.get("/{investigation_id}", response_model=list[EvidenceItemResponse])
async def list_evidence(inv: dict = Depends(get_owned_investigation)) -> list[EvidenceItemResponse]:
    return [EvidenceItemResponse.from_doc(doc) for doc in await get_evidence_for_investigation(inv["_id"])]


async def _evidence_doc(inv: dict, evidence_id: str) -> dict:
    doc = await collections.evidence().find_one({"investigation_id": inv["_id"], "evidence_id": evidence_id})
    if not doc:
        raise NotFoundException(f"Evidence {evidence_id} not found in this case.")
    return doc


@router.get("/{investigation_id}/{evidence_id}", response_model=EvidenceTextResponse)
async def view_evidence(evidence_id: str, inv: dict = Depends(get_owned_investigation)) -> EvidenceTextResponse:
    """The text Verito extracted from a file — what every citation and quote is checked against."""
    doc = await _evidence_doc(inv, evidence_id)
    text = doc.get("content") or ""
    storage = get_storage()
    link = None
    if doc.get("storage_key") and doc.get("storage_backend") == storage.name:
        try:
            link = await asyncio.to_thread(storage.download_url, doc["storage_key"], doc["filename"])
        except Exception:
            link = None
    return EvidenceTextResponse(
        id=doc["evidence_id"], name=doc["filename"], kind=doc.get("kind", "doc"), sha256=doc.get("sha256", ""),
        status=(doc.get("ingestion") or {}).get("status", "uploaded"), text=text[:_VIEW_LIMIT],
        truncated=len(text) > _VIEW_LIMIT, download_url=link,
    )


@router.get("/{investigation_id}/{evidence_id}/file")
async def download_evidence(evidence_id: str, inv: dict = Depends(get_owned_investigation)) -> Response:
    doc = await _evidence_doc(inv, evidence_id)
    try:
        data = await asyncio.to_thread(read_evidence_bytes, doc)
    except Exception as exc:
        raise NotFoundException("The original file is no longer available.") from exc
    media = mimetypes.guess_type(doc["filename"])[0] or "application/octet-stream"
    safe = doc["filename"].replace('"', "")
    return Response(content=data, media_type=media, headers={"Content-Disposition": f'attachment; filename="{safe}"'})


@router.delete("/{investigation_id}/{evidence_id}")
async def delete_one_evidence(evidence_id: str, inv: dict = Depends(get_owned_investigation),
                              user: dict = Depends(get_current_user)) -> dict:
    _not_running(inv)
    doc = await _evidence_doc(inv, evidence_id)
    try:
        await asyncio.to_thread(delete_investigation_chunks, inv["_id"], inv["user_id"], evidence_id)
        if owns_file(doc):
            await asyncio.to_thread(get_storage().delete, doc["storage_key"])
    except Exception as exc:
        raise ServiceException("The file could not be removed from storage. Nothing was deleted; please retry.") from exc
    await collections.evidence().delete_one({"_id": doc["_id"]})
    await activity.record(inv["_id"], activity.actor(user), "evidence", f"Removed {evidence_id} {doc['filename']}.")
    return {"deleted": True, "evidence_id": evidence_id}


@router.delete("/{investigation_id}")
async def delete_evidence(inv: dict = Depends(get_owned_investigation), user: dict = Depends(get_current_user)) -> dict:
    """Remove all evidence of an investigation from MongoDB, storage and Qdrant Cloud."""
    _not_running(inv)
    from app.services.evidence_service import delete_case_files

    try:
        await asyncio.to_thread(delete_investigation_chunks, inv["_id"], inv["user_id"])
        await delete_case_files(inv["user_id"], inv["_id"])
    except Exception as exc:
        raise ServiceException("The files could not be removed from storage. Nothing was deleted; please retry.") from exc
    await collections.evidence().delete_many({"investigation_id": inv["_id"], "user_id": inv["user_id"]})
    await activity.record(inv["_id"], activity.actor(user), "evidence", "Removed all evidence files.")
    return {"deleted": True, "investigation_id": inv["_id"]}


def _files(names: list[str]) -> str:
    shown = ", ".join(names[:3])
    return f"{len(names)} file{'s' * (len(names) != 1)} ({shown}{' …' if len(names) > 3 else ''})"
