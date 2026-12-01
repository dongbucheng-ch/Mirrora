from __future__ import annotations

from pathlib import Path

from ..core.config import RuntimeConfig
from ..core.errors import BadParams, NotFound
from ..core.logging import info
from ..core.protocol import method
from ..rag import fts as rag_fts
from ..store import connect
from . import repository as repo
from .folder import ingest_folder
from .service import VALID_KINDS, ingest_file


def _require_str(params: dict, key: str) -> str:
    value = params.get(key)
    if not isinstance(value, str) or not value.strip():
        raise BadParams(f"缺少参数 {key}（非空字符串）")
    return value


def _workspace_and_mirror(params: dict) -> tuple[str, str | None]:
    workspace_id = _require_str(params, "workspaceId")
    mirror = params.get("profileId")
    if mirror is not None and not isinstance(mirror, str):
        raise BadParams("profileId 必须是字符串")
    return workspace_id, mirror


@method("doc.ingest")
def doc_ingest(params: dict) -> dict:
    cfg = RuntimeConfig.from_params(params)
    workspace_id, _mirror = _workspace_and_mirror(params)
    kind = _require_str(params, "kind")
    raw_path = _require_str(params, "path")

    if kind not in VALID_KINDS:
        raise BadParams(f"kind 必须是 {sorted(VALID_KINDS)} 之一，收到 {kind!r}")

    path = Path(raw_path)
    if not path.is_absolute():
        raise BadParams(f"path 必须是绝对路径，收到 {raw_path!r}")

    source_path = params.get("sourcePath")
    if source_path is not None and not isinstance(source_path, str):
        raise BadParams("sourcePath 必须是字符串或 null")

    result = ingest_file(
        cfg,
        profile_id=workspace_id,
        workspace_id=workspace_id,
        kind=kind,
        path=path,
        source_path=source_path,
    )

    return {
        "documentId": result.document_id,
        "chunkCount": result.chunk_count,
        "qaCount": result.qa_count,
        "charCount": result.char_count,
        "questionCount": result.question_count,
        "emptyAnswerCount": result.empty_answer_count,
        "duplicateCount": result.duplicate_count,
        "warnings": list(result.warnings),
    }


@method("doc.delete")
def doc_delete(params: dict) -> dict:
    cfg = RuntimeConfig.from_params(params)
    document_id = _require_str(params, "documentId")

    conn = connect(cfg.db_path)
    try:
        rag_fts.drop_document_chunks(conn, document_id)
        if repo.delete_document(conn, document_id) == 0:
            raise NotFound(f"文档不存在: {document_id}")
        info("doc deleted", documentId=document_id)
        return {"deleted": True}
    finally:
        conn.close()


@method("doc.preview")
def doc_preview(params: dict) -> dict:
    cfg = RuntimeConfig.from_params(params)
    document_id = _require_str(params, "documentId")

    limit = params.get("limit", 50)
    if not isinstance(limit, int) or limit <= 0:
        raise BadParams(f"limit 必须是正整数，收到 {limit!r}")

    conn = connect(cfg.db_path)
    try:
        if not repo.document_exists(conn, document_id):
            raise NotFound(f"文档不存在: {document_id}")
        rows = repo.list_chunks(conn, document_id, limit)
        return {"chunks": [{"ordinal": r["ordinal"], "text": r["text"]} for r in rows]}
    finally:
        conn.close()


@method("doc.ingestFolder")
def doc_ingest_folder(params: dict) -> dict:
    cfg = RuntimeConfig.from_params(params)
    workspace_id, _mirror = _workspace_and_mirror(params)
    kind = _require_str(params, "kind")
    raw_path = _require_str(params, "path")

    if kind not in VALID_KINDS:
        raise BadParams(f"kind 必须是 {sorted(VALID_KINDS)} 之一，收到 {kind!r}")

    path = Path(raw_path)
    if not path.is_absolute():
        raise BadParams(f"path 必须是绝对路径，收到 {raw_path!r}")

    result = ingest_folder(
        cfg, profile_id=workspace_id, workspace_id=workspace_id, kind=kind, path=path
    )
    return {"imported": result.imported, "failed": result.failed}


@method("doc.list")
def doc_list(params: dict) -> dict:
    cfg = RuntimeConfig.from_params(params)
    workspace_id, _mirror = _workspace_and_mirror(params)

    conn = connect(cfg.db_path)
    try:
        return {"documents": repo.list_documents(conn, workspace_id)}
    finally:
        conn.close()
