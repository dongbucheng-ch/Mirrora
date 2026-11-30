"""bm25 单测。

测试重点（对应 docs/05 §3 与 docs/08 T0C 的四条完成标志）：
1. 分数公式正确（手算对照）
2. 同输入两次结果完全一致（确定性）
3. 500 chunk 下耗时 < 50ms
4. 边界：N=0 / n=0 / 空 query / 空语料

单测用固定小语料，不用真实简历（docs/08:43 明确要求）。
"""

from __future__ import annotations

import math
import time

import pytest

from app.retrieval.bm25 import (
    B,
    K1,
    Chunk,
    build_stats,
    bm25_rank,
    idf,
    score_chunk,
    total_terms,
)
from app.retrieval.tokenize import term_frequencies, tokenize, warmup


@pytest.fixture(scope="module", autouse=True)
def _warm() -> None:
    warmup()


def make_chunk(cid: str, kind: str, text: str) -> Chunk:
    return Chunk(chunk_id=cid, kind=kind, term_freqs=term_frequencies(tokenize(text)))


# 固定小语料：5 个 chunk，覆盖 jd / resume / qa 三种 kind
@pytest.fixture()
def corpus() -> list[Chunk]:
    return [
        make_chunk("c1", "jd", "负责 MySQL 索引优化，提升查询性能"),
        make_chunk("c2", "jd", "熟悉 Redis 缓存设计"),
        make_chunk("c3", "resume", "我把订单服务的 MySQL 索引优化后，P99 从 800ms 降到 120ms"),
        make_chunk("c4", "resume", "用 Redis 多级缓存，命中率从 62% 提升到 94%"),
        make_chunk("c5", "qa", "索引失效的常见场景有哪些"),
    ]


# ---------------- 参数 ----------------


def test_k1_b_are_contract_values() -> None:
    """docs/05 §3 钉死 k1=1.2 b=0.75，不许随意改。"""
    assert K1 == 1.2
    assert B == 0.75


# ---------------- idf ----------------


def test_idf_formula() -> None:
    """手算对照：N=10, n=2 → ln((10-2+0.5)/(2+0.5)+1) = ln(4.4)"""
    assert idf(2, 10) == pytest.approx(math.log(4.4))


def test_idf_always_positive() -> None:
    """+1 在 log 里面保证 IDF 恒正 —— 这是 BM25 相对 TF-IDF 的改进。"""
    for n in (1, 2, 5, 10):
        for N in (n, n + 1, n * 2):
            assert idf(n, N) > 0


def test_idf_zero_doc_freq() -> None:
    """n=0（词不在任何 chunk 里）返回 0，不抛 ZeroDivisionError。"""
    assert idf(0, 10) == 0.0


def test_idf_zero_corpus() -> None:
    assert idf(1, 0) == 0.0


def test_idf_rare_word_scores_higher() -> None:
    """df 越小 IDF 越大 —— 稀有词更有区分度。"""
    assert idf(1, 100) > idf(10, 100) > idf(50, 100)


# ---------------- 语料统计 ----------------


def test_build_stats_counts(corpus: list[Chunk]) -> None:
    st = build_stats(corpus)
    assert st.n_docs == 5
    assert st.avgdl > 0
    assert st.doc_freq["索引"] == 3   # c1, c3, c5
    assert st.doc_freq["mysql"] == 2  # c1, c3


def test_build_stats_empty() -> None:
    st = build_stats([])
    assert st.n_docs == 0
    assert st.avgdl == 0.0
    assert st.doc_freq == {}


def test_total_terms(corpus: list[Chunk]) -> None:
    assert total_terms(corpus) == sum(c.length for c in corpus)


def test_chunk_length_is_sum_of_freqs() -> None:
    c = Chunk(chunk_id="x", kind="jd", term_freqs={"a": 2, "b": 3})
    assert c.length == 5


# ---------------- 打分 ----------------


def test_score_chunk_matches_hand_calculation() -> None:
    """手算单个 chunk 的 BM25 分，逐项对照公式。"""
    # 语料：2 个 chunk，avgdl = (2 + 3) / 2 = 2.5
    c1 = Chunk(chunk_id="a", kind="jd", term_freqs={"索引": 1, "优化": 1})  # dl=2
    c2 = Chunk(chunk_id="b", kind="jd", term_freqs={"索引": 1, "缓存": 2})  # dl=3
    stats = build_stats([c1, c2])

    assert stats.n_docs == 2
    assert stats.avgdl == 2.5

    # 查询词只有「索引」：df=2（两个 chunk 都有）
    expected_idf = math.log((2 - 2 + 0.5) / (2 + 0.5) + 1.0)  # ln(1.2)
    tf, dl = 1, 2
    denom = tf + K1 * (1 - B + B * dl / stats.avgdl)
    expected = expected_idf * (tf * (K1 + 1)) / denom

    assert score_chunk(c1, ["索引"], stats) == pytest.approx(expected)


