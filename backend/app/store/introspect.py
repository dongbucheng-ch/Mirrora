"""数据库自检：列名字、查索引、验证完整性。

只读，不改任何数据。测试与启动自检用。
"""

from __future__ import annotations

import sqlite3


def table_names(conn: sqlite3.Connection) -> list[str]:
    """列出业务表（排除 sqlite_ 内部表）。测试与自检用。"""
    rows = conn.execute(
        "SELECT name FROM sqlite_master "
        "WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name"
    ).fetchall()
    return [r["name"] for r in rows]


def index_names(conn: sqlite3.Connection) -> list[str]:
    rows = conn.execute(
        "SELECT name FROM sqlite_master "
        "WHERE type='index' AND name NOT LIKE 'sqlite_%' ORDER BY name"
    ).fetchall()
    return [r["name"] for r in rows]


def check_integrity(conn: sqlite3.Connection) -> None:
    """外键完整性 + 简单一致性检查。返回 None 表示正常。"""
    violations = conn.execute("PRAGMA foreign_key_check").fetchall()
    if violations:
        raise RuntimeError(f"外键完整性检查失败：{violations}")

    ok_result = conn.execute("PRAGMA integrity_check").fetchone()
    if ok_result is None or ok_result[0] != "ok":
        raise RuntimeError(f"数据库完整性检查失败：{ok_result}")
