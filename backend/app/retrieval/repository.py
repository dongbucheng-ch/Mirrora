
from __future__ import annotations

import json
import sqlite3

from ..core.logging import warn
from .bm25 import Chunk


def profile_exists(conn: sqlite3.Connection, profile_id: str) -> bool:
    row = conn.execute("SELECT 1 FROM profiles WHERE id = ?", (profile_id,)).fetchone()
    return row is not None


def load_chunks(conn: sqlite3.Connection, profile_id: str) -> list[Chunk]:
    rows = conn.execute(
        "SELECT id, kind, term_freqs FROM chunks WHERE profile_id = ?",
        (profile_id,),
    ).fetchall()

    chunks: list[Chunk] = []
    skipped = 0

    for r in rows:
        try:
            freqs = json.loads(r["term_freqs"] or "{}")
        except (json.JSONDecodeError, TypeError):
            skipped += 1
            continue

        if not isinstance(freqs, dict) or not freqs:
            skipped += 1
            continue

        chunks.append(Chunk(chunk_id=r["id"], kind=r["kind"], term_freqs=freqs))

    if skipped:
        warn("skipped malformed chunks", profileId=profile_id, count=skipped)

    return chunks


def load_texts(conn: sqlite3.Connection, chunk_ids: list[str]) -> dict[str, str]:
    if not chunk_ids:
        return {}

    placeholders = ",".join("?" * len(chunk_ids))
    rows = conn.execute(
        f"SELECT id, text FROM chunks WHERE id IN ({placeholders})",
        chunk_ids,
    ).fetchall()
    return {r["id"]: r["text"] for r in rows}
