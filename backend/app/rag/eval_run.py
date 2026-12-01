from __future__ import annotations

import argparse
import json
from pathlib import Path

from .. import registry  # noqa: F401
from ..core.protocol import dispatch
from ..store import connect, migrate
from .eval import (
    QueryResult,
    aggregate,
    compare_to_baseline,
    corpus_checksum,
    load_baseline,
    load_config,
    load_queries,
    score_query,
)


def run(fixtures: Path, db: Path) -> dict:
    top_k = load_config(fixtures)["topK"]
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

    for path in sorted((fixtures / "rag_corpus").glob("*.md")):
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
        if heading:
            key_of[r["id"]] = f"{r['source_path']}#{heading[-1]}"

    results: list[QueryResult] = []
    for q in load_queries(fixtures):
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

    db.unlink(missing_ok=True)
    agg = aggregate(results)
    agg["fixtureVersion"] = 1
    agg["checksum"] = corpus_checksum(fixtures)
    agg["topK"] = load_config(fixtures)["topK"]
    return agg


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--fixtures", default="tests/fixtures")
    parser.add_argument("--db", default="/tmp/mirora_eval.db")
    parser.add_argument("--write", action="store_true")
    args = parser.parse_args()

    fixtures = Path(args.fixtures)
    current = run(fixtures, Path(args.db))

    if args.write:
        target = fixtures / "rag_eval_baseline.json"
        target.write_text(
            json.dumps(current, ensure_ascii=False, indent=2) + "\n", encoding="utf-8"
        )
        print("baseline written:", target)
        print(json.dumps(current["overall"], ensure_ascii=False))
        return 0

    baseline = load_baseline(fixtures)
    problems = compare_to_baseline(current, baseline, load_config(fixtures)["epsilon"])
    print(json.dumps(current["overall"], ensure_ascii=False))
    if problems:
        for p in problems:
            print("REGRESSION:", p)
        return 1
    print("no regression")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
