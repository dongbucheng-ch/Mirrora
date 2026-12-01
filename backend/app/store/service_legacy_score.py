from __future__ import annotations

import sqlite3


def list_legacy_scores(conn: sqlite3.Connection, turn_ids: list[str]) -> list[dict]:
    if not turn_ids:
        return []
    marks = ",".join("?" for _ in turn_ids)
    rows = conn.execute(
        f"SELECT id, turn_id, dimension, score, comment, evidence, model, scored_at "
        f"FROM turn_scores WHERE turn_id IN ({marks}) ORDER BY turn_id, dimension",
        turn_ids,
    ).fetchall()
    return [
        {
            "id": r["id"],
            "turnId": r["turn_id"],
            "dimension": r["dimension"],
            "score": r["score"],
            "comment": r["comment"],
            "evidence": r["evidence"],
            "model": "legacy",
            "scoredAt": r["scored_at"],
        }
        for r in rows
    ]
