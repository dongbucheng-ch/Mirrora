
from __future__ import annotations

from ..core.config import RuntimeConfig
from ..core.errors import NotFound
from ..rag.search import fts_rank, fuse, load_chunk_details
from ..store import connect
from . import repository as repo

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

        if not (query or "").strip():
            return []

        route_a = fts_rank(conn, profile_id=profile_id, query=query, limit=top_k)
        route_b = fts_rank(conn, profile_id=profile_id, query=query, limit=top_k)
        fused = fuse([route_a, route_b])[:top_k]
        if not fused:
            return []

        ids = [chunk_id for chunk_id, _ in fused]
        details = load_chunk_details(conn, ids)

        out: list[dict] = []
        for rank, (chunk_id, score) in enumerate(fused, start=1):
            info = details.get(chunk_id)
            if info is None:
                continue
            if kinds and info["kind"] not in kinds:
                continue
            out.append(
                {
                    "chunkId": chunk_id,
                    "text": info["text"],
                    "kind": info["kind"],
                    "score": score,
                    "rank": rank,
                    "source": "bm25",
                    "headingPath": info["headingPath"],
                    "contentType": info["contentType"],
                    "charStart": info["charStart"],
                    "charEnd": info["charEnd"],
                    "sourcePath": info["sourcePath"],
                }
            )
        return out
    finally:
        conn.close()
