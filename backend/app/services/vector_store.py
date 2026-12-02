"""
services/vector_store.py
-------------------------
Qdrant Cloud client and hybrid retrieval over evidence chunks.

Every chunk is stored with two kinds of vector:
  sparse — keyword weights computed locally (no API call). Qdrant applies IDF on the
           server, which gives BM25-style ranking: exact IDs, names and amounts
           ("INV-SLS-0268", "TN 45 BK 3318") are found reliably.
  dense  — a semantic embedding (services/embedding_service.py), only for narrative
           chunks (letters, statements, emails, minutes). Table rows and log lines are
           searched by keyword, which keeps the free embedding quota for prose.

Search runs both and fuses the rankings with Reciprocal Rank Fusion.

Connection:
  URL / API key: QDRANT_URL, QDRANT_API_KEY
  Collection:    {QDRANT_COLLECTION}_hybrid_{provider}{dimension}, e.g. verito_evidence_hybrid_gemini768

Collection schema (payload fields stored per vector):
  - user_id
  - investigation_id
  - evidence_id
  - filename
  - chunk_index
  - text  (the actual chunk content)
"""

from __future__ import annotations

import hashlib
import logging
import math
import re
import uuid
from collections import Counter
from typing import Any

from app.core.config import get_settings
from app.core.exceptions import ServiceException
from app.services.embedding_service import collection_suffix, dimension, embed_query, embed_texts
from app.services.chunking_service import chunk_text

settings = get_settings()
logger = logging.getLogger(__name__)

# Module-level singleton Qdrant client
_client: Any | None = None
_POINT_ID_NAMESPACE = uuid.UUID("6f60f3a2-47d0-4e5e-9c3d-cb2cfe80ec5f")


def _get_client() -> Any:
    """Lazy-load and return the Qdrant Cloud client singleton."""
    global _client
    if _client is not None:
        return _client

    if not settings.qdrant_url or not settings.qdrant_api_key:
        raise ServiceException(
            "Qdrant Cloud is not configured. "
            "Set QDRANT_URL and QDRANT_API_KEY in your .env file."
        )

    try:
        from qdrant_client import QdrantClient
    except ImportError as exc:
        raise ServiceException(
            "qdrant-client is not installed. Run: pip install qdrant-client"
        ) from exc

    _client = QdrantClient(
        url=settings.qdrant_url,
        api_key=settings.qdrant_api_key,
        timeout=30,
    )
    return _client


def collection_name() -> str:
    """Collection for the configured embedding model, e.g. verito_evidence_hybrid_gemini768."""
    return f"{settings.qdrant_collection}_hybrid_{collection_suffix()}"


# ── Keyword (sparse) vectors ──────────────────────────────────────────────────

_TOKEN = re.compile(r"[a-z0-9]+(?:[\-/.][a-z0-9]+)*")
_STOP = set("""a an and are as at be by for from has have in is it of on or that the this to was were will with
not no yes""".split())
_STRUCTURED_LINE = re.compile(r"^(?:\[(?:Row|Record|Message|Event|Sheet|Email)[^\]]*\]|\||Columns:|Total rows:|Total records:)")


def is_structured(text: str) -> bool:
    """Mostly table rows / record lines (searched by keyword) rather than prose."""
    lines = [line for line in text.split("\n") if line.strip()]
    structured = sum(bool(_STRUCTURED_LINE.match(line.strip())) for line in lines)
    return bool(lines) and structured / len(lines) >= 0.6


def _terms(text: str) -> list[str]:
    """Whole tokens plus their parts, so "INV-SLS-0268" matches both itself and "0268"."""
    terms = []
    for token in _TOKEN.findall(text.lower()):
        if token in _STOP:
            continue
        terms.append(token)
        parts = re.split(r"[\-/.]", token)
        if len(parts) > 1:
            terms += [part for part in parts if part and part not in _STOP]
    return terms


def sparse_vector(text: str):
    from qdrant_client.models import SparseVector

    counts = Counter(int(hashlib.md5(term.encode()).hexdigest()[:8], 16) for term in _terms(text))
    if not counts:
        counts = Counter({0: 1})
    indices = sorted(counts)
    return SparseVector(indices=indices, values=[1.0 + math.log(counts[i]) for i in indices])


_ready: set[str] = set()


def _ensure_collection() -> None:
    """
    Create the Qdrant collection if it does not already exist.
    Uses COSINE distance (all providers return L2-normalised vectors).
    Also ensures a keyword payload index exists on 'investigation_id'
    so filtered queries and deletes work without an error.
    """
    from qdrant_client.models import Distance, Modifier, PayloadSchemaType, SparseVectorParams, VectorParams

    client = _get_client()
    name = collection_name()
    if name in _ready:
        return

    existing = [c.name for c in client.get_collections().collections]
    if name not in existing:
        client.create_collection(
            collection_name=name,
            vectors_config={"dense": VectorParams(size=dimension(), distance=Distance.COSINE)},
            sparse_vectors_config={"sparse": SparseVectorParams(modifier=Modifier.IDF)},
        )

    # Ensure payload index on investigation_id for filtered queries / deletes.
    # This is idempotent — safe to call every startup.
    try:
        client.create_payload_index(
            collection_name=name,
            field_name="investigation_id",
            field_schema=PayloadSchemaType.KEYWORD,
        )
    except Exception:
        pass  # Index already exists — not an error

    try:
        client.create_payload_index(
            collection_name=name,
            field_name="user_id",
            field_schema=PayloadSchemaType.KEYWORD,
        )
    except Exception:
        pass

    # Ensure payload index on evidence_id for deduplication deletes.
    try:
        client.create_payload_index(
            collection_name=name,
            field_name="evidence_id",
            field_schema=PayloadSchemaType.KEYWORD,
        )
    except Exception:
        pass  # Index already exists — not an error
    _ready.add(name)


