from __future__ import annotations

import sqlite3


def profile_exists(conn: sqlite3.Connection, profile_id: str) -> bool:
    row = conn.execute("SELECT 1 FROM profiles WHERE id = ?", (profile_id,)).fetchone()
    return row is not None


def load_texts_by_profile(conn: sqlite3.Connection, profile_id: str) -> list[str]:
    rows = conn.execute("SELECT text FROM chunks WHERE profile_id = ?", (profile_id,)).fetchall()
    return [r["text"] for r in rows]
