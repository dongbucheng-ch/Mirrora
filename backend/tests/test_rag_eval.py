from __future__ import annotations

import json
from pathlib import Path

import pytest

from app.rag.eval import (
    aggregate,
    compare_to_baseline,
    corpus_checksum,
    load_baseline,
    load_config,
    load_queries,
    score_query,
    QueryResult,
)

FIXTURES = Path(__file__).parent / "fixtures"


def test_corpus_has_twelve_documents() -> None:
    files = sorted((FIXTURES / "rag_corpus").glob("*.md"))
    assert len(files) == 12


def test_queries_cover_all_types() -> None:
    queries = load_queries(FIXTURES)
    assert len(queries) == 30
    types = {q["type"] for q in queries}
    assert types == {"general", "title", "body", "mixed"}


def test_every_query_declares_relevance_grades() -> None:
    for q in load_queries(FIXTURES):
        assert q["expected"], q["id"]
        for grade in q["expected"].values():
            assert grade in (0, 1, 2)


def test_checksum_is_stable() -> None:
    a = corpus_checksum(FIXTURES)
    b = corpus_checksum(FIXTURES)
    assert a == b
    assert a.startswith("sha256:")


def test_checksum_changes_when_corpus_changes(tmp_path: Path) -> None:
    import shutil

    copy = tmp_path / "fixtures"
    shutil.copytree(FIXTURES / "rag_corpus", copy / "rag_corpus")
    shutil.copy(FIXTURES / "rag_queries.json", copy / "rag_queries.json")

    before = corpus_checksum(copy)
    target = copy / "rag_corpus" / "01-cache.md"
    target.write_text(target.read_text(encoding="utf-8") + "\n补充一句。\n", encoding="utf-8")
    assert corpus_checksum(copy) != before


def test_config_and_baseline_are_separate_files() -> None:
    config = load_config(FIXTURES)
    baseline = load_baseline(FIXTURES)
    assert "epsilon" in config
    assert "overall" in baseline


def test_baseline_checksum_matches_corpus() -> None:
    baseline = load_baseline(FIXTURES)
    assert baseline["checksum"] == corpus_checksum(FIXTURES)


def test_baseline_topk_matches_config() -> None:
    assert load_baseline(FIXTURES)["topK"] == load_config(FIXTURES)["topK"]


def test_score_query_is_one_for_a_perfect_ranking() -> None:
    expected = {"a#x": 2, "a#y": 1}
    ndcg, mrr, recall = score_query(expected, ["a#x", "a#y"])
    assert ndcg == pytest.approx(1.0)
    assert mrr == pytest.approx(1.0)
    assert recall == pytest.approx(1.0)


def test_score_query_penalises_missing_hits() -> None:
    expected = {"a#x": 2}
    ndcg, mrr, recall = score_query(expected, ["b#z"])
    assert ndcg == 0.0
    assert mrr == 0.0
    assert recall == 0.0


def test_aggregate_reports_overall_and_by_type() -> None:
    results = [
        QueryResult("q1", "title", 1.0, 1.0, 1.0),
        QueryResult("q2", "body", 0.5, 0.5, 0.5),
    ]
    agg = aggregate(results)
    assert agg["overall"]["ndcg"] == pytest.approx(0.75)
    assert "title" in agg["byType"]
    assert len(agg["queries"]) == 2


def test_compare_passes_when_metrics_hold() -> None:
    base = {"overall": {"ndcg": 0.5, "mrr": 0.5, "recall": 0.5}}
    cur = {"overall": {"ndcg": 0.5, "mrr": 0.49, "recall": 0.5}}
    assert compare_to_baseline(cur, base, {"ndcg": 0.02, "mrr": 0.02, "recall": 0.02}) == []


def test_compare_flags_regression_beyond_epsilon() -> None:
    base = {"overall": {"ndcg": 0.5, "mrr": 0.5, "recall": 0.5}}
    cur = {"overall": {"ndcg": 0.4, "mrr": 0.5, "recall": 0.5}}
    problems = compare_to_baseline(cur, base, {"ndcg": 0.02, "mrr": 0.02, "recall": 0.02})
    assert problems and "ndcg" in problems[0]


def test_baseline_matches_a_live_run() -> None:
    from app.core.protocol import dispatch
    from app.store import connect, migrate

    db = FIXTURES.parent / "_eval_tmp.db"
    db.unlink(missing_ok=True)

    conn = connect(db)
    migrate(conn)
    conn.execute(
        "INSERT INTO profiles (id, name, created_at, updated_at) "
        "VALUES ('p1','eval','2026-12-01T00:00:00+08:00','2026-12-01T00:00:00+08:00')"
    )
    conn.execute(
        "INSERT INTO workspaces (id, name, status, created_at, updated_at) "
        "VALUES ('p1','eval','active','2026-12-01T00:00:00+08:00','2026-12-01T00:00:00+08:00')"
    )
    conn.close()

    for path in sorted((FIXTURES / "rag_corpus").glob("*.md")):
        res = dispatch(
            {
                "id": "1",
                "method": "doc.ingest",
                "params": {
                    "dbPath": str(db),
                    "workspaceId": "p1",
                    "kind": "resume",
                    "path": str(path),
                    "sourcePath": path.name,
                },
            }
        )
        assert res["ok"], res

    conn = connect(db)
    try:
        rows = conn.execute(
            "SELECT c.id, c.heading_path, d.source_path FROM chunks c "
            "JOIN documents d ON d.id = c.document_id"
        ).fetchall()
    finally:
        conn.close()

    key_of: dict[str, str] = {}
    for r in rows:
        heading = json.loads(r["heading_path"] or "[]")
        if not heading:
            continue
        key_of[r["id"]] = f"{r['source_path']}#{heading[-1]}"

    top_k = load_config(FIXTURES)["topK"]
    results: list[QueryResult] = []
    for q in load_queries(FIXTURES):
        res = dispatch(
            {
                "id": "1",
                "method": "retrieval.search",
                "params": {
                    "dbPath": str(db),
                    "workspaceId": "p1",
                    "query": q["text"],
                    "topK": top_k,
                },
            }
        )
        assert res["ok"], res
        keys = [key_of.get(c["chunkId"], "") for c in res["data"]["chunks"]]
        ndcg, mrr, recall = score_query(q["expected"], keys)
        results.append(QueryResult(q["id"], q["type"], ndcg, mrr, recall))

    current = aggregate(results)
    baseline = load_baseline(FIXTURES)
    epsilon = load_config(FIXTURES)["epsilon"]

    db.unlink(missing_ok=True)

    assert compare_to_baseline(current, baseline, epsilon) == [], current["overall"]
