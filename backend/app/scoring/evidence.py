"""证据校验 —— 判断模型给的引用是否真的出现在原文里。

契约（docs/05 §7「这是整个产品最关键的约束」）：

    1. evidence.length >= 1，否则该维度整个作废（不是保留评分）
    2. source == candidate 的 quote 必须是 answer 的子串
    3. source == qa 的 quote 必须是题库答案的子串；
       source == jd/resume 的必须是某个 baseChunk 的子串
    4. 一条有效证据都没有 → 该维度作废，comment 改写为约定文案
    5. 一个 turn 至少要有 accuracy 或 structure 之一有效，
       否则整题标记 scoring_failed

为什么这是产品最关键的设计：
    没有它，模型可以随口说「你答得不够深入」而不给出任何依据，
    用户无法反驳也无法改进。有了它，每一条扣分都能点回原句 ——
    这是 mirrora 与「聊天式面试练习」的根本区别（docs/01 §5 约束 1）。

为什么放 Python 而不放 TS：
    子串比对要做归一化，而归一化必须与分词、切片共用同一套规则。
    放一起只有一份实现、一份测试（docs/05 §7 的说明）。

为什么是纯函数：
    - 好测：不需要 DB、不需要网络
    - 确定性：同输入同输出，报告可复现
"""

from __future__ import annotations

import re
from typing import Any, Iterable, Sequence

# ============================================================
# 归一化
# ============================================================
#
# 与 docs/05 §7 的实现提示一致：去掉空白与中英文标点，转小写。
#
# 为什么必须归一化：模型经常只差一个逗号。
#   answer = "我把 RT 从 800ms 降到 120ms。"
#   quote  = "我把RT从800ms降到120ms"      <- 没标点、没空格
#   直接比较会判定为「编造」，而它其实是逐字引用。
#
# 为什么用 [\W_] 而不是显式列出标点表：
#   \W 是「非单词字符」的超集，包含中文全角标点、英文标点、空白、
#   以及 + # . - 这类符号。比手写列表更不容易漏，
#   代价是归一化更激进（会把 C++ 变成 c）—— 对子串比对是好事：
#   宁可放宽通过，也不要误杀真实引用。
#
# 为什么不用 NFKC：NFKC 会改动全角字母数字（２０２２ -> 2022），
# 导致模型引用全角数字时反而匹配不上。

# 归一化：删掉所有非单词字符（标点/空白/符号），转小写
_STRIP_CHARS = re.compile(r"[\W_]+", re.UNICODE)

# 归一化后短于这个长度视为无效引用。
# docs/06 §6 的 prompt 要求模型「至少 8 个字」，那是给模型的约束；
# 这里是校验端，放宽到 4 —— 归一化会删掉标点，
# 而「嗯」「对」这类口头语归一化后只有 1-2 字符，应当拒绝。
_MIN_QUOTE_LEN = 4


def normalize(text: str) -> str:
    """去空白与标点、转小写。用于子串比对。

    与 TS 侧 src/shared/text.ts 的 normalize() 必须完全一致 ——
    两边用同一组 tests/fixtures/normalize_cases.json 锁定规则。

    Examples:
        >>> normalize("我把 RT 从 800ms 降到 120ms。")
        '我把rt从800ms降到120ms'
        >>> normalize("索引优化，效果明显！")
        '索引优化效果明显'
    """
    if not text:
        return ""
    return _STRIP_CHARS.sub("", text).lower()


# ============================================================
# 常量
# ============================================================

_CANDIDATE = "candidate"
_BASELINE_SOURCES = frozenset({"qa", "jd", "resume"})

# 作废时写入的 comment（docs/05 §7 第 4 条钉死的文案）
INVALID_COMMENT = "证据校验未通过，本题该维度不计分"

# 必须至少有一个有效的两个维度（docs/05 §7 第 5 条）
_CRITICAL_DIMENSIONS = frozenset({"accuracy", "structure"})


# ============================================================
# 主函数
# ============================================================


