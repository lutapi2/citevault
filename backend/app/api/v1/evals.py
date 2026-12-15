import uuid
from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException, status
from pydantic import BaseModel, ConfigDict, Field
from sqlalchemy.ext.asyncio import AsyncSession

from app.ai.base import LLMProvider
from app.ai.evals import EvalCase, evaluate_workspace
from app.ai.gemini import LLMProviderError
from app.api.deps import get_llm_provider_dep
from app.db.session import get_db_session

router = APIRouter(prefix="/workspaces/{workspace_id}/evals", tags=["evals"])


class EvalCaseRequest(BaseModel):
    """Benchmark question with expected source filenames and/or keywords."""

    question: str = Field(min_length=1, max_length=4000)
    expected_filenames: list[str] = Field(default_factory=list)
    expected_keywords: list[str] = Field(default_factory=list)


class EvalRunRequest(BaseModel):
    """Evaluation suite execution request."""

    cases: list[EvalCaseRequest] = Field(min_length=1, max_length=50)
    k: int = Field(default=5, ge=1, le=20)
    use_llm_judge: bool = False


class EvalCaseResultResponse(BaseModel):
    """Per-case Recall@K and groundedness result."""

    model_config = ConfigDict(from_attributes=True)

    question: str
    answer: str
    recall_at_k: float
    groundedness_score: float
    citation_coverage: float
    used_citations: list[int]
    retrieved_filenames: list[str]
    latency_ms: int
    total_tokens_estimate: int
    judge_reason: str | None = None


class EvalReportResponse(BaseModel):
    """Aggregated workspace RAG evaluation report."""

    model_config = ConfigDict(from_attributes=True)

    workspace_id: uuid.UUID
    k: int
    total_cases: int
    mean_recall_at_k: float
    mean_groundedness: float
    mean_citation_coverage: float
    mean_latency_ms: float
    total_tokens_estimate: int
    results: list[EvalCaseResultResponse]


@router.post("", response_model=EvalReportResponse)
async def run_workspace_evals_endpoint(
    workspace_id: uuid.UUID,
    payload: EvalRunRequest,
    session: Annotated[AsyncSession, Depends(get_db_session)],
    llm_provider: Annotated[LLMProvider, Depends(get_llm_provider_dep)],
) -> EvalReportResponse:
    """Run Recall@K and groundedness evaluations against a workspace."""
    cases = [
        EvalCase(
            question=item.question,
            expected_filenames=tuple(item.expected_filenames),
            expected_keywords=tuple(item.expected_keywords),
        )
        for item in payload.cases
    ]
    try:
        report = await evaluate_workspace(
            session,
            llm_provider,
            workspace_id=workspace_id,
            cases=cases,
            k=payload.k,
            use_llm_judge=payload.use_llm_judge,
        )
    except ValueError as exc:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail=str(exc),
        ) from exc
    except LLMProviderError as exc:
        raise HTTPException(status_code=status.HTTP_502_BAD_GATEWAY, detail=str(exc)) from exc

    return EvalReportResponse.model_validate(report)
