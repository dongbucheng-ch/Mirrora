from __future__ import annotations

from app.rag.markdown import (
    Block,
    parse_markdown,
)


SAMPLE = """# 项目经历

负责订单系统重构。

## 技术选型

- Redis 多级缓存
- MySQL 分库分表

### 代码片段

```python
cache.get(key)
```

普通段落，包含结尾。
"""


def kinds(blocks: list[Block]) -> list[str]:
    return [b.kind for b in blocks]


def test_heading_levels_are_recognised() -> None:
    blocks = parse_markdown(SAMPLE)
    headings = [b for b in blocks if b.kind == "heading"]
    assert [h.level for h in headings] == [1, 2, 3]


def test_heading_path_accumulates() -> None:
    blocks = parse_markdown(SAMPLE)
    heading = next(b for b in blocks if b.kind == "heading" and b.level == 3)
    assert heading.heading_path == ["项目经历", "技术选型", "代码片段"]


def test_paragraph_follows_current_heading() -> None:
    blocks = parse_markdown(SAMPLE)
    para = [b for b in blocks if b.kind == "paragraph"]
    assert para[0].text == "负责订单系统重构。"
    assert para[0].heading_path == ["项目经历"]


def test_list_items_are_list_blocks() -> None:
    blocks = parse_markdown(SAMPLE)
    lists = [b for b in blocks if b.kind == "list"]
    assert len(lists) == 2
    assert lists[0].text == "Redis 多级缓存"


def test_code_block_is_captured_whole() -> None:
    blocks = parse_markdown(SAMPLE)
    code = [b for b in blocks if b.kind == "code"]
    assert len(code) == 1
    assert "cache.get(key)" in code[0].text


def test_char_offsets_point_back_to_source() -> None:
    blocks = parse_markdown(SAMPLE)
    for b in blocks:
        assert SAMPLE[b.char_start : b.char_end] == b.text


def test_empty_document_yields_no_blocks() -> None:
    assert parse_markdown("") == []


def test_document_without_headings_uses_empty_path() -> None:
    blocks = parse_markdown("只有一段纯文本。\n")
    assert blocks[0].heading_path == []
    assert blocks[0].kind == "paragraph"


def test_heading_path_resets_on_same_level() -> None:
    text = "# A\n\n## B\n\nx\n\n## C\n\ny\n"
    blocks = parse_markdown(text)
    y = next(b for b in blocks if b.text == "y")
    assert y.heading_path == ["A", "C"]


def test_blockquote_is_treated_as_paragraph() -> None:
    blocks = parse_markdown("> 引用内容\n")
    assert blocks[0].kind == "paragraph"
    assert "引用内容" in blocks[0].text
