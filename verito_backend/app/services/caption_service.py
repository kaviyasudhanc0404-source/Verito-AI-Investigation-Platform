"""
services/caption_service.py
---------------------------
Gemini image captioning / scene description service.

One Gemini vision call per image returns both its visible text (OCR) and a short
factual description (read_image). A circuit breaker stops calling the service for
a while once the free quota is exhausted, so a run degrades with a clear warning
instead of hanging.
"""

from __future__ import annotations

import base64
import io
import mimetypes
import time

from app.core.config import get_settings

settings = get_settings()

_MAX_OUTPUT_TOKENS = 1024
_ATTEMPTS = 2
_RETRYABLE_STATUS = {429, 500, 502, 503, 504}

# Circuit breaker: when the quota is exhausted or the service keeps timing out, stop calling it for a while
# instead of spending minutes per image on calls that will fail (OCR still runs; the file gets a warning).
_QUOTA_COOLDOWN, _TIMEOUT_COOLDOWN, _TIMEOUTS_BEFORE_PAUSE = 900.0, 300.0, 2
_breaker = {"until": 0.0, "reason": "", "timeouts": 0}


def _paused() -> str:
    return _breaker["reason"] if time.monotonic() < _breaker["until"] else ""


def _pause(reason: str, seconds: float) -> None:
    _breaker.update(until=time.monotonic() + seconds, reason=reason, timeouts=0)

_SYSTEM_PROMPT = (
    "You are a forensic image analyst. Describe this image in detail for an "
    "investigation report. Include: the environment and setting, all visible "
    "people and their actions, vehicles with visible identifiers, objects of "
    "interest, notable spatial relationships, and visual context. Be precise "
    "and factual. Do not speculate beyond what is clearly visible. Do not "
    "perform OCR; visible text is extracted separately."
)

_SUPPORTED_MIME_TYPES = {
    "image/jpeg",
    "image/png",
    "image/webp",
    "image/heic",
    "image/heif",
}


def _prepare_image_for_gemini(image_bytes: bytes, filename: str) -> tuple[str, bytes]:
    """
    Return a Gemini-supported MIME type and image bytes.

    Large images are resized before upload to reduce latency and payload size.
    Unsupported/unknown image formats are converted to JPEG.
    """
    guessed_mime = mimetypes.guess_type(filename)[0]
    max_dim = max(256, int(settings.gemini_max_image_dimension))

    try:
        from PIL import Image
    except ImportError:
        if guessed_mime in _SUPPORTED_MIME_TYPES:
            return guessed_mime, image_bytes
        return "image/jpeg", image_bytes

    try:
        image = Image.open(io.BytesIO(image_bytes))
        image.thumbnail((max_dim, max_dim))

        has_alpha = image.mode in {"RGBA", "LA"} or (
            image.mode == "P" and "transparency" in image.info
        )
        output = io.BytesIO()

        if has_alpha:
            image.save(output, format="PNG", optimize=True)
            return "image/png", output.getvalue()

        image = image.convert("RGB")
        image.save(output, format="JPEG", quality=85, optimize=True)
        return "image/jpeg", output.getvalue()
    except Exception:
        if guessed_mime in _SUPPORTED_MIME_TYPES:
            return guessed_mime, image_bytes
        return "image/jpeg", image_bytes


def _extract_text_from_response(payload: dict) -> str:
    """Extract concatenated text parts from a Gemini generateContent response."""
    texts: list[str] = []
    for candidate in payload.get("candidates", []):
        content = candidate.get("content") or {}
        for part in content.get("parts", []):
            text = part.get("text")
            if text:
                texts.append(str(text).strip())
    return "\n".join(t for t in texts if t).strip()


_READ_PROMPT = """You are reading an image that is evidence in an internal investigation.

Return JSON: {"text": "...", "description": "..."}
  text        every piece of visible text, transcribed exactly as written, top to bottom.
              One line per visual line; separate table cells / form columns with " | ".
              Keep numbers, dates, IDs, vehicle numbers and names exactly. "" if there is no text.
  description %s

Never guess unreadable characters — write [illegible]. Never add outside knowledge."""

_DESCRIBE = ("2-4 factual sentences on what the image shows (setting, people and their actions, vehicles, "
             "objects, stamps or signatures). \"\" if it is just a page of text.")


def _models() -> list[str]:
    """The configured model first, then the fallbacks (free-tier capacity varies by model and hour)."""
    names = [settings.gemini_model, *settings.gemini_fallback_models.split(",")]
    return list(dict.fromkeys(n.strip() for n in names if n.strip()))


_unavailable: dict[str, float] = {}      # model → monotonic time until which it is skipped


