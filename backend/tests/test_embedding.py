"""
tests/test_embedding.py
------------------------
Embedding service: batching, normalisation, task types and retries — offline, with
the HTTP client faked. One opt-in live check calls the real provider:

    RUN_LIVE_INTEGRATION=1 ./venv/Scripts/python.exe -m pytest tests/test_embedding.py
"""

import math
import os

import pytest

from app.services import embedding_service


class _Response:
    def __init__(self, status: int, payload: dict | None = None, headers: dict | None = None) -> None:
        self.status_code, self._payload, self.headers, self.text = status, payload or {}, headers or {}, ""

    def json(self) -> dict:
        return self._payload


class _Client:
    """Records requests; answers 429 once, then vectors of the requested size."""

    def __init__(self, calls: list, fail_first: bool = False, **_kwargs) -> None:
        self.calls, self.fail_first = calls, fail_first

    def __enter__(self):
        return self

    def __exit__(self, *_args):
        return False

    def post(self, url, headers=None, json=None):
        self.calls.append(json)
        if self.fail_first and len(self.calls) == 1:
            return _Response(429, headers={"retry-after": "0"})
        size = json["requests"][0]["outputDimensionality"]
        return _Response(200, {"embeddings": [{"values": [3.0] + [4.0] + [0.0] * (size - 2)}
                                              for _ in json["requests"]]})


@pytest.fixture
def fake_gemini(monkeypatch):
    import httpx

    calls: list = []
    settings = embedding_service.get_settings()
    monkeypatch.setattr(settings, "embedding_provider", "gemini")
    monkeypatch.setattr(settings, "gemini_api_key", "test-key")
    monkeypatch.setattr(embedding_service, "_pace", lambda tokens: None)
    monkeypatch.setattr(embedding_service.time, "sleep", lambda seconds: None)
    monkeypatch.setattr(httpx, "Client", lambda **kw: _Client(calls, **kw))
    return calls


def test_documents_are_batched_and_normalised(fake_gemini):
    vectors = embedding_service.embed_texts([f"chunk {i}" for i in range(120)])
    assert len(vectors) == 120 and len(fake_gemini) == 3                       # batches of 50
    assert all(r["taskType"] == "RETRIEVAL_DOCUMENT" for call in fake_gemini for r in call["requests"])
    assert math.isclose(math.sqrt(sum(v * v for v in vectors[0])), 1.0)
    assert vectors[0][:2] == [0.6, 0.8]


def test_query_uses_query_task_and_retries_rate_limits(monkeypatch):
    import httpx

    calls: list = []
    settings = embedding_service.get_settings()
    monkeypatch.setattr(settings, "embedding_provider", "gemini")
    monkeypatch.setattr(settings, "gemini_api_key", "test-key")
    monkeypatch.setattr(embedding_service, "_pace", lambda tokens: None)
    monkeypatch.setattr(embedding_service.time, "sleep", lambda seconds: None)
    monkeypatch.setattr(httpx, "Client", lambda **kw: _Client(calls, fail_first=True, **kw))
    vector = embedding_service.embed_query("who approved the orders?")
    assert len(vector) == settings.embedding_dimension and len(calls) == 2      # 429, then success
    assert calls[-1]["requests"][0]["taskType"] == "RETRIEVAL_QUERY"


def test_empty_input_returns_empty_list():
    assert embedding_service.embed_texts([]) == []


def test_collection_suffix_names_provider_and_dimension(monkeypatch):
    settings = embedding_service.get_settings()
    monkeypatch.setattr(settings, "embedding_provider", "gemini")
    monkeypatch.setattr(settings, "embedding_dimension", 768)
    assert embedding_service.collection_suffix() == "gemini768"


@pytest.mark.integration
@pytest.mark.skipif(os.getenv("RUN_LIVE_INTEGRATION") != "1", reason="set RUN_LIVE_INTEGRATION=1 to call the API")
def test_live_semantic_similarity():
    texts = ["A black sedan was parked near the crime scene.",
             "The recipe requires two cups of flour and one egg."]
    query = embedding_service.embed_query("black vehicle spotted at the location")
    similar, unrelated = embedding_service.embed_texts(texts)
    dot = lambda a, b: sum(x * y for x, y in zip(a, b))  # noqa: E731
    assert len(query) == embedding_service.dimension()
    assert dot(query, similar) > dot(query, unrelated)
