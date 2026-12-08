"""
services/llm_service.py
------------------------
Shared Groq client used by every agent and the chat endpoint.

Public API:
  chat_completion(messages, ...)       -> str
  chat_completion_json(messages, ...)  -> dict   (optionally validated by a Pydantic schema)
  transcribe_audio(file_path)          -> str
  chat_completion_stream(messages)     -> async iterator of text pieces (chat answers)
  track_usage()                        -> context manager collecting LLMUsage for one stage
  run_budget(limit) / budget_left()    -> token budget shared by every stage of one run
  use_cache(case_id)                   -> context manager: identical prompts reuse stored replies (tagged by case)
  failure_reason(exc)                  -> short, credential-free reason for logs and reports
  estimate_tokens(text)                -> int

Reliability is handled here once, so agents never repeat it:
  • One client per API key, created lazily, with explicit connect/read timeouts.
  • When the main key's daily quota is used up, analysis moves to the chatbot key
    (GROQ_CHATBOT_API_KEY) until it resets; the home-page assistant always uses that key.
  • Reasoning models (e.g. openai/gpt-oss-*) spend hidden reasoning tokens from
    the same budget as the answer, so they get reasoning_effort plus headroom.
  • An empty or cut-off reply is retried once with a doubled budget.
  • Rate limits, timeouts, connection errors and 5xx responses are retried with
    backoff. Authentication and unknown-model errors fail immediately with a
    clear message — retrying cannot fix them.
  • Every call logs purpose, model, latency, token usage and outcome (never the
    API key or the evidence text).

Errors raised to callers:
  LLMConfigError        — bad API key, missing permission or unknown model
  ContextTooLargeError  — the request itself is too large (HTTP 413)
  LLMResponseError      — empty / invalid / schema-violating reply (subclass of ValueError)
  ServiceException      — any other provider error after retries
"""

from __future__ import annotations

import asyncio
import hashlib
import json
import logging
import re
import time
from contextlib import contextmanager
from datetime import timedelta
from contextvars import ContextVar
from dataclasses import dataclass, field
from typing import Any, Iterator

import groq
import httpx
from groq import AsyncGroq
from pydantic import BaseModel, ValidationError

from app.core.config import get_settings
from app.core.exceptions import ServiceException

logger = logging.getLogger(__name__)
settings = get_settings()

_clients: dict[str, AsyncGroq] = {}   # one per API key, created lazily
_main_key_rests_until = 0.0              # monotonic time; see _spare_key_takes_over()

_REASONING_HEADROOM = 2048      # extra completion tokens for hidden reasoning
_MAX_COMPLETION_TOKENS = 12000  # hard ceiling for any single request
_TRANSIENT_ERRORS = (groq.RateLimitError, groq.APITimeoutError, groq.APIConnectionError, groq.InternalServerError)


class LLMConfigError(ServiceException):
    """The provider rejected the credentials or the configured model."""


class ContextTooLargeError(ServiceException):
    """The request payload exceeds the provider's per-request limit (HTTP 413)."""


class LLMResponseError(ValueError):
    """The model returned an empty, truncated, non-JSON or schema-violating reply."""


# ── Usage tracking ────────────────────────────────────────────────────────────

@dataclass
class LLMUsage:
    calls: int = 0
    failures: int = 0
    prompt_tokens: int = 0
    completion_tokens: int = 0
    errors: list[str] = field(default_factory=list)

    def to_dict(self) -> dict:
        return {"calls": self.calls, "failures": self.failures, "prompt_tokens": self.prompt_tokens,
                "completion_tokens": self.completion_tokens, "errors": self.errors[:5]}


_usage: ContextVar[LLMUsage | None] = ContextVar("llm_usage", default=None)


@contextmanager
def track_usage() -> Iterator[LLMUsage]:
    """Collect LLM usage for everything awaited inside the block (one pipeline stage)."""
    usage = LLMUsage()
    token = _usage.set(usage)
    try:
        yield usage
    finally:
        _usage.reset(token)


