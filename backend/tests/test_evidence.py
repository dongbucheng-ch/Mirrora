"""evidence 单测。

测试重点（对应 docs/05 §7 的五条硬规则）：
1. evidence 为空 → 维度整个作废
2. candidate 的 quote 必须是 answer 子串
3. qa 对题库答案，jd/resume 对基准片段
4. 无有效证据 → comment 改写为约定文案
5. accuracy/structure 全废 → turnFailed

外加：normalize 规则、与 TS 共享的 fixture。
"""

from __future__ import annotations

import json
from pathlib import Path

import pytest

from app.scoring.evidence import (
    INVALID_COMMENT,
    has_valid_evidence,
    normalize,
    validate_evidence,
)

FIXTURES = Path(__file__).parent / "fixtures"


ANSWER = (
    "我把 RT 从 800ms 降到 120ms，用的是 Redis 多级缓存加本地缓存，"
    "热点 key 命中率从 62% 提升到 94%。"
)
QA = "使用多级缓存（本地缓存 + Redis），配合缓存预热与热点探测，可将命中率提升到 90% 以上。"
CHUNKS = [
    {"id": "c1", "text": "熟悉 Redis 缓存设计，能解决缓存穿透、击穿、雪崩问题。"},
    {"id": "c2", "text": "要求 3 年以上后端经验，精通 MySQL 索引优化。"},
]


def dim(name: str, evidence: list[dict], score: float = 4.0) -> dict:
    return {"dimension": name, "score": score, "comment": "x", "evidence": evidence}


def ev(quote: str, source: str = "candidate") -> dict:
    return {"quote": quote, "source": source, "sourceRef": source}


# ============================================================
# normalize
# ============================================================


def test_normalize_strips_punctuation() -> None:
    assert normalize("索引优化，效果明显！") == "索引优化效果明显"


def test_normalize_strips_whitespace() -> None:
    assert normalize("我把 RT 从 800ms 降到 120ms。") == "我把rt从800ms降到120ms"


def test_normalize_lowercases() -> None:
    assert normalize("Redis") == "redis"


def test_normalize_empty() -> None:
    assert normalize("") == ""
    assert normalize("   ") == ""


def test_normalize_shared_fixture() -> None:
    """与 TS 侧共用的 fixture —— 两边规则必须完全一致（docs/05 §2）。

    fixture 不存在时跳过，避免在 fixture 还没建时红一片。
    """
    path = FIXTURES / "normalize_cases.json"
    if not path.exists():
        pytest.skip("normalize_cases.json 尚未创建")

    cases = json.loads(path.read_text(encoding="utf-8"))
    for case in cases:
        assert normalize(case["in"]) == case["out"], f"输入 {case['in']!r}"


# ============================================================
# 规则 1 / 4：空证据 → 作废
# ============================================================


def test_empty_evidence_invalidates_dimension() -> None:
    r = validate_evidence(ANSWER, [dim("accuracy", [])], CHUNKS, QA)
    d = r["dimensions"][0]
    assert d["invalid"] is True
    assert d["score"] == 0
    assert d["comment"] == INVALID_COMMENT
    assert d["evidence"] == []


def test_missing_evidence_key_invalidates() -> None:
    r = validate_evidence(ANSWER, [{"dimension": "accuracy", "score": 4}], CHUNKS, QA)
    assert r["dimensions"][0]["invalid"] is True


# ============================================================
# 规则 2：candidate 必须是 answer 子串
# ============================================================


def test_candidate_exact_quote_passes() -> None:
    r = validate_evidence(ANSWER, [dim("accuracy", [ev("我把RT从800ms降到120ms")])], CHUNKS, QA)
    assert r["dimensions"][0]["invalid"] is False
    assert r["dropped"] == []


def test_candidate_quote_with_different_punctuation_passes() -> None:
    """模型经常只差一个逗号 —— 归一化后应通过。"""
    r = validate_evidence(ANSWER, [dim("accuracy", [ev("我把 RT 从 800ms 降到 120ms。")])], CHUNKS, QA)
    assert r["dimensions"][0]["invalid"] is False


def test_fabricated_candidate_quote_dropped() -> None:
    r = validate_evidence(ANSWER, [dim("accuracy", [ev("我用了 Kafka 做消息队列削峰填谷")])], CHUNKS, QA)
    d = r["dimensions"][0]
    assert d["invalid"] is True
    assert len(r["dropped"]) == 1
    assert "找不到该引用" in r["dropped"][0]["reason"]


def test_short_quote_dropped() -> None:
    """「嗯」这种口头语归一化后只有 1 字，无法构成证据。"""
    r = validate_evidence(ANSWER, [dim("accuracy", [ev("嗯")])], CHUNKS, QA)
    assert r["dimensions"][0]["invalid"] is True
    assert "过短" in r["dropped"][0]["reason"]


def test_empty_quote_dropped() -> None:
    r = validate_evidence(ANSWER, [dim("accuracy", [ev("")])], CHUNKS, QA)
    assert "为空" in r["dropped"][0]["reason"]


# ============================================================
# 规则 3：qa / jd / resume
# ============================================================


def test_qa_quote_passes_when_hit() -> None:
    r = validate_evidence(ANSWER, [dim("accuracy", [ev("使用多级缓存", "qa")])], CHUNKS, QA)
    assert r["dimensions"][0]["invalid"] is False


