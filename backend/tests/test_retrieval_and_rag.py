import json
import uuid
from collections.abc import AsyncIterator

import pytest
from fastapi.testclient import TestClient

from app.ai.gemini import LLMProviderError
from app.ai.rag import (
    NO_CONTEXT_MESSAGE,
    build_rag_prompts,
    extract_used_citation_indices,
)
from app.ai.retrieval import RankedCandidate, RetrievedChunk, fuse_reciprocal_rank
from app.api.deps import get_llm_provider_dep
from app.db.models import QueryLog
from app.db.session import get_db_session
from app.main import app
from app.services.workspaces import WorkspaceNotFoundError


def _candidate(chunk_id: uuid.UUID, idx: int, score: float, text: str) -> RankedCandidate:
    return RankedCandidate(
        chunk_id=chunk_id,
        document_id=uuid.UUID("00000000-0000-0000-0000-000000000001"),
        filename="guide.md",
        chunk_index=idx,
        page_number=None,
        section_title="Architecture",
        content=text,
        score=score,
    )


def _parse_sse(raw_text: str) -> list[tuple[str, dict]]:
    events: list[tuple[str, dict]] = []
    for block in raw_text.strip().split("\n\n"):
        if not block.strip():
            continue
        event_name = ""
        data_json = "{}"
        for line in block.splitlines():
            if line.startswith("event:"):
                event_name = line[6:].strip()
            elif line.startswith("data:"):
                data_json = line[5:].strip()
        events.append((event_name, json.loads(data_json)))
    return events


def test_fuse_reciprocal_rank_boosts_overlap_and_validates_args() -> None:
    """Chunks ranking well in both vector and FTS should outrank single-branch hits."""
    c1, c2, c3 = uuid.uuid4(), uuid.uuid4(), uuid.uuid4()
    vector_ranked = [
        _candidate(c1, 0, 0.92, "vector top"),
        _candidate(c2, 1, 0.85, "both branches"),
    ]
    fts_ranked = [
        _candidate(c3, 2, 0.99, "fts only top"),
        _candidate(c2, 1, 0.70, "both branches"),
    ]

    fused = fuse_reciprocal_rank(vector_ranked, fts_ranked, top_k=3, rrf_k=60)
    assert len(fused) == 3
    assert fused[0].chunk_id == c2
    assert fused[0].vector_score == pytest.approx(0.85)
    assert fused[0].fts_score == pytest.approx(0.70)
    assert fused[0].rrf_score == pytest.approx(2.0 / 62.0)

    # c1 and c3 tie on RRF (1/61); tie-breaker prefers semantic vector hit c1, then FTS hit c3.
    assert fused[1].chunk_id == c1
    assert fused[1].vector_score == pytest.approx(0.92)
    assert fused[1].fts_score is None
    assert fused[2].chunk_id == c3
    assert fused[2].vector_score is None
    assert fused[2].fts_score == pytest.approx(0.99)

    truncated = fuse_reciprocal_rank(vector_ranked, fts_ranked, top_k=2, rrf_k=60)
    assert len(truncated) == 2

    with pytest.raises(ValueError):
        fuse_reciprocal_rank([], [], top_k=0)
    with pytest.raises(ValueError):
        fuse_reciprocal_rank([], [], rrf_k=0)


def test_build_rag_prompts_and_extract_citations() -> None:
    """Verify numbered prompt formatting and valid citation index parsing."""
    chunks = [
        RetrievedChunk(
            chunk_id=uuid.uuid4(),
            document_id=uuid.uuid4(),
            filename="spec.pdf",
            chunk_index=0,
            page_number=3,
            section_title=None,
            content="Reciprocal Rank Fusion combines semantic and keyword rankings.",
            vector_score=0.91,
            fts_score=0.45,
            rrf_score=0.032,
        ),
        RetrievedChunk(
            chunk_id=uuid.uuid4(),
            document_id=uuid.uuid4(),
            filename="notes.md",
            chunk_index=1,
            page_number=None,
            section_title="Isolation",
            content="Every chunk is scoped by workspace_id.",
            vector_score=0.80,
            fts_score=None,
            rrf_score=0.016,
        ),
    ]

    system_prompt, user_prompt, citations = build_rag_prompts("How does RRF work?", chunks)
    assert "[1]" in system_prompt
    assert "[1] (spec.pdf | p. 3)" in user_prompt
    assert "[2] (notes.md | section: Isolation)" in user_prompt
    assert len(citations) == 2

    used = extract_used_citation_indices(
        "RRF merges rankings [2] and [1, 2], ignoring out-of-range [99] and [1].",
        max_index=2,
    )
    assert used == [2, 1]


class _StubStreamingLLM:
    def __init__(self, tokens: list[str] | None = None, fail_mid_stream: bool = False) -> None:
        self.tokens = tokens or ["Hybrid ", "search uses RRF [1]."]
        self.fail_mid_stream = fail_mid_stream
        self.stream_calls = 0

    async def embed_texts(self, texts: list[str]) -> list[list[float]]:
        return [[0.01] * 768 for _ in texts]

    async def stream_answer(self, system_prompt: str, user_prompt: str) -> AsyncIterator[str]:
        self.stream_calls += 1
        for idx, tok in enumerate(self.tokens):
            if self.fail_mid_stream and idx == 1:
                raise LLMProviderError("Upstream stream dropped")
            yield tok


