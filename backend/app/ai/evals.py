import json
import re
import uuid
from collections.abc import Sequence
from dataclasses import dataclass

from sqlalchemy.ext.asyncio import AsyncSession

from app.ai.base import LLMProvider
from app.ai.rag import (
    NO_CONTEXT_MESSAGE,
    CitationItem,
    extract_used_citation_indices,
    format_source_header,
)
from app.services.query import answer_query

_SENTENCE_SPLIT_RE = re.compile(r"(?<=[.!?])\s+")
_WORD_RE = re.compile(r"[a-zA-Z0-9]{4,}")
_CITATION_STRIP_RE = re.compile(r"\[[0-9,\s]+\]")


@dataclass(frozen=True, slots=True)
class EvalCase:
    """Single evaluation benchmark case for retrieval and groundedness."""

    question: str
    expected_filenames: tuple[str, ...] = ()
    expected_keywords: tuple[str, ...] = ()


@dataclass(frozen=True, slots=True)
class EvalCaseResult:
    """Evaluation output for an individual EvalCase."""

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


@dataclass(frozen=True, slots=True)
class EvalReport:
    """Aggregated Recall@K, groundedness, and latency report."""

    workspace_id: uuid.UUID
    k: int
    total_cases: int
    mean_recall_at_k: float
    mean_groundedness: float
    mean_citation_coverage: float
    mean_latency_ms: float
    total_tokens_estimate: int
    results: list[EvalCaseResult]


def compute_recall_at_k(
    retrieved: Sequence[CitationItem],
    *,
    expected_filenames: Sequence[str] = (),
    expected_keywords: Sequence[str] = (),
    k: int = 5,
) -> float:
    """Compute Recall@K over expected filenames and/or keyword evidence."""
    if k <= 0:
        raise ValueError("k must be positive")

    top_items = list(retrieved[:k])
    total_targets = len(expected_filenames) + len(expected_keywords)
    if total_targets == 0:
        return 1.0 if top_items else 0.0

    retrieved_names = {item.filename.strip().lower() for item in top_items}
    combined_content = "\n".join(item.content.lower() for item in top_items)

    hits = 0
    for expected_name in expected_filenames:
        if expected_name.strip().lower() in retrieved_names:
            hits += 1
    for keyword in expected_keywords:
        if keyword.strip().lower() in combined_content:
            hits += 1

    return round(hits / total_targets, 4)


def compute_heuristic_groundedness(
    answer: str,
    citations: Sequence[CitationItem],
) -> tuple[float, float]:
    """Score answer groundedness via citation coverage and lexical support."""
    cleaned_answer = answer.strip()
    if not cleaned_answer:
        return 0.0, 0.0
    if not citations:
        is_honest_refusal = cleaned_answer == NO_CONTEXT_MESSAGE
        return (1.0, 1.0) if is_honest_refusal else (0.0, 0.0)

    sentences = [s.strip() for s in _SENTENCE_SPLIT_RE.split(cleaned_answer) if s.strip()]
    if not sentences:
        sentences = [cleaned_answer]

    cited_sentences = sum(
        1 for sent in sentences if extract_used_citation_indices(sent, len(citations))
    )
    citation_coverage = cited_sentences / len(sentences)

    used_indices = set(extract_used_citation_indices(cleaned_answer, len(citations)))
    support_items = [c for c in citations if c.index in used_indices] or list(citations)
    support_words = set(
        _WORD_RE.findall(" ".join(item.content.lower() for item in support_items))
    )

    answer_no_cites = _CITATION_STRIP_RE.sub("", cleaned_answer.lower())
    answer_words = _WORD_RE.findall(answer_no_cites)
    if not answer_words:
        lexical_overlap = 1.0 if used_indices else 0.0
    else:
        supported = sum(1 for word in answer_words if word in support_words)
        lexical_overlap = supported / len(answer_words)

    groundedness = 0.5 * citation_coverage + 0.5 * lexical_overlap
    return round(min(max(groundedness, 0.0), 1.0), 4), round(citation_coverage, 4)


async def judge_groundedness_with_llm(
    llm_provider: LLMProvider,
    *,
    question: str,
    answer: str,
    citations: Sequence[CitationItem],
) -> tuple[float, str] | None:
    """Optionally evaluate groundedness via the configured LLM provider."""
    if not citations:
        return None

    sources_block = "\n\n".join(
        f"[{c.index}] ({format_source_header(c)})\n{c.content}" for c in citations
    )
    system_prompt = (
        "You are an impartial RAG groundedness evaluator. "
        "Verify whether every factual claim in the answer is directly supported by the sources. "
        'Respond ONLY with compact JSON: {"score": <float 0.0 to 1.0>, "reason": "<short string>"}.'
    )
    user_prompt = (
        f"Sources:\n{sources_block}\n\n"
        f"Question: {question}\n\n"
        f"Answer: {answer}"
    )
    raw = "".join([tok async for tok in llm_provider.stream_answer(system_prompt, user_prompt)])
    match = re.search(r"\{.*\}", raw, flags=re.DOTALL)
    if not match:
        return None
    try:
        parsed = json.loads(match.group(0))
        score = float(parsed["score"])
        reason = str(parsed.get("reason", ""))[:300]
    except (ValueError, KeyError, TypeError):
        return None
    return round(min(max(score, 0.0), 1.0), 4), reason


async def evaluate_workspace(
    session: AsyncSession,
    llm_provider: LLMProvider,
    *,
    workspace_id: uuid.UUID,
    cases: Sequence[EvalCase],
    k: int = 5,
    use_llm_judge: bool = False,
) -> EvalReport:
    """Run Recall@K and groundedness evaluation across benchmark cases."""
    if not cases:
        raise ValueError("At least one evaluation case is required.")
    if k <= 0:
        raise ValueError("k must be positive")

    case_results: list[EvalCaseResult] = []
    for case in cases:
        result = await answer_query(
            session,
            llm_provider,
            workspace_id=workspace_id,
            question=case.question,
            top_k=k,
        )
        recall = compute_recall_at_k(
            result.citations,
            expected_filenames=case.expected_filenames,
            expected_keywords=case.expected_keywords,
            k=k,
        )
        groundedness, coverage = compute_heuristic_groundedness(
            result.answer,
            result.citations,
        )
        judge_reason: str | None = None
        if use_llm_judge and result.citations:
            judged = await judge_groundedness_with_llm(
                llm_provider,
                question=case.question,
                answer=result.answer,
                citations=result.citations,
            )
            if judged is not None:
                groundedness, judge_reason = judged

        case_results.append(
            EvalCaseResult(
                question=case.question,
                answer=result.answer,
                recall_at_k=recall,
                groundedness_score=groundedness,
                citation_coverage=coverage,
                used_citations=result.used_citations,
                retrieved_filenames=[c.filename for c in result.citations],
                latency_ms=result.latency_ms,
                total_tokens_estimate=result.total_tokens_estimate,
                judge_reason=judge_reason,
            )
        )

    total = len(case_results)
    return EvalReport(
        workspace_id=workspace_id,
        k=k,
        total_cases=total,
        mean_recall_at_k=round(sum(r.recall_at_k for r in case_results) / total, 4),
        mean_groundedness=round(sum(r.groundedness_score for r in case_results) / total, 4),
        mean_citation_coverage=round(sum(r.citation_coverage for r in case_results) / total, 4),
        mean_latency_ms=round(sum(r.latency_ms for r in case_results) / total, 1),
        total_tokens_estimate=sum(r.total_tokens_estimate for r in case_results),
        results=case_results,
    )
