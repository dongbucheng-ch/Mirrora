"""检索编排：读库 → 打分 → 回表取正文 → 组装 RetrievedChunk。"""

from __future__ import annotations

from ..core.config import RuntimeConfig
from ..core.errors import NotFound
from ..store import connect
from . import repository as repo
from .bm25 import bm25_rank

# docs/03 §4.4 约定：search() 默认 topK=6
DEFAULT_TOP_K = 6


def search_chunks(
    cfg: RuntimeConfig,
    *,
    profile_id: str,
    query: str,
    kinds: list[str] | None = None,
    top_k: int = DEFAULT_TOP_K,
) -> list[dict]:
    """返回契约形状的 chunk 列表，可直接 JSON 序列化。

    空档案返回 [] 而不是抛错 —— 「还没上传资料」不是错误，
    上层会按 docs/05 §5 的降级链处理（无基准 → 只评结构/简洁）。

    source 恒为 bm25：向量层是 v1.1 的事（docs/05 §4），
    契约里已预留 RetrievedChunk.source: bm25 | vector。
    """
    conn = connect(cfg.db_path)
    try:
        if not repo.profile_exists(conn, profile_id):
            raise NotFound(f"档案不存在: {profile_id}")

        chunks = repo.load_chunks(conn, profile_id)
        if not chunks:
            return []

        scored = bm25_rank(query, chunks, top_k=top_k, kinds=kinds)
        if not scored:
            return []

        text_by_id = repo.load_texts(conn, [s.chunk_id for s in scored])

        return [
            {
                "chunkId": s.chunk_id,
                "text": text_by_id.get(s.chunk_id, ""),
                "kind": s.kind,
                "score": s.score,
                "rank": i + 1,  # rank 从 1 开始（RRF 融合用）
                "source": "bm25",
            }
            for i, s in enumerate(scored)
        ]
    finally:
        conn.close()
