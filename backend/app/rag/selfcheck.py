from __future__ import annotations

import sqlite3
from typing import Callable


def has_fts5(conn: sqlite3.Connection) -> bool:
    options = conn.execute("PRAGMA compile_options").fetchall()
    return _contains_fts5([str(row[0]) for row in options])


def _contains_fts5(options: list[str]) -> bool:
    return any("FTS5" in opt.upper() for opt in options)


def assert_fts5(conn: sqlite3.Connection) -> None:
    if not has_fts5(conn):
        raise RuntimeError(
            "当前 SQLite 未启用 FTS5，检索功能不可用。请检查打包产物或 Python 构建配置。"
        )


def assert_fts5_options(options: list[str]) -> None:
    if not _contains_fts5(options):
        raise RuntimeError("当前 SQLite 未启用 FTS5，检索功能不可用。")


Fts5Check = Callable[[list[str]], None]