def test_qa_quote_rejected_when_no_qa_hit() -> None:
    """未命中题库时，模型不该给出 source=qa 的证据。"""
    r = validate_evidence(ANSWER, [dim("accuracy", [ev("使用多级缓存", "qa")])], CHUNKS, None)
    assert r["dimensions"][0]["invalid"] is True
    assert "未命中题库" in r["dropped"][0]["reason"]


def test_qa_quote_not_in_qa_answer_dropped() -> None:
    r = validate_evidence(ANSWER, [dim("accuracy", [ev("把命中率提到 99%", "qa")])], CHUNKS, QA)
    assert r["dimensions"][0]["invalid"] is True


def test_jd_quote_passes() -> None:
    r = validate_evidence(ANSWER, [dim("jd_fit", [ev("精通 MySQL 索引优化", "jd")])], CHUNKS, QA)
    assert r["dimensions"][0]["invalid"] is False


def test_resume_quote_passes() -> None:
    r = validate_evidence(ANSWER, [dim("jd_fit", [ev("熟悉 Redis 缓存设计", "resume")])], CHUNKS, QA)
    assert r["dimensions"][0]["invalid"] is False


def test_baseline_quote_without_chunks_dropped() -> None:
    r = validate_evidence(ANSWER, [dim("jd_fit", [ev("精通 MySQL 索引优化", "jd")])], [], QA)
    assert r["dimensions"][0]["invalid"] is True
    assert "没有基准片段" in r["dropped"][0]["reason"]


def test_baseline_quote_not_found_dropped() -> None:
    r = validate_evidence(ANSWER, [dim("jd_fit", [ev("要求 5 年 Go 经验", "jd")])], CHUNKS, QA)
    assert r["dimensions"][0]["invalid"] is True


def test_invalid_source_dropped() -> None:
    r = validate_evidence(ANSWER, [dim("accuracy", [ev("我把RT从800ms降到120ms", "gpt")])], CHUNKS, QA)
    assert "source 非法" in r["dropped"][0]["reason"]


# ============================================================
# 规则 5：turnFailed
# ============================================================


def test_turn_failed_when_both_critical_invalid() -> None:
    dims = [
        dim("accuracy", [ev("编造的引用内容")]),
        dim("structure", []),
        dim("jd_fit", [ev("我把RT从800ms降到120ms")]),
    ]
    r = validate_evidence(ANSWER, dims, CHUNKS, QA)
    assert r["turnFailed"] is True


def test_turn_ok_when_accuracy_valid() -> None:
    dims = [
        dim("accuracy", [ev("我把RT从800ms降到120ms")]),
        dim("structure", []),
    ]
    r = validate_evidence(ANSWER, dims, CHUNKS, QA)
    assert r["turnFailed"] is False


def test_turn_ok_when_structure_valid() -> None:
    dims = [
        dim("accuracy", []),
        dim("structure", [ev("我把RT从800ms降到120ms")]),
    ]
    r = validate_evidence(ANSWER, dims, CHUNKS, QA)
    assert r["turnFailed"] is False


def test_turn_failed_when_only_non_critical_valid() -> None:
    """jd_fit / conciseness 有效不算数 —— 必须有 accuracy 或 structure。"""
    dims = [
        dim("accuracy", []),
        dim("structure", []),
        dim("jd_fit", [ev("我把RT从800ms降到120ms")]),
        dim("conciseness", [ev("我把RT从800ms降到120ms")]),
    ]
    r = validate_evidence(ANSWER, dims, CHUNKS, QA)
    assert r["turnFailed"] is True


# ============================================================
# 部分有效
# ============================================================


def test_partial_evidence_keeps_valid_ones() -> None:
    """部分证据无效时，维度保留但只留有效证据。"""
    dims = [dim("accuracy", [
        ev("我把RT从800ms降到120ms"),
        ev("我说过我会 Kafka"),
    ])]
    r = validate_evidence(ANSWER, dims, CHUNKS, QA)
    d = r["dimensions"][0]
    assert d["invalid"] is False
    assert len(d["evidence"]) == 1
    assert len(r["dropped"]) == 1


def test_has_valid_evidence_helper() -> None:
    r = validate_evidence(ANSWER, [dim("accuracy", [ev("我把RT从800ms降到120ms")])], CHUNKS, QA)
    assert has_valid_evidence(r["dimensions"][0]) is True
    assert has_valid_evidence({"invalid": True}) is False


# ============================================================
# 边界
# ============================================================


def test_empty_answer() -> None:
    """回答为空时，所有 candidate 证据都应作废。"""
    r = validate_evidence("", [dim("accuracy", [ev("我把RT从800ms降到120ms")])], CHUNKS, QA)
    assert r["dimensions"][0]["invalid"] is True


def test_empty_dimensions_list() -> None:
    r = validate_evidence(ANSWER, [], CHUNKS, QA)
    assert r["dimensions"] == []
    assert r["turnFailed"] is True


def test_non_dict_evidence_dropped() -> None:
    r = validate_evidence(ANSWER, [dim("accuracy", ["not a dict"])], CHUNKS, QA)
    assert r["dimensions"][0]["invalid"] is True
    assert "不是对象" in r["dropped"][0]["reason"]


def test_deterministic() -> None:
    """同输入两次结果完全一致 —— 报告可复现的前提。"""
    dims = [dim("accuracy", [ev("我把RT从800ms降到120ms"), ev("编造")])]
    a = validate_evidence(ANSWER, dims, CHUNKS, QA)
    b = validate_evidence(ANSWER, dims, CHUNKS, QA)
    assert a == b