def test_score_zero_for_missing_term(corpus: list[Chunk]) -> None:
    """查询词不在 chunk 里 → 0 分。"""
    st = build_stats(corpus)
    c = corpus[1]  # Redis 缓存
    assert score_chunk(c, ["量子计算"], st) == 0.0


def test_score_zero_for_empty_chunk() -> None:
    st = build_stats([Chunk(chunk_id="e", kind="jd", term_freqs={})])
    assert score_chunk(Chunk(chunk_id="e", kind="jd", term_freqs={}), ["索引"], st) == 0.0


# ---------------- 排序 ----------------


def test_rank_returns_only_positive(corpus: list[Chunk]) -> None:
    """只返回 score > 0 的 —— 不相关的不占 topK 名额。"""
    res = bm25_rank("索引优化", corpus)
    assert len(res) > 0
    assert all(r.score > 0 for r in res)


def test_rank_ordering(corpus: list[Chunk]) -> None:
    """分数必须降序。"""
    res = bm25_rank("MySQL 索引优化", corpus)
    scores = [r.score for r in res]
    assert scores == sorted(scores, reverse=True)


def test_rank_finds_index_related(corpus: list[Chunk]) -> None:
    """T0C 完成标志 ①：查「索引优化」top3 里有含「索引」的段落。"""
    res = bm25_rank("索引优化", corpus, top_k=3)
    top_ids = {r.chunk_id for r in res}
    # c1（jd 索引优化）、c3（resume 索引优化）、c5（qa 索引失效）都含「索引」
    assert top_ids & {"c1", "c3", "c5"}


def test_rank_deterministic(corpus: list[Chunk]) -> None:
    """T0C 完成标志 ②：同输入两次结果完全一致。"""
    a = bm25_rank("MySQL 索引优化", corpus, top_k=3)
    b = bm25_rank("MySQL 索引优化", corpus, top_k=3)
    assert [(x.chunk_id, x.score) for x in a] == [(x.chunk_id, x.score) for x in b]


def test_rank_tie_broken_by_chunk_id() -> None:
    """同分时按 chunk_id 升序 —— 唯一能保证确定性的做法。"""
    # 三个内容完全相同的 chunk，分数必然相同
    same = [make_chunk(f"c{i}", "jd", "索引优化") for i in (3, 1, 2)]
    res = bm25_rank("索引优化", same)
    assert [r.chunk_id for r in res] == ["c1", "c2", "c3"]


def test_rank_kinds_filter(corpus: list[Chunk]) -> None:
    """kinds 过滤：只在指定类型里检索。"""
    res = bm25_rank("索引优化", corpus, kinds=["jd", "qa"])
    assert {r.kind for r in res} <= {"jd", "qa"}


def test_rank_top_k(corpus: list[Chunk]) -> None:
    res = bm25_rank("索引优化", corpus, top_k=2)
    assert len(res) <= 2


def test_rank_top_k_zero(corpus: list[Chunk]) -> None:
    assert bm25_rank("索引优化", corpus, top_k=0) == []


# ---------------- 边界 ----------------


def test_rank_empty_query(corpus: list[Chunk]) -> None:
    assert bm25_rank("", corpus) == []
    assert bm25_rank("   ", corpus) == []


def test_rank_empty_corpus() -> None:
    assert bm25_rank("索引", []) == []


def test_rank_no_match(corpus: list[Chunk]) -> None:
    """查询词全都不在语料里 → 空结果，不崩。"""
    assert bm25_rank("量子计算 区块链", corpus) == []


def test_rank_kinds_no_match(corpus: list[Chunk]) -> None:
    assert bm25_rank("索引", corpus, kinds=["nonexistent"]) == []


# ---------------- 性能 ----------------


def test_performance_500_chunks(corpus: list[Chunk]) -> None:
    """T0C 完成标志 ③：500 chunk 下耗时 < 50ms。"""
    big = [
        make_chunk(f"c{i}", "resume", "MySQL 索引优化 Redis 缓存 P99 延迟 分库分表")
        for i in range(500)
    ]

    # 预热一次，排除首次 jieba 开销
    bm25_rank("MySQL 索引优化", big, top_k=6)

    t0 = time.perf_counter()
    for _ in range(10):
        bm25_rank("MySQL 索引优化", big, top_k=6)
    elapsed = (time.perf_counter() - t0) / 10

    assert elapsed < 0.05, f"500 chunk 耗时 {elapsed*1000:.1f}ms，超过 50ms"
