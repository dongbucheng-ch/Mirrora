from __future__ import annotations

import hashlib
import json
from dataclasses import dataclass
from pathlib import Path

from .metrics import mrr_at_k, ndcg_at_k, recall_at_k

CORPUS_DIR = "rag_corpus"
QUERIES_FILE = "rag_queries.json"
BASELINE_FILE = "rag_eval_baseline.json"
CONFIG_FILE = "rag_eval_config.json"


@dataclass(frozen=True)
class QueryResult:
    query_id: str
    query_type: str
    ndcg: float
    mrr: float
    recall: float


def corpus_checksum(fixtures_dir: Path) -> str:
    digest = hashlib.sha256()
    corpus = fixtures_dir / CORPUS_DIR
    for path in sorted(corpus.rglob("*")):
        if not path.is_file():
            continue
        rel = path.relative_to(corpus).as_posix()
        digest.update(rel.encode("utf-8"))
        digest.update(b"\x00")
        digest.update(path.read_bytes())
        digest.update(b"\x00")
    queries = fixtures_dir / QUERIES_FILE
    normalized = json.dumps(
        json.loads(queries.read_text(encoding="utf-8")),
        ensure_ascii=False,
        sort_keys=True,
        separators=(",", ":"),
    )
    digest.update(normalized.encode("utf-8"))
    return "sha256:" + digest.hexdigest()


def load_queries(fixtures_dir: Path) -> list[dict]:
    data = json.loads((fixtures_dir / QUERIES_FILE).read_text(encoding="utf-8"))
    return data["queries"]


def load_config(fixtures_dir: Path) -> dict:
    return json.loads((fixtures_dir / CONFIG_FILE).read_text(encoding="utf-8"))


def load_baseline(fixtures_dir: Path) -> dict:
    return json.loads((fixtures_dir / BASELINE_FILE).read_text(encoding="utf-8"))


def dedupe_ranked(ranked_keys: list[str]) -> list[str]:
    seen: set[str] = set()
    out: list[str] = []
    for key in ranked_keys:
        if not key or key in seen:
            continue
        seen.add(key)
        out.append(key)
    return out


def score_query(expected: dict[str, int], ranked_keys: list[str]) -> tuple[float, float, float]:
    ideal = list(expected.values())
    per_candidate = [expected.get(key, 0) for key in dedupe_ranked(ranked_keys)]
    return (
        ndcg_at_k(per_candidate, ideal),
        mrr_at_k(per_candidate),
        recall_at_k(per_candidate, ideal),
    )


def aggregate(results: list[QueryResult]) -> dict:
    def mean(values: list[float]) -> float:
        return sum(values) / len(values) if values else 0.0

    by_type: dict[str, list[QueryResult]] = {}
    for r in results:
        by_type.setdefault(r.query_type, []).append(r)

    return {
        "overall": {
            "ndcg": round(mean([r.ndcg for r in results]), 4),
            "mrr": round(mean([r.mrr for r in results]), 4),
            "recall": round(mean([r.recall for r in results]), 4),
        },
        "byType": {
            t: {
                "ndcg": round(mean([r.ndcg for r in rs]), 4),
                "mrr": round(mean([r.mrr for r in rs]), 4),
                "recall": round(mean([r.recall for r in rs]), 4),
            }
            for t, rs in sorted(by_type.items())
        },
        "queries": [
            {
                "id": r.query_id,
                "type": r.query_type,
                "ndcg": round(r.ndcg, 4),
                "mrr": round(r.mrr, 4),
                "recall": round(r.recall, 4),
            }
            for r in results
        ],
    }


def compare_to_baseline(
    current: dict, baseline: dict, epsilon: dict[str, float]
) -> list[str]:
    problems: list[str] = []
    for metric in ("ndcg", "mrr", "recall"):
        base = baseline["overall"][metric]
        now = current["overall"][metric]
        allowed = epsilon.get(metric, 0.02)
        if now < base - allowed:
            problems.append(f"{metric} 退化: 基线 {base} → 当前 {now}（允许 {allowed}）")
    return problems
