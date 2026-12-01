from __future__ import annotations

import re
from dataclasses import dataclass, field

_HEADING = re.compile(r"^(#{1,6})\s+(.*)$")

_QUESTION_PREFIX = re.compile(r"^\s*(?:\d+[.、)]\s*|问题\s*[:：]\s*|问\s*[:：]\s*|Q\s*[:：]\s*)", re.IGNORECASE)
_TRAILING_COLON = re.compile(r"[:：\s]+$")
_SPACES = re.compile(r"\s+")

MIN_ANSWER_CHARS = 1


@dataclass(frozen=True)
class QaHeading:
    level: int
    title: str
    line_no: int
    position: int


@dataclass
class QaParseResult:
    question_count: int = 0
    empty_answer_count: int = 0
    duplicate_count: int = 0
    questions: list[str] = field(default_factory=list)
    warnings: list[str] = field(default_factory=list)

    @property
    def has_questions(self) -> bool:
        return self.question_count > 0


def _scan_headings(text: str) -> list[QaHeading]:
    headings: list[QaHeading] = []
    in_fence = False
    pos = 0
    for line_no, raw in enumerate(text.splitlines(keepends=True), start=1):
        line = raw.rstrip("\n")
        stripped = line.strip()
        if stripped.startswith("```") or stripped.startswith("~~~"):
            in_fence = not in_fence
            pos += len(raw)
            continue
        if not in_fence:
            m = _HEADING.match(line)
            if m:
                headings.append(
                    QaHeading(
                        level=len(m.group(1)),
                        title=m.group(2).strip(),
                        line_no=line_no,
                        position=pos,
                    )
                )
        pos += len(raw)
    return headings


def _answer_slice(text: str, heading: QaHeading, next_heading: QaHeading | None) -> str:
    start = heading.position
    end = next_heading.position if next_heading is not None else len(text)
    body = text[start:end]
    newline = body.find("\n")
    return "" if newline < 0 else body[newline + 1 :]


def normalize_question(title: str) -> str:
    cleaned = _QUESTION_PREFIX.sub("", title)
    cleaned = _TRAILING_COLON.sub("", cleaned).strip()
    return cleaned


def _dedupe_key(question: str) -> str:
    return _SPACES.sub(" ", question).strip().lower()


def parse_qa_markdown(text: str) -> QaParseResult:
    result = QaParseResult()
    if not text.strip():
        result.warnings.append("文件是空的")
        return result

    headings = _scan_headings(text)
    if not headings:
        result.warnings.append("未检测到标题，问答可能混装在同一片段")
        return result

    leaves: list[tuple[QaHeading, QaHeading | None]] = []
    for index, heading in enumerate(headings):
        next_heading = headings[index + 1] if index + 1 < len(headings) else None
        is_leaf = next_heading is None or next_heading.level <= heading.level
        if is_leaf:
            leaves.append((heading, next_heading))

    seen: set[str] = set()
    for heading, next_heading in leaves:
        question = normalize_question(heading.title)
        if not question:
            continue
        result.question_count += 1

        answer = _answer_slice(text, heading, next_heading).strip()
        if len(answer) < MIN_ANSWER_CHARS:
            result.empty_answer_count += 1

        key = _dedupe_key(question)
        if key in seen:
            result.duplicate_count += 1
        else:
            seen.add(key)
            result.questions.append(question)

    if result.question_count == 0:
        result.warnings.append("标题里没有可识别的问题")
    if result.empty_answer_count > 0:
        result.warnings.append(f"{result.empty_answer_count} 道题没有写答案")
    if result.duplicate_count > 0:
        result.warnings.append(f"{result.duplicate_count} 道题重复")

    return result
