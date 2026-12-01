from __future__ import annotations

import json
import sqlite3

from ..core.errors import DbLocked
from .fts import DEFAULT_WEIGHTS, escape_query

RRF_K = 60


def fts_rank(
    conn: sqlite3.Connection,
    *,
    profile_id: str,
    query: str,
    limit: int,
) -> list[tuple[str, float]]:
    expr = escape_query(query)
    if not expr:
        return []

    weights = DEFAULT_WEIGHTS
    sql = (
        "SELECT chunk_id, bm25(chunks_fts, ?, ?, ?, ?) AS score "
        "FROM chunks_fts WHERE chunks_fts MATCH ? AND profile_id = ? ORDER BY score LIMIT ?"
    )
    try:
        rows = conn.execute(
            sql,
            (weights[0], weights[1], weights[2], weights[3], expr, profile_id, limit),
        ).fetchall()
    except sqlite3.OperationalError as exc:
        if "locked" in str(exc).lower():
            raise DbLocked(f"检索时数据库被占用: {exc}") from exc
        return []

    return [(r["chunk_id"], float(r["score"])) for r in rows]


def fuse(rankings: list[list[tuple[str, float]]], k: int = RRF_K) -> list[tuple[str, float]]:
    scores: dict[str, float] = {}
    for ranking in rankings:
        for position, (chunk_id, _) in enumerate(ranking, start=1):
            scores[chunk_id] = scores.get(chunk_id, 0.0) + 1.0 / (k + position)
    return sorted(scores.items(), key=lambda kv: (-kv[1], kv[0]))


def load_chunk_details(
    conn: sqlite3.Connection, chunk_ids: list[str]
) -> dict[str, dict]:
    if not chunk_ids:
        return {}

    marks = ",".join("?" * len(chunk_ids))
    rows = conn.execute(
        f"SELECT c.id, c.text, c.kind, c.heading_path, c.content_type, c.char_start, c.char_end, "
        f"c.ordinal, d.source_path, d.filename "
        f"FROM chunks c LEFT JOIN documents d ON d.id = c.document_id "
        f"WHERE c.id IN ({marks})",
        chunk_ids,
    ).fetchall()

    out: dict[str, dict] = {}
    for r in rows:
        try:
            heading = json.loads(r["heading_path"] or "[]")
        except json.JSONDecodeError:
            heading = []
        out[r["id"]] = {
            "text": r["text"],
            "kind": r["kind"],
            "headingPath": heading,
            "contentType": r["content_type"],
            "charStart": r["char_start"],
            "charEnd": r["char_end"],
            "ordinal": r["ordinal"],
            "sourcePath": r["source_path"] or r["filename"],
        }
    return out
