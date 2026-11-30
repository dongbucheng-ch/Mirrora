"""SQLite 连接管理。

SQLite 由 Python 本地引擎独占读写（docs/02），Node 侧不直接连库。

三个必须的 PRAGMA（每次 connect 都要设，SQLite 不持久化）：
    foreign_keys = ON   —— 否则删除档案时子表留孤儿数据
    journal_mode = WAL  —— 否则读写互相阻塞，入库时前端查询会卡
    busy_timeout        —— 否则并发写立刻抛 database is locked 而不是等

本模块只管「怎么连上」，不管「表怎么建」：
    建表迁移 → migrate.py
    自检查询 → introspect.py
"""

from __future__ import annotations

import sqlite3
from datetime import datetime
from pathlib import Path

from ..core.logging import debug

# 重试节奏与 docs/03 §3.5 一致（Node 侧按同样的 50/150/400 重试）
_RETRY_DELAYS = (0.05, 0.15, 0.40)


def now_iso() -> str:
    """全项目统一的 ISO8601 时间戳，带本地时区。

    → '2026-11-26T16:03:32+08:00'

    为什么不用时间戳数字：调试时肉眼可读，省很多事（docs/02）。
    为什么带时区：跨时区协作时不产生歧义。
    """
    return datetime.now().astimezone().isoformat(timespec="seconds")


def connect(db_path: Path | str, *, timeout: float = 5.0) -> sqlite3.Connection:
    """打开连接并设好 PRAGMA。

    db_path 必须是绝对路径（由 Node 传入，见 app/core/config.py）。
    父目录不存在时自动创建 —— 首次启动时 userData 目录可能还没有。
    """
    path = Path(db_path)
    if not path.is_absolute():
        raise ValueError(f"db_path 必须是绝对路径，收到 {path!r}")

    path.parent.mkdir(parents=True, exist_ok=True)

    conn = sqlite3.connect(str(path), timeout=timeout, isolation_level=None)
    # isolation_level=None → 自动提交模式，事务由我们显式 BEGIN/COMMIT 控制。
    # 这样迁移能精确包住"整个文件 + 更新 user_version"。

    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA foreign_keys = ON")
    conn.execute("PRAGMA journal_mode = WAL")
    conn.execute(f"PRAGMA busy_timeout = {int(timeout * 1000)}")

    debug("db connected", path=str(path))
    return conn
