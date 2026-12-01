from __future__ import annotations

from dataclasses import dataclass

from ..core.config import ChunkConfig
from .markdown import Block


@dataclass(frozen=True)
class StructuredChunk:
    text: str
    heading_path: list[str]
    content_type: str
    char_start: int
    char_end: int


def chunk_blocks(blocks: list[Block], cfg: ChunkConfig | None = None) -> list[StructuredChunk]:
    c = cfg or ChunkConfig()
    out: list[StructuredChunk] = []
    buffer: list[Block] = []

    def flush() -> None:
        if not buffer:
            return
        text = "\n\n".join(b.text for b in buffer if b.text)
        if not text.strip():
            buffer.clear()
            return
        out.append(
            StructuredChunk(
                text=text,
                heading_path=list(buffer[0].heading_path),
                content_type=_dominant_type(buffer),
                char_start=buffer[0].char_start,
                char_end=buffer[-1].char_end,
            )
        )
        buffer.clear()

    for block in blocks:
        if block.kind in {"heading", "code", "list"}:
            flush()
            out.append(
                StructuredChunk(
                    text=block.text,
                    heading_path=list(block.heading_path),
                    content_type=_type_of(block),
                    char_start=block.char_start,
                    char_end=block.char_end,
                )
            )
            continue

        candidate = sum(len(b.text) for b in buffer) + len(block.text) + 2
        if buffer and candidate > c.target_chars:
            flush()
        buffer.append(block)

    flush()
    return out


def _type_of(block: Block) -> str:
    return {
        "paragraph": "paragraph",
        "list": "list",
        "code": "code",
        "heading": "heading",
    }.get(block.kind, "paragraph")


def _dominant_type(blocks: list[Block]) -> str:
    for b in blocks:
        if b.kind != "heading":
            return _type_of(b)
    return "paragraph"
