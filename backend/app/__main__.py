
from __future__ import annotations

import json
import os
import sys
import threading
import time

from .core.errors import BadParams, ErrorCode
from .core.logging import error, info
from . import registry  # noqa: F401 —— 副作用：注册所有业务 handler
from .core.protocol import dispatch, err, registered_methods, set_event_sink
from .retrieval.tokenize import is_jieba_available, warmup


def _watch_parent(interval: float = 1.0) -> None:
    parent = os.getppid()
    if parent <= 1:
        return  

    while True:
        time.sleep(interval)
        if os.getppid() != parent:
            os._exit(0)


def main() -> None:
    threading.Thread(target=_watch_parent, daemon=True).start()

    real_stdout = sys.stdout
    sys.stdout = sys.stderr  # noqa: A001 —— 故意为之，见上

    def write(obj: dict) -> None:
        real_stdout.write(json.dumps(obj, ensure_ascii=False) + "\n")
        real_stdout.flush()

    set_event_sink(write)

    warmup()
    info(
        "engine started",
        jieba="available" if is_jieba_available() else "unavailable(2-gram fallback)",
        methods=registered_methods(),
    )

    for raw in sys.stdin:
        line = raw.strip()
        if not line:
            continue

        try:
            req = json.loads(line)
        except json.JSONDecodeError as exc:
            write(err(None, ErrorCode.BAD_PARAMS, f"JSON 解析失败: {exc}"))
            continue

        write(dispatch(req))

    info("engine stopped")
    real_stdout.flush()


if __name__ == "__main__":
    try:
        main()
    except KeyboardInterrupt:
        sys.exit(0)