@dataclass
class RunBudget:
    """Tokens one whole investigation run may spend (free plans have daily token limits)."""
    limit: int
    used: int = 0
    calls: int = 0
    cached: int = 0

    @property
    def left(self) -> int:
        return max(self.limit - self.used, 0)

    def to_dict(self) -> dict:
        return {"limit": self.limit, "used": self.used, "left": self.left, "calls": self.calls, "cached": self.cached}


_run_budget: ContextVar[RunBudget | None] = ContextVar("llm_run_budget", default=None)
_cache_on: ContextVar[str] = ContextVar("llm_cache_case", default="")   # case ID; "" = cache off


@contextmanager
def run_budget(limit: int) -> Iterator[RunBudget]:
    budget = RunBudget(limit)
    token = _run_budget.set(budget)
    try:
        yield budget
    finally:
        _run_budget.reset(token)


def budget_left() -> int | None:
    budget = _run_budget.get()
    return budget.left if budget else None


@contextmanager
def use_cache(investigation_id: str) -> Iterator[None]:
    token = _cache_on.set(investigation_id or "-")
    try:
        yield
    finally:
        _cache_on.reset(token)


def _record(prompt_tokens: int = 0, completion_tokens: int = 0, error: str = "") -> None:
    budget = _run_budget.get()
    if budget is not None:
        budget.used += prompt_tokens + completion_tokens
        budget.calls += 1
    usage = _usage.get()
    if usage is None:
        return
    usage.calls += 1
    usage.prompt_tokens += prompt_tokens
    usage.completion_tokens += completion_tokens
    if error:
        usage.failures += 1
        if error not in usage.errors:
            usage.errors.append(error)


# ── Client ────────────────────────────────────────────────────────────────────

def _client_for(api_key: str) -> AsyncGroq:
    if api_key not in _clients:
        _clients[api_key] = AsyncGroq(
            api_key=api_key,
            timeout=httpx.Timeout(settings.groq_timeout_seconds, connect=settings.groq_connect_timeout_seconds),
            max_retries=0,       # retries are handled below, with logging and classification
        )
    return _clients[api_key]


def _get_client() -> AsyncGroq:
    """The client for analysis (and case chat, voice): the main key, or the spare one while it rests."""
    if not settings.groq_api_key:
        raise LLMConfigError("GROQ_API_KEY is not configured.")
    return _client_for(_analysis_key())


def assistant_key() -> str:
    """The home-page assistant's key: its own when configured, otherwise the main one."""
    return settings.groq_chatbot_api_key or settings.groq_api_key


def _spare_key() -> str:
    spare = settings.groq_chatbot_api_key
    return spare if spare and spare != settings.groq_api_key else ""


def _analysis_key() -> str:
    spare = _spare_key()
    return spare if spare and time.monotonic() < _main_key_rests_until else settings.groq_api_key


def _spare_key_takes_over(exc: Exception) -> bool:
    """When the main key has used up a daily quota (tokens or requests per day), analysis moves to
    the chatbot key until that quota resets. Per-minute limits are only waited out. True if it moved."""
    global _main_key_rests_until
    message = str(exc)
    if not isinstance(exc, groq.RateLimitError) or "per day" not in message.lower():
        return False
    if not _spare_key() or _analysis_key() != settings.groq_api_key:
        return False
    reset = re.search(r"try again in\s+([\d.hms]+)", message)
    wait = (_duration(reset.group(1)) if reset else None) or _retry_after(exc) or 900
    _main_key_rests_until = time.monotonic() + max(wait, 60)
    _budget.remaining = _budget.limit = None       # the pacing window belonged to the main key
    logger.warning("llm: the main Groq key reached its daily limit; the chatbot key takes over for %d min",
                   round(wait / 60))
    return True


def estimate_tokens(text: str) -> int:
    """Rough token count (≈4 characters per token) for batch sizing."""
    return len(text or "") // 4 + 1


def _is_reasoning_model(model: str) -> bool:
    return "gpt-oss" in model or "qwen3" in model or "deepseek-r1" in model


