"""本地引擎入口：从 stdin 逐行读请求，向 stdout 逐行写响应。

运行方式（在 backend/ 目录下）：
    python -m app

为什么是 stdio 而不是 HTTP：见 docs/09 §5。
"""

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
    """父进程消失时自杀。

    正常情况靠 stdin EOF 退出（父进程关掉 pipe）。
    但如果父进程被 SIGKILL，pipe 可能不会立即关闭，
    这个看护线程在 1 秒内发现 getppid 变了就退出 ——
    避免留下孤儿进程占着数据库锁。

    只在被 spawn 时启用（有 ppid 且不是 1）。
    """
    parent = os.getppid()
    if parent <= 1:
        return  # 直接命令行启动，不做看护

    while True:
        time.sleep(interval)
        if os.getppid() != parent:
            # 父进程没了，立刻退出。os._exit 跳过清理，因为管道已经断了
            os._exit(0)


def main() -> None:
    threading.Thread(target=_watch_parent, daemon=True).start()

    # 保证 stdout 只有协议 JSON。任何 print() 都会破坏管道，
    # 所以这里把「误用 print 调试」的成本降到最低：重定向到 stderr。
    real_stdout = sys.stdout
    sys.stdout = sys.stderr  # noqa: A001 —— 故意为之，见上

    def write(obj: dict) -> None:
        real_stdout.write(json.dumps(obj, ensure_ascii=False) + "\n")
        real_stdout.flush()

    # 把「写一行到 stdout」注入协议层。
    # 这样 protocol 不用直接碰 stdout，单测时能注入收集器。
    set_event_sink(write)

    # 预热 jieba 词典。不预热的话，第一道题的检索会卡 0.3–0.8 秒
    # （docs/05 §2 明确点出的坑）。失败也不阻断启动 —— tokenize 会
    # 自动降级到 2-gram。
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

    # stdin 关闭 = 父进程退出，正常收工
    info("engine stopped")
    real_stdout.flush()


if __name__ == "__main__":
    try:
        main()
    except KeyboardInterrupt:
        # Ctrl-C 静默退出，不打印 traceback
        sys.exit(0)
