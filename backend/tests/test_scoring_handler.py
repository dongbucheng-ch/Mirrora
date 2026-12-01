from __future__ import annotations

import pytest

from app.core.protocol import dispatch


def call(method: str, params: dict | None = None) -> dict:
    return dispatch({"id": "1", "method": method, "params": params or {}})


ANSWER = "我把 RT 从 800ms 降到 120ms，用的是 Redis 多级缓存。"


def dimension(score: float = 80.0) -> dict:
    return {
        "dimension": "accuracy",
        "score": score,
        "comment": "ok",
        "evidence": [{"quote": "Redis 多级缓存", "source": "candidate", "sourceRef": "candidate"}],
    }


def test_evidence_validate_requires_answer() -> None:
    res = call("evidence.validate", {"dimensions": []})
    assert res["ok"] is False
    assert res["error"]["code"] == "BAD_PARAMS"


def test_evidence_validate_requires_dimensions() -> None:
    res = call("evidence.validate", {"answer": ANSWER})
    assert res["ok"] is False
    assert res["error"]["code"] == "BAD_PARAMS"


@pytest.mark.parametrize("base_chunks", ["x", [1], [None]])
def test_evidence_validate_rejects_bad_base_chunks(base_chunks: object) -> None:
    res = call("evidence.validate", {"answer": ANSWER, "dimensions": [], "baseChunks": base_chunks})
    assert res["ok"] is False
    assert res["error"]["code"] == "BAD_PARAMS"


def test_evidence_validate_rejects_bad_qa_answer() -> None:
    res = call("evidence.validate", {"answer": ANSWER, "dimensions": [], "qaAnswer": 1})
    assert res["ok"] is False
    assert res["error"]["code"] == "BAD_PARAMS"


def test_evidence_validate_passes_valid_quote() -> None:
    res = call(
        "evidence.validate",
        {
            "answer": ANSWER,
            "dimensions": [dimension()],
            "baseChunks": [{"id": "c1", "text": "熟悉 Redis 缓存设计。"}],
        },
    )
    assert res["ok"] is True
    data = res["data"]
    assert data["turnFailed"] is False
    assert data["dropped"] == []
    assert len(data["dimensions"]) == 1


def test_evidence_validate_drops_invented_quote() -> None:
    bad = dimension()
    bad["evidence"] = [
        {"quote": "我把 RT 从 9000ms 降到 1ms", "source": "candidate", "sourceRef": "candidate"}
    ]
    res = call("evidence.validate", {"answer": ANSWER, "dimensions": [bad]})
    assert res["ok"] is True
    data = res["data"]
    assert data["turnFailed"] is True
    assert data["dimensions"][0]["invalid"] is True
    assert data["dropped"]