class _TelemetrySessionDouble:
    def __init__(self) -> None:
        self.logs: list[QueryLog] = []

    def add(self, obj: object) -> None:
        if isinstance(obj, QueryLog):
            self.logs.append(obj)

    async def commit(self) -> None:
        return None

    async def refresh(self, _obj: object) -> None:
        return None


def test_search_query_and_sse_stream_endpoints(monkeypatch: pytest.MonkeyPatch) -> None:
    """Verify /search, /query, and /query/stream SSE lifecycle and edge cases."""
    ws_id = uuid.uuid4()
    sample_chunks = [
        RetrievedChunk(
            chunk_id=uuid.uuid4(),
            document_id=uuid.uuid4(),
            filename="architecture.md",
            chunk_index=0,
            page_number=None,
            section_title="Retrieval",
            content="CiteVault uses pgvector HNSW and tsvector with RRF.",
            vector_score=0.93,
            fts_score=0.62,
            rrf_score=0.0325,
        )
    ]

    async def fake_retrieve(*_args, workspace_id: uuid.UUID, **_kwargs):
        if workspace_id != ws_id:
            raise WorkspaceNotFoundError(f"Workspace '{workspace_id}' not found.")
        return sample_chunks

    monkeypatch.setattr("app.services.query.retrieve_workspace_chunks", fake_retrieve)
    monkeypatch.setattr("app.api.v1.query.retrieve_workspace_chunks", fake_retrieve)

    stub_llm = _StubStreamingLLM()
    session_double = _TelemetrySessionDouble()

    async def fake_db():
        yield session_double

    app.dependency_overrides[get_db_session] = fake_db
    app.dependency_overrides[get_llm_provider_dep] = lambda: stub_llm

    try:
        client = TestClient(app)

        # 1. /search returns citations
        r_search = client.post(
            f"/api/v1/workspaces/{ws_id}/search",
            json={"query": "RRF", "top_k": 3},
        )
        assert r_search.status_code == 200
        assert len(r_search.json()["citations"]) == 1
        assert r_search.json()["citations"][0]["index"] == 1

        # 2. /query returns grounded answer + used_citations
        r_query = client.post(
            f"/api/v1/workspaces/{ws_id}/query",
            json={"question": "How does retrieval work?"},
        )
        assert r_query.status_code == 200
        q_data = r_query.json()
        assert q_data["answer"] == "Hybrid search uses RRF [1]."
        assert q_data["used_citations"] == [1]
        assert q_data["total_tokens_estimate"] > 0
        assert len(session_double.logs) == 1
        assert session_double.logs[0].status == "completed"

        # 3. /query/stream emits citations -> tokens -> done
        r_stream = client.post(
            f"/api/v1/workspaces/{ws_id}/query/stream",
            json={"question": "How does retrieval work?"},
        )
        assert r_stream.status_code == 200
        assert r_stream.headers["content-type"].startswith("text/event-stream")
        events = _parse_sse(r_stream.text)
        assert [name for name, _ in events] == ["citations", "token", "token", "done"]
        assert events[0][1]["citations"][0]["filename"] == "architecture.md"
        assert events[1][1]["text"] == "Hybrid "
        assert events[2][1]["text"] == "search uses RRF [1]."
        assert events[3][1]["used_citations"] == [1]
        assert events[3][1]["total_tokens_estimate"] > 0
        assert len(session_double.logs) == 2

        # 4. Unknown workspace returns 404
        r_missing = client.post(
            f"/api/v1/workspaces/{uuid.uuid4()}/query/stream",
            json={"question": "Test"},
        )
        assert r_missing.status_code == 404

        # 5. Mid-stream LLM error emits event: error
        app.dependency_overrides[get_llm_provider_dep] = lambda: _StubStreamingLLM(
            tokens=["partial ", "ignored"],
            fail_mid_stream=True,
        )
        r_err_stream = client.post(
            f"/api/v1/workspaces/{ws_id}/query/stream",
            json={"question": "Trigger error"},
        )
        err_events = _parse_sse(r_err_stream.text)
        assert [name for name, _ in err_events] == ["citations", "token", "error"]
        assert "Upstream stream dropped" in err_events[2][1]["detail"]

        # 6. Empty retrieval skips LLM stream and yields grounded fallback
        async def empty_retrieve(*_args, **_kwargs):
            return []

        monkeypatch.setattr("app.api.v1.query.retrieve_workspace_chunks", empty_retrieve)
        no_call_llm = _StubStreamingLLM()
        app.dependency_overrides[get_llm_provider_dep] = lambda: no_call_llm
        r_empty = client.post(
            f"/api/v1/workspaces/{ws_id}/query/stream",
            json={"question": "Unrelated topic"},
        )
        empty_events = _parse_sse(r_empty.text)
        assert no_call_llm.stream_calls == 0
        assert empty_events[0][1]["citations"] == []
        assert empty_events[1][1]["text"] == NO_CONTEXT_MESSAGE
        assert empty_events[2][1]["used_citations"] == []
    finally:
        app.dependency_overrides.clear()