def _request_kwargs(
    messages: list[dict[str, str]],
    temperature: float,
    max_tokens: int,
    json_mode: bool,
    reasoning_effort: str = "low",
) -> dict[str, Any]:
    model = settings.groq_model
    kwargs: dict[str, Any] = {"model": model, "messages": messages, "temperature": temperature, "max_tokens": max_tokens}
    if _is_reasoning_model(model):
        kwargs["max_tokens"] = min(max_tokens + _REASONING_HEADROOM, _MAX_COMPLETION_TOKENS)
        kwargs["reasoning_effort"] = reasoning_effort
    if json_mode:
        kwargs["response_format"] = {"type": "json_object"}
    return kwargs


# ── Requests ──────────────────────────────────────────────────────────────────

class _TokenBudget:
    """Client-side view of the provider's tokens-per-minute window, from its rate-limit headers.

    Before each request we wait until the window can hold it, instead of sending it, receiving
    HTTP 429 and backing off blindly. Accounts with small limits (e.g. 8k tokens/minute) then run
    at the full allowed rate without wasted retries.
    """

    def __init__(self) -> None:
        self.remaining: float | None = None
        self.limit: float | None = None
        self.reset_at = 0.0
        self.lock = asyncio.Lock()

    async def acquire(self, tokens: int) -> None:
        async with self.lock:
            now = time.monotonic()
            if self.remaining is None or now >= self.reset_at:
                return
            needed = min(tokens, self.limit or tokens)
            if self.remaining < needed:
                wait = min(self.reset_at - now, 60.0)
                logger.info("llm pacing: waiting %.1fs for the token window (%d needed, %d left)",
                            wait, needed, self.remaining)
                await asyncio.sleep(wait)
                self.remaining = None
            else:
                self.remaining -= needed

    def update(self, headers) -> None:
        try:
            remaining = headers.get("x-ratelimit-remaining-tokens")
            reset = _duration(headers.get("x-ratelimit-reset-tokens", ""))
            limit = headers.get("x-ratelimit-limit-tokens")
        except Exception:
            return
        if remaining is not None and reset is not None:
            self.remaining = float(remaining)
            self.reset_at = time.monotonic() + reset
            self.limit = float(limit) if limit else self.limit


_budget = _TokenBudget()


def token_limit() -> int | None:
    """The provider's tokens-per-minute limit for this key, once a response has reported it (else None).
    Callers that batch work use it to keep each request comfortably inside the limit."""
    return int(_budget.limit) if _budget.limit else None


def completion_budget(max_tokens: int) -> int:
    """Completion tokens a request with `max_tokens` will actually reserve (reasoning headroom included)."""
    if _is_reasoning_model(settings.groq_model):
        return min(max_tokens + _REASONING_HEADROOM, _MAX_COMPLETION_TOKENS)
    return max_tokens


def _duration(text: str) -> float | None:
    """Parse '45.885s', '2m59.5s', '1h2m3s' or '120ms' into seconds."""
    parts = re.findall(r"(\d+(?:\.\d+)?)(ms|h|m|s)", text or "")
    if not parts:
        return None
    scale = {"h": 3600, "m": 60, "s": 1, "ms": 0.001}
    return sum(float(value) * scale[unit] for value, unit in parts)


def _request_tokens(kwargs: dict[str, Any]) -> int:
    """Tokens a request will likely use: its prompt plus a typical reply (replies rarely fill max_tokens)."""
    prompt = sum(estimate_tokens(str(m.get("content", ""))) for m in kwargs.get("messages", []))
    return prompt + min(int(kwargs.get("max_tokens", 0) * 0.3), 1500)


