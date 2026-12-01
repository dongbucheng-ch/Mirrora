from __future__ import annotations

import pytest

from app.rag.metrics import dcg, mrr_at_k, ndcg_at_k, recall_at_k


def test_dcg_rewards_higher_grades() -> None:
    assert dcg([2, 0]) > dcg([1, 0])


def test_dcg_discounts_lower_positions() -> None:
    assert dcg([1, 0]) > dcg([0, 1])


def test_ndcg_is_one_for_a_perfect_ranking() -> None:
    assert ndcg_at_k([2, 1, 0], [2, 1, 0]) == pytest.approx(1.0)


def test_ndcg_drops_when_relevant_item_moves_down() -> None:
    assert ndcg_at_k([0, 2, 1], [2, 1, 0]) < 1.0


def test_ndcg_is_zero_when_nothing_is_relevant() -> None:
    assert ndcg_at_k([0, 0], [0, 0]) == 0.0


def test_ndcg_uses_all_relevant_docs_for_the_ideal() -> None:
    ideal = [2, 2, 1, 1, 1, 1, 1]
    assert ndcg_at_k([2, 2, 1, 1, 1, 1], ideal) == pytest.approx(1.0)


def test_mrr_uses_the_first_relevant_position() -> None:
    assert mrr_at_k([0, 1, 2]) == pytest.approx(0.5)


def test_mrr_is_one_when_the_first_hit_is_top() -> None:
    assert mrr_at_k([2, 0, 0]) == pytest.approx(1.0)


def test_mrr_is_zero_without_any_hit() -> None:
    assert mrr_at_k([0, 0, 0]) == 0.0


def test_mrr_ignores_positions_beyond_k() -> None:
    assert mrr_at_k([0] * 6 + [2]) == 0.0


def test_recall_counts_hits_over_total_relevant() -> None:
    assert recall_at_k([1, 0, 1], [2, 1, 1, 0]) == pytest.approx(2 / 3)


def test_recall_is_capped_at_k() -> None:
    ranked = [1, 1, 1, 1, 1, 1, 1, 1]
    assert recall_at_k(ranked, [1] * 8) == pytest.approx(6 / 8)


def test_recall_is_zero_without_relevant_docs() -> None:
    assert recall_at_k([1, 1], [0, 0]) == 0.0
