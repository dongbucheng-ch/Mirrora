from __future__ import annotations

import sqlite3


def upsert_report(conn: sqlite3.Connection, row: dict) -> None:
    conn.execute(
        """
        INSERT INTO reports (
          id, session_id, overall, dims, coverage, md, payload, created_at,
          intent_coverage, completion_rate, qa_coverage, payload_version, partial, overall_available
        ) VALUES (
          :id, :session_id, :overall, :dims, :coverage, :md, :payload, :created_at,
          :intent_coverage, :completion_rate, :qa_coverage, :payload_version, :partial, :overall_available
        )
        ON CONFLICT(session_id) DO UPDATE SET
          overall = excluded.overall,
          dims = excluded.dims,
          coverage = excluded.coverage,
          md = excluded.md,
          payload = excluded.payload,
          intent_coverage = excluded.intent_coverage,
          completion_rate = excluded.completion_rate,
          qa_coverage = excluded.qa_coverage,
          payload_version = excluded.payload_version,
          partial = excluded.partial,
          overall_available = excluded.overall_available
        """,
        row,
    )


def update_report_status(
    conn: sqlite3.Connection, *, session_id: str, status: str, error: str | None
) -> int:
    cur = conn.execute(
        "UPDATE sessions SET report_status = ?, report_error = ? WHERE id = ?",
        (status, error, session_id),
    )
    return cur.rowcount


def session_exists(conn: sqlite3.Connection, session_id: str) -> bool:
    return conn.execute("SELECT 1 FROM sessions WHERE id = ?", (session_id,)).fetchone() is not None


def get_report(conn: sqlite3.Connection, session_id: str) -> sqlite3.Row | None:
    return conn.execute("SELECT * FROM reports WHERE session_id = ?", (session_id,)).fetchone()


def get_report_status(conn: sqlite3.Connection, session_id: str) -> sqlite3.Row | None:
    return conn.execute(
        "SELECT report_status, report_error FROM sessions WHERE id = ?", (session_id,)
    ).fetchone()
