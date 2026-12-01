from __future__ import annotations

import sqlite3


def upsert_intent(conn: sqlite3.Connection, row: dict) -> None:
    conn.execute(
        """
        INSERT INTO question_intents (
          id, session_id, phase, dimension, objective, priority, difficulty, constraints_json,
          status, source, sort_order, status_reason, covered_by_turn_id, covered_evidence,
          asked_at, created_at, updated_at
        ) VALUES (
          :id, :session_id, :phase, :dimension, :objective, :priority, :difficulty, :constraints_json,
          :status, :source, :sort_order, :status_reason, :covered_by_turn_id, :covered_evidence,
          :asked_at, :created_at, :updated_at
        )
        ON CONFLICT(id) DO UPDATE SET
          phase = excluded.phase,
          dimension = excluded.dimension,
          objective = excluded.objective,
          priority = excluded.priority,
          difficulty = excluded.difficulty,
          constraints_json = excluded.constraints_json,
          status = excluded.status,
          source = excluded.source,
          sort_order = excluded.sort_order,
          status_reason = excluded.status_reason,
          covered_by_turn_id = excluded.covered_by_turn_id,
          covered_evidence = excluded.covered_evidence,
          asked_at = excluded.asked_at,
          updated_at = excluded.updated_at
        """,
        row,
    )


def get_intent(conn: sqlite3.Connection, intent_id: str) -> sqlite3.Row | None:
    return conn.execute("SELECT * FROM question_intents WHERE id = ?", (intent_id,)).fetchone()


def list_intents(conn: sqlite3.Connection, session_id: str) -> list[sqlite3.Row]:
    return conn.execute(
        "SELECT * FROM question_intents WHERE session_id = ? ORDER BY sort_order ASC",
        (session_id,),
    ).fetchall()


def update_status(
    conn: sqlite3.Connection,
    *,
    intent_id: str,
    status: str,
    reason: str | None,
    covered_by_turn_id: str | None,
    covered_evidence: str | None,
    ts: str,
) -> int:
    cur = conn.execute(
        """
        UPDATE question_intents
        SET status = ?, status_reason = ?, covered_by_turn_id = ?, covered_evidence = ?, updated_at = ?
        WHERE id = ?
        """,
        (status, reason, covered_by_turn_id, covered_evidence, ts, intent_id),
    )
    return cur.rowcount
