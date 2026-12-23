import uuid
from types import SimpleNamespace
from unittest.mock import AsyncMock, patch

import pytest

from app.ai.rag import CitationItem
from app.mcp_server import (
    list_workspaces_tool,
    verify_claim_groundedness_tool,
)


class _DummySessionCtx:
    async def __aenter__(self) -> object:
        return object()

    async def __aexit__(self, exc_type, exc, tb) -> bool:
        return False


def _dummy_session_factory(_db_url: str):
    return lambda: _DummySessionCtx()


@pytest.mark.asyncio
async def test_mcp_list_workspaces_tool_serializes_items() -> None:
    ws_id = uuid.uuid4()
    fake_ws = SimpleNamespace(id=ws_id, name="Demo", slug="demo")

    with (
        patch("app.mcp_server.get_session_factory", side_effect=_dummy_session_factory),
        patch("app.mcp_server.db_list_workspaces", new=AsyncMock(return_value=[fake_ws])),
    ):
        items = await list_workspaces_tool()

    assert items == [{"id": str(ws_id), "name": "Demo", "slug": "demo"}]


@pytest.mark.asyncio
async def test_mcp_verify_claim_groundedness_returns_scores() -> None:
    ws_id = uuid.uuid4()
    doc_id = uuid.uuid4()
    chunk_id = uuid.uuid4()
    fake_citation = CitationItem(
        index=1,
        chunk_id=chunk_id,
        document_id=doc_id,
        filename="architecture.md",
        chunk_index=0,
        page_number=2,
        section_title="Retrieval",
        excerpt="CiteVault uses reciprocal rank fusion with pgvector.",
        content="CiteVault uses reciprocal rank fusion with pgvector and PostgreSQL FTS.",
        vector_score=0.91,
        fts_score=0.45,
        rrf_score=0.032,
    )

    with (
        patch("app.mcp_server.get_session_factory", side_effect=_dummy_session_factory),
        patch("app.mcp_server.get_llm_provider", return_value=object()),
        patch("app.mcp_server.run_hybrid_search", new=AsyncMock(return_value=[fake_citation])),
    ):
        report = await verify_claim_groundedness_tool(
            workspace_id=str(ws_id),
            claim="CiteVault uses reciprocal rank fusion [1].",
            top_k=5,
        )

    assert report["workspace_id"] == str(ws_id)
    assert report["groundedness_score"] == 1.0
    assert report["citation_coverage"] == 1.0
    assert report["citations"][0]["filename"] == "architecture.md"
