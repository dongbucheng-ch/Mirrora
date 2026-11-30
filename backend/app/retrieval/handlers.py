"""retrieval.search 的 controller 层：参数校验 → 调 service。"""

from __future__ import annotations

from ..core.config import RuntimeConfig
from ..core.errors import BadParams
from ..core.protocol import method
from .service import DEFAULT_TOP_K, search_chunks

# 与 documents 表的 CHECK 约束一致
VALID_KINDS = frozenset({"jd", "resume", "qa"})


def _require_str(params: dict, key: str) -> str:
    value = params.get(key)
    if not isinstance(value, str) or not value.strip():
        raise BadParams(f"缺少参数 {key}（非空字符串）")
    return value


@method("retrieval.search")
def retrieval_search(params: dict) -> dict:
    """按 query 检索某档案下的切片。

    params: {dbPath, profileId, query, kinds?, topK?}
    returns: {chunks: [{chunkId, text, kind, score, rank, source}]}
    """
    cfg = RuntimeConfig.from_params(params)
    profile_id = _require_str(params, "profileId")
    query = _require_str(params, "query")

    kinds = params.get("kinds")
    if kinds is not None:
        if not isinstance(kinds, list) or not all(isinstance(k, str) for k in kinds):
            raise BadParams(f"kinds 必须是字符串数组，收到 {kinds!r}")
        invalid = set(kinds) - VALID_KINDS
        if invalid:
            raise BadParams(
                f"kinds 含非法值 {sorted(invalid)}，可选 {sorted(VALID_KINDS)}"
            )

    top_k = params.get("topK", DEFAULT_TOP_K)
    if not isinstance(top_k, int) or top_k <= 0:
        raise BadParams(f"topK 必须是正整数，收到 {top_k!r}")

    return {
        "chunks": search_chunks(
            cfg, profile_id=profile_id, query=query, kinds=kinds, top_k=top_k
        )
    }
