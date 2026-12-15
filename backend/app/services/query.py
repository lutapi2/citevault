import json
import time
import uuid
from collections.abc import AsyncIterator
from dataclasses import asdict, dataclass
from typing import Any

from sqlalchemy.ext.asyncio import AsyncSession

from app.ai.base import LLMProvider
from app.ai.chunking import estimate_tokens
from app.ai.gemini import LLMProviderError
from app.ai.rag import (
    NO_CONTEXT_MESSAGE,
    CitationItem,
    build_citations,
    build_rag_prompts,
    extract_used_citation_indices,
)
from app.ai.retrieval import RetrievedChunk, hybrid_search
from app.services.telemetry import record_query_log
from app.services.workspaces import get_workspace


@dataclass(frozen=True, slots=True)
class QueryResult:
    """Completed RAG query response with citations and token/latency telemetry."""

    answer: str
    citations: list[CitationItem]
    used_citations: list[int]
    latency_ms: int
    prompt_tokens_estimate: int
    completion_tokens_estimate: int
    total_tokens_estimate: int


def format_sse_event(event: str, payload: dict[str, Any]) -> str:
    """Serialize an event name and JSON payload into an SSE frame."""
    return f"event: {event}\ndata: {json.dumps(payload, default=str)}\n\n"


def _citation_to_dict(citation: CitationItem) -> dict[str, Any]:
    """Convert a CitationItem dataclass into a JSON-serializable dictionary."""
    data = asdict(citation)
    data["chunk_id"] = str(citation.chunk_id)
    data["document_id"] = str(citation.document_id)
    return data


def _resolve_model_name(llm_provider: LLMProvider) -> str:
    return str(getattr(llm_provider, "chat_model", "unknown"))


async def retrieve_workspace_chunks(
    session: AsyncSession,
    llm_provider: LLMProvider,
    *,
    workspace_id: uuid.UUID,
    query: str,
    top_k: int = 6,
    document_ids: list[uuid.UUID] | None = None,
) -> list[RetrievedChunk]:
    """Verify workspace existence and run hybrid retrieval scoped to that workspace."""
    await get_workspace(session, workspace_id)
    return await hybrid_search(
        session,
        llm_provider,
        workspace_id=workspace_id,
        query=query,
        top_k=top_k,
        document_ids=document_ids,
    )


async def run_hybrid_search(
    session: AsyncSession,
    llm_provider: LLMProvider,
    *,
    workspace_id: uuid.UUID,
    query: str,
    top_k: int = 6,
    document_ids: list[uuid.UUID] | None = None,
) -> list[CitationItem]:
    """Execute workspace-scoped hybrid search and return numbered citations."""
    chunks = await retrieve_workspace_chunks(
        session,
        llm_provider,
        workspace_id=workspace_id,
        query=query,
        top_k=top_k,
        document_ids=document_ids,
    )
    return build_citations(chunks)


async def answer_query(
    session: AsyncSession,
    llm_provider: LLMProvider,
    *,
    workspace_id: uuid.UUID,
    question: str,
    top_k: int = 6,
    document_ids: list[uuid.UUID] | None = None,
) -> QueryResult:
    """Run hybrid retrieval, collect grounded answer, and record telemetry."""
    started = time.perf_counter()
    chunks = await retrieve_workspace_chunks(
        session,
        llm_provider,
        workspace_id=workspace_id,
        query=question,
        top_k=top_k,
        document_ids=document_ids,
    )
    model_name = _resolve_model_name(llm_provider)

    if not chunks:
        elapsed_ms = int((time.perf_counter() - started) * 1000)
        prompt_tokens = estimate_tokens(question)
        completion_tokens = estimate_tokens(NO_CONTEXT_MESSAGE)
        await record_query_log(
            session,
            workspace_id=workspace_id,
            question=question,
            answer=NO_CONTEXT_MESSAGE,
            top_k=top_k,
            retrieved_count=0,
            used_citation_count=0,
            prompt_tokens_estimate=prompt_tokens,
            completion_tokens_estimate=completion_tokens,
            latency_ms=elapsed_ms,
            status="no_context",
            model_name=model_name,
        )
        return QueryResult(
            answer=NO_CONTEXT_MESSAGE,
            citations=[],
            used_citations=[],
            latency_ms=elapsed_ms,
            prompt_tokens_estimate=prompt_tokens,
            completion_tokens_estimate=completion_tokens,
            total_tokens_estimate=prompt_tokens + completion_tokens,
        )

    system_prompt, user_prompt, citations = build_rag_prompts(question, chunks)
    prompt_tokens = estimate_tokens(system_prompt) + estimate_tokens(user_prompt)

    tokens = [
        token
        async for token in llm_provider.stream_answer(system_prompt, user_prompt)
    ]
    answer = "".join(tokens).strip() or NO_CONTEXT_MESSAGE
    used_citations = extract_used_citation_indices(answer, len(citations))
    completion_tokens = estimate_tokens(answer)
    elapsed_ms = int((time.perf_counter() - started) * 1000)

    await record_query_log(
        session,
        workspace_id=workspace_id,
        question=question,
        answer=answer,
        top_k=top_k,
        retrieved_count=len(citations),
        used_citation_count=len(used_citations),
        prompt_tokens_estimate=prompt_tokens,
        completion_tokens_estimate=completion_tokens,
        latency_ms=elapsed_ms,
        status="completed",
        model_name=model_name,
    )

    return QueryResult(
        answer=answer,
        citations=citations,
        used_citations=used_citations,
        latency_ms=elapsed_ms,
        prompt_tokens_estimate=prompt_tokens,
        completion_tokens_estimate=completion_tokens,
        total_tokens_estimate=prompt_tokens + completion_tokens,
    )