async def _create(kwargs: dict[str, Any], purpose: str) -> tuple[str, str]:
    """Send one request, retrying transient errors. Returns (content, finish_reason)."""
    attempts = settings.groq_max_attempts
    for attempt in range(1, attempts + 1):
        await _budget.acquire(_request_tokens(kwargs))
        started = time.perf_counter()
        try:
            completions = _get_client().chat.completions
            raw_api = getattr(completions, "with_raw_response", None)
            if raw_api is not None:                   # headers carry the rate-limit window
                raw = await raw_api.create(**kwargs)
                _budget.update(raw.headers)
                response = raw.parse()
                if asyncio.iscoroutine(response):     # AsyncAPIResponse.parse() is async
                    response = await response
            else:
                response = await completions.create(**kwargs)
        except Exception as exc:
            headers = getattr(getattr(exc, "response", None), "headers", None)
            if headers is not None:
                _budget.update(headers)
            error = _classify(exc)
            reason = failure_reason(error)
            _log_call(purpose, kwargs, started, outcome=f"error: {reason}", attempt=attempt)
            _record(error=reason)
            if attempt < attempts and _spare_key_takes_over(exc):
                continue                              # straight on with the spare key, no wait
            if isinstance(exc, _TRANSIENT_ERRORS) and attempt < attempts:
                retry_after = _retry_after(exc)
                if retry_after:
                    _budget.remaining = None          # the provider said exactly when to retry
                    await asyncio.sleep(retry_after)
                elif not (isinstance(exc, groq.RateLimitError) and _budget.remaining is not None):
                    await asyncio.sleep(min(2 ** (attempt + 1), 30))
                continue                              # a rate-limit window known from headers is awaited in acquire()
            raise error from exc
        choice = response.choices[0]
        usage = getattr(response, "usage", None)
        prompt_tokens = getattr(usage, "prompt_tokens", 0) or 0
        completion_tokens = getattr(usage, "completion_tokens", 0) or 0
        _log_call(purpose, kwargs, started, outcome=str(choice.finish_reason or "ok"), attempt=attempt,
                  tokens=(prompt_tokens, completion_tokens))
        _record(prompt_tokens, completion_tokens)
        return (choice.message.content or "").strip(), str(choice.finish_reason or "")
    raise ServiceException("LLM request failed.")


def _classify(exc: Exception) -> Exception:
    """Map a provider exception to the error callers should see."""
    if isinstance(exc, LLMConfigError):
        return exc
    message = _redact(str(exc))
    lowered = message.lower()
    if isinstance(exc, (groq.AuthenticationError, groq.PermissionDeniedError)):
        return LLMConfigError(f"Groq rejected the API key or its permissions — check GROQ_API_KEY. ({message})")
    if isinstance(exc, groq.NotFoundError) or "model_not_found" in lowered:
        return LLMConfigError(f"Groq model '{settings.groq_model}' is not available — check GROQ_MODEL. ({message})")
    if "413" in lowered or "too large" in lowered:
        return ContextTooLargeError(message)
    if "json_validate_failed" in lowered or "failed to generate json" in lowered:
        return LLMResponseError(message)
    if isinstance(exc, groq.APITimeoutError):
        return ServiceException(f"LLM request timed out after {settings.groq_timeout_seconds:g}s.")
    if isinstance(exc, groq.RateLimitError):
        return ServiceException(f"LLM rate limit persisted: {message}")
    return ServiceException(f"LLM request failed: {message}")


async def chat_completion(
    messages: list[dict[str, str]],
    *,
    temperature: float = 0.2,
    max_tokens: int = 2048,
    json_mode: bool = False,
    reasoning_effort: str = "low",
    purpose: str = "chat",
) -> str:
    """Return the model's text reply, retrying once if it comes back empty or cut off.

    reasoning_effort ("low" | "medium" | "high") only applies to reasoning models.
    purpose names the caller in logs and usage counters (e.g. "analyzer.extract").
    """
    budget = max_tokens
    content = ""
    cache_key = _cache_key(messages, temperature, max_tokens, json_mode, reasoning_effort) if _cache_on.get() else ""
    if cache_key:
        cached = await _cache_get(cache_key)
        if cached:
            run = _run_budget.get()
            if run is not None:
                run.cached += 1
            return cached
    for attempt in (1, 2):
        content, finish_reason = await _create(
            _request_kwargs(messages, temperature, budget, json_mode, reasoning_effort), purpose
        )
        if content and finish_reason != "length":
            if cache_key:
                await _cache_put(cache_key, content, purpose)
            return content
        logger.warning("LLM reply %s (purpose=%s, finish_reason=%s, budget=%d, attempt=%d)",
                       "empty" if not content else "truncated", purpose, finish_reason, budget, attempt)
        budget = min(budget * 2, _MAX_COMPLETION_TOKENS)
    if content:
        return content
    raise LLMResponseError("LLM returned an empty reply.")