# ── Public API ────────────────────────────────────────────────────────────────

def store_evidence_chunks(
    *,
    text: str,
    user_id: str,
    investigation_id: str,
    evidence_id: str,
    filename: str,
    chunks: list[str] | None = None,
) -> int:
    """
    Embed each chunk and upsert into Qdrant Cloud.

    If `chunks` is provided (pre-computed by the caller) it is used directly —
    no re-chunking occurs.  If omitted, `text` is chunked internally.
    Passing pre-computed chunks avoids double-chunking when evidence_collector
    already chunked the text for logging/validation purposes.

    Args:
        text:              Full cleaned evidence text (used only if chunks=None).
        user_id:           ID of the owning user.
        investigation_id:  ID of the parent investigation.
        evidence_id:       Evidence identifier (e.g. E-001).
        filename:          Original filename.
        chunks:            Optional pre-computed list of chunk strings.

    Returns:
        Number of chunks stored (0 if text is empty or no chunks produced).
    """
    from qdrant_client.models import PointStruct

    # Use caller-supplied chunks if provided; otherwise chunk internally.
    # Chunks are normally strings, but dict chunks are accepted so future
    # page-aware parsers can pass metadata without changing this API.
    if chunks is None:
        chunks = chunk_text(text)
    if not chunks:
        return 0

    _ensure_collection()
    client = _get_client()

    # ── Deduplication: remove existing chunks for this evidence_id ─────────
    # Prevents duplicate vectors when re-processing the same evidence file.
    try:
        from qdrant_client.models import Filter, FieldCondition, MatchValue
        client.delete(
            collection_name=collection_name(),
            points_selector=Filter(
                must=[
                    FieldCondition(
                        key="user_id",
                        match=MatchValue(value=user_id),
                    ),
                    FieldCondition(
                        key="evidence_id",
                        match=MatchValue(value=evidence_id),
                    ),
                    FieldCondition(
                        key="investigation_id",
                        match=MatchValue(value=investigation_id),
                    ),
                ]
            ),
        )
    except Exception:
        pass  # Collection may not exist yet or no prior points — safe to ignore

    prepared_chunks = [
        {
            "text": chunk.get("text", "") if isinstance(chunk, dict) else str(chunk),
            "page": chunk.get("page") if isinstance(chunk, dict) else None,
        }
        for chunk in chunks
    ]
    prepared_chunks = [chunk for chunk in prepared_chunks if chunk["text"]]
    if not prepared_chunks:
        return 0

    narrative = [i for i, chunk in enumerate(prepared_chunks) if not is_structured(chunk["text"])]
    dense = dict(zip(narrative, embed_texts([prepared_chunks[i]["text"] for i in narrative]))) if narrative else {}

    points = [
        PointStruct(
            id=_point_id(user_id, investigation_id, evidence_id, i),
            vector={"sparse": sparse_vector(prepared_chunks[i]["text"]),
                    **({"dense": dense[i]} if i in dense else {})},
            payload={
                "user_id": user_id,
                "investigation_id": investigation_id,
                "evidence_id": evidence_id,
                "filename": filename,
                "chunk_index": i,
                "page": prepared_chunks[i]["page"],
                "structured": i not in dense,
                "text": prepared_chunks[i]["text"],  # store chunk text in payload for retrieval
            },
        )
        for i in range(len(prepared_chunks))
    ]

    client.upsert(
        collection_name=collection_name(),
        points=points,
    )

    return len(points)


def copy_investigation_chunks(source_id: str, user_id: str, investigation_id: str) -> int:
    """Copy a case's indexed chunks (vectors included) to another case — no embedding calls."""
    from qdrant_client.models import FieldCondition, Filter, MatchValue, PointStruct

    client = _get_client()
    selector = Filter(must=[FieldCondition(key="investigation_id", match=MatchValue(value=source_id))])
    copied, offset = 0, None
    while True:
        points, offset = client.scroll(collection_name(), scroll_filter=selector, limit=500, offset=offset,
                                       with_payload=True, with_vectors=True)
        if points:
            client.upsert(collection_name=collection_name(), wait=False, points=[
                PointStruct(
                    id=_point_id(user_id, investigation_id, p.payload["evidence_id"], p.payload["chunk_index"]),
                    vector=p.vector,
                    payload={**p.payload, "user_id": user_id, "investigation_id": investigation_id},
                )
                for p in points
            ])
            copied += len(points)
        if offset is None:
            return copied


