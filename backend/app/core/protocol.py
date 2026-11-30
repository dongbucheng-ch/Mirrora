
from __future__ import annotations

import traceback
from typing import Any, Callable

from .config import RuntimeConfig
from ..store import connect, migrate, table_names
from .errors import BadParams, ErrorCode, EngineError
from .logging import debug, error



def ok(req_id: Any, data: Any) -> dict:
    return {"id": req_id, "ok": True, "data": data}


def err(req_id: Any, code: ErrorCode | str, message: str) -> dict:
    return {"id": req_id, "ok": False, "error": {"code": str(code), "message": message}}



Handler = Callable[[dict], dict]

_HANDLERS: dict[str, Handler] = {}


def method(name: str) -> Callable[[Handler], Handler]:

    def deco(fn: Handler) -> Handler:
        _HANDLERS[name] = fn
        return fn

    return deco



_current_req_id: Any = None
_event_sink: Callable[[dict], None] | None = None


def set_event_sink(sink: Callable[[dict], None] | None) -> None:
    global _event_sink
    _event_sink = sink


def emit_progress(progress: dict) -> None:
    if _event_sink is None:
        return
    _event_sink({"id": _current_req_id, "event": "progress", "progress": progress})


@method("ping")
def _ping(params: dict) -> dict:
    return {"pong": True}


@method("engine.manifest")
def _engine_manifest(params: dict) -> dict:
    """返回本进程实际注册的全部方法名（扁平列表）。

    Node 启动时用它比对 src/shared/engine.ts 的 ENGINE_METHODS，
    任何一侧新增/删除方法而未同步都会立刻暴露。
    """
    return {"methods": registered_methods()}


@method("db.migrate")
def _db_migrate(params: dict) -> dict:
    cfg = RuntimeConfig.from_params(params)
    conn = connect(cfg.db_path)
    try:
        version = migrate(conn)
        return {"userVersion": version, "tables": table_names(conn)}
    finally:
        conn.close()




def dispatch(req: dict) -> dict:
    if not isinstance(req, dict):
        return err(None, ErrorCode.BAD_PARAMS, "请求必须是 JSON 对象")

    req_id = req.get("id")
    name = req.get("method")

    params = req.get("params")
    if params is None:
        params = {}

    if not isinstance(name, str) or not name:
        return err(req_id, ErrorCode.BAD_PARAMS, "缺少 method 字段")

    handler = _HANDLERS.get(name)
    if handler is None:
        known = ", ".join(sorted(_HANDLERS)) or "(none)"
        return err(req_id, ErrorCode.UNKNOWN_METHOD, f"未知方法 {name!r}；已注册：{known}")

    if not isinstance(params, dict):
        return err(req_id, ErrorCode.BAD_PARAMS, "params 必须是对象")

    debug("dispatch", req_id=req_id, method=name)

    global _current_req_id
    _current_req_id = req_id

    try:
        return ok(req_id, handler(params))

    except EngineError as exc:
        return err(req_id, exc.code, exc.message)

    except ValueError as exc:
        return err(req_id, ErrorCode.BAD_PARAMS, str(exc))

    except TypeError as exc:
        error("handler TypeError", req_id=req_id, method=name, detail=str(exc))
        return err(req_id, ErrorCode.BAD_PARAMS, str(exc))

    except Exception as exc:  # noqa: BLE001 —— 这里就是要兜住一切
        error(
            "handler crashed",
            req_id=req_id,
            method=name,
            exc_type=type(exc).__name__,
            detail=str(exc),
        )
        traceback.print_exc()
        return err(req_id, ErrorCode.INTERNAL, f"{type(exc).__name__}: {exc}")

    finally:
        _current_req_id = None


def registered_methods() -> list[str]:
    return sorted(_HANDLERS)


def method_manifest() -> dict[str, list[str]]:
    groups: dict[str, list[str]] = {}
    for name in registered_methods():
        prefix = name.split(".")[0] if "." in name else name
        groups.setdefault(prefix, []).append(name)
    return groups
