"""CLI runner to benchmark CiteVault RAG Recall@K, Groundedness, and Latency."""

import argparse
import asyncio
import json
import uuid
from pathlib import Path

from app.ai.evals import EvalCase, evaluate_workspace
from app.ai.factory import get_llm_provider
from app.core.config import get_settings
from app.db.session import get_session_factory


def load_eval_cases(dataset_path: Path) -> list[EvalCase]:
    """Load golden evaluation cases from a JSON array file."""
    raw = json.loads(dataset_path.read_text(encoding="utf-8"))
    return [
        EvalCase(
            question=item["question"],
            expected_filenames=tuple(item.get("expected_filenames", ())),
            expected_keywords=tuple(item.get("expected_keywords", ())),
        )
        for item in raw
    ]


async def run_benchmark(
    *,
    workspace_id: uuid.UUID,
    dataset_path: Path,
    k: int,
    use_llm_judge: bool,
) -> None:
    """Execute evaluation suite and print a Markdown summary table."""
    cases = load_eval_cases(dataset_path)
    settings = get_settings()
    llm_provider = get_llm_provider(settings)

    session_factory = get_session_factory(settings.database_url)
    async with session_factory() as session:
        report = await evaluate_workspace(
            session,
            llm_provider,
            workspace_id=workspace_id,
            cases=cases,
            k=k,
            use_llm_judge=use_llm_judge,
        )

    print("\n### CiteVault RAG Evaluation Report")
    print(f"- **Workspace:** `{report.workspace_id}`")
    print(f"- **Cases Evaluated:** `{report.total_cases}` (`k={report.k}`)")
    print(f"- **LLM-as-a-Judge:** `{'enabled' if use_llm_judge else 'heuristic'}`\n")
    print("| Metric | Score |")
    print("| :--- | :---: |")
    print(f"| **Mean Recall@{report.k}** | **{report.mean_recall_at_k * 100:.1f}%** |")
    print(f"| **Mean Groundedness** | **{report.mean_groundedness * 100:.1f}%** |")
    print(f"| **Citation Coverage** | **{report.mean_citation_coverage * 100:.1f}%** |")
    print(f"| **Mean Latency** | **{report.mean_latency_ms:.0f} ms** |")
    print(f"| **Total Tokens (est.)** | `{report.total_tokens_estimate}` |\n")


def main() -> None:
    parser = argparse.ArgumentParser(description="Run CiteVault RAG evaluation benchmark.")
    parser.add_argument("--workspace-id", required=True, help="Target workspace UUID")
    parser.add_argument(
        "--dataset",
        default=str(Path(__file__).with_name("golden_eval_set.json")),
        help="Path to golden_eval_set.json",
    )
    parser.add_argument("--k", type=int, default=5, help="Cutoff K for Recall@K")
    parser.add_argument(
        "--llm-judge",
        action="store_true",
        help="Use configured LLM provider for groundedness judging",
    )
    args = parser.parse_args()
    asyncio.run(
        run_benchmark(
            workspace_id=uuid.UUID(args.workspace_id),
            dataset_path=Path(args.dataset),
            k=args.k,
            use_llm_judge=args.llm_judge,
        )
    )


if __name__ == "__main__":
    main()
