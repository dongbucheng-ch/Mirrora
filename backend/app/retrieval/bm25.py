
from __future__ import annotations

import math
from dataclasses import dataclass, field
from typing import Iterable, Mapping, Sequence

from .tokenize import tokenize


K1: float = 1.2
B: float = 0.75




@dataclass(frozen=True)
class Chunk:

    chunk_id: str
    kind: str
    term_freqs: Mapping[str, int]

    @property
    def length(self) -> int:
        return sum(self.term_freqs.values())


@dataclass(frozen=True)
class ScoredChunk:

    chunk_id: str
    kind: str
    score: float


@dataclass
class CorpusStats:

    n_docs: int = 0
    avgdl: float = 0.0
    doc_freq: dict[str, int] = field(default_factory=dict)




def build_stats(chunks: Sequence[Chunk]) -> CorpusStats:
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
    if n_docs <= 0 or doc_freq <= 0:
        return 0.0
    return math.log((n_docs - doc_freq + 0.5) / (doc_freq + 0.5) + 1.0)




def score_chunk(
    chunk: Chunk,
    query_terms: Iterable[str],
    stats: CorpusStats,
    *,
    k1: float = K1,
    b: float = B,
) -> float:
    dl = chunk.length
    if dl == 0 or stats.avgdl <= 0:
        return 0.0

    total = 0.0
    for term in query_terms:
        tf = chunk.term_freqs.get(term, 0)
        if tf <= 0:
            continue

        df = stats.doc_freq.get(term, 0)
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

    scored.sort(key=lambda x: (-x.score, x.chunk_id))

    if top_k is not None:
        scored = scored[:top_k]

    return scored


def total_terms(chunks: Sequence[Chunk]) -> int:
    return sum(c.length for c in chunks)