def validate_evidence(
    answer: str,
    dimensions: Sequence[dict[str, Any]],
    base_chunks: Sequence[dict[str, str]] | None = None,
    qa_answer: str | None = None,
) -> dict[str, Any]:
    """校验每个维度的证据，作废不合格的维度。

    Args:
        answer:      候选人回答原文。
        dimensions:  模型输出的维度列表，每项含 dimension / score / comment / evidence。
        base_chunks: 评分基准片段，[{id, text}]。
        qa_answer:   命中题库时的标准答案；未命中传 None。

    Returns:
        {
            "dimensions": [...],           # 作废的维度 score 置 0、comment 改写
            "dropped": [{quote, reason}],  # 所有被丢弃的证据及原因
            "turnFailed": bool,            # accuracy 与 structure 都无效时为 True
        }

    设计说明 - 为什么作废不是「降置信度保留」：
        docs/05 §7 原文：「任何一条扣分若无法引用用户原句 + 依据句，
        该条必须被丢弃，而不是降低置信度保留」。
        因为保留一个无依据的低分，用户看到的仍是「莫名其妙被扣分」。
    """
    norm_answer = normalize(answer)
    norm_qa = normalize(qa_answer or "")

    # 基准片段的归一化文本，用于 jd/resume 类证据的比对。
    # 用 list 而不是 dict：外部输入不可信，重复 id 时任一命中即可。
    norm_baselines: list[tuple[str, str]] = [
        (c.get("id", ""), normalize(c.get("text", ""))) for c in (base_chunks or [])
    ]

    kept: list[dict[str, Any]] = []
    dropped: list[dict[str, str]] = []

    for dim in dimensions or []:
        if not isinstance(dim, dict):
            continue

        name = dim.get("dimension", "")
        evidence = dim.get("evidence") or []

        valid_evidence: list[dict[str, Any]] = []

        for ev in evidence:
            if not isinstance(ev, dict):
                dropped.append({"quote": str(ev)[:80], "reason": "证据不是对象"})
                continue

            quote = ev.get("quote", "")
            source = ev.get("source", "")
            reason = _check_quote(quote, source, norm_answer, norm_qa, norm_baselines)

            if reason is None:
                valid_evidence.append(ev)
            else:
                dropped.append({"quote": str(quote)[:80], "reason": reason})

        if not valid_evidence:
            # 第 1 / 4 条：一条有效证据都没有 → 该维度整个作废
            kept.append(
                {
                    "dimension": name,
                    "score": 0,
                    "comment": INVALID_COMMENT,
                    "evidence": [],
                    "invalid": True,
                }
            )
        else:
            kept.append({**dim, "evidence": valid_evidence, "invalid": False})

    # 第 5 条：accuracy 与 structure 都无效 → 整题标记失败
    valid_names = {d["dimension"] for d in kept if not d.get("invalid")}
    turn_failed = not (valid_names & _CRITICAL_DIMENSIONS)

    return {
        "dimensions": kept,
        "dropped": dropped,
        "turnFailed": turn_failed,
    }


def _check_quote(
    quote: Any,
    source: Any,
    norm_answer: str,
    norm_qa: str,
    norm_baselines: Iterable[tuple[str, str]],
) -> str | None:
    """检查单条证据。返回 None 表示通过，否则返回作废原因。"""
    if not isinstance(quote, str) or not quote.strip():
        return "quote 为空"

    if source not in {_CANDIDATE, *_BASELINE_SOURCES}:
        return f"source 非法: {source!r}"

    norm_quote = normalize(quote)
    if len(norm_quote) < _MIN_QUOTE_LEN:
        return f"quote 过短（归一化后 {len(norm_quote)} 字，要求 >= {_MIN_QUOTE_LEN}）"

    if source == _CANDIDATE:
        # 第 2 条：必须是候选人回答的子串
        if norm_quote not in norm_answer:
            return "候选人回答中找不到该引用（可能被改写或编造）"
        return None

    # 第 3 条：qa 对题库答案；jd/resume 对基准片段
    if source == "qa":
        if not norm_qa:
            return "本题未命中题库，无法使用 source=qa 的证据"
        if norm_quote not in norm_qa:
            return "题库答案中找不到该引用"
        return None

    # jd / resume
    if not norm_baselines:
        return f"没有基准片段，无法使用 source={source!r} 的证据"
    for _cid, norm_text in norm_baselines:
        if norm_text and norm_quote in norm_text:
            return None
    return "基准片段中找不到该引用"


# ============================================================
# 便捷函数
# ============================================================


def has_valid_evidence(dimension: dict[str, Any]) -> bool:
    """该维度是否仍然有效。供 Node 侧快速判断。"""
    return not dimension.get("invalid", False)
