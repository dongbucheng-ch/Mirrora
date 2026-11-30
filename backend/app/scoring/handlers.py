"""scoring.* 方法：证据校验的 stdio 入口。

为什么这个 handler 特别薄：
    evidence.validate 的全部逻辑在 scoring/evidence.py（纯函数）。
    这里只做参数校验与字段名转换（camelCase <-> snake_case）。

契约（docs/03 §4.5）：
    req: { answer, dimensions, baseChunks, qaAnswer? }
    res: { dimensions, dropped }

注意：res 里不返回 turnFailed。
    docs/05 §7 第 5 条的「整题 scoring_failed」是 Node 侧的判定，
    它要落 turn_scores 和报告，属于会话编排。引擎只报告事实。
"""

from __future__ import annotations

from typing import Any

from ..core.errors import BadParams
from ..core.protocol import method
from .evidence import validate_evidence


@method("evidence.validate")
def evidence_validate(params: dict) -> dict:
    """校验模型输出的证据，作废不合格的维度。

    params:
        answer:     候选人回答原文（必填）
        dimensions: 维度列表（必填）
        baseChunks: 基准片段 [{id, text}]（可选）
        qaAnswer:   题库标准答案（可选）

    returns:
        {dimensions, dropped, turnFailed}
    """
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
