
from __future__ import annotations

import re
from typing import Any, Iterable, Sequence


_STRIP_CHARS = re.compile(r"[\W_]+", re.UNICODE)

_MIN_QUOTE_LEN = 4


def normalize(text: str) -> str:
    if not text:
        return ""
    return _STRIP_CHARS.sub("", text).lower()



_CANDIDATE = "candidate"
_BASELINE_SOURCES = frozenset({"qa", "jd", "resume"})

INVALID_COMMENT = "证据校验未通过，本题该维度不计分"

_CRITICAL_DIMENSIONS = frozenset({"accuracy", "structure"})




def validate_evidence(
    answer: str,
    dimensions: Sequence[dict[str, Any]],
    base_chunks: Sequence[dict[str, Any]] | None = None,
    qa_answer: str | None = None,
) -> dict[str, Any]:
    norm_answer = normalize(answer)
    norm_qa = normalize(qa_answer or "")

    norm_baselines: list[tuple[str, str]] = [
        (c.get("id", ""), normalize(c.get("text", ""))) for c in (base_chunks or [])
    ]
    norm_qa_chunks: list[str] = [
        normalize(c.get("text", "")) for c in (base_chunks or []) if c.get("kind") == "qa"
    ]

    kept: list[dict[str, Any]] = []
    dropped: list[dict[str, str]] = []

    for dim in dimensions or []:
        if not isinstance(dim, dict):
            continue

        name = dim.get("dimension", "")
        evidence = dim.get("evidence") or []

        valid_evidence: list[dict[str, Any]] = []

        for ev in evidence:
            if not isinstance(ev, dict):
                dropped.append({"quote": str(ev)[:80], "reason": "证据不是对象"})
                continue

            quote = ev.get("quote", "")
            source = ev.get("source", "")
            reason = _check_quote(
                quote, source, norm_answer, norm_qa, norm_baselines, norm_qa_chunks
            )

            if reason is None:
                valid_evidence.append(ev)
            else:
                dropped.append({"quote": str(quote)[:80], "reason": reason})

        if not valid_evidence:
            kept.append(
                {
                    "dimension": name,
                    "score": 0,
                    "comment": INVALID_COMMENT,
                    "evidence": [],
                    "invalid": True,
                }
            )
        else:
            kept.append({**dim, "evidence": valid_evidence, "invalid": False})

    valid_names = {d["dimension"] for d in kept if not d.get("invalid")}
    turn_failed = not (valid_names & _CRITICAL_DIMENSIONS)

    return {
        "dimensions": kept,
        "dropped": dropped,
        "turnFailed": turn_failed,
    }


def _check_quote(
    quote: Any,
    source: Any,
    norm_answer: str,
    norm_qa: str,
    norm_baselines: Iterable[tuple[str, str]],
    norm_qa_chunks: Sequence[str] = (),
) -> str | None:
    if not isinstance(quote, str) or not quote.strip():
        return "quote 为空"

    if source not in {_CANDIDATE, *_BASELINE_SOURCES}:
        return f"source 非法: {source!r}"

    norm_quote = normalize(quote)
    if len(norm_quote) < _MIN_QUOTE_LEN:
        return f"quote 过短（归一化后 {len(norm_quote)} 字，要求 >= {_MIN_QUOTE_LEN}）"

    if source == _CANDIDATE:
        if norm_quote not in norm_answer:
            return "候选人回答中找不到该引用（可能被改写或编造）"
        return None

    if source == "qa":
        for norm_text in norm_qa_chunks:
            if norm_text and norm_quote in norm_text:
                return None
        if norm_qa and norm_quote in norm_qa:
            return None
        if not norm_qa_chunks and not norm_qa:
            return "本题没有题库基准（未命中任何问答材料），无法使用 source=qa 的证据"
        return "题库片段中找不到该引用"

    if not norm_baselines:
        return f"没有基准片段，无法使用 source={source!r} 的证据"
    for _cid, norm_text in norm_baselines:
        if norm_text and norm_quote in norm_text:
            return None
    return "基准片段中找不到该引用"




def has_valid_evidence(dimension: dict[str, Any]) -> bool:
    return not dimension.get("invalid", False)
