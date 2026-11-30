
from __future__ import annotations

import pytest

from app.retrieval.tokenize import (
    _bigram_fallback,
    _filter_tokens,
    add_words,
    is_jieba_available,
    term_frequencies,
    tokenize,
    warmup,
)


@pytest.fixture(scope="module", autouse=True)
def _warm() -> None:
    warmup()




def test_empty_input() -> None:
    assert tokenize("") == []
    assert tokenize("   ") == []
    assert tokenize("\n\n") == []


def test_chinese_word_segmentation() -> None:
    toks = tokenize("MySQL 索引失效的场景")
    assert "索引" in toks
    assert "失效" in toks
    assert "场景" in toks




def test_ascii_lowercased() -> None:
    assert "mysql" in tokenize("MySQL 索引")
    assert "MySQL" not in tokenize("MySQL 索引")


def test_ascii_technical_symbols_kept_whole() -> None:
    assert "c++" in tokenize("C++ 语言")
    assert "c#" in tokenize("C# 语言")
    assert "k8s" in tokenize("k8s 集群")
    assert "p99" in tokenize("P99 延迟")


def test_dotted_domain_kept_whole() -> None:
    toks = tokenize("example.com 域名")
    assert "example.com" in toks


def test_decimal_number_kept() -> None:
    assert "3.5" in tokenize("3.5 年经验")




def test_punctuation_filtered() -> None:
    toks = tokenize("索引优化，效果明显！")
    assert "，" not in toks
    assert "！" not in toks


def test_stopwords_filtered() -> None:
    toks = tokenize("我把 Redis 优化了索引")
    assert "我" not in toks
    assert "把" not in toks
    assert "了" not in toks
    assert "redis" in toks


def test_negation_words_kept() -> None:
    toks = tokenize("不熟悉 MySQL")
    assert "不" in toks or "不熟悉" in toks


def test_single_cjk_char_filtered() -> None:
    toks = tokenize("Go 微服务")
    assert "微" not in toks
    assert "服务" in toks


def test_dedup_preserves_order() -> None:
    toks = tokenize("索引 索引 优化 优化 优化")
    assert toks == ["索引", "优化"]




def test_term_frequencies_counts() -> None:
    freq = term_frequencies(["索引", "索引", "优化"])
    assert freq == {"索引": 2, "优化": 1}


def test_term_frequencies_empty() -> None:
    assert term_frequencies([]) == {}




def test_bigram_fallback() -> None:
    assert _bigram_fallback("索引优化") == ["索引", "引优", "优化"]


def test_bigram_fallback_single_char_run() -> None:
    assert _bigram_fallback("我") == ["我"]


def test_bigram_fallback_ignores_ascii() -> None:
    assert _bigram_fallback("索引 optimization") == ["索引"]


def test_filter_tokens_drops_punct_and_stopwords() -> None:
    assert _filter_tokens(["索引", "，", "的", "a", "优化"]) == ["索引", "优化"]




def test_jieba_available_in_test_env() -> None:
    assert is_jieba_available() is True


def test_add_words_accepts_keywords() -> None:
    n = add_words(["索引优化", "分库分表", "x"])
    assert n == 2  
