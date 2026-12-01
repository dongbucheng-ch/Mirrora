from __future__ import annotations

import re
import sqlite3

from ..retrieval.tokenize import tokenize

DEFAULT_WEIGHTS = (3.0, 2.0, 1.0, 1.0)

_SAFE = re.compile(r'[^\w一-鿿]+')


def _segmented(text: str) -> str:
    return " ".join(tokenize(text or ""))


def escape_query(query: str) -> str:
    tokens = [t for t in tokenize(query or "") if t.strip()]
    if not tokens:
        return ""
    quoted = []
    for t in tokens:
        clean = _SAFE.sub("", t)
        if clean:
            quoted.append(f'"{clean}"')
    return " OR ".join(quoted)


def index_chunks(
    conn: sqlite3.Connection,
    *,
    chunk_rows: list[dict],
) -> int:
    for row in chunk_rows:
        conn.execute(
            "INSERT INTO chunks_fts (chunk_id, profile_id, kind, title, heading_path, body, code) "
            "VALUES (?, ?, ?, ?, ?, ?, ?)",
            (
                row["chunk_id"],
                row["profile_id"],
                row["kind"],
                _segmented(row.get("title") or ""),
                _segmented(row.get("heading_path") or ""),
                _segmented(row.get("body") or ""),
                _segmented(row.get("code") or ""),
            ),
        )
    return len(chunk_rows)


def drop_document_chunks(conn: sqlite3.Connection, document_id: str) -> None:
    conn.execute(
        "DELETE FROM chunks_fts WHERE chunk_id IN (SELECT id FROM chunks WHERE document_id = ?)",
        (document_id,),
    )


def drop_profile(conn: sqlite3.Connection, profile_id: str) -> None:
    conn.execute("DELETE FROM chunks_fts WHERE profile_id = ?", (profile_id,))


def set_meta(
    conn: sqlite3.Connection,
    *,
    profile_id: str,
    status: str,
    chunk_count: int,
    ts: str,
    error: str | None = None,
) -> None:
    conn.execute(
        "INSERT INTO rag_index_meta (profile_id, provider, schema_version, status, chunk_count, error, updated_at) "
        "VALUES (?, 'fts5', 1, ?, ?, ?, ?) "
        "ON CONFLICT(profile_id) DO UPDATE SET "
        "status = excluded.status, chunk_count = excluded.chunk_count, "
        "error = excluded.error, updated_at = excluded.updated_at",
        (profile_id, status, chunk_count, error, ts),
    )
