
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


@pytest.fixture()
def corpus() -> list[Chunk]:
    return [
        make_chunk("c1", "jd", "负责 MySQL 索引优化，提升查询性能"),
        make_chunk("c2", "jd", "熟悉 Redis 缓存设计"),
        make_chunk("c3", "resume", "我把订单服务的 MySQL 索引优化后，P99 从 800ms 降到 120ms"),
        make_chunk("c4", "resume", "用 Redis 多级缓存，命中率从 62% 提升到 94%"),
        make_chunk("c5", "qa", "索引失效的常见场景有哪些"),
    ]




def test_k1_b_are_contract_values() -> None:
    assert K1 == 1.2
    assert B == 0.75




def test_idf_formula() -> None:
    assert idf(2, 10) == pytest.approx(math.log(4.4))


def test_idf_always_positive() -> None:
    for n in (1, 2, 5, 10):
        for N in (n, n + 1, n * 2):
            assert idf(n, N) > 0


def test_idf_zero_doc_freq() -> None:
    assert idf(0, 10) == 0.0


def test_idf_zero_corpus() -> None:
    assert idf(1, 0) == 0.0


def test_idf_rare_word_scores_higher() -> None:
    assert idf(1, 100) > idf(10, 100) > idf(50, 100)




def test_build_stats_counts(corpus: list[Chunk]) -> None:
    st = build_stats(corpus)
    assert st.n_docs == 5
    assert st.avgdl > 0
    assert st.doc_freq["索引"] == 3   
    assert st.doc_freq["mysql"] == 2  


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




def test_score_chunk_matches_hand_calculation() -> None:
    c1 = Chunk(chunk_id="a", kind="jd", term_freqs={"索引": 1, "优化": 1})  
    c2 = Chunk(chunk_id="b", kind="jd", term_freqs={"索引": 1, "缓存": 2})  
    stats = build_stats([c1, c2])

    assert stats.n_docs == 2
    assert stats.avgdl == 2.5

    expected_idf = math.log((2 - 2 + 0.5) / (2 + 0.5) + 1.0)  
    tf, dl = 1, 2
    denom = tf + K1 * (1 - B + B * dl / stats.avgdl)
    expected = expected_idf * (tf * (K1 + 1)) / denom

    assert score_chunk(c1, ["索引"], stats) == pytest.approx(expected)


def test_score_zero_for_missing_term(corpus: list[Chunk]) -> None:
    st = build_stats(corpus)
    c = corpus[1]  
    assert score_chunk(c, ["量子计算"], st) == 0.0


def test_score_zero_for_empty_chunk() -> None:
    st = build_stats([Chunk(chunk_id="e", kind="jd", term_freqs={})])
    assert score_chunk(Chunk(chunk_id="e", kind="jd", term_freqs={}), ["索引"], st) == 0.0




def test_rank_returns_only_positive(corpus: list[Chunk]) -> None:
    res = bm25_rank("索引优化", corpus)
    assert len(res) > 0
    assert all(r.score > 0 for r in res)


def test_rank_ordering(corpus: list[Chunk]) -> None:
    res = bm25_rank("MySQL 索引优化", corpus)
    scores = [r.score for r in res]
    assert scores == sorted(scores, reverse=True)


def test_rank_finds_index_related(corpus: list[Chunk]) -> None:
    res = bm25_rank("索引优化", corpus, top_k=3)
    top_ids = {r.chunk_id for r in res}
    assert top_ids & {"c1", "c3", "c5"}


def test_rank_deterministic(corpus: list[Chunk]) -> None:
    a = bm25_rank("MySQL 索引优化", corpus, top_k=3)
    b = bm25_rank("MySQL 索引优化", corpus, top_k=3)
    assert [(x.chunk_id, x.score) for x in a] == [(x.chunk_id, x.score) for x in b]


def test_rank_tie_broken_by_chunk_id() -> None:
    same = [make_chunk(f"c{i}", "jd", "索引优化") for i in (3, 1, 2)]
    res = bm25_rank("索引优化", same)
    assert [r.chunk_id for r in res] == ["c1", "c2", "c3"]


def test_rank_kinds_filter(corpus: list[Chunk]) -> None:
    res = bm25_rank("索引优化", corpus, kinds=["jd", "qa"])
    assert {r.kind for r in res} <= {"jd", "qa"}


def test_rank_top_k(corpus: list[Chunk]) -> None:
    res = bm25_rank("索引优化", corpus, top_k=2)
    assert len(res) <= 2


def test_rank_top_k_zero(corpus: list[Chunk]) -> None:
    assert bm25_rank("索引优化", corpus, top_k=0) == []




def test_rank_empty_query(corpus: list[Chunk]) -> None:
    assert bm25_rank("", corpus) == []
    assert bm25_rank("   ", corpus) == []


def test_rank_empty_corpus() -> None:
    assert bm25_rank("索引", []) == []


def test_rank_no_match(corpus: list[Chunk]) -> None:
    assert bm25_rank("量子计算 区块链", corpus) == []


def test_rank_kinds_no_match(corpus: list[Chunk]) -> None:
    assert bm25_rank("索引", corpus, kinds=["nonexistent"]) == []




def test_performance_500_chunks(corpus: list[Chunk]) -> None:
    big = [
        make_chunk(f"c{i}", "resume", "MySQL 索引优化 Redis 缓存 P99 延迟 分库分表")
        for i in range(500)
    ]

    bm25_rank("MySQL 索引优化", big, top_k=6)

    t0 = time.perf_counter()
    for _ in range(10):
        bm25_rank("MySQL 索引优化", big, top_k=6)
    elapsed = (time.perf_counter() - t0) / 10

    assert elapsed < 0.05, f"500 chunk 耗时 {elapsed*1000:.1f}ms，超过 50ms"
