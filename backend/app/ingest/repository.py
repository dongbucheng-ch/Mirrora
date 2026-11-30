"""documents / chunks 表的读写

约定：
    - 所有函数接收 conn（不自己 open/close），事务由调用方控制
    - 不抛业务异常（NotFound/BadParams 由上层判断 rowcount 后抛）
    - 只做「增删查」，不做「校验」
"""

from __future__ import annotations

import json
import sqlite3
from pathlib import Path
from typing import Any, Sequence

from ..core.logging import info
from ..retrieval.tokenize import term_frequencies, tokenize

# ============================================================
# 存在性检查
# ============================================================


def profile_exists(conn: sqlite3.Connection, profile_id: str) -> bool:
    row = conn.execute("SELECT 1 FROM profiles WHERE id = ?", (profile_id,)).fetchone()
    return row is not None


def document_exists(conn: sqlite3.Connection, document_id: str) -> bool:
    row = conn.execute(
        "SELECT 1 FROM documents WHERE id = ?", (document_id,)
    ).fetchone()
    return row is not None


# ============================================================
# 写入
# ============================================================


def set_status(conn: sqlite3.Connection, doc_id: str, status: str) -> None:
    """更新状态。文档行可能还不存在（首次调用），静默跳过。

    这里不能用 INSERT OR REPLACE —— 那会重置 char_count 等字段。
    真正的插入在 insert_document()。
    """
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
) -> None:
    """插入 documents 行（status 初始为 indexing）。

    JD 覆盖规则（docs/01 §F2）：同一档案下只允许一份 JD，新的覆盖旧的。
    删旧的一步放在这里，是为了让它和插入在同一个事务里 —— 原子。
    """
    if kind == "jd":
        conn.execute(
            "DELETE FROM documents WHERE profile_id = ? AND kind = 'jd'", (profile_id,)
        )
        info("previous jd replaced", profileId=profile_id)

    conn.execute(
        "INSERT INTO documents "
        "(id, profile_id, kind, filename, mime, bytes, char_count, chunk_count, "
        " status, error, created_at) "
        "VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'indexing', NULL, ?)",
        (
            doc_id,
            profile_id,
            kind,
            filename,
            mime,
            byte_size,
            char_count,
            chunk_count,
            created,
        ),
    )


def insert_chunks(
    conn: sqlite3.Connection,
    *,
    doc_id: str,
    profile_id: str,
    kind: str,
    texts: Sequence[str],
) -> None:
    """逐条分词并批量插入 chunks。

    term_freqs 在这里算好存库 —— 检索时直接读，不再分词
    （这是「500 chunk < 50ms」的前提，见 retrieval/bm25.py 顶部说明）。

    注意：这个函数依赖 tokenize，严格说不是纯数据访问。
    但把它留在这里的理由是：term_freqs 是「入库形态的一部分」，
    拆到 service 会让 service 又要懂 chunks 表的列结构。
    """
    rows: list[tuple[Any, ...]] = []
    for ordinal, text in enumerate(texts):
        freqs = term_frequencies(tokenize(text))
        rows.append(
            (
                f"{doc_id}:{ordinal}",  # chunk id：文档 id + 序号，稳定可预测
                doc_id,
                profile_id,
                kind,
                ordinal,
                text,
                len(text),
                json.dumps(freqs, ensure_ascii=False),
            )
        )

    conn.executemany(
        "INSERT INTO chunks "
        "(id, document_id, profile_id, kind, ordinal, text, char_count, term_freqs) "
        "VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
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
) -> None:
    """标成 failed。行已存在就 UPDATE，不存在就 INSERT。

    为什么要 INSERT 分支：
        解析失败时事务已回滚，documents 行不存在。
        但用户点了「上传」，必须能看到「这个文件失败了」。
        docs/07 验收 B3 要求失败可见。
    """
    if document_exists(conn, doc_id):
        conn.execute(
            "UPDATE documents SET status = 'failed', error = ? WHERE id = ?",
            (error, doc_id),
        )
    else:
        conn.execute(
            "INSERT INTO documents "
            "(id, profile_id, kind, filename, mime, bytes, char_count, chunk_count, "
            " status, error, created_at) "
            "VALUES (?, ?, ?, ?, ?, ?, 0, 0, 'failed', ?, ?)",
            (doc_id, profile_id, kind, filename, mime, byte_size, error, created),
        )


def delete_document(conn: sqlite3.Connection, document_id: str) -> int:
    """删除文档。chunks 由外键 ON DELETE CASCADE 带走。返回删除行数。"""
    cur = conn.execute("DELETE FROM documents WHERE id = ?", (document_id,))
    return cur.rowcount


# ============================================================
# 读取
# ============================================================


def list_documents(conn: sqlite3.Connection, profile_id: str) -> list[sqlite3.Row]:
    return conn.execute(
        "SELECT id, kind, filename, mime, bytes, char_count, chunk_count, "
        "       status, error, created_at "
        "FROM documents WHERE profile_id = ? ORDER BY created_at DESC",
        (profile_id,),
    ).fetchall()


def list_chunks(
    conn: sqlite3.Connection, document_id: str, limit: int
) -> list[sqlite3.Row]:
    return conn.execute(
        "SELECT ordinal, text FROM chunks WHERE document_id = ? "
        "ORDER BY ordinal LIMIT ?",
        (document_id, limit),
    ).fetchall()
