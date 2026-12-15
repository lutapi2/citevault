import uuid
from dataclasses import dataclass

from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.ai.base import LLMProvider
from app.db.models import Document, DocumentChunk


@dataclass(frozen=True, slots=True)
class RankedCandidate:
    """Single retrieval candidate returned from either vector or FTS branch."""

    chunk_id: uuid.UUID
    document_id: uuid.UUID
    filename: str
    chunk_index: int
    page_number: int | None
    section_title: str | None
    content: str
    score: float


@dataclass(frozen=True, slots=True)
class RetrievedChunk:
    """Fused retrieval hit scored via Reciprocal Rank Fusion (RRF)."""

    chunk_id: uuid.UUID
    document_id: uuid.UUID
    filename: str
    chunk_index: int
    page_number: int | None
    section_title: str | None
    content: str
    vector_score: float | None
    fts_score: float | None
    rrf_score: float


def fuse_reciprocal_rank(
    vector_ranked: list[RankedCandidate],
    fts_ranked: list[RankedCandidate],
    *,
    top_k: int = 6,
    rrf_k: int = 60,
) -> list[RetrievedChunk]:
    """Combine vector and full-text ranked lists using Reciprocal Rank Fusion."""
    if top_k <= 0:
        raise ValueError("top_k must be positive")
    if rrf_k <= 0:
        raise ValueError("rrf_k must be positive")

    scores: dict[uuid.UUID, float] = {}
    vector_scores: dict[uuid.UUID, float] = {}
    fts_scores: dict[uuid.UUID, float] = {}
    candidates: dict[uuid.UUID, RankedCandidate] = {}

    for rank, item in enumerate(vector_ranked, start=1):
        candidates[item.chunk_id] = item
        vector_scores[item.chunk_id] = item.score
        scores[item.chunk_id] = scores.get(item.chunk_id, 0.0) + (1.0 / (rrf_k + rank))

    for rank, item in enumerate(fts_ranked, start=1):
        candidates.setdefault(item.chunk_id, item)
        fts_scores[item.chunk_id] = item.score
        scores[item.chunk_id] = scores.get(item.chunk_id, 0.0) + (1.0 / (rrf_k + rank))

    fused = [
        RetrievedChunk(
            chunk_id=chunk_id,
            document_id=item.document_id,
            filename=item.filename,
            chunk_index=item.chunk_index,
            page_number=item.page_number,
            section_title=item.section_title,
            content=item.content,
            vector_score=vector_scores.get(chunk_id),
            fts_score=fts_scores.get(chunk_id),
            rrf_score=scores[chunk_id],
        )
        for chunk_id, item in candidates.items()
    ]

    fused.sort(
        key=lambda hit: (
            hit.rrf_score,
            hit.vector_score if hit.vector_score is not None else -1.0,
            hit.fts_score if hit.fts_score is not None else -1.0,
        ),
        reverse=True,
    )
    return fused[:top_k]


def _build_candidate_base_stmt(
    workspace_id: uuid.UUID,
    score_expr,
    document_ids: list[uuid.UUID] | None,
):
    """Build the shared workspace-scoped chunk selection query."""
    stmt = (
        select(
            DocumentChunk.id,
            DocumentChunk.document_id,
            Document.filename,
            DocumentChunk.chunk_index,
            DocumentChunk.page_number,
            DocumentChunk.section_title,
            DocumentChunk.content,
            score_expr,
        )
        .join(Document, Document.id == DocumentChunk.document_id)
        .where(DocumentChunk.workspace_id == workspace_id)
    )
    if document_ids:
        stmt = stmt.where(DocumentChunk.document_id.in_(document_ids))
    return stmt


def _rows_to_candidates(rows) -> list[RankedCandidate]:
    """Map SQLAlchemy result tuples into RankedCandidate dataclasses."""
    return [
        RankedCandidate(
            chunk_id=row.id,
            document_id=row.document_id,
            filename=row.filename,
            chunk_index=row.chunk_index,
            page_number=row.page_number,
            section_title=row.section_title,
            content=row.content,
            score=float(row[7]),
        )
        for row in rows
    ]


async def _vector_search(
    session: AsyncSession,
    *,
    workspace_id: uuid.UUID,
    query_vector: list[float],
    limit: int,
    document_ids: list[uuid.UUID] | None,
) -> list[RankedCandidate]:
    """Run cosine-similarity search scoped strictly to `workspace_id`."""
    distance = DocumentChunk.embedding.cosine_distance(query_vector)
    similarity = (1.0 - distance).label("similarity")

    stmt = _build_candidate_base_stmt(workspace_id, similarity, document_ids)
    stmt = stmt.order_by(distance.asc()).limit(limit)
    rows = (await session.execute(stmt)).all()
    return _rows_to_candidates(rows)


async def _fts_search(
    session: AsyncSession,
    *,
    workspace_id: uuid.UUID,
    query: str,
    limit: int,
    document_ids: list[uuid.UUID] | None,
) -> list[RankedCandidate]:
    """Run PostgreSQL full-text search scoped strictly to `workspace_id`."""
    tsquery = func.websearch_to_tsquery("english", query)
    rank_expr = func.ts_rank_cd(DocumentChunk.search_vector, tsquery).label("fts_rank")

    stmt = _build_candidate_base_stmt(workspace_id, rank_expr, document_ids)
    stmt = stmt.where(DocumentChunk.search_vector.op("@@")(tsquery))
    stmt = stmt.order_by(rank_expr.desc()).limit(limit)
    rows = (await session.execute(stmt)).all()
    return _rows_to_candidates(rows)


async def hybrid_search(
    session: AsyncSession,
    llm_provider: LLMProvider,
    *,
    workspace_id: uuid.UUID,
    query: str,
    top_k: int = 6,
    candidate_limit: int = 20,
    rrf_k: int = 60,
    document_ids: list[uuid.UUID] | None = None,
) -> list[RetrievedChunk]:
    """Execute pgvector + PostgreSQL FTS search and merge results via RRF."""
    cleaned_query = query.strip()
    if not cleaned_query:
        raise ValueError("Search query must not be empty.")

    embeddings = await llm_provider.embed_texts([cleaned_query])
    if len(embeddings) != 1:
        raise RuntimeError("Expected exactly one query embedding vector.")
    query_vector = embeddings[0]

    # Run branches sequentially because a single AsyncSession cannot execute concurrent queries.
    vector_hits = await _vector_search(
        session,
        workspace_id=workspace_id,
        query_vector=query_vector,
        limit=max(candidate_limit, top_k),
        document_ids=document_ids,
    )
    fts_hits = await _fts_search(
        session,
        workspace_id=workspace_id,
        query=cleaned_query,
        limit=max(candidate_limit, top_k),
        document_ids=document_ids,
    )

    return fuse_reciprocal_rank(
        vector_hits,
        fts_hits,
        top_k=top_k,
        rrf_k=rrf_k,
    )
