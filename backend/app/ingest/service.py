"""入库编排：解析 → 切片 → 分词 → 写库。

解析/切片 → 调 parser / chunker（纯函数）
写库       → 调 repository
进度       → 调 emit_progress（由 core/protocol 注入 sink）
"""

from __future__ import annotations

import sqlite3
import uuid
from dataclasses import dataclass
from pathlib import Path

from ..core.config import RuntimeConfig
from ..core.errors import BadParams, NotFound
from ..core.logging import info, warn
from ..core.protocol import emit_progress
from ..store import connect, now_iso
from . import repository as repo
from .chunker import chunk_text
from .parser import parse_file

# 合法的 kind 值，与 documents 表的 CHECK 约束一致
VALID_KINDS = frozenset({"jd", "resume", "qa"})

_MIME_BY_SUFFIX = {
    ".pdf": "application/pdf",
    ".docx": "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    ".md": "text/markdown",
    ".txt": "text/plain",
}


def guess_mime(path: Path) -> str:
    return _MIME_BY_SUFFIX.get(path.suffix.lower(), "application/octet-stream")


@dataclass(frozen=True)
class IngestResult:
    document_id: str
    chunk_count: int
    qa_count: int
    char_count: int


def ingest_file(
    cfg: RuntimeConfig, *, profile_id: str, kind: str, path: Path
) -> IngestResult:
    """把一个文件入库。

    状态机（documents.status）：
        indexing → ready
        ↘ failed（任何阶段异常）

    事务边界：写库三步（insert_document / insert_chunks / mark_ready）
    在一个事务里，中途失败则回滚 —— 不会留下半个文档。
    解析和切片在事务外做（它们慢，不该占着写锁）。
    """
    conn = connect(cfg.db_path)
    doc_id = str(uuid.uuid4())
    created = now_iso()
    filename = path.name
    mime = guess_mime(path)
    byte_size = path.stat().st_size if path.exists() else 0

    try:
        if not repo.profile_exists(conn, profile_id):
            raise NotFound(f"档案不存在: {profile_id}")

        emit_progress({"status": "parsing", "percent": 0.05})

        # ---- 解析（事务外，慢）----
        text = parse_file(path, max_bytes=cfg.limits.max_file_bytes)
        char_count = len(text)

        emit_progress({"status": "chunking", "percent": 0.35})

        # ---- 切片（事务外，慢）----
        chunk_texts = chunk_text(text, cfg.chunk)
        if not chunk_texts:
            raise BadParams(f"文件切片后为空: {filename}")

        if len(chunk_texts) > cfg.limits.max_chunks_per_doc:
            raise BadParams(
                f"切片数 {len(chunk_texts)} 超过上限 {cfg.limits.max_chunks_per_doc}"
            )

        emit_progress({"status": "indexing", "percent": 0.7})

        # ---- 写库（事务内）----
        _write_in_transaction(
            conn,
            doc_id=doc_id,
            profile_id=profile_id,
            kind=kind,
            filename=filename,
            mime=mime,
            byte_size=byte_size,
            char_count=char_count,
            chunk_texts=chunk_texts,
            created=created,
        )

        info(
            "doc ingested",
            documentId=doc_id,
            kind=kind,
            chunks=len(chunk_texts),
            chars=char_count,
        )

        return IngestResult(
            document_id=doc_id,
            chunk_count=len(chunk_texts),
            qa_count=0,  # 题库抽取是 T07，现在恒 0
            char_count=char_count,
        )

    except Exception as exc:
        _record_failure(
            conn,
            doc_id=doc_id,
            profile_id=profile_id,
            kind=kind,
            filename=filename,
            mime=mime,
            byte_size=byte_size,
            created=created,
            exc=exc,
        )
        raise

    finally:
        conn.close()


def _write_in_transaction(
    conn: sqlite3.Connection,
    *,
    doc_id: str,
    profile_id: str,
    kind: str,
    filename: str,
    mime: str,
    byte_size: int,
    char_count: int,
    chunk_texts: list[str],
    created: str,
) -> None:
    conn.execute("BEGIN")
    try:
        repo.insert_document(
            conn,
            doc_id=doc_id,
            profile_id=profile_id,
            kind=kind,
            filename=filename,
            mime=mime,
            byte_size=byte_size,
            char_count=char_count,
            chunk_count=len(chunk_texts),
            created=created,
        )
        repo.insert_chunks(
            conn, doc_id=doc_id, profile_id=profile_id, kind=kind, texts=chunk_texts
        )
        repo.mark_ready(conn, doc_id, chunk_count=len(chunk_texts))
        conn.execute("COMMIT")
    except Exception:
        conn.execute("ROLLBACK")
        raise


def _record_failure(
    conn: sqlite3.Connection,
    *,
    doc_id: str,
    profile_id: str,
    kind: str,
    filename: str,
    mime: str,
    byte_size: int,
    created: str,
    exc: Exception,
) -> None:
    """尽力记录失败。本身抛异常不能影响原异常的传播。"""
    try:
        repo.mark_failed(
            conn,
            doc_id=doc_id,
            profile_id=profile_id,
            kind=kind,
            filename=filename,
            mime=mime,
            byte_size=byte_size,
            created=created,
            error=f"{type(exc).__name__}: {exc}",
        )
    except Exception as inner:  # noqa: BLE001 —— 记录失败本身不能再抛
        warn("failed to record ingest failure", error=str(inner))
