from __future__ import annotations

import json
import sqlite3
from dataclasses import dataclass
from typing import Any, Sequence

from ..core.logging import info
from ..retrieval.tokenize import term_frequencies, tokenize


def profile_exists(conn: sqlite3.Connection, profile_id: str) -> bool:
    row = conn.execute("SELECT 1 FROM profiles WHERE id = ?", (profile_id,)).fetchone()
    return row is not None


def workspace_exists(conn: sqlite3.Connection, workspace_id: str) -> bool:
    row = conn.execute("SELECT 1 FROM workspaces WHERE id = ?", (workspace_id,)).fetchone()
    return row is not None


def document_exists(conn: sqlite3.Connection, document_id: str) -> bool:
    row = conn.execute(
        "SELECT 1 FROM documents WHERE id = ?", (document_id,)
    ).fetchone()
    return row is not None


def set_status(conn: sqlite3.Connection, doc_id: str, status: str) -> None:
    conn.execute("UPDATE documents SET status = ? WHERE id = ?", (status, doc_id))


def insert_document(
    conn: sqlite3.Connection,
    *,
    doc_id: str,
    profile_id: str,
    kind: str,
    filename: str,
    mime: str,
    byte_size: int,
    char_count: int,
    chunk_count: int,
    created: str,
    source_path: str | None = None,
    source_root: str | None = None,
    content_hash: str | None = None,
    workspace_id: str | None = None,
) -> None:
    if kind == "jd":
        conn.execute(
            "DELETE FROM documents WHERE profile_id = ? AND kind = 'jd'", (profile_id,)
        )
        info("previous jd replaced", profileId=profile_id)

    conn.execute(
        "INSERT INTO documents "
        "(id, profile_id, workspace_id, kind, filename, mime, bytes, char_count, chunk_count, "
        " status, error, created_at, source_path, source_root, content_hash) "
        "VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'indexing', NULL, ?, ?, ?, ?)",
        (
            doc_id,
            profile_id,
            workspace_id,
            kind,
            filename,
            mime,
            byte_size,
            char_count,
            chunk_count,
            created,
            source_path,
            source_root,
            content_hash,
        ),
    )


@dataclass(frozen=True)
class ChunkRecord:
    text: str
    heading_path: list[str]
    content_type: str
    char_start: int | None = None
    char_end: int | None = None


def insert_chunks(
    conn: sqlite3.Connection,
    *,
    doc_id: str,
    profile_id: str,
    kind: str,
    chunks: Sequence[ChunkRecord],
) -> None:
    rows: list[tuple[Any, ...]] = []
    for ordinal, chunk in enumerate(chunks):
        freqs = term_frequencies(tokenize(chunk.text))
        rows.append(
            (
                f"{doc_id}:{ordinal}",
                doc_id,
                profile_id,
                kind,
                ordinal,
                chunk.text,
                len(chunk.text),
                json.dumps(freqs, ensure_ascii=False),
                json.dumps(chunk.heading_path, ensure_ascii=False),
                chunk.content_type,
                chunk.char_start,
                chunk.char_end,
            )
        )

    conn.executemany(
        "INSERT INTO chunks "
        "(id, document_id, profile_id, kind, ordinal, text, char_count, term_freqs, "
        "heading_path, content_type, char_start, char_end) "
        "VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
        rows,
    )


def mark_ready(conn: sqlite3.Connection, doc_id: str, *, chunk_count: int) -> None:
    conn.execute(
        "UPDATE documents SET status = 'ready', chunk_count = ?, error = NULL WHERE id = ?",
        (chunk_count, doc_id),
    )


def mark_failed(
    conn: sqlite3.Connection,
    *,
    doc_id: str,
    profile_id: str,
    kind: str,
    filename: str,
    mime: str,
    byte_size: int,
    created: str,
    error: str,
    workspace_id: str | None = None,
) -> None:
    if document_exists(conn, doc_id):
        conn.execute(
            "UPDATE documents SET status = 'failed', error = ? WHERE id = ?",
            (error, doc_id),
        )
    else:
        conn.execute(
            "INSERT INTO documents "
            "(id, profile_id, workspace_id, kind, filename, mime, bytes, char_count, chunk_count, "
            " status, error, created_at) "
            "VALUES (?, ?, ?, ?, ?, ?, ?, 0, 0, 'failed', ?, ?)",
            (doc_id, profile_id, workspace_id, kind, filename, mime, byte_size, error, created),
        )


def find_document_by_source(
    conn: sqlite3.Connection, *, profile_id: str, source_path: str
) -> sqlite3.Row | None:
    return conn.execute(
        "SELECT id FROM documents WHERE profile_id = ? AND source_path = ?",
        (profile_id, source_path),
    ).fetchone()


def delete_document(conn: sqlite3.Connection, document_id: str) -> int:
    cur = conn.execute("DELETE FROM documents WHERE id = ?", (document_id,))
    return cur.rowcount


def list_documents(conn: sqlite3.Connection, workspace_id: str) -> list[dict]:
    rows = conn.execute(
        "SELECT id, kind, filename, mime, bytes, char_count, chunk_count, "
        "       status, error, created_at, workspace_id, source_path "
        "FROM documents "
        "WHERE workspace_id = ? OR (workspace_id IS NULL AND profile_id = ?) "
        "ORDER BY created_at DESC",
        (workspace_id, workspace_id),
    ).fetchall()
    out: list[dict] = []
    for r in rows:
        out.append(
            {
                "id": r["id"],
                "kind": r["kind"],
                "filename": r["filename"],
                "mime": r["mime"],
                "bytes": r["bytes"],
                "charCount": r["char_count"],
                "chunkCount": r["chunk_count"],
                "status": r["status"],
                "error": r["error"],
                "createdAt": r["created_at"],
                "workspaceId": r["workspace_id"],
                "sourcePath": r["source_path"],
                "unattached": r["workspace_id"] is None,
            }
        )
    return out


def list_chunks(
    conn: sqlite3.Connection, document_id: str, limit: int
) -> list[sqlite3.Row]:
    return conn.execute(
        "SELECT ordinal, text FROM chunks WHERE document_id = ? "
        "ORDER BY ordinal LIMIT ?",
        (document_id, limit),
    ).fetchall()


def chunk_rows_for_index(conn: sqlite3.Connection, document_id: str) -> list[dict]:
    rows = conn.execute(
        "SELECT id, profile_id, kind, heading_path, content_type, text "
        "FROM chunks WHERE document_id = ? ORDER BY ordinal",
        (document_id,),
    ).fetchall()
    out: list[dict] = []
    for r in rows:
        out.append(
            {
                "chunk_id": r["id"],
                "profile_id": r["profile_id"],
                "kind": r["kind"],
                "title": "",
                "heading_path": r["heading_path"],
                "body": r["text"] if r["content_type"] != "code" else "",
                "code": r["text"] if r["content_type"] == "code" else "",
            }
        )
    return out
