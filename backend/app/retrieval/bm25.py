"""BM25 检索 —— 纯函数，不碰数据库。

契约（docs/05 §3）：

    score(D,Q) = Σ over q in Q:
        IDF(q) * (tf(q,D) * (k1+1)) / (tf(q,D) + k1 * (1 - b + b * |D| / avgdl))

    IDF(q) = ln( (N - n(q) + 0.5) / (n(q) + 0.5) + 1 )

        N      该档案下的 chunk 总数
        n(q)   含 q 的 chunk 数
        |D|    chunk 词数
        avgdl  平均词数
        k1 = 1.2, b = 0.75

为什么是纯函数：
    docs/05 §3 要求「同输入两次结果完全一致」（T0C 完成标志 ②）。
    纯函数 + 确定性排序（分数相同时按 chunk_id 升序）才能做到。

为什么 term_freqs 要预先算好存库：
    schema 的 chunks.term_freqs 存的是 {"词": 频次} 的 JSON。
    入库时算一次，检索时只读不算 —— 500 chunk 全量打分才能 < 50ms（T0C ③）。
"""

from __future__ import annotations

import math
from dataclasses import dataclass, field
from typing import Iterable, Mapping, Sequence

from .tokenize import tokenize

# ============================================================
# 参数
# ============================================================

K1: float = 1.2
B: float = 0.75


# ============================================================
# 数据结构
# ============================================================


@dataclass(frozen=True)
class Chunk:
    """参与打分的切片。只保留 BM25 需要的字段。

    term_freqs 来自数据库（入库时用 tokenize.term_frequencies 算好）。
    这里不重新分词，是「500 chunk < 50ms」的前提。
    """

    chunk_id: str
    kind: str
    term_freqs: Mapping[str, int]

    @property
    def length(self) -> int:
        """|D| —— 该 chunk 的词数（term_freqs 的频次总和）。"""
        return sum(self.term_freqs.values())


@dataclass(frozen=True)
class ScoredChunk:
    """打分结果。"""

    chunk_id: str
    kind: str
    score: float


@dataclass
class CorpusStats:
    """语料级统计，一次查询只算一次。"""

    n_docs: int = 0
    avgdl: float = 0.0
    # 每个词的文档频率 df，即公式里的 n(q)
    doc_freq: dict[str, int] = field(default_factory=dict)


# ============================================================
# 语料统计
# ============================================================


def build_stats(chunks: Sequence[Chunk]) -> CorpusStats:
    """统计 N、avgdl、df。O(总词数)，一次查询算一次。

    为什么不把 df 也存库：
        df 依赖「当前档案下的全部 chunk」，是查询时才能确定的口径
        （新增一个文档，所有词的 df 都变）。存库需要增量维护，
        几百个 chunk 现算 < 5ms，不值得。
    """
    stats = CorpusStats()

    if not chunks:
        return stats

    stats.n_docs = len(chunks)
    total_terms = 0

    for c in chunks:
        total_terms += c.length
        for term in c.term_freqs:
            stats.doc_freq[term] = stats.doc_freq.get(term, 0) + 1

    stats.avgdl = total_terms / stats.n_docs if stats.n_docs else 0.0
    return stats


def idf(doc_freq: int, n_docs: int) -> float:
    """IDF(q) = ln( (N - n + 0.5) / (n + 0.5) + 1 )

    为什么 +1 在 log 里面：
        保证 IDF 恒为正。没有这个 +1，高频词的 IDF 会是负数，
        反而压制命中 —— 这是 BM25 相对 TF-IDF 的一个改进。

    n=0 的处理：
        df=0 表示该词不在任何 chunk 里，调用方不该参与打分。
        这里返回 0 而不是抛异常，让「查询词全都不在库里」自然得 0 分。
    """
    if n_docs <= 0 or doc_freq <= 0:
        return 0.0
    return math.log((n_docs - doc_freq + 0.5) / (doc_freq + 0.5) + 1.0)


# ============================================================
# 打分
# ============================================================


def score_chunk(
    chunk: Chunk,
    query_terms: Iterable[str],
    stats: CorpusStats,
    *,
    k1: float = K1,
    b: float = B,
) -> float:
    """对单个 chunk 计算 BM25 分。"""
    dl = chunk.length
    if dl == 0 or stats.avgdl <= 0:
        return 0.0

    total = 0.0
    for term in query_terms:
        tf = chunk.term_freqs.get(term, 0)
        if tf <= 0:
            continue

        df = stats.doc_freq.get(term, 0)
        # 分母：tf + k1 * (1 - b + b * |D| / avgdl)
        denom = tf + k1 * (1.0 - b + b * dl / stats.avgdl)
        total += idf(df, stats.n_docs) * (tf * (k1 + 1.0)) / denom

    return total


def bm25_rank(
    query: str,
    chunks: Sequence[Chunk],
    *,
    top_k: int | None = None,
    kinds: Sequence[str] | None = None,
    k1: float = K1,
    b: float = B,
) -> list[ScoredChunk]:
    """对 query 打分并排序，返回 top_k。

    确定性保证（T0C 完成标志 ②「同输入两次结果完全一致」）：
        排序键是 (-score, chunk_id)。分数相同时按 chunk_id 升序，
        不依赖 dict 顺序或输入顺序。

    Args:
        query:   用户查询串（内部会 tokenize）。
        chunks:  候选切片。
        top_k:   返回条数，None 表示全部。
        kinds:   只在这些 kind 里检索（jd / resume / qa）。
        k1, b:   BM25 参数，默认 1.2 / 0.75。

    Returns:
        按分数降序的 ScoredChunk 列表，只含 score > 0 的。
    """
    query_terms = tokenize(query)
    if not query_terms:
        return []

    pool = [c for c in chunks if kinds is None or c.kind in kinds]
    if not pool:
        return []

    stats = build_stats(pool)

    scored: list[ScoredChunk] = []
    for chunk in pool:
        s = score_chunk(chunk, query_terms, stats, k1=k1, b=b)
        if s > 0.0:
            scored.append(
                ScoredChunk(chunk_id=chunk.chunk_id, kind=chunk.kind, score=s)
            )

    # 确定性排序：分数降序，同分按 chunk_id 升序
    scored.sort(key=lambda x: (-x.score, x.chunk_id))

    if top_k is not None:
        scored = scored[:top_k]

    return scored


def total_terms(chunks: Sequence[Chunk]) -> int:
    """语料总词数。测试与调试用。"""
    return sum(c.length for c in chunks)