def _gemini(parts: list[dict], *, max_tokens: int, json_mode: bool = False) -> tuple[str, str]:
    """One Gemini generateContent call with retries, model fallback and the circuit breaker.

    A model that is overloaded (503), unknown (404) or not answering in time is skipped for a few
    minutes and the next fallback model is tried, so one busy model does not fail the run.
    Returns (text, error)."""
    if not settings.gemini_api_key:
        return "", "GEMINI_API_KEY is not configured"
    paused = _paused()
    if paused:
        return "", paused
    import httpx

    headers = {"x-goog-api-key": settings.gemini_api_key, "Content-Type": "application/json"}
    last_error = ""
    now = time.monotonic()
    models = [m for m in _models() if _unavailable.get(m, 0) <= now] or _models()[-1:]
    for model in models:
        url = f"https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent"
        config: dict = {"temperature": 0.1, "maxOutputTokens": max_tokens, "thinkingConfig": {"thinkingBudget": 0}}
        if json_mode:
            config["responseMimeType"] = "application/json"
        body = {"contents": [{"parts": parts}], "generationConfig": config}
        for attempt in range(1, _ATTEMPTS + 2):
            try:
                response = httpx.post(url, headers=headers, json=body, timeout=settings.gemini_timeout_seconds)
            except (httpx.TimeoutException, httpx.TransportError):
                last_error = "the vision service did not respond in time"
                _unavailable[model] = time.monotonic() + _TIMEOUT_COOLDOWN
                break                                         # try the next model
            if response.status_code == 429:
                if "quota" in response.text.lower() and "minute" not in response.text.lower():
                    last_error = "the vision service daily quota is exhausted"
                    _unavailable[model] = time.monotonic() + _QUOTA_COOLDOWN
                    break                                     # another model has its own quota
                last_error = "the vision service rate limit was reached"
                time.sleep(min(20, 5 * attempt))              # per-minute limit: wait and retry
                continue
            if response.status_code == 400 and "thinkingConfig" in config:
                # some models reject a thinking budget (often with a generic "invalid argument")
                config.pop("thinkingConfig", None)
                continue
            if response.status_code in {404, 503}:            # retired model / overloaded: move on
                last_error = f"model {model} unavailable (HTTP {response.status_code})"
                _unavailable[model] = time.monotonic() + _TIMEOUT_COOLDOWN
                break
            if response.status_code in _RETRYABLE_STATUS and attempt <= _ATTEMPTS:
                last_error = f"HTTP {response.status_code}"
                time.sleep(2 * attempt)
                continue
            if response.status_code >= 400:
                return "", f"HTTP {response.status_code}"
            text = _extract_text_from_response(response.json())
            if text:
                return text, ""
            last_error = "empty response"
    if all(_unavailable.get(m, 0) > time.monotonic() for m in _models()):
        _pause("no vision model is available right now (paused for this run)", _TIMEOUT_COOLDOWN)
    return "", last_error or "the vision service failed"


def read_image(image_bytes: bytes, filename: str = "image.jpg", *, describe: bool = True) -> dict:
    """Visible text and (optionally) a short description of an image in ONE vision call.

    Returns {"text": str, "description": str, "error": str}; never raises."""
    if not image_bytes:
        return {"text": "", "description": "", "error": ""}
    try:
        mime_type, prepared = _prepare_image_for_gemini(image_bytes, filename)
    except Exception as exc:                            # pragma: no cover - PIL edge cases
        return {"text": "", "description": "", "error": f"image could not be prepared ({exc})"}
    prompt = _READ_PROMPT % (_DESCRIBE if describe else 'always "".')
    reply, error = _gemini([{"text": prompt},
                            {"inline_data": {"mime_type": mime_type, "data": base64.b64encode(prepared).decode()}}],
                           max_tokens=4096, json_mode=True)
    if error:
        return {"text": "", "description": "", "error": error}
    try:
        from app.services.llm_service import parse_json_object

        value = parse_json_object(reply)
    except Exception:
        return {"text": reply.strip(), "description": "", "error": ""}   # plain-text answer: keep it as text
    return {"text": str(value.get("text") or "").strip(),
            "description": str(value.get("description") or "").strip() if describe else "", "error": ""}


def describe_image(image_bytes: bytes, filename: str = "image.jpg") -> str:
    """A forensic scene description, or a bracketed error string (kept for the Docling path)."""
    if not image_bytes:
        return ""
    try:
        mime_type, prepared = _prepare_image_for_gemini(image_bytes, filename)
    except Exception as exc:
        return f"[Image description failed: {exc}]"
    text, error = _gemini([{"text": _SYSTEM_PROMPT},
                           {"inline_data": {"mime_type": mime_type, "data": base64.b64encode(prepared).decode()}}],
                          max_tokens=_MAX_OUTPUT_TOKENS)
    return text if text else f"[Image description failed: {error}]"