def _point_id(user_id: str, investigation_id: str, evidence_id: str, chunk_index: int) -> str:
    """Stable point IDs make repeated upserts idempotent after network retries."""
    raw = f"{user_id}|{investigation_id}|{evidence_id}|{chunk_index}"
    return str(uuid.uuid5(_POINT_ID_NAMESPACE, raw))


def query_evidence(
    *,
    query: str,
    investigation_id: str,
    user_id: str | None = None,
    n_results: int = 5,
) -> list[dict]:
    """
    Query Qdrant Cloud for chunks semantically similar to `query`,
    filtered to a specific investigation.

    Args:
        query: Natural language question or search string.
        investigation_id: Filter results to this investigation only.
        user_id: Optional owner filter. Pass this in multi-user API calls.
        n_results: Maximum number of results to return.

    Returns:
        List of dicts with keys: text, evidence_id, filename, score.
    """
    from qdrant_client.models import Filter, FieldCondition, MatchValue

    from qdrant_client.models import Fusion, FusionQuery, Prefetch

    _ensure_collection()
    client = _get_client()

    must = [
        FieldCondition(
            key="investigation_id",
            match=MatchValue(value=investigation_id),
        )
    ]
    if user_id:
        must.append(
            FieldCondition(
                key="user_id",
                match=MatchValue(value=user_id),
            )
        )

    search_filter = Filter(must=must)

    prefetch = [Prefetch(query=sparse_vector(query), using="sparse", filter=search_filter, limit=n_results * 4)]
    try:
        prefetch.append(Prefetch(query=embed_query(query), using="dense", filter=search_filter, limit=n_results * 4))
    except Exception as exc:                      # embedding quota/outage: keyword search still answers
        logger.warning("Semantic search unavailable, using keyword search only: %s", exc)
    response = client.query_points(
        collection_name=collection_name(),
        prefetch=prefetch,
        query=FusionQuery(fusion=Fusion.RRF),
        query_filter=search_filter,
        limit=n_results,
        with_payload=True,
    )

    output: list[dict] = []
    for hit in response.points:
        payload = hit.payload or {}
        output.append(
            {
                "text": payload.get("text", ""),
                "evidence_id": payload.get("evidence_id", ""),
                "filename": payload.get("filename", ""),
                "investigation_id": payload.get("investigation_id", ""),
                "score": round(float(hit.score), 4),
            }
        )

    return output


def get_investigation_chunks(
    *,
    investigation_id: str,
    user_id: str | None = None,
    batch_size: int = 256,
) -> list[dict]:
    """
    Fetch every stored Qdrant chunk for an investigation.

    This is used by analysis agents that need complete coverage of the evidence,
    unlike semantic search which returns only the chunks matching a query.
    """
    from qdrant_client.models import Filter, FieldCondition, MatchValue

    _ensure_collection()
    client = _get_client()

    must = [
        FieldCondition(
            key="investigation_id",
            match=MatchValue(value=investigation_id),
        )
    ]
    if user_id:
        must.append(
            FieldCondition(
                key="user_id",
                match=MatchValue(value=user_id),
            )
        )

    chunks: list[dict] = []
    next_page_offset = None

    while True:
        points, next_page_offset = client.scroll(
            collection_name=collection_name(),
            scroll_filter=Filter(must=must),
            limit=batch_size,
            offset=next_page_offset,
            with_payload=True,
            with_vectors=False,
        )

        for point in points:
            payload = point.payload or {}
            text = payload.get("text", "")
            if not text:
                continue
            chunks.append(
                {
                    "text": text,
                    "investigation_id": payload.get("investigation_id", ""),
                    "evidence_id": payload.get("evidence_id", ""),
                    "filename": payload.get("filename", ""),
                    "chunk_index": payload.get("chunk_index", 0),
                    "page": payload.get("page"),
                    "user_id": payload.get("user_id", ""),
                }
            )

        if next_page_offset is None:
            break

    return sorted(
        chunks,
        key=lambda chunk: (
            str(chunk.get("evidence_id", "")),
            int(chunk.get("chunk_index") or 0),
        ),
    )


def delete_investigation_chunks(investigation_id: str, user_id: str | None = None,
                                evidence_id: str | None = None) -> None:
    """
    Delete an investigation's vector points (or one evidence file's, with evidence_id).

    Chunks are removed from every VERITO collection, including ones made by an earlier
    embedding model, so nothing from a deleted case stays searchable.
    """
    from qdrant_client.models import Filter, FieldCondition, MatchValue

    conditions = {"investigation_id": investigation_id, "user_id": user_id, "evidence_id": evidence_id}
    selector = Filter(must=[FieldCondition(key=key, match=MatchValue(value=value))
                            for key, value in conditions.items() if value])
    client = _get_client()
    names = {c.name for c in client.get_collections().collections
             if c.name.startswith(settings.qdrant_collection)}
    for name in names:
        client.delete(collection_name=name, points_selector=selector)
