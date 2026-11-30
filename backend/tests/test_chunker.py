"""chunker 单测。

测试重点：
1. 基本行为：空文本、短文本、默认配置。
2. 文本拆分：段落、句子、超长单句。
3. Chunk 装箱：短段落合并、长度限制。
4. Overlap：相邻 Chunk 保留上下文。
5. 边界条件：非法配置、极端长度。
"""

from __future__ import annotations

import pytest

from app.core.config import ChunkConfig
from app.ingest.chunker import (
    _hard_split,
    _pack_units,
    _split_paragraphs,
    _split_sentences,
    _split_to_units,
    chunk_text,
)

CFG = ChunkConfig(target_chars=100, overlap_chars=20)


# ---------------- 基本行为 ----------------


def test_empty_returns_empty_list() -> None:
    """空文本和纯空白文本应该返回空列表。"""
    assert chunk_text("", CFG) == []
    assert chunk_text("   \n\n  ", CFG) == []


def test_short_text_single_chunk() -> None:
    """短文本应该完整保留，不进行多余拆分。"""
    out = chunk_text("很短的一段。", CFG)

    assert len(out) == 1
    assert out[0] == "很短的一段。"


def test_default_config_used() -> None:
    """不传配置时，应该使用默认 ChunkConfig。"""
    out = chunk_text("短文本。")

    assert len(out) == 1
    assert out[0] == "短文本。"


def test_no_empty_chunks() -> None:
    """连续空行不能产生空 Chunk。"""
    text = "段落一。\n\n\n\n段落二。\n\n   \n\n段落三。"

    out = chunk_text(text, CFG)

    assert all(chunk.strip() for chunk in out)


# ---------------- 文本拆分 ----------------


def test_split_paragraphs() -> None:
    """按空行拆分段落，过滤空项。"""
    assert _split_paragraphs("a\n\nb\n\n\n\nc") == [
        "a",
        "b",
        "c",
    ]

    assert _split_paragraphs("") == []
    assert _split_paragraphs("   \n\n  ") == []


def test_split_sentences() -> None:
    """中文句末标点应该保留在对应句子中。"""
    out = _split_sentences("第一句。第二句！第三句？")

    assert out == [
        "第一句。",
        "第二句！",
        "第三句？",
    ]


def test_split_sentences_keeps_punctuation() -> None:
    """切分不能丢失标点。"""
    out = _split_sentences("a。b。")

    assert out == ["a。", "b。"]


def test_split_sentences_english_period() -> None:
    """英文句号后存在空白时，可以识别为句子边界。"""
    out = _split_sentences("Hello world. How are you?")

    assert out == [
        "Hello world.",
        "How are you?",
    ]


def test_split_sentences_decimal() -> None:
    """小数点不能被误识别为句子边界。"""
    out = _split_sentences("我有 3.5 年经验。真的。")

    assert len(out) == 2
    assert "3.5" in out[0]


def test_hard_split() -> None:
    """硬切应该按照指定长度拆分。"""
    assert _hard_split("abcdefg", 3) == [
        "abc",
        "def",
        "g",
    ]

    assert _hard_split("ab", 5) == ["ab"]


def test_split_to_units() -> None:
    """拆分后的每个 Unit 都不能超过最大长度。"""
    text = "测试句子。" * 30

    units = _split_to_units(text, 20)

    assert len(units) > 1
    assert all(len(unit) <= 20 for unit in units)


def test_single_huge_sentence_hard_split() -> None:
    """没有标点的超长文本应该触发硬切。"""
    text = "啊" * 500

    out = chunk_text(text, CFG)

    assert len(out) >= 5
    assert all(len(chunk) <= CFG.target_chars for chunk in out)


# ---------------- Chunk 装箱 ----------------


def test_pack_units_without_overlap() -> None:
    """Overlap 为 0 时，正常进行贪心装箱。"""
    units = [
        "A" * 10,
        "B" * 10,
        "C" * 10,
    ]

    out = _pack_units(
        units=units,
        max_len=15,
        overlap=0,
    )

    assert out == [
        "A" * 10,
        "B" * 10,
        "C" * 10,
    ]


def test_pack_units_with_overlap() -> None:
    """装箱时应该保留前一个 Chunk 的末尾内容。"""
    units = [
        "A" * 10,
        "B" * 10,
        "C" * 10,
    ]

    out = _pack_units(
        units=units,
        max_len=15,
        overlap=5,
    )

    assert out == [
        "A" * 10,
        "A" * 5 + "B" * 10,
        "B" * 5 + "C" * 10,
    ]

    assert all(len(chunk) <= 15 for chunk in out)


def test_short_paragraphs_can_be_merged() -> None:
    """多个短段落可以合并，避免产生大量碎片 Chunk。"""
    text = "段落一。\n\n段落二。"

    out = chunk_text(text, CFG)

    assert len(out) == 1
    assert "段落一" in out[0]
    assert "段落二" in out[0]


def test_long_paragraph_split_by_sentence() -> None:
    """超长段落应该按句子拆分，严格控制 Chunk 长度。"""
    sentence = "这是一个测试句子。" * 5
    text = sentence * 6

    out = chunk_text(text, CFG)

    assert len(out) > 1
    assert all(len(chunk) <= CFG.target_chars for chunk in out)


def test_overlap_applied() -> None:
    """相邻 Chunk 应该保留前一个 Chunk 的上下文。"""
    text = "第一句话内容比较长。" * 15

    out = chunk_text(text, CFG)

    assert len(out) >= 2

    # 当前实现是字符级 Overlap。
    assert out[1].startswith(out[0][-CFG.overlap_chars :])


# ---------------- 配置校验 ----------------


@pytest.mark.parametrize(
    "target,overlap",
    [
        (0, 0),
        (-1, 0),
        (100, -1),
        (100, 100),
        (50, 100),
    ],
)
def test_invalid_config(target: int, overlap: int) -> None:
    """非法配置应该在创建 ChunkConfig 时主动抛出异常。"""
    with pytest.raises(ValueError):
        ChunkConfig(
            target_chars=target,
            overlap_chars=overlap,
        )


# ---------------- 多配置测试 ----------------


@pytest.mark.parametrize(
    "target,overlap",
    [
        (420, 80),
        (100, 20),
        (50, 0),
    ],
)
def test_various_configs(target: int, overlap: int) -> None:
    """不同配置下，都应该满足基本长度约束。"""
    cfg = ChunkConfig(
        target_chars=target,
        overlap_chars=overlap,
    )

    out = chunk_text("测试句子。" * 50, cfg)

    assert len(out) >= 1
    assert all(chunk.strip() for chunk in out)
    assert all(len(chunk) <= target for chunk in out)
