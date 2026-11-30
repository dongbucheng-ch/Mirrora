
from __future__ import annotations

import sqlite3
from datetime import datetime
from pathlib import Path

from ..core.logging import debug

_RETRY_DELAYS = (0.05, 0.15, 0.40)


def now_iso() -> str:
    return datetime.now().astimezone().isoformat(timespec="seconds")


def connect(db_path: Path | str, *, timeout: float = 5.0) -> sqlite3.Connection:
    path = Path(db_path)
    if not path.is_absolute():
        raise ValueError(f"db_path 必须是绝对路径，收到 {path!r}")

    path.parent.mkdir(parents=True, exist_ok=True)

    conn = sqlite3.connect(str(path), timeout=timeout, isolation_level=None)

    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA foreign_keys = ON")
    conn.execute("PRAGMA journal_mode = WAL")
    conn.execute(f"PRAGMA busy_timeout = {int(timeout * 1000)}")

    debug("db connected", path=str(path))
    return conn
