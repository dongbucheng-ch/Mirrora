
from __future__ import annotations

import re
from typing import Iterable

from ..core.logging import warn

_STOPWORDS: frozenset[str] = frozenset(
    {
        "的",
        "地",
        "得",
        "了",
        "着",
        "过",
        "之",
        "所",
        "我",
        "你",
        "他",
        "她",
        "它",
        "我们",
        "你们",
        "他们",
        "这",
        "那",
        "这些",
        "那些",
        "这个",
        "那个",
        "其",
        "此",
        "该",
        "在",
        "有",
        "和",
        "与",
        "及",
        "或",
        "就",
        "都",
        "也",
        "还",
        "又",
        "而",
        "且",
        "但",
        "但是",
        "如果",
        "因为",
        "所以",
        "因此",
        "由于",
        "对",
        "于",
        "为",
        "为了",
        "以",
        "以及",
        "被",
        "把",
        "给",
        "从",
        "到",
        "是",
        "很",
        "更",
        "最",
        "等",
        "等等",
        "进行",
        "通过",
        "使用",
        "可以",
        "能够",
        "需要",
        "应该",
        "一个",
        "一些",
        "一种",
        "方面",
        "情况",
        "问题",
        "内容",
        "相关",
        "有关",
        "a",
        "an",
        "the",
        "and",
        "or",
        "of",
        "to",
        "in",
        "on",
        "for",
        "is",
        "are",
        "was",
        "were",
        "be",
        "been",
        "with",
        "as",
        "at",
        "by",
    }
)


_ASCII_TOKEN = re.compile(r"[a-z0-9][a-z0-9+#._-]*", re.IGNORECASE)

_PUNCT_ONLY = re.compile(r"^[\W_]+$", re.UNICODE)

_CJK_RUN = re.compile(r"[\u4e00-\u9fff]+")

_SINGLE_CJK = re.compile(r"^[\u4e00-\u9fff]$")

_MEANINGFUL_SINGLE_CJK: frozenset[str] = frozenset(
    {"不", "没", "无", "未", "非", "别", "勿", "很", "最", "更", "太"}
)


_jieba = None
_jieba_ready = False
_jieba_failed = False


def _load_jieba():
    global _jieba, _jieba_ready, _jieba_failed

    if _jieba_ready:
        return _jieba
    if _jieba_failed:
        return None

    try:
        import jieba

        jieba.setLogLevel(60)  

        _jieba = jieba
        _jieba_ready = True
        return _jieba

    except Exception as exc:  # noqa: BLE001 —— 任何失败都必须降级而不是崩
        _jieba_failed = True
        warn("jieba unavailable, fallback to 2-gram", error=str(exc))
        return None


def warmup() -> None:
    jb = _load_jieba()
    if jb is not None:
        jb.lcut("预热分词词典")  


def is_jieba_available() -> bool:
    return _load_jieba() is not None


def add_words(words: Iterable[str]) -> int:
    jb = _load_jieba()
    if jb is None:
        return 0

    count = 0
    for w in words:
        w = (w or "").strip()
        if len(w) < 2:
            continue
        jb.add_word(w)
        count += 1
    return count




def tokenize(text: str) -> list[str]:
    if not text or not text.strip():
        return []

    tokens: list[str] = []
    consumed: list[tuple[int, int]] = []

    for m in _ASCII_TOKEN.finditer(text):
        tokens.append(m.group(0).lower())
        consumed.append((m.start(), m.end()))

    rest_parts: list[str] = []
    cursor = 0
    for start, end in consumed:
        if start > cursor:
            rest_parts.append(text[cursor:start])
        cursor = max(cursor, end)
    if cursor < len(text):
        rest_parts.append(text[cursor:])

    rest = " ".join(rest_parts)

    jb = _load_jieba()
    if jb is not None:
        for piece in jb.lcut(rest):
            piece = piece.strip()
            if piece:
                tokens.append(piece.lower())
    else:
        tokens.extend(_bigram_fallback(rest))

    return _filter_tokens(tokens)


def _bigram_fallback(text: str) -> list[str]:
    tokens: list[str] = []

    for run in _CJK_RUN.findall(text):
        if len(run) == 1:
            tokens.append(run)
        else:
            tokens.extend(run[i : i + 2] for i in range(len(run) - 1))

    return tokens


def _filter_tokens(tokens: Iterable[str]) -> list[str]:
    seen: set[str] = set()
    out: list[str] = []

    for tok in tokens:
        tok = tok.strip()
        if not tok:
            continue

        if tok in _STOPWORDS:
            continue

        if _PUNCT_ONLY.match(tok):
            continue

        if _SINGLE_CJK.match(tok) and tok not in _MEANINGFUL_SINGLE_CJK:
            continue

        if len(tok) == 1 and tok.isascii() and not tok.isdigit():
            continue

        if tok in seen:
            continue
        seen.add(tok)
        out.append(tok)

    return out


def term_frequencies(tokens: Iterable[str]) -> dict[str, int]:
    freq: dict[str, int] = {}
    for tok in tokens:
        freq[tok] = freq.get(tok, 0) + 1
    return freq
