import uuid
from collections.abc import AsyncIterator
from datetime import UTC, datetime

import pytest
from fastapi.testclient import TestClient

from app.ai.evals import (
    compute_heuristic_groundedness,
    compute_recall_at_k,
)
from app.ai.rag import NO_CONTEXT_MESSAGE, CitationItem
from app.ai.retrieval import RetrievedChunk
from app.api.deps import get_llm_provider_dep
from app.db.models import QueryLog
from app.db.session import get_db_session
from app.main import app
from app.services.telemetry import WorkspaceMetricsSummary


def _citation(index: int, filename: str, content: str) -> CitationItem:
    return CitationItem(
        index=index,
        chunk_id=uuid.uuid4(),
        document_id=uuid.uuid4(),
        filename=filename,
        chunk_index=index - 1,
        page_number=1,
        section_title=None,
        excerpt=content,
        content=content,
        vector_score=0.9,
        fts_score=0.5,
        rrf_score=0.03,
    )


def test_compute_recall_at_k_and_groundedness() -> None:
    """Verify Recall@K and heuristic groundedness scoring."""
    items = [
        _citation(1, "retrieval.md", "pgvector HNSW cosine distance and tsvector FTS"),
        _citation(2, "security.md", "workspace_id isolation enforces tenant boundaries"),
    ]

    recall_full = compute_recall_at_k(
        items,
        expected_filenames=("retrieval.md",),
        expected_keywords=("pgvector", "tsvector"),
        k=2,
    )
    assert recall_full == 1.0

    recall_k1 = compute_recall_at_k(
        items,
        expected_filenames=("retrieval.md", "security.md"),
        k=1,
    )
    assert recall_k1 == 0.5

    with pytest.raises(ValueError):
        compute_recall_at_k(items, k=0)

    grounded, coverage = compute_heuristic_groundedness(
        "CiteVault uses pgvector cosine distance and tsvector FTS [1].",
        items,
    )
    assert coverage == 1.0
    assert grounded >= 0.8

    honest_score, honest_cov = compute_heuristic_groundedness(NO_CONTEXT_MESSAGE, [])
    assert (honest_score, honest_cov) == (1.0, 1.0)


class _EvalStubLLM:
    chat_model = "gemini-3.5-flash-lite"

    async def embed_texts(self, texts: list[str]) -> list[list[float]]:
        return [[0.01] * 768 for _ in texts]

    async def stream_answer(self, system_prompt: str, user_prompt: str) -> AsyncIterator[str]:
        if "groundedness evaluator" in system_prompt:
            yield '{"score": 0.95, "reason": "Supported by citation [1]."}'
            return
        yield "Hybrid search combines pgvector and tsvector using RRF [1]."


class _EvalSessionDouble:
    def __init__(self) -> None:
        self.logs: list[QueryLog] = []

    def add(self, obj: object) -> None:
        if isinstance(obj, QueryLog):
            self.logs.append(obj)

    async def commit(self) -> None:
        return None

    async def refresh(self, _obj: object) -> None:
        return None


def test_evals_and_metrics_endpoints(monkeypatch: pytest.MonkeyPatch) -> None:
    """Verify POST /evals and GET /metrics endpoints end-to-end."""
    ws_id = uuid.uuid4()
    chunk = RetrievedChunk(
        chunk_id=uuid.uuid4(),
        document_id=uuid.uuid4(),
        filename="retrieval.md",
        chunk_index=0,
        page_number=None,
        section_title="Overview",
        content="Hybrid search combines pgvector and tsvector using RRF.",
        vector_score=0.91,
        fts_score=0.66,
        rrf_score=0.032,
    )

    async def fake_retrieve(*_args, **_kwargs):
        return [chunk]

    async def fake_metrics(_session, workspace_id: uuid.UUID, limit: int = 20):
        log = QueryLog(
            id=uuid.uuid4(),
            workspace_id=workspace_id,
            question="How does hybrid search work?",
            answer="Hybrid search combines pgvector and tsvector [1].",
            top_k=5,
            retrieved_count=1,
            used_citation_count=1,
            prompt_tokens_estimate=40,
            completion_tokens_estimate=12,
            total_tokens_estimate=52,
            latency_ms=110,
            status="completed",
            model_name="gemini-3.5-flash-lite",
            created_at=datetime.now(UTC),
        )
        return WorkspaceMetricsSummary(
            workspace_id=workspace_id,
            total_queries=1,
            avg_latency_ms=110.0,
            total_tokens_estimate=52,
            avg_used_citations=1.0,
            recent_logs=[log][:limit],
        )

    monkeypatch.setattr("app.services.query.retrieve_workspace_chunks", fake_retrieve)
    monkeypatch.setattr("app.api.v1.query.get_workspace_metrics", fake_metrics)

    session_double = _EvalSessionDouble()

    async def fake_db():
        yield session_double

    app.dependency_overrides[get_db_session] = fake_db
    app.dependency_overrides[get_llm_provider_dep] = lambda: _EvalStubLLM()

    try:
        client = TestClient(app)

        r_eval = client.post(
            f"/api/v1/workspaces/{ws_id}/evals",
            json={
                "k": 5,
                "use_llm_judge": True,
                "cases": [
                    {
                        "question": "How does hybrid search work?",
                        "expected_filenames": ["retrieval.md"],
                        "expected_keywords": ["pgvector", "tsvector"],
                    }
                ],
            },
        )
        assert r_eval.status_code == 200, r_eval.text
        report = r_eval.json()
        assert report["mean_recall_at_k"] == 1.0
        assert report["mean_groundedness"] == 0.95
        assert report["results"][0]["judge_reason"] == "Supported by citation [1]."
        assert len(session_double.logs) == 1

        r_metrics = client.get(f"/api/v1/workspaces/{ws_id}/metrics")
        assert r_metrics.status_code == 200, r_metrics.text
        metrics = r_metrics.json()
        assert metrics["total_queries"] == 1
        assert metrics["total_tokens_estimate"] == 52
        assert metrics["recent_logs"][0]["model_name"] == "gemini-3.5-flash-lite"
    finally:
        app.dependency_overrides.clear()
