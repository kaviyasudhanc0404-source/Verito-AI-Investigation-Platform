"""
services/embedding_service.py
------------------------------
Text embeddings for evidence chunks and search queries.

Providers (EMBEDDING_PROVIDER):
  gemini (default) — Gemini embedding API (gemini-embedding-001, 768 dimensions,
                     L2-normalised). No local model, so it fits a 500 MiB server.
                     Requests are batched and paced to stay inside free-tier
                     per-minute limits; 429 replies are retried with backoff.
  local            — BAAI/bge-small-en-v1.5 via sentence-transformers (384 dims),
                     for machines that can hold the model (requirements-local.txt).

Documents and queries are embedded differently (task types / query prefix), which
is what retrieval models are trained for.
"""

from __future__ import annotations

import logging
import math
import threading
import time
from collections import deque
from typing import Any

from app.core.config import get_settings

logger = logging.getLogger(__name__)

_LOCAL_MODEL = "BAAI/bge-small-en-v1.5"
_LOCAL_DIMENSION = 384
_BGE_QUERY_INSTRUCTION = "Represent this sentence for searching relevant passages: "

_BATCH = 50                     # texts per Gemini batch request
_MAX_TEXT_CHARS = 6000          # a chunk longer than this is truncated for embedding only
_TOKENS_PER_MINUTE = 25_000     # stay under the free tier's per-minute token limit
_REQUESTS_PER_MINUTE = 80
_ATTEMPTS = 6

_model: Any | None = None
_window: deque[tuple[float, int]] = deque()
_lock = threading.Lock()


def provider() -> str:
    return get_settings().embedding_provider.lower()


def dimension() -> int:
    return _LOCAL_DIMENSION if provider() == "local" else get_settings().embedding_dimension


# Kept for callers that read the constant at import time.
EMBEDDING_DIMENSION = dimension()


def collection_suffix() -> str:
    return f"{provider()}{dimension()}"


def embed_texts(texts: list[str]) -> list[list[float]]:
    """Embeddings for document chunks (same order as `texts`)."""
    if not texts:
        return []
    if provider() == "local":
        return _local(texts)
    return _gemini(texts, "RETRIEVAL_DOCUMENT")


def embed_query(query: str) -> list[float]:
    """Embedding for one search query."""
    if provider() == "local":
        return _local([_BGE_QUERY_INSTRUCTION + query])[0]
    return _gemini([query], "RETRIEVAL_QUERY")[0]


# ── Gemini ────────────────────────────────────────────────────────────────────

def _gemini(texts: list[str], task: str) -> list[list[float]]:
    import httpx

    settings = get_settings()
    if not settings.gemini_api_key:
        raise RuntimeError("GEMINI_API_KEY is not configured (needed for EMBEDDING_PROVIDER=gemini).")
    model = settings.gemini_embedding_model
    url = f"https://generativelanguage.googleapis.com/v1beta/models/{model}:batchEmbedContents"
    headers = {"x-goog-api-key": settings.gemini_api_key, "Content-Type": "application/json"}
    vectors: list[list[float]] = []
    with httpx.Client(timeout=60) as client:
        for start in range(0, len(texts), _BATCH):
            batch = [(t or " ")[:_MAX_TEXT_CHARS] for t in texts[start:start + _BATCH]]
            body = {"requests": [{"model": f"models/{model}", "content": {"parts": [{"text": t}]},
                                  "taskType": task, "outputDimensionality": settings.embedding_dimension}
                                 for t in batch]}
            _pace(sum(len(t) // 4 + 1 for t in batch))
            vectors += [_normalise(v) for v in _post(client, url, headers, body, len(batch))]
    return vectors


def _post(client, url: str, headers: dict, body: dict, expected: int) -> list[list[float]]:
    delay = 5.0
    for attempt in range(1, _ATTEMPTS + 1):
        try:
            response = client.post(url, headers=headers, json=body)
        except Exception as exc:                            # network hiccup
            if attempt == _ATTEMPTS:
                raise RuntimeError(f"embedding service unreachable: {exc}") from exc
            time.sleep(delay)
            delay = min(delay * 2, 60)
            continue
        if response.status_code == 200:
            embeddings = response.json().get("embeddings", [])
            if len(embeddings) != expected:
                raise RuntimeError("embedding service returned an unexpected number of vectors")
            return [e.get("values", []) for e in embeddings]
        if response.status_code in {429, 500, 502, 503, 504} and attempt < _ATTEMPTS:
            retry = response.headers.get("retry-after")
            wait = float(retry) if retry and retry.replace(".", "").isdigit() else delay
            logger.info("embeddings: HTTP %s, retrying in %.0fs", response.status_code, wait)
            time.sleep(min(wait, 60))
            delay = min(delay * 2, 60)
            continue
        detail = response.text[:200].replace(get_settings().gemini_api_key, "[redacted]")
        raise RuntimeError(f"embedding request failed (HTTP {response.status_code}): {detail}")
    raise RuntimeError("embedding service kept rate-limiting the request")


def _pace(tokens: int) -> None:
    """Wait until the last minute's requests leave room for this one (free-tier pacing)."""
    with _lock:
        while True:
            now = time.monotonic()
            while _window and now - _window[0][0] > 60:
                _window.popleft()
            used = sum(t for _, t in _window)
            if not _window or (used + tokens <= _TOKENS_PER_MINUTE and len(_window) < _REQUESTS_PER_MINUTE):
                _window.append((now, tokens))
                return
            time.sleep(max(0.5, 60 - (now - _window[0][0])))


def _normalise(vector: list[float]) -> list[float]:
    norm = math.sqrt(sum(v * v for v in vector)) or 1.0
    return [v / norm for v in vector]


# ── Local (sentence-transformers) ─────────────────────────────────────────────

def _get_model() -> Any:
    global _model
    if _model is None:
        try:
            from sentence_transformers import SentenceTransformer
        except ImportError as exc:
            raise ImportError("EMBEDDING_PROVIDER=local needs: pip install -r requirements-local.txt") from exc
        _model = SentenceTransformer(_LOCAL_MODEL)
    return _model


def _local(texts: list[str]) -> list[list[float]]:
    return _get_model().encode(texts, convert_to_numpy=True, show_progress_bar=False,
                               normalize_embeddings=True).tolist()
