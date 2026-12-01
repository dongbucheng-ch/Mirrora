from __future__ import annotations

from ..core.config import RuntimeConfig
from ..core.errors import BadParams
from ..core.protocol import method
from .service_session import get_session, list_sessions, mark_interrupted, save_session


def _require_str(params: dict, key: str) -> str:
    value = params.get(key)
    if not isinstance(value, str) or not value.strip():
        raise BadParams(f"缺少参数 {key}（非空字符串）")
    return value


@method("session.save")
def session_save(params: dict) -> dict:
    cfg = RuntimeConfig.from_params(params)
    raw = params.get("session")
    if not isinstance(raw, dict):
        raise BadParams("session 必须是对象")
    return save_session(cfg, raw)


@method("session.get")
def session_get(params: dict) -> dict:
    cfg = RuntimeConfig.from_params(params)
    session_id = _require_str(params, "sessionId")
    return get_session(cfg, session_id)


@method("session.markInterrupted")
def session_mark_interrupted(params: dict) -> dict:
    cfg = RuntimeConfig.from_params(params)
    session_id = _require_str(params, "sessionId")
    return mark_interrupted(cfg, session_id)


@method("session.list")
def session_list(params: dict) -> dict:
    cfg = RuntimeConfig.from_params(params)
    limit = params.get("limit", 50)
    offset = params.get("offset", 0)
    if not isinstance(limit, int) or limit <= 0:
        raise BadParams("limit 必须是正整数")
    if not isinstance(offset, int) or offset < 0:
        raise BadParams("offset 必须是非负整数")
    workspace_id = params.get("workspaceId")
    if workspace_id is not None and not isinstance(workspace_id, str):
        raise BadParams("workspaceId 必须是字符串或 null")

    return {"sessions": list_sessions(cfg, limit, offset, workspace_id)}
