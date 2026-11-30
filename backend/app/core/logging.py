"""结构化日志 —— 只写 stderr。

为什么不能用标准 logging 的默认配置：
  logging 默认输出到 stderr 是对的，但格式是自由文本，Node 侧没法解析。
  这里输出 JSON Lines，Node 可以按 level / req_id 过滤。

铁律：**stdout 是协议通道，任何日志都不许写 stdout。**
"""

from __future__ import annotations

import json
import sys
import time
from typing import Any, Literal

Level = Literal["debug", "info", "warn", "error"]


def log(level: Level, msg: str, **fields: Any) -> None:
    """写一行 JSON 到 stderr。

    示例：
        log("error", "ingest failed", req_id="3", doc="简历.pdf")
        → {"t":"15:53:02","level":"error","msg":"ingest failed","req_id":"3","doc":"简历.pdf"}
    """
    record = {
        "t": time.strftime("%H:%M:%S"),
        "level": level,
        "msg": msg,
        **fields,
    }
    try:
        sys.stderr.write(json.dumps(record, ensure_ascii=False, default=str) + "\n")
        sys.stderr.flush()
    except Exception:  # noqa: BLE001
        # 日志本身绝不能让进程崩
        pass


def debug(msg: str, **fields: Any) -> None:
    log("debug", msg, **fields)


def info(msg: str, **fields: Any) -> None:
    log("info", msg, **fields)


def warn(msg: str, **fields: Any) -> None:
    log("warn", msg, **fields)


def error(msg: str, **fields: Any) -> None:
    log("error", msg, **fields)
