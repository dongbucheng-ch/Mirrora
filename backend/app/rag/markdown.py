from __future__ import annotations

import re
from dataclasses import dataclass, field

_HEADING = re.compile(r"^(#{1,6})\s+(.*)$")
_LIST = re.compile(r"^\s*(?:[-*+]|\d+\.)\s+(.*)$")
_FENCE = re.compile(r"^\s*(```+|~~~+)")


@dataclass
class Block:
    kind: str
    text: str
    char_start: int
    char_end: int
    level: int = 0
    heading_path: list[str] = field(default_factory=list)


def parse_markdown(text: str) -> list[Block]:
    if not text.strip():
        return []

    blocks: list[Block] = []
    stack: list[tuple[int, str]] = []
    offset = 0
    in_fence = False
    fence_body_start = 0
    fence_lines: list[str] = []

    for raw in text.splitlines(keepends=True):
        line_start = offset
        offset += len(raw)
        line = raw.rstrip("\n")

        fence = _FENCE.match(line)
        if fence:
            if in_fence:
                body = "".join(fence_lines).rstrip("\n")
                blocks.append(
                    Block(
                        kind="code",
                        text=body,
                        char_start=fence_body_start,
                        char_end=fence_body_start + len(body),
                        heading_path=_path(stack),
                    )
                )
                fence_lines = []
                in_fence = False
            else:
                in_fence = True
                fence_body_start = line_start + len(raw)
            continue

        if in_fence:
            fence_lines.append(raw)
            continue

        heading = _HEADING.match(line)
        if heading:
            level = len(heading.group(1))
            title = heading.group(2).strip()
            while stack and stack[-1][0] >= level:
                stack.pop()
            stack.append((level, title))
            title_start = line_start + line.index(title)
            blocks.append(
                Block(
                    kind="heading",
                    text=title,
                    char_start=title_start,
                    char_end=title_start + len(title),
                    level=level,
                    heading_path=_path(stack),
                )
            )
            continue

        item = _LIST.match(line)
        if item:
            item_text = item.group(1).strip()
            item_start = line_start + line.index(item_text)
            blocks.append(
                Block(
                    kind="list",
                    text=item_text,
                    char_start=item_start,
                    char_end=item_start + len(item_text),
                    heading_path=_path(stack),
                )
            )
            continue

        if not line.strip():
            continue

        body = line.strip()
        body = body[2:].strip() if body.startswith("> ") else body
        start = line_start + line.index(body[0]) if body else line_start

        if blocks and blocks[-1].kind == "paragraph" and blocks[-1].char_end == line_start:
            prev = blocks[-1]
            prev.text = prev.text + "\n" + body
            prev.char_end = start + len(body)
            continue

        blocks.append(
            Block(
                kind="paragraph",
                text=body,
                char_start=start,
                char_end=start + len(body),
                heading_path=_path(stack),
            )
        )

    if in_fence and fence_lines:
        body = "".join(fence_lines).rstrip("\n")
        blocks.append(
            Block(
                kind="code",
                text=body,
                char_start=fence_body_start,
                char_end=fence_body_start + len(body),
                heading_path=_path(stack),
            )
        )

    return blocks


def _path(stack: list[tuple[int, str]]) -> list[str]:
    return [title for _, title in stack]
