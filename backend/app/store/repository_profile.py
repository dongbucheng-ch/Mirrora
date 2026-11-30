"""profiles 表的读写。数据层唯一的 SQL 出口。"""

from __future__ import annotations

import sqlite3


def list_profiles(conn: sqlite3.Connection) -> list[sqlite3.Row]:
    return conn.execute(
        "SELECT id, name, target_role, created_at, updated_at FROM profiles "
        "ORDER BY updated_at DESC"
    ).fetchall()


def get_profile(conn: sqlite3.Connection, profile_id: str) -> sqlite3.Row | None:
    return conn.execute(
        "SELECT id, name, target_role, created_at, updated_at FROM profiles WHERE id = ?",
        (profile_id,),
    ).fetchone()


def insert_profile(
    conn: sqlite3.Connection,
    *,
    profile_id: str,
    name: str,
    target_role: str | None,
    ts: str,
) -> None:
    conn.execute(
        "INSERT INTO profiles (id, name, target_role, created_at, updated_at) "
        "VALUES (?, ?, ?, ?, ?)",
        (profile_id, name, target_role, ts, ts),
    )


def update_profile(
    conn: sqlite3.Connection,
    *,
    profile_id: str,
    name: str,
    target_role: str | None,
    ts: str,
) -> int:
    cur = conn.execute(
        "UPDATE profiles SET name = ?, target_role = ?, updated_at = ? WHERE id = ?",
        (name, target_role, ts, profile_id),
    )
    return cur.rowcount


def doc_counts_by_kind(conn: sqlite3.Connection, profile_id: str) -> dict[str, int]:
    """统计该档案下 ready 状态的各类型文档数。

    只算 ready —— 失败的文档不构成「资料齐全」（docs/01 §F1）。
    """
    rows = conn.execute(
        "SELECT kind, COUNT(*) AS n FROM documents "
        "WHERE profile_id = ? AND status = 'ready' GROUP BY kind",
        (profile_id,),
    ).fetchall()
    counts = {"jd": 0, "resume": 0, "qa": 0}
    for r in rows:
        counts[r["kind"]] = r["n"]
    return counts


def delete_profile(conn: sqlite3.Connection, profile_id: str) -> int:
    """删除档案。documents / chunks / qa_items / sessions 由外键 CASCADE 带走。"""
    cur = conn.execute("DELETE FROM profiles WHERE id = ?", (profile_id,))
    return cur.rowcount
