"""chunks 表的读取 —— 检索侧的唯一 SQL 出口。"""

from __future__ import annotations

import json
import sqlite3

from ..core.logging import warn
from .bm25 import Chunk


def profile_exists(conn: sqlite3.Connection, profile_id: str) -> bool:
    row = conn.execute("SELECT 1 FROM profiles WHERE id = ?", (profile_id,)).fetchone()
    return row is not None


def load_chunks(conn: sqlite3.Connection, profile_id: str) -> list[Chunk]:
    """读出该档案下所有切片的 BM25 打分要素。

    只取 id / kind / term_freqs —— 正文 text 单独回表（见 load_texts），
    这样打分阶段的内存占用只有 term_freqs。

    单条 term_freqs 损坏时跳过并 warn，不让一条脏数据毁掉整次检索。
    """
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
    """按 id 批量取正文。一次 IN 查询而不是循环单查。"""
    if not chunk_ids:
        return {}

    placeholders = ",".join("?" * len(chunk_ids))
    rows = conn.execute(
        f"SELECT id, text FROM chunks WHERE id IN ({placeholders})",
        chunk_ids,
    ).fetchall()
    return {r["id"]: r["text"] for r in rows}
