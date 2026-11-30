
from __future__ import annotations

from ..core.config import RuntimeConfig
from ..core.errors import NotFound
from ..store import connect
from . import repository as repo
from .bm25 import bm25_rank

DEFAULT_TOP_K = 6


def search_chunks(
    cfg: RuntimeConfig,
    *,
    profile_id: str,
    query: str,
    kinds: list[str] | None = None,
    top_k: int = DEFAULT_TOP_K,
) -> list[dict]:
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
                "rank": i + 1,  
                "source": "bm25",
            }
            for i, s in enumerate(scored)
        ]
    finally:
        conn.close()
