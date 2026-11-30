"""protocol 层单测。

只测纯函数，不碰 stdin/stdout —— 管道行为用 echo 手工验证更直接。
"""

from __future__ import annotations

import json

from app.core.protocol import dispatch, registered_methods


def test_ping_returns_pong() -> None:
    res = dispatch({"id": "1", "method": "ping", "params": {}})
    assert res == {"id": "1", "ok": True, "data": {"pong": True}}


def test_unknown_method_returns_error_not_raise() -> None:
    res = dispatch({"id": "2", "method": "nope", "params": {}})
    assert res["ok"] is False
    assert res["error"]["code"] == "UNKNOWN_METHOD"
    assert res["id"] == "2"


def test_missing_method() -> None:
    res = dispatch({"id": "3"})
    assert res["ok"] is False
    assert res["error"]["code"] == "BAD_PARAMS"


def test_non_object_request() -> None:
    res = dispatch(["not", "an", "object"])  # type: ignore[arg-type]
    assert res["ok"] is False
    assert res["error"]["code"] == "BAD_PARAMS"


def test_params_must_be_object() -> None:
    res = dispatch({"id": "4", "method": "ping", "params": "nope"})
    assert res["ok"] is False
    assert res["error"]["code"] == "BAD_PARAMS"


def test_response_is_json_serializable_and_keeps_chinese() -> None:
    res = dispatch({"id": "5", "method": "nope", "params": {}})
    encoded = json.dumps(res, ensure_ascii=False)
    assert "未知方法" in encoded  # 中文没被转义


def test_ping_is_registered() -> None:
    assert "ping" in registered_methods()


def test_empty_list_params_is_rejected() -> None:
    """回归测试：params 为 [] 曾被 or {} 骗过类型检查，静默执行成功。"""
    res = dispatch({"id": "6", "method": "ping", "params": []})
    assert res["ok"] is False
    assert res["error"]["code"] == "BAD_PARAMS"


def test_missing_params_defaults_to_empty_dict() -> None:
    res = dispatch({"id": "7", "method": "ping"})
    assert res["ok"] is True


def test_null_params_treated_as_empty() -> None:
    res = dispatch({"id": "8", "method": "ping", "params": None})
    assert res["ok"] is True
