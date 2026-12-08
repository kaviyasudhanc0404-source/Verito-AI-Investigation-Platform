"""
api/assistant.py
----------------
The home-page assistant (no sign-in needed): questions about Verito itself.

  POST /assistant/stream      answer streamed as Server-Sent Events: {"delta": "..."} … then
                              {"done": true}, or {"error": "..."} if the answer could not be finished
  POST /assistant/transcribe  a spoken question as text (Groq Whisper, the chatbot key)

Each address may ask 30 questions and send 20 recordings an hour (services/throttle.py);
nothing is stored.
"""

import json
from typing import AsyncIterator

from fastapi import APIRouter, Depends, File, UploadFile
from fastapi.responses import StreamingResponse

from app.api.chat import speech_to_text
from app.dependencies.auth import client_ip
from app.schemas.assistant import AssistantRequest
from app.services import throttle
from app.services.assistant_service import stream_reply
from app.services.llm_service import assistant_key, failure_reason

router = APIRouter(prefix="/assistant", tags=["Assistant"])

_FAILURES = {
    "rate limit": "The guide is busy right now. Please try again in a minute.",
    "timeout": "The guide took too long to answer. Please try again.",
}


def _event(payload: dict) -> str:
    return f"data: {json.dumps(payload)}\n\n"


@router.post("/transcribe")
async def transcribe(audio: UploadFile = File(...), ip: str = Depends(client_ip)) -> dict:
    async with throttle.guard("assistant_voice", ip=ip):
        return await speech_to_text(audio, api_key=assistant_key())


@router.post("/stream")
async def stream(body: AssistantRequest, ip: str = Depends(client_ip)) -> StreamingResponse:
    async with throttle.guard("assistant", ip=ip):       # counted when accepted
        conversation = [turn.model_dump() for turn in body.messages]

    async def events() -> AsyncIterator[str]:
        try:
            async for piece in stream_reply(conversation):
                yield _event({"delta": piece})
        except Exception as exc:
            reason = failure_reason(exc)
            yield _event({"error": _FAILURES.get(reason, "The guide could not answer just now. Please try again.")})
            return
        yield _event({"done": True})

    return StreamingResponse(events(), media_type="text/event-stream",
                             headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no"})
