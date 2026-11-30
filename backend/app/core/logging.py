
from __future__ import annotations

import json
import sys
import time
from typing import Any, Literal

Level = Literal["debug", "info", "warn", "error"]


def log(level: Level, msg: str, **fields: Any) -> None:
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
        pass


def debug(msg: str, **fields: Any) -> None:
    log("debug", msg, **fields)


def info(msg: str, **fields: Any) -> None:
    log("info", msg, **fields)


def warn(msg: str, **fields: Any) -> None:
    log("warn", msg, **fields)


def error(msg: str, **fields: Any) -> None:
    log("error", msg, **fields)
