
from __future__ import annotations

import re

from ..core.config import ChunkConfig

_PARAGRAPH_SPLIT = re.compile(r"\n\s*\n+")

_SENTENCE_END = re.compile(r"(?<=[。！？；])|(?<=[.!?])(?=\s+)")


def chunk_text(text: str, cfg: ChunkConfig | None = None) -> list[str]:
    c = cfg or ChunkConfig()

    _validate_config(c)

    if not text or not len(text):
        return []

    paragraphs = _split_paragraphs(text)

    units: list[str] = []
    for index, paragraph in enumerate(paragraphs):
        if index > 0:
            units.append("\n\n")

        units.extend(_split_to_units(paragraph, c.target_chars))

    chunks = _pack_units(units, c.target_chars, c.overlap_chars)

    return [chunk for p in chunks if (chunk := p.strip())]


def _validate_config(cfg: ChunkConfig) -> None:
    if cfg.target_chars <= 0:
        raise ValueError("target_chars must be greater than 0")

    if cfg.overlap_chars < 0:
        raise ValueError("overlap_chars cannot be negative")

    if cfg.overlap_chars >= cfg.target_chars:
        raise ValueError("overlap_chars must be less than target_chars")


def _split_paragraphs(text: str) -> list[str]:
    return [p for sent in _PARAGRAPH_SPLIT.split(text) if (p := sent.strip())]


def _split_to_units(paragraph: str, max_len: int) -> list[str]:
    units: list[str] = []

    for sentence in _split_sentences(paragraph):
        if len(sentence) <= max_len:
            units.append(sentence)
        else:
            units.extend(_hard_split(sentence, max_len))

    return units


def _split_sentences(paragraph: str) -> list[str]:

    return [sentence for t in _SENTENCE_END.split(paragraph) if (sentence := t.strip())]


def _hard_split(text: str, size: int) -> list[str]:

    return [text[i : i + size] for i in range(0, len(text), size)]


def _pack_units(
    units: list[str],
    max_len: int,
    overlap: int,
) -> list[str]:
    chunks = []
    buffer = ""

    for unit in units:
        if buffer and len(buffer) + len(unit) > max_len:
            chunks.append(buffer)

            prev_len = min(overlap, max_len - len(unit))

            perv_tail = buffer[-prev_len:] if prev_len > 0 else ""

            buffer = perv_tail + unit
        else:
            buffer += unit

    if buffer:
        chunks.append(buffer)

    return chunks
