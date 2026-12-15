import uuid
from datetime import datetime
from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException, Query, status
from fastapi.responses import StreamingResponse
from pydantic import BaseModel, ConfigDict, Field
from sqlalchemy.ext.asyncio import AsyncSession

from app.ai.base import LLMProvider
from app.ai.gemini import LLMProviderError
from app.api.deps import get_llm_provider_dep
from app.db.session import get_db_session
from app.services.query import (
    answer_query,
    retrieve_workspace_chunks,
    run_hybrid_search,
    stream_rag_sse,
)
from app.services.telemetry import get_workspace_metrics

router = APIRouter(prefix="/workspaces/{workspace_id}", tags=["query"])


class CitationResponse(BaseModel):
    """Numbered citation returned by hybrid search and RAG queries."""

    model_config = ConfigDict(from_attributes=True)

    index: int
    chunk_id: uuid.UUID
    document_id: uuid.UUID
    filename: str
    chunk_index: int
    page_number: int | None
    section_title: str | None
    excerpt: str
    content: str
    vector_score: float | None
    fts_score: float | None
    rrf_score: float


class SearchRequest(BaseModel):
    """Hybrid search payload scoped to a workspace."""

    query: str = Field(min_length=1, max_length=4000)
    top_k: int = Field(default=6, ge=1, le=20)
    document_ids: list[uuid.UUID] | None = None


class SearchResponse(BaseModel):
    """Hybrid search response containing RRF-ranked citations."""

    workspace_id: uuid.UUID
    query: str
    citations: list[CitationResponse]


class QueryRequest(BaseModel):
    """Grounded RAG question payload scoped to a workspace."""

    question: str = Field(min_length=1, max_length=4000)
    top_k: int = Field(default=6, ge=1, le=20)
    document_ids: list[uuid.UUID] | None = None


class QueryResponse(BaseModel):
    """Non-streaming RAG response with inline [n] citations and telemetry."""

    workspace_id: uuid.UUID
    question: str
    answer: str
    citations: list[CitationResponse]
    used_citations: list[int]
    latency_ms: int
    prompt_tokens_estimate: int
    completion_tokens_estimate: int
    total_tokens_estimate: int


class QueryLogResponse(BaseModel):
    """Serialized query telemetry log item."""

    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    question: str
    top_k: int
    retrieved_count: int
    used_citation_count: int
    prompt_tokens_estimate: int
    completion_tokens_estimate: int
    total_tokens_estimate: int
    latency_ms: int
    status: str
    model_name: str
    created_at: datetime


class WorkspaceMetricsResponse(BaseModel):
    """Workspace-level latency, token, and citation telemetry summary."""

    workspace_id: uuid.UUID
    total_queries: int
    avg_latency_ms: float
    total_tokens_estimate: int
    avg_used_citations: float
    recent_logs: list[QueryLogResponse]


@router.post("/search", response_model=SearchResponse)
async def hybrid_search_endpoint(
    workspace_id: uuid.UUID,
    payload: SearchRequest,
    session: Annotated[AsyncSession, Depends(get_db_session)],
    llm_provider: Annotated[LLMProvider, Depends(get_llm_provider_dep)],
) -> SearchResponse:
    """Execute hybrid vector + full-text search with RRF fusion."""
    try:
        citations = await run_hybrid_search(
            session,
            llm_provider,
            workspace_id=workspace_id,
            query=payload.query,
            top_k=payload.top_k,
            document_ids=payload.document_ids,
        )
    except ValueError as exc:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail=str(exc),
        ) from exc
    except LLMProviderError as exc:
        raise HTTPException(status_code=status.HTTP_502_BAD_GATEWAY, detail=str(exc)) from exc

    return SearchResponse(
        workspace_id=workspace_id,
        query=payload.query,
        citations=[CitationResponse.model_validate(c) for c in citations],
    )


@router.post("/query", response_model=QueryResponse)
async def query_workspace_endpoint(
    workspace_id: uuid.UUID,
    payload: QueryRequest,
    session: Annotated[AsyncSession, Depends(get_db_session)],
    llm_provider: Annotated[LLMProvider, Depends(get_llm_provider_dep)],
) -> QueryResponse:
    """Answer a question strictly grounded in workspace documents."""
    try:
        result = await answer_query(
            session,
            llm_provider,
            workspace_id=workspace_id,
            question=payload.question,
            top_k=payload.top_k,
            document_ids=payload.document_ids,
        )
    except ValueError as exc:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail=str(exc),
        ) from exc
    except LLMProviderError as exc:
        raise HTTPException(status_code=status.HTTP_502_BAD_GATEWAY, detail=str(exc)) from exc

    return QueryResponse(
        workspace_id=workspace_id,
        question=payload.question,
        answer=result.answer,
        citations=[CitationResponse.model_validate(c) for c in result.citations],
        used_citations=result.used_citations,
        latency_ms=result.latency_ms,
        prompt_tokens_estimate=result.prompt_tokens_estimate,
        completion_tokens_estimate=result.completion_tokens_estimate,
        total_tokens_estimate=result.total_tokens_estimate,
    )


@router.post("/query/stream")
async def stream_query_workspace_endpoint(
    workspace_id: uuid.UUID,
    payload: QueryRequest,
    session: Annotated[AsyncSession, Depends(get_db_session)],
    llm_provider: Annotated[LLMProvider, Depends(get_llm_provider_dep)],
) -> StreamingResponse:
    """Stream citations and grounded answer tokens over Server-Sent Events (SSE)."""
    try:
        chunks = await retrieve_workspace_chunks(
            session,
            llm_provider,
            workspace_id=workspace_id,
            query=payload.question,
            top_k=payload.top_k,
            document_ids=payload.document_ids,
        )
    except ValueError as exc:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail=str(exc),
        ) from exc
    except LLMProviderError as exc:
        raise HTTPException(status_code=status.HTTP_502_BAD_GATEWAY, detail=str(exc)) from exc

    return StreamingResponse(
        stream_rag_sse(
            session=session,
            workspace_id=workspace_id,
            question=payload.question,
            top_k=payload.top_k,
            chunks=chunks,
            llm_provider=llm_provider,
        ),
        media_type="text/event-stream",
        headers={
            "Cache-Control": "no-cache",
            "Connection": "keep-alive",
            "X-Accel-Buffering": "no",
        },
    )


@router.get("/metrics", response_model=WorkspaceMetricsResponse)
async def workspace_metrics_endpoint(
    workspace_id: uuid.UUID,
    session: Annotated[AsyncSession, Depends(get_db_session)],
    limit: Annotated[int, Query(ge=1, le=100)] = 20,
) -> WorkspaceMetricsResponse:
    """Return latency, token, and citation telemetry for a workspace."""
    summary = await get_workspace_metrics(session, workspace_id, limit=limit)
    return WorkspaceMetricsResponse(
        workspace_id=summary.workspace_id,
        total_queries=summary.total_queries,
        avg_latency_ms=summary.avg_latency_ms,
        total_tokens_estimate=summary.total_tokens_estimate,
        avg_used_citations=summary.avg_used_citations,
        recent_logs=[QueryLogResponse.model_validate(log) for log in summary.recent_logs],
    )
