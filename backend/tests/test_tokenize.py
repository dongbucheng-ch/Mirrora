"""tokenize 单测。

测试重点（对应 docs/05 §2 的四条约定）：
1. 中文切分（jieba 精确模式）
2. 英文/数字按 [a-z0-9+#._-]+ 切，转小写
3. 过滤：单字、纯标点、停用词
4. 专业词补充：英文缩写整体保留

外加：2-gram 降级的正确性、去重保序、term_frequencies。
"""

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
    """预热词典，让每个测试的耗时稳定（docs/05 §2 的坑①）。"""
    warmup()


# ---------------- 基本行为 ----------------


def test_empty_input() -> None:
    assert tokenize("") == []
    assert tokenize("   ") == []
    assert tokenize("\n\n") == []


def test_chinese_word_segmentation() -> None:
    """jieba 精确模式：'MySQL 索引失效的场景' 能切出 索引/失效/场景。"""
    toks = tokenize("MySQL 索引失效的场景")
    assert "索引" in toks
    assert "失效" in toks
    assert "场景" in toks


# ---------------- 英文 / 数字 ----------------


def test_ascii_lowercased() -> None:
    """英文一律转小写 —— 否则 MySQL 与 mysql 是两个 token。"""
    assert "mysql" in tokenize("MySQL 索引")
    assert "MySQL" not in tokenize("MySQL 索引")


def test_ascii_technical_symbols_kept_whole() -> None:
    """C++ / C# / k8s / P99 必须整体保留。

    jieba 会把它们拆开，所以实现里先用正则抽 ASCII 再交给 jieba。
    """
    assert "c++" in tokenize("C++ 语言")
    assert "c#" in tokenize("C# 语言")
    assert "k8s" in tokenize("k8s 集群")
    assert "p99" in tokenize("P99 延迟")


def test_dotted_domain_kept_whole() -> None:
    """example.com 不能被切成 example + com。

    这是 docs/05 §2 里 [a-z0-9+#._-]+ 中 '._-' 的存在理由。
    """
    toks = tokenize("example.com 域名")
    assert "example.com" in toks


def test_decimal_number_kept() -> None:
    """3.5 年经验 —— 小数点不能把它劈开。"""
    assert "3.5" in tokenize("3.5 年经验")


# ---------------- 过滤 ----------------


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
    """否定词绝不能当停用词过滤。

    '不熟悉 MySQL' 与 '熟悉 MySQL' 在检索里必须能区分，
    否则 BM25 会把它们当成同一个查询。
    """
    toks = tokenize("不熟悉 MySQL")
    assert "不" in toks or "不熟悉" in toks


def test_single_cjk_char_filtered() -> None:
    """单个汉字不保留 —— jieba 会把未登录词拆成单字，留着会稀释 IDF。"""
    toks = tokenize("Go 微服务")
    # jieba 切成 ['Go','微','服务']，'微' 是单字应被过滤
    assert "微" not in toks
    assert "服务" in toks


def test_dedup_preserves_order() -> None:
    """去重但保持首次出现顺序。"""
    toks = tokenize("索引 索引 优化 优化 优化")
    assert toks == ["索引", "优化"]


# ---------------- term_frequencies ----------------


def test_term_frequencies_counts() -> None:
    freq = term_frequencies(["索引", "索引", "优化"])
    assert freq == {"索引": 2, "优化": 1}


def test_term_frequencies_empty() -> None:
    assert term_frequencies([]) == {}


# ---------------- 2-gram 降级 ----------------


def test_bigram_fallback() -> None:
    """jieba 不可用时：连续汉字切 2-gram。"""
    assert _bigram_fallback("索引优化") == ["索引", "引优", "优化"]


def test_bigram_fallback_single_char_run() -> None:
    assert _bigram_fallback("我") == ["我"]


def test_bigram_fallback_ignores_ascii() -> None:
    """ASCII 由前置正则抽走，2-gram 只处理汉字段。"""
    assert _bigram_fallback("索引 optimization") == ["索引"]


def test_filter_tokens_drops_punct_and_stopwords() -> None:
    assert _filter_tokens(["索引", "，", "的", "a", "优化"]) == ["索引", "优化"]


# ---------------- jieba 可用性 ----------------


def test_jieba_available_in_test_env() -> None:
    """测试环境装了 jieba —— 若这里失败，说明降级路径被误触发。"""
    assert is_jieba_available() is True


def test_add_words_accepts_keywords() -> None:
    """add_words 注册岗位关键词，返回注册数量。"""
    n = add_words(["索引优化", "分库分表", "x"])
    assert n == 2  # 单字 'x' 被跳过
