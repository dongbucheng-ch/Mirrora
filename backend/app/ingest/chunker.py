"""文本切片：长文本 -> 检索用的 Chunk 列表。

设计目标：
1. 纯函数：输入文本和配置，输出 Chunk 列表，不产生 IO 和外部状态。
2. 三级降级：段落 -> 句子 -> 硬切。
3. 支持短段落合并，避免产生大量过小的 Chunk。
4. 支持 Overlap，让相邻 Chunk 保留上下文联系。
5. 严格控制最终 Chunk 长度，不超过 target_chars。

处理流程：
    chunk_text
        |
        v
    _split_paragraphs       按段落拆分
        |
        v
    _split_to_units         按句子拆分，超长句硬切
        |
        v
    _pack_units             贪心装箱，合并短段落并处理 Overlap
        |
        v
    返回 Chunk 列表
"""

from __future__ import annotations

import re

from ..core.config import ChunkConfig

# 连续两个或更多换行符视为段落边界。
_PARAGRAPH_SPLIT = re.compile(r"\n\s*\n+")

# 中文句末标点，以及英文问号、感叹号。
# 英文句号只在后面存在空白时才作为切分边界，避免误切 3.5、example.com。
_SENTENCE_END = re.compile(r"(?<=[。！？；])|(?<=[.!?])(?=\s+)")


def chunk_text(text: str, cfg: ChunkConfig | None = None) -> list[str]:
    """将长文本切分为适合向量检索的 Chunk。

    Args:
        text: 归一化后的正文。
        cfg: 切片配置，默认使用 ChunkConfig()。

    Returns:
        非空 Chunk 列表。空文本返回 []。
    """
    # 1. 处理默认配置
    c = cfg or ChunkConfig()

    # 2. 校验配置，避免出现无意义的切片参数
    _validate_config(c)

    # 3. 空文本直接返回
    if not text or not len(text):
        return []

    # 4. 按段落拆分
    paragraphs = _split_paragraphs(text)

    # 5. 将段落转换成长度受控的最小单元
    units: list[str] = []
    for index, paragraph in enumerate(paragraphs):
        if index > 0:
            units.append("\n\n")

        units.extend(_split_to_units(paragraph, c.target_chars))

    # 6. 贪心装箱，并在装箱过程中处理 Overlap
    chunks = _pack_units(units, c.target_chars, c.overlap_chars)

    # 7. 清理空白内容
    return [chunk for p in chunks if (chunk := p.strip())]


def _validate_config(cfg: ChunkConfig) -> None:
    """校验切片配置。

    Overlap 必须小于目标长度，否则无法保证有效的新内容空间。
    """
    if cfg.target_chars <= 0:
        raise ValueError("target_chars must be greater than 0")

    if cfg.overlap_chars < 0:
        raise ValueError("overlap_chars cannot be negative")

    if cfg.overlap_chars >= cfg.target_chars:
        raise ValueError("overlap_chars must be less than target_chars")


def _split_paragraphs(text: str) -> list[str]:
    """按空行拆分段落，并过滤空段落。"""
    return [p for sent in _PARAGRAPH_SPLIT.split(text) if (p := sent.strip())]


def _split_to_units(paragraph: str, max_len: int) -> list[str]:
    """将段落拆成长度不超过 max_len 的最小单元。

    优先按照句子切分。
    如果单句仍然超长，则使用硬切。

    保证：
        每个 unit 的长度 <= max_len

    这样下游装箱逻辑不需要再判断单元是否超长。
    """
    units: list[str] = []

    for sentence in _split_sentences(paragraph):
        if len(sentence) <= max_len:
            units.append(sentence)
        else:
            units.extend(_hard_split(sentence, max_len))

    return units


def _split_sentences(paragraph: str) -> list[str]:
    """将段落拆成句子，保留句末标点。

    中文按照 。！？； 切分。
    英文按照 !? 以及后接空白的句号切分。
    """

    return [sentence for t in _SENTENCE_END.split(paragraph) if (sentence := t.strip())]


def _hard_split(text: str, size: int) -> list[str]:
    """按照固定字符数硬切。

    仅作为最后的降级方案。
    例如代码块、无标点长文本、超长单句等。
    """

    return [text[i : i + size] for i in range(0, len(text), size)]


def _pack_units(
    units: list[str],
    max_len: int,
    overlap: int,
) -> list[str]:
    """使用贪心策略将多个 Unit 组合成 Chunk。

    规则：
    1. 当前 Chunk 能容纳下一个 Unit，就继续追加。
    2. 容纳不下，就结束当前 Chunk。
    3. 新 Chunk 从上一个 Chunk 的末尾复制一部分内容。
    4. Overlap 也计入长度预算，保证最终长度不超限。

    注意：
        Overlap 是字符级重叠，不保证一定落在完整句子边界。
    """
    chunks = []
    buffer = ""

    for unit in units:
        # 当前 Chunk 已有内容，但再追加就会超出长度限制
        if buffer and len(buffer) + len(unit) > max_len:
            # 先保存当前 Chunk
            chunks.append(buffer)

            # 为下一个 Chunk 预留空间
            # 即使 Unit 很长，也会自动缩小 Overlap
            prev_len = min(overlap, max_len - len(unit))

            # 取上一个 Chunk 的末尾作为新 Chunk 的上下文
            perv_tail = buffer[-prev_len:] if prev_len > 0 else ""

            # 开始下一个 Chunk
            buffer = perv_tail + unit
        else:
            # 当前 Chunk 还有空间，直接追加
            buffer += unit

    # 最后一个 Chunk 不会触发长度溢出，需要单独提交
    if buffer:
        chunks.append(buffer)

    return chunks