async def stream_rag_sse(
    *,
    session: AsyncSession,
    workspace_id: uuid.UUID,
    question: str,
    top_k: int,
    chunks: list[RetrievedChunk],
    llm_provider: LLMProvider,
) -> AsyncIterator[str]:
    """Stream citations, answer tokens, and completion telemetry over SSE."""
    started = time.perf_counter()
    model_name = _resolve_model_name(llm_provider)

    if not chunks:
        yield format_sse_event(
            "citations",
            {"workspace_id": str(workspace_id), "citations": []},
        )
        yield format_sse_event("token", {"text": NO_CONTEXT_MESSAGE})
        elapsed_ms = int((time.perf_counter() - started) * 1000)
        prompt_tokens = estimate_tokens(question)
        completion_tokens = estimate_tokens(NO_CONTEXT_MESSAGE)
        await record_query_log(
            session,
            workspace_id=workspace_id,
            question=question,
            answer=NO_CONTEXT_MESSAGE,
            top_k=top_k,
            retrieved_count=0,
            used_citation_count=0,
            prompt_tokens_estimate=prompt_tokens,
            completion_tokens_estimate=completion_tokens,
            latency_ms=elapsed_ms,
            status="no_context",
            model_name=model_name,
        )
        yield format_sse_event(
            "done",
            {
                "answer": NO_CONTEXT_MESSAGE,
                "used_citations": [],
                "latency_ms": elapsed_ms,
                "prompt_tokens_estimate": prompt_tokens,
                "completion_tokens_estimate": completion_tokens,
                "total_tokens_estimate": prompt_tokens + completion_tokens,
            },
        )
        return

    system_prompt, user_prompt, citations = build_rag_prompts(question, chunks)
    prompt_tokens = estimate_tokens(system_prompt) + estimate_tokens(user_prompt)

    yield format_sse_event(
        "citations",
        {
            "workspace_id": str(workspace_id),
            "citations": [_citation_to_dict(c) for c in citations],
        },
    )

    parts: list[str] = []
    try:
        async for token in llm_provider.stream_answer(system_prompt, user_prompt):
            parts.append(token)
            yield format_sse_event("token", {"text": token})
    except LLMProviderError as exc:
        elapsed_ms = int((time.perf_counter() - started) * 1000)
        partial = "".join(parts).strip()
        await record_query_log(
            session,
            workspace_id=workspace_id,
            question=question,
            answer=partial or str(exc),
            top_k=top_k,
            retrieved_count=len(citations),
            used_citation_count=0,
            prompt_tokens_estimate=prompt_tokens,
            completion_tokens_estimate=estimate_tokens(partial) if partial else 0,
            latency_ms=elapsed_ms,
            status="error",
            model_name=model_name,
        )
        yield format_sse_event("error", {"detail": str(exc)})
        return

    answer = "".join(parts).strip()
    used_citations = extract_used_citation_indices(answer, len(citations))
    completion_tokens = estimate_tokens(answer)
    elapsed_ms = int((time.perf_counter() - started) * 1000)

    await record_query_log(
        session,
        workspace_id=workspace_id,
        question=question,
        answer=answer,
        top_k=top_k,
        retrieved_count=len(citations),
        used_citation_count=len(used_citations),
        prompt_tokens_estimate=prompt_tokens,
        completion_tokens_estimate=completion_tokens,
        latency_ms=elapsed_ms,
        status="completed",
        model_name=model_name,
    )

    yield format_sse_event(
        "done",
        {
            "answer": answer,
            "used_citations": used_citations,
            "latency_ms": elapsed_ms,
            "prompt_tokens_estimate": prompt_tokens,
            "completion_tokens_estimate": completion_tokens,
            "total_tokens_estimate": prompt_tokens + completion_tokens,
        },
    )
