import logging
import uuid
from dataclasses import dataclass

from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.db.models import QueryLog
from app.services.workspaces import get_workspace

logger = logging.getLogger("citevault.telemetry")


@dataclass(frozen=True, slots=True)
class WorkspaceMetricsSummary:
    """Aggregated latency, token, and citation telemetry for a workspace."""

    workspace_id: uuid.UUID
    total_queries: int
    avg_latency_ms: float
    total_tokens_estimate: int
    avg_used_citations: float
    recent_logs: list[QueryLog]


async def record_query_log(
    session: AsyncSession,
    *,
    workspace_id: uuid.UUID,
    question: str,
    answer: str,
    top_k: int,
    retrieved_count: int,
    used_citation_count: int,
    prompt_tokens_estimate: int,
    completion_tokens_estimate: int,
    latency_ms: int,
    status: str,
    model_name: str,
) -> QueryLog:
    """Emit a structured telemetry log and persist the QueryLog record."""
    total_tokens = prompt_tokens_estimate + completion_tokens_estimate
    logger.info(
        "rag_query workspace=%s status=%s latency_ms=%d prompt_tokens=%d "
        "completion_tokens=%d total_tokens=%d retrieved=%d used_citations=%d model=%s",
        workspace_id,
        status,
        latency_ms,
        prompt_tokens_estimate,
        completion_tokens_estimate,
        total_tokens,
        retrieved_count,
        used_citation_count,
        model_name,
    )

    entry = QueryLog(
        workspace_id=workspace_id,
        question=question,
        answer=answer,
        top_k=top_k,
        retrieved_count=retrieved_count,
        used_citation_count=used_citation_count,
        prompt_tokens_estimate=prompt_tokens_estimate,
        completion_tokens_estimate=completion_tokens_estimate,
        total_tokens_estimate=total_tokens,
        latency_ms=latency_ms,
        status=status,
        model_name=model_name,
    )
    session.add(entry)
    await session.commit()
    await session.refresh(entry)
    return entry


async def get_workspace_metrics(
    session: AsyncSession,
    workspace_id: uuid.UUID,
    *,
    limit: int = 20,
) -> WorkspaceMetricsSummary:
    """Compute aggregate telemetry and fetch recent query logs for a workspace."""
    await get_workspace(session, workspace_id)

    agg_stmt = select(
        func.count(QueryLog.id),
        func.avg(QueryLog.latency_ms),
        func.coalesce(func.sum(QueryLog.total_tokens_estimate), 0),
        func.avg(QueryLog.used_citation_count),
    ).where(QueryLog.workspace_id == workspace_id)
    row = (await session.execute(agg_stmt)).one()

    recent_stmt = (
        select(QueryLog)
        .where(QueryLog.workspace_id == workspace_id)
        .order_by(QueryLog.created_at.desc())
        .limit(limit)
    )
    recent_logs = list((await session.scalars(recent_stmt)).all())

    return WorkspaceMetricsSummary(
        workspace_id=workspace_id,
        total_queries=int(row[0] or 0),
        avg_latency_ms=round(float(row[1] or 0.0), 1),
        total_tokens_estimate=int(row[2] or 0),
        avg_used_citations=round(float(row[3] or 0.0), 2),
        recent_logs=recent_logs,
    )