def _cache_key(messages, temperature, max_tokens, json_mode, reasoning_effort) -> str:
    raw = json.dumps([settings.groq_model, messages, temperature, max_tokens, json_mode, reasoning_effort],
                     sort_keys=True, ensure_ascii=False)
    return hashlib.sha256(raw.encode("utf-8")).hexdigest()


async def _cache_get(key: str) -> str:
    try:
        from app.database import collections

        doc = await collections.llm_cache().find_one({"_id": key})
        return doc["reply"] if doc else ""
    except Exception:                       # no database (tests, scripts) or a transient error: just call the LLM
        return ""


async def _cache_put(key: str, reply: str, purpose: str) -> None:
    try:
        from app.database import collections
        from app.utils.datetime_utils import utcnow

        await collections.llm_cache().replace_one(
            {"_id": key},
            {"reply": reply, "purpose": purpose, "investigation_id": _cache_on.get(), "expires_at": utcnow() + timedelta(hours=settings.llm_cache_hours)},
            upsert=True,
        )
    except Exception:
        pass


async def chat_completion_stream(
    messages: list[dict[str, str]],
    *,
    temperature: float = 0.2,
    max_tokens: int = 1024,
    purpose: str = "chat.stream",
    api_key: str = "",
):
    """Yield the reply in pieces as the model writes it (for chat answers shown live).

    api_key: answer with this key alone (the home-page assistant), outside the analysis key's pacing."""
    kwargs = _request_kwargs(messages, temperature, max_tokens, False)
    kwargs["stream"] = True
    for attempt in (1, 2):
        if not api_key:
            await _budget.acquire(_request_tokens(kwargs))
        started = time.perf_counter()
        try:
            stream = await (_client_for(api_key) if api_key else _get_client()).chat.completions.create(**kwargs)
            break
        except Exception as exc:
            error = _classify(exc)
            _log_call(purpose, kwargs, started, outcome=f"error: {failure_reason(error)}", attempt=attempt)
            if not api_key and attempt == 1 and _spare_key_takes_over(exc):
                continue
            raise error from exc
    produced = 0
    async for chunk in stream:
        if not chunk.choices:
            continue
        piece = getattr(chunk.choices[0].delta, "content", None) or ""
        if piece:
            produced += len(piece)
            yield piece
    _log_call(purpose, kwargs, started, outcome="ok", attempt=1, tokens=(0, produced // 4))


async def chat_completion_json(
    messages: list[dict[str, str]],
    *,
    temperature: float = 0.1,
    max_tokens: int = 2048,
    reasoning_effort: str = "low",
    purpose: str = "json",
    schema: type[BaseModel] | None = None,
) -> dict[str, Any]:
    """Return the model's reply parsed as a JSON object (validated against schema if given).

    Only a reply that parses AND validates is cached — a bad reply is never replayed on a re-run."""
    options = {"temperature": temperature, "max_tokens": max_tokens,
               "reasoning_effort": reasoning_effort, "purpose": purpose}
    key = _cache_key(messages, temperature, max_tokens, True, reasoning_effort) if _cache_on.get() else ""
    if key:
        cached = await _cache_get(key)
        if cached:
            try:
                result = _parse_validated(cached, schema)
                run = _run_budget.get()
                if run is not None:
                    run.cached += 1
                return result
            except LLMResponseError:
                pass                                  # an older bad entry: ask the model again
    token = _cache_on.set("")                         # the raw text is cached below, after validation
    try:
        try:
            text = await chat_completion(messages, json_mode=True, **options)
        except LLMResponseError:
            # Provider-side JSON validation can reject a valid answer; ask once
            # more without JSON mode and parse locally.
            text = await chat_completion(_with_json_instruction(messages), **options)
    finally:
        _cache_on.reset(token)
    result = _parse_validated(text, schema)
    if key:
        await _cache_put(key, text, purpose)
    return result


def _parse_validated(text: str, schema: type[BaseModel] | None) -> dict[str, Any]:
    value = parse_json_object(text)
    if schema is None:
        return value
    try:
        return schema.model_validate(value).model_dump()
    except ValidationError as exc:
        _record(error="reply did not match the expected schema")
        raise LLMResponseError(f"LLM reply did not match the expected schema: {exc.error_count()} error(s).") from exc


async def transcribe_audio(audio: bytes | str, filename: str = "audio.wav", api_key: str = "") -> str:
    """Transcribe audio (bytes, or a file path) with Groq Whisper (api_key: as in chat_completion_stream)."""
    started = time.perf_counter()
    kwargs = {"model": settings.groq_whisper_model}
    if isinstance(audio, str):
        with open(audio, "rb") as handle:
            audio, filename = handle.read(), audio
    try:
        client = _client_for(api_key) if api_key else _get_client()
        transcription = await client.audio.transcriptions.create(
            file=(filename, audio), model=settings.groq_whisper_model, response_format="text",
        )
    except Exception as exc:
        error = _classify(exc)
        _log_call("transcribe", kwargs, started, outcome=f"error: {failure_reason(error)}", attempt=1)
        raise error from exc
    _log_call("transcribe", kwargs, started, outcome="ok", attempt=1)
    return str(transcription)


# ── JSON parsing ──────────────────────────────────────────────────────────────

def parse_json_object(text: str) -> dict[str, Any]:
    """Parse a JSON object from a model reply, tolerating fences and trailing commas."""
    candidate = _extract_json_object(text)
    for attempt in (candidate, re.sub(r",\s*([}\]])", r"\1", candidate)):
        try:
            value = json.loads(attempt)
        except json.JSONDecodeError:
            continue
        if isinstance(value, dict):
            return value
    raise LLMResponseError(f"LLM returned invalid JSON. Start of reply: {text[:160]!r}")


def _extract_json_object(text: str) -> str:
    stripped = re.sub(r"^```(?:json)?\s*|\s*```$", "", text.strip(), flags=re.IGNORECASE)
    start, end = stripped.find("{"), stripped.rfind("}")
    return stripped[start : end + 1] if 0 <= start < end else stripped


def _with_json_instruction(messages: list[dict[str, str]]) -> list[dict[str, str]]:
    patched = [dict(message) for message in messages]
    patched[-1]["content"] = f"{patched[-1].get('content', '')}\n\nReturn exactly one valid JSON object and nothing else."
    return patched


# ── Helpers ───────────────────────────────────────────────────────────────────

def failure_reason(exc: BaseException) -> str:
    """A short, credential-free description of why an LLM call failed."""
    if isinstance(exc, LLMConfigError):
        return "configuration error (API key or model)"
    if isinstance(exc, ContextTooLargeError):
        return "request too large"
    if isinstance(exc, LLMResponseError):
        return "invalid or empty reply"
    detail = getattr(exc, "detail", "") or str(exc)
    if "timed out" in detail:
        return "timeout"
    if "rate limit" in detail.lower():
        return "rate limit"
    return "provider error"


def _log_call(purpose: str, kwargs: dict, started: float, *, outcome: str, attempt: int,
              tokens: tuple[int, int] = (0, 0)) -> None:
    logger.info("llm purpose=%s model=%s attempt=%d latency_ms=%d prompt_tokens=%d completion_tokens=%d outcome=%s",
                purpose, kwargs.get("model"), attempt, (time.perf_counter() - started) * 1000, *tokens, outcome)


def _retry_after(exc: Exception) -> float | None:
    headers = getattr(getattr(exc, "response", None), "headers", None) or {}
    try:
        return min(float(headers.get("retry-after", "")), 60.0)
    except (TypeError, ValueError):
        return None


def _redact(text: str) -> str:
    """Remove API keys and bearer tokens from provider error messages."""
    text = re.sub(r"gsk_[A-Za-z0-9_\-]+", "[redacted]", text)
    return re.sub(r"(?i)(api[_-]?key|authorization|bearer)\s*[:=]\s*\S+", r"\1=[redacted]", text)[:300]
