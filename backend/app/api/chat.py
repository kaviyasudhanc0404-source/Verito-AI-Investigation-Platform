"""
api/chat.py
-----------
Follow-up questions about a completed investigation, answered from its evidence,
plus voice input.

  POST /chat/{id}          answer (whole reply)
  POST /chat/{id}/stream   answer streamed as Server-Sent Events: {"delta": "..."} …
                           then {"done": true, "messages": [question, answer]}
  GET  /chat/{id}          history
  DELETE /chat/{id}        clear the conversation
  POST /chat/transcribe    speech → text (Groq Whisper) for the microphone button
"""

import json
from typing import AsyncIterator

from fastapi import APIRouter, Depends, File, UploadFile
from fastapi.responses import StreamingResponse

from app.core.exceptions import BadRequestException
from app.database import collections
from app.dependencies.auth import get_current_user, get_owned_investigation
from app.schemas.chat import ChatMessageResponse, ChatRequest
from app.services import activity, usage
from app.services.llm_service import failure_reason, transcribe_audio
from app.services.rag_service import answer_question, citations, stream_answer, _known_ids
from app.services.report_service import get_report
from app.utils.datetime_utils import utcnow
from app.utils.id_generator import new_chat_id

router = APIRouter(prefix="/chat", tags=["Chat"])
_HISTORY_MESSAGES = 10
_MAX_QUESTION = 2000
_MAX_AUDIO_BYTES = 10 * 1024 * 1024
# What Whisper tends to "hear" in silence or noise; such a transcript means nothing was said.
_SILENCE = {"you", "thank you", "thanks", "thanks for watching", "bye", "okay"}


def _question(body: ChatRequest, inv: dict) -> str:
    question = body.text.strip()
    if not question:
        raise BadRequestException("Question text cannot be empty.")
    if len(question) > _MAX_QUESTION:
        raise BadRequestException(f"Questions are limited to {_MAX_QUESTION} characters.")
    if inv["status"] != "complete":
        raise BadRequestException("Follow-up questions are available once the investigation is complete.")
    return question


async def _history(investigation_id: str) -> list[dict]:
    history = await collections.chat_messages().find(
        {"investigation_id": investigation_id}, sort=[("created_at", -1)], limit=_HISTORY_MESSAGES
    ).to_list(length=None)
    return [{"role": m["role"], "content": m["text"]} for m in reversed(history)]


async def _save(inv: dict, question: str, answer: str, refs: list[str]) -> list[ChatMessageResponse]:
    saved = []
    for role, text, cited in (("user", question, []), ("verito", answer, refs)):
        doc = {
            "_id": new_chat_id(), "investigation_id": inv["_id"], "user_id": inv["user_id"],
            "role": role, "text": text, "refs": cited, "created_at": utcnow(),
        }
        await collections.chat_messages().insert_one(doc)
        saved.append(ChatMessageResponse.from_doc(doc))
    return saved


async def speech_to_text(audio: UploadFile, api_key: str = "") -> dict:
    """A microphone recording as text (Ask Verito, and the home-page guide with its own key)."""
    data = await audio.read(_MAX_AUDIO_BYTES + 1)
    if not data:
        raise BadRequestException("No audio received.")
    if len(data) > _MAX_AUDIO_BYTES:
        raise BadRequestException("Recordings are limited to 10 MB.")
    try:
        text = await transcribe_audio(data, audio.filename or "voice.webm", api_key=api_key)
    except Exception as exc:
        raise BadRequestException(f"Speech could not be transcribed ({failure_reason(exc)}).") from exc
    text = text.strip()
    return {"text": "" if text.lower().strip(" .!?") in _SILENCE else text}


@router.post("/transcribe")
async def transcribe(audio: UploadFile = File(...), _user: dict = Depends(get_current_user)) -> dict:
    return await speech_to_text(audio)


@router.post("/{investigation_id}", response_model=list[ChatMessageResponse])
async def send_message(body: ChatRequest, inv: dict = Depends(get_owned_investigation),
                       user: dict = Depends(get_current_user)) -> list[ChatMessageResponse]:
    """Answer a follow-up question; returns the saved question and answer."""
    question = _question(body, inv)
    async with usage.allowance(user, "question"):
        answer, refs = await answer_question(
            question=question, investigation_id=inv["_id"], user_id=inv["user_id"],
            chat_history=await _history(inv["_id"]), report=await get_report(inv["_id"]),
        )
    return await _save(inv, question, answer, refs)


@router.post("/{investigation_id}/stream")
async def stream_message(body: ChatRequest, inv: dict = Depends(get_owned_investigation),
                         user: dict = Depends(get_current_user)) -> StreamingResponse:
    question = _question(body, inv)
    async with usage.allowance(user, "question"):       # spent when accepted (the answer streams afterwards)
        history = await _history(inv["_id"])
        report = await get_report(inv["_id"])

    async def events() -> AsyncIterator[str]:
        parts: list[str] = []
        try:
            async for piece in stream_answer(question, inv["_id"], inv["user_id"], history, report):
                parts.append(piece)
                yield f"data: {json.dumps({'delta': piece})}\n\n"
        except Exception as exc:
            yield f"data: {json.dumps({'error': f'The answer could not be completed ({failure_reason(exc)}).'})}\n\n"
            return
        answer = "".join(parts).strip() or "The available evidence does not provide enough information to answer this question."
        saved = await _save(inv, question, answer, citations(answer, _known_ids(report)))
        yield f"data: {json.dumps({'done': True, 'messages': [m.model_dump() for m in saved]})}\n\n"

    return StreamingResponse(events(), media_type="text/event-stream",
                             headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no"})


@router.delete("/{investigation_id}", status_code=204)
async def clear_chat(inv: dict = Depends(get_owned_investigation), user: dict = Depends(get_current_user)) -> None:
    """Permanently delete the case's conversation; the case and its report stay."""
    await collections.chat_messages().delete_many({"investigation_id": inv["_id"], "user_id": inv["user_id"]})
    await activity.record(inv["_id"], activity.actor(user), "chat", "Cleared the Ask Verito conversation.")


@router.get("/{investigation_id}", response_model=list[ChatMessageResponse])
async def get_chat_history(inv: dict = Depends(get_owned_investigation)) -> list[ChatMessageResponse]:
    messages = await collections.chat_messages().find(
        {"investigation_id": inv["_id"]}, sort=[("created_at", 1)]
    ).to_list(length=None)
    return [ChatMessageResponse.from_doc(m) for m in messages]
