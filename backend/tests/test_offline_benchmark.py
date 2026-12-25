from benchmarks.run_offline_benchmark import run_offline_suite


def test_offline_hybrid_rrf_outperforms_single_retrievers() -> None:
    report = run_offline_suite(k=3)
    assert report["total_queries"] == 50
    assert float(report["hybrid_rrf_recall_at_k"]) > float(report["dense_only_recall_at_k"])
    assert float(report["hybrid_rrf_recall_at_k"]) > float(report["fts_only_recall_at_k"])
    assert float(report["hybrid_rrf_recall_at_k"]) >= 0.90
    assert float(report["unanswerable_refusal_accuracy"]) == 1.0
