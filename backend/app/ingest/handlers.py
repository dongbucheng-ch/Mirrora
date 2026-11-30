"""doc.* 的 controller 层：参数校验 → 调 service/repository → 组装响应。

职责边界（这一层应该很薄）：
    ✅ 解析 params、校验类型与取值范围
    ✅ 调 service / repository
    ✅ 把结果转成契约要求的字段名（camelCase）

每个 handler 控制在 25 行以内 —— 超过说明又混进了业务逻辑。
"""

from __future__ import annotations

from pathlib import Path

from ..core.config import RuntimeConfig
from ..core.errors import BadParams, NotFound
from ..core.logging import info
from ..core.protocol import method
from ..store import connect
from . import repository as repo
from .service import VALID_KINDS, ingest_file


def _require_str(params: dict, key: str) -> str:
    value = params.get(key)
    if not isinstance(value, str) or not value.strip():
        raise BadParams(f"缺少参数 {key}（非空字符串）")
    return value


@method("doc.ingest")
def doc_ingest(params: dict) -> dict:
    """解析文件、切片、建索引，写进 SQLite。

    params: {dbPath, profileId, kind, path}
    returns: {documentId, chunkCount, qaCount, charCount}

    中间事件（同 id，带 event 字段）：
        {"status":"parsing","percent":0.05}
        {"status":"chunking","percent":0.35}
        {"status":"indexing","percent":0.7}
    """
    cfg = RuntimeConfig.from_params(params)
    profile_id = _require_str(params, "profileId")
    kind = _require_str(params, "kind")
    raw_path = _require_str(params, "path")

    if kind not in VALID_KINDS:
        raise BadParams(f"kind 必须是 {sorted(VALID_KINDS)} 之一，收到 {kind!r}")

    path = Path(raw_path)
    if not path.is_absolute():
        raise BadParams(f"path 必须是绝对路径，收到 {raw_path!r}")

    result = ingest_file(cfg, profile_id=profile_id, kind=kind, path=path)

    return {
        "documentId": result.document_id,
        "chunkCount": result.chunk_count,
        "qaCount": result.qa_count,
        "charCount": result.char_count,
    }


@method("doc.delete")
def doc_delete(params: dict) -> dict:
    """删除文档，级联删除其所有 chunks。

    params: {dbPath, documentId}
    returns: {deleted: true}
    """
    cfg = RuntimeConfig.from_params(params)
    document_id = _require_str(params, "documentId")

    conn = connect(cfg.db_path)
    try:
        if repo.delete_document(conn, document_id) == 0:
            raise NotFound(f"文档不存在: {document_id}")
        info("doc deleted", documentId=document_id)
        return {"deleted": True}
    finally:
        conn.close()


@method("doc.preview")
def doc_preview(params: dict) -> dict:
    """预览文档切片（不返回 term_freqs，界面用不上）。

    params: {dbPath, documentId, limit?}
    returns: {chunks: [{ordinal, text}]}
    """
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


@method("doc.list")
def doc_list(params: dict) -> dict:
    """列出某档案下的所有文档。

    params: {dbPath, profileId}
    returns: {documents: DocumentMeta[]}
    """
    cfg = RuntimeConfig.from_params(params)
    profile_id = _require_str(params, "profileId")

    conn = connect(cfg.db_path)
    try:
        rows = repo.list_documents(conn, profile_id)
        return {
            "documents": [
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
                }
                for r in rows
            ]
        }
    finally:
        conn.close()
