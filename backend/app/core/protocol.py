"""stdio JSON Lines 协议的编解码与分发。

设计约束（来自 docs/03 §3.5、docs/09 §4）：

1. **stdout 只准出现协议 JSON**。任何调试输出必须走 app.logging，它只写 stderr。
2. **未知方法返回错误，不能让进程崩**。崩了 Node 就要重启子进程，
   而上一次请求的结果就丢了。
3. **统一信封**：
      成功 {"id": "...", "ok": true,  "data": {...}}
      失败 {"id": "...", "ok": false, "error": {"code": "...", "message": "..."}}
4. **中间事件**（长任务进度）与最终响应同 id，靠有无 event 字段区分：
      {"id": "2", "event": "progress", "progress": {...}}
"""

from __future__ import annotations

import traceback
from typing import Any, Callable

from .config import RuntimeConfig
from ..store import connect, migrate, table_names
from .errors import BadParams, ErrorCode, EngineError
from .logging import debug, error

# ---------------- 信封构造 ----------------


def ok(req_id: Any, data: Any) -> dict:
    return {"id": req_id, "ok": True, "data": data}


def err(req_id: Any, code: ErrorCode | str, message: str) -> dict:
    return {"id": req_id, "ok": False, "error": {"code": str(code), "message": message}}


# ---------------- 方法注册表 ----------------

Handler = Callable[[dict], dict]

_HANDLERS: dict[str, Handler] = {}


def method(name: str) -> Callable[[Handler], Handler]:
    """注册一个 引擎方法。加方法只改这一处，__main__ 不用动。"""

    def deco(fn: Handler) -> Handler:
        _HANDLERS[name] = fn
        return fn

    return deco


# ---------------- 中间事件 ----------------
# 长任务（如入库）需要边做边报进度。事件与最终响应同 id，
# 靠有无 event 字段区分，Node 侧不会混淆。
#
#   {"id":"2","event":"progress","progress":{"status":"chunking","percent":0.4}}
#
# 用法：handler 里调 emit_progress(req_id, ...)，但 handler 签名只有 params。
# 所以这里用一个「当前请求 id」的上下文，由 dispatch 设置。

_current_req_id: Any = None
_event_sink: Callable[[dict], None] | None = None


def set_event_sink(sink: Callable[[dict], None] | None) -> None:
    """由 __main__.py 注入「写一行到 stdout」的函数。

    protocol 层不直接碰 stdout —— 这样单测时可以注入一个收集器，
    不需要伪造 stdin/stdout。
    """
    global _event_sink
    _event_sink = sink


def emit_progress(progress: dict) -> None:
    """在 handler 内部调用，推送一条进度事件。

    没有 sink（单测环境）时静默忽略，不影响主流程。
    """
    if _event_sink is None:
        return
    _event_sink({"id": _current_req_id, "event": "progress", "progress": progress})


@method("ping")
def _ping(params: dict) -> dict:
    """连通性检查。Node 启动后第一件事就是调它。"""
    return {"pong": True}


@method("db.migrate")
def _db_migrate(params: dict) -> dict:
    """执行未应用的迁移，返回最终 user_version。

    params: {"dbPath": "/abs/path/mirrora.db"}
    → {"userVersion": 1, "tables": [...]}
    """
    cfg = RuntimeConfig.from_params(params)
    conn = connect(cfg.db_path)
    try:
        version = migrate(conn)
        return {"userVersion": version, "tables": table_names(conn)}
    finally:
        conn.close()


# ---------------- 分发 ----------------


def dispatch(req: dict) -> dict:
    """把一个已解析的请求分发到对应 handler。

    永远返回合法信封，不抛异常 —— 所有异常在这里收敛。
    """
    if not isinstance(req, dict):
        return err(None, ErrorCode.BAD_PARAMS, "请求必须是 JSON 对象")

    req_id = req.get("id")
    name = req.get("method")

    # 注意：不要写 req.get("params") or {}。
    # [] 是 falsy，会被当成 {} 从而绕过下面的类型检查，
    # 结果就是「传了非法参数却执行成功」——这类静默错误最难查。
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
        # 可预期的业务异常：按自身 code 返回，不打印堆栈
        return err(req_id, exc.code, exc.message)

    except ValueError as exc:
        # 配置校验失败（如 dbPath 不是绝对路径）属于客户端参数问题，
        # 不是服务端内部错误 —— 归到 BAD_PARAMS 让调用方能区分。
        return err(req_id, ErrorCode.BAD_PARAMS, str(exc))

    except TypeError as exc:
        # 参数与实现不匹配通常意味着调用方与实现脱节，属于 bug
        error("handler TypeError", req_id=req_id, method=name, detail=str(exc))
        return err(req_id, ErrorCode.BAD_PARAMS, str(exc))

    except Exception as exc:  # noqa: BLE001 —— 这里就是要兜住一切
        # 完整堆栈写 stderr，客户端只拿到可读消息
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
    """用于自检与文档生成。"""
    return sorted(_HANDLERS)


def method_manifest() -> dict[str, list[str]]:
    """按前缀分组的方法清单，Node 侧可用来自检版本是否匹配。

    例：{"db": ["db.migrate"], "ping": ["ping"]}
    """
    groups: dict[str, list[str]] = {}
    for name in registered_methods():
        prefix = name.split(".")[0] if "." in name else name
        groups.setdefault(prefix, []).append(name)
    return groups
