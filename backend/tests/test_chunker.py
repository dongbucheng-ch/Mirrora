from __future__ import annotations

from app.rag.chunker import chunk_blocks
from app.rag.markdown import parse_markdown


DOC = """# 简历

负责订单系统。

## 技能

- Redis
- MySQL

### 代码

```python
print(1)
```
"""


def test_chunks_carry_heading_path() -> None:
    chunks = chunk_blocks(parse_markdown(DOC))
    skill_chunk = next(c for c in chunks if c.content_type == "list")
    assert skill_chunk.heading_path == ["简历", "技能"]


def test_code_block_is_its_own_chunk() -> None:
    chunks = chunk_blocks(parse_markdown(DOC))
    code = [c for c in chunks if c.content_type == "code"]
    assert len(code) == 1
    assert code[0].text == "print(1)"


def test_list_items_are_separate_chunks() -> None:
    chunks = chunk_blocks(parse_markdown(DOC))
    lists = [c for c in chunks if c.content_type == "list"]
    assert [c.text for c in lists] == ["Redis", "MySQL"]


def test_paragraph_chunk_keeps_offsets() -> None:
    chunks = chunk_blocks(parse_markdown(DOC))
    para = next(c for c in chunks if c.text == "负责订单系统。")
    assert DOC[para.char_start : para.char_end] == para.text


def test_long_paragraphs_split_at_target() -> None:
    doc = "\n\n".join(f"第 {i} 段内容。" + "补充说明。" * 20 for i in range(30))
    chunks = chunk_blocks(parse_markdown(doc))
    assert len(chunks) > 1
    assert all(len(c.text) <= 420 + 200 for c in chunks)


def test_empty_document_yields_no_chunks() -> None:
    assert chunk_blocks(parse_markdown("")) == []


def test_chunk_offsets_never_invert() -> None:
    for c in chunk_blocks(parse_markdown(DOC)):
        assert c.char_end >= c.char_start
