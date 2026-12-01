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
from ..rag.chunker import chunk_blocks
from ..rag import fts as rag_fts
from ..store.transaction import transaction
from . import repository as repo
from .chunker import chunk_text
from .parser import parse_file
from .qa import parse_qa_markdown
from .repository import ChunkRecord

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
    question_count: int = 0
    empty_answer_count: int = 0
    duplicate_count: int = 0
    warnings: tuple[str, ...] = ()


def ingest_file(
    cfg: RuntimeConfig,
    *,
    profile_id: str,
    kind: str,
    path: Path,
    source_path: str | None = None,
    workspace_id: str | None = None,
) -> IngestResult:
    conn = connect(cfg.db_path)
    doc_id = str(uuid.uuid4())
    created = now_iso()
    filename = path.name
    mime = guess_mime(path)
    byte_size = path.stat().st_size if path.exists() else 0

    try:
        if not repo.profile_exists(conn, profile_id):
            raise NotFound(f"档案不存在: {profile_id}")

        if workspace_id is not None and not repo.workspace_exists(conn, workspace_id):
            raise NotFound(f"工作区不存在: {workspace_id}")

        effective_source = source_path or filename
        existing = repo.find_document_by_source(
            conn, profile_id=profile_id, source_path=effective_source
        )
        if existing is not None:
            rag_fts.drop_document_chunks(conn, existing["id"])
            repo.delete_document(conn, existing["id"])

        emit_progress({"status": "parsing", "percent": 0.05})

        text = parse_file(path, max_bytes=cfg.limits.max_file_bytes)
        char_count = len(text)

        qa_parse = parse_qa_markdown(text) if kind == "qa" else None

        emit_progress({"status": "chunking", "percent": 0.35})

        chunk_records = _structured_chunks(path, text, cfg)
        chunk_texts = [c.text for c in chunk_records]
        if not chunk_texts:
            raise BadParams(f"文件切片后为空: {filename}")

        if len(chunk_texts) > cfg.limits.max_chunks_per_doc:
            raise BadParams(
                f"切片数 {len(chunk_texts)} 超过上限 {cfg.limits.max_chunks_per_doc}"
            )

        emit_progress({"status": "indexing", "percent": 0.7})

        _write_in_transaction(
            conn,
            doc_id=doc_id,
            profile_id=profile_id,
            kind=kind,
            filename=filename,
            mime=mime,
            byte_size=byte_size,
            char_count=char_count,
            chunks=chunk_records,
            created=created,
            source_path=effective_source,
            source_root=str(path.parent),
            content_hash=str(byte_size) + ":" + str(char_count),
            workspace_id=workspace_id,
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
            qa_count=0,
            char_count=char_count,
            question_count=qa_parse.question_count if qa_parse else 0,
            empty_answer_count=qa_parse.empty_answer_count if qa_parse else 0,
            duplicate_count=qa_parse.duplicate_count if qa_parse else 0,
            warnings=tuple(qa_parse.warnings) if qa_parse else (),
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
            workspace_id=workspace_id,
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
    chunks: list[ChunkRecord],
    created: str,
    source_path: str,
    source_root: str,
    content_hash: str,
    workspace_id: str | None = None,
) -> None:
    with transaction(conn):
        repo.insert_document(
            conn,
            doc_id=doc_id,
            profile_id=profile_id,
            kind=kind,
            filename=filename,
            mime=mime,
            byte_size=byte_size,
            char_count=char_count,
            chunk_count=len(chunks),
            created=created,
            source_path=source_path,
            source_root=source_root,
            content_hash=content_hash,
            workspace_id=workspace_id,
        )
        repo.insert_chunks(
            conn, doc_id=doc_id, profile_id=profile_id, kind=kind, chunks=chunks
        )
        rag_fts.drop_document_chunks(conn, doc_id)
        rows = repo.chunk_rows_for_index(conn, doc_id)
        rag_fts.index_chunks(conn, chunk_rows=rows)
        rag_fts.set_meta(
            conn,
            profile_id=profile_id,
            status="ready",
            chunk_count=len(rows),
            ts=created,
        )
        repo.mark_ready(conn, doc_id, chunk_count=len(chunks))


def _structured_chunks(path: Path, text: str, cfg: RuntimeConfig) -> list[ChunkRecord]:
    if path.suffix.lower() not in {".md", ".txt"}:
        return [
            ChunkRecord(text=t, heading_path=[], content_type="paragraph")
            for t in chunk_text(text, cfg.chunk)
        ]

    from ..rag.markdown import parse_markdown

    blocks = parse_markdown(text)
    structured = chunk_blocks(blocks, cfg.chunk)
    return [
        ChunkRecord(
            text=c.text,
            heading_path=c.heading_path,
            content_type=c.content_type,
            char_start=c.char_start,
            char_end=c.char_end,
        )
        for c in structured
    ]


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
    workspace_id: str | None = None,
) -> None:
    try:
        repo.mark_failed(
            conn,
            doc_id=doc_id,
            profile_id=profile_id,
            workspace_id=workspace_id,
            kind=kind,
            filename=filename,
            mime=mime,
            byte_size=byte_size,
            created=created,
            error=f"{type(exc).__name__}: {exc}",
        )
    except Exception as inner:  # noqa: BLE001 —— 记录失败本身不能再抛
        warn("failed to record ingest failure", error=str(inner))
