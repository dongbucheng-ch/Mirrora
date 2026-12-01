from __future__ import annotations

from math import log2

K = 6


def dcg(rels: list[int]) -> float:
    total = 0.0
    for i, rel in enumerate(rels[:K], start=1):
        total += (2**rel - 1) / log2(i + 1)
    return total


def ndcg_at_k(ranked: list[int], ideal: list[int]) -> float:
    ideal_dcg = dcg(sorted(ideal, reverse=True))
    if ideal_dcg == 0:
        return 0.0
    return dcg(ranked) / ideal_dcg


def mrr_at_k(ranked: list[int]) -> float:
    for i, rel in enumerate(ranked[:K], start=1):
        if rel >= 1:
            return 1.0 / i
    return 0.0


def recall_at_k(ranked: list[int], ideal: list[int]) -> float:
    relevant = sum(1 for r in ideal if r >= 1)
    if relevant == 0:
        return 0.0
    hits = sum(1 for r in ranked[:K] if r >= 1)
    return hits / relevant
