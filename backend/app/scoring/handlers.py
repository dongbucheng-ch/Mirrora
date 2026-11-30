
from __future__ import annotations

from typing import Any

from ..core.errors import BadParams
from ..core.protocol import method
from .evidence import validate_evidence


@method("evidence.validate")
def evidence_validate(params: dict) -> dict:
    answer = params.get("answer")
    if not isinstance(answer, str):
        raise BadParams("缺少参数 answer（字符串）")

    dimensions = params.get("dimensions")
    if not isinstance(dimensions, list):
        raise BadParams("缺少参数 dimensions（数组）")

    base_chunks = params.get("baseChunks")
    if base_chunks is not None:
        if not isinstance(base_chunks, list):
            raise BadParams("baseChunks 必须是数组")
        for c in base_chunks:
            if not isinstance(c, dict):
                raise BadParams("baseChunks 的每一项必须是对象")

    qa_answer = params.get("qaAnswer")
    if qa_answer is not None and not isinstance(qa_answer, str):
        raise BadParams("qaAnswer 必须是字符串或 null")

    result: dict[str, Any] = validate_evidence(
        answer=answer,
        dimensions=dimensions,
        base_chunks=base_chunks,
        qa_answer=qa_answer,
    )

    return {
        "dimensions": result["dimensions"],
        "dropped": result["dropped"],
        "turnFailed": result["turnFailed"],
    }
