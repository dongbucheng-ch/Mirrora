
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




def test_empty_returns_empty_list() -> None:
    assert chunk_text("", CFG) == []
    assert chunk_text("   \n\n  ", CFG) == []


def test_short_text_single_chunk() -> None:
    out = chunk_text("很短的一段。", CFG)

    assert len(out) == 1
    assert out[0] == "很短的一段。"


def test_default_config_used() -> None:
    out = chunk_text("短文本。")

    assert len(out) == 1
    assert out[0] == "短文本。"


def test_no_empty_chunks() -> None:
    text = "段落一。\n\n\n\n段落二。\n\n   \n\n段落三。"

    out = chunk_text(text, CFG)

    assert all(chunk.strip() for chunk in out)




def test_split_paragraphs() -> None:
    assert _split_paragraphs("a\n\nb\n\n\n\nc") == [
        "a",
        "b",
        "c",
    ]

    assert _split_paragraphs("") == []
    assert _split_paragraphs("   \n\n  ") == []


def test_split_sentences() -> None:
    out = _split_sentences("第一句。第二句！第三句？")

    assert out == [
        "第一句。",
        "第二句！",
        "第三句？",
    ]


def test_split_sentences_keeps_punctuation() -> None:
    out = _split_sentences("a。b。")

    assert out == ["a。", "b。"]


def test_split_sentences_english_period() -> None:
    out = _split_sentences("Hello world. How are you?")

    assert out == [
        "Hello world.",
        "How are you?",
    ]


def test_split_sentences_decimal() -> None:
    out = _split_sentences("我有 3.5 年经验。真的。")

    assert len(out) == 2
    assert "3.5" in out[0]


def test_hard_split() -> None:
    assert _hard_split("abcdefg", 3) == [
        "abc",
        "def",
        "g",
    ]

    assert _hard_split("ab", 5) == ["ab"]


def test_split_to_units() -> None:
    text = "测试句子。" * 30

    units = _split_to_units(text, 20)

    assert len(units) > 1
    assert all(len(unit) <= 20 for unit in units)


def test_single_huge_sentence_hard_split() -> None:
    text = "啊" * 500

    out = chunk_text(text, CFG)

    assert len(out) >= 5
    assert all(len(chunk) <= CFG.target_chars for chunk in out)




def test_pack_units_without_overlap() -> None:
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
    text = "段落一。\n\n段落二。"

    out = chunk_text(text, CFG)

    assert len(out) == 1
    assert "段落一" in out[0]
    assert "段落二" in out[0]


def test_long_paragraph_split_by_sentence() -> None:
    sentence = "这是一个测试句子。" * 5
    text = sentence * 6

    out = chunk_text(text, CFG)

    assert len(out) > 1
    assert all(len(chunk) <= CFG.target_chars for chunk in out)


def test_overlap_applied() -> None:
    text = "第一句话内容比较长。" * 15

    out = chunk_text(text, CFG)

    assert len(out) >= 2

    assert out[1].startswith(out[0][-CFG.overlap_chars :])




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
    with pytest.raises(ValueError):
        ChunkConfig(
            target_chars=target,
            overlap_chars=overlap,
        )




@pytest.mark.parametrize(
    "target,overlap",
    [
        (420, 80),
        (100, 20),
        (50, 0),
    ],
)
def test_various_configs(target: int, overlap: int) -> None:
    cfg = ChunkConfig(
        target_chars=target,
        overlap_chars=overlap,
    )

    out = chunk_text("测试句子。" * 50, cfg)

    assert len(out) >= 1
    assert all(chunk.strip() for chunk in out)
    assert all(len(chunk) <= target for chunk in out)
