"""迁移引擎。

策略：用 SQLite 内置的 PRAGMA user_version 记录进度，不额外建表。
    001_init.sql  → user_version = 1
    002_xxx.sql   → user_version = 2
已发布的迁移文件不许修改，只能新增。

迁移文件放在 store/schema/ 下 —— 它们是数据，不是 Python 模块，
所以不放进 app/ 的 import 树里。
"""

from __future__ import annotations

import re
import sqlite3
import sys
from pathlib import Path

from ..core.errors import DbLocked
from ..core.logging import debug, info

# 迁移文件名格式：001_init.sql / 002_add_xxx.sql
_MIGRATION_RE = re.compile(r"^(\d{3})_.+\.sql$")


def migrations_dir() -> Path:
    """定位 schema 目录。

    开发期：store/schema。
    打包后（PyInstaller）：资源被解到 sys._MEIPASS。
    两种情况下都不能假设 cwd。
    """
    if getattr(sys, "frozen", False):
        base = Path(getattr(sys, "_MEIPASS", Path(sys.executable).parent))
        return base / "app" / "store" / "schema"
    return Path(__file__).parent / "schema"


# 兼容旧名字：测试与 db.py 曾用 MIGRATIONS_DIR
MIGRATIONS_DIR = migrations_dir()


def current_version(conn: sqlite3.Connection) -> int:
    """读取 PRAGMA user_version（SQLite 内置的整数槽位）。"""
    row = conn.execute("PRAGMA user_version").fetchone()
    return int(row[0]) if row else 0


def _discover(mdir: Path) -> list[tuple[int, Path]]:
    """扫描迁移文件，返回 [(version, path)]，按版本号升序。

    文件名不合规的直接报错而不是跳过 —— 静默忽略会导致
    "明明加了迁移却没生效"这种最难查的问题。
    """
    if not mdir.is_dir():
        raise FileNotFoundError(f"迁移目录不存在：{mdir}")

    found: list[tuple[int, Path]] = []
    for p in sorted(mdir.iterdir()):
        if not p.is_file() or p.suffix != ".sql":
            continue
        m = _MIGRATION_RE.match(p.name)
        if not m:
            raise ValueError(f"迁移文件名不合规：{p.name}（应形如 001_init.sql）")
        found.append((int(m.group(1)), p))

    versions = [v for v, _ in found]
    if len(set(versions)) != len(versions):
        raise ValueError(f"迁移版本号重复：{versions}")

    return sorted(found, key=lambda x: x[0])


def _split_statements(sql: str) -> list[str]:
    """按分号拆分 SQL，忽略注释与空语句。

    为什么不用 executescript：见 migrate() 里的说明。
    这个实现够用 —— 我们的迁移文件里没有触发器/存储过程
    （那种情况下分号会出现在 BEGIN...END 内部，需要更精细的解析）。
    """
    lines: list[str] = []
    for line in sql.splitlines():
        stripped = line.strip()
        if stripped.startswith("--") or not stripped:
            continue
        lines.append(line)

    body = "\n".join(lines)
    parts = [p.strip() for p in body.split(";")]
    return [p for p in parts if p]


def migrate(conn: sqlite3.Connection, mdir: Path | None = None) -> int:
    """执行所有未应用的迁移，返回最终版本号。

    幂等：已应用的跳过；表已存在由 SQL 里的 IF NOT EXISTS 兜住。
    每个迁移单独一个事务：中途失败则回滚，库不会停在半迁移状态。
    """
    target_dir = mdir or migrations_dir()
    applied = current_version(conn)
    pending = [(v, p) for v, p in _discover(target_dir) if v > applied]

    if not pending:
        debug("db up to date", version=applied)
        return applied

    for version, path in pending:
        sql = path.read_text(encoding="utf-8")
        info("applying migration", version=version, file=path.name)

        # 注意：不要用 conn.executescript() —— 它会先隐式 COMMIT 掉当前事务，
        # 导致出错时 ROLLBACK 报 "no transaction is active"，
        # 库就停在半迁移状态。改为手动拆语句，全程在同一个事务里。
        statements = _split_statements(sql)
        in_transaction = False

        try:
            conn.execute("BEGIN")
            in_transaction = True
            for stmt in statements:
                conn.execute(stmt)
            # user_version 不接受参数绑定，只能拼接；version 来自文件名正则，安全
            conn.execute(f"PRAGMA user_version = {version:d}")
            conn.execute("COMMIT")
            in_transaction = False
        except sqlite3.OperationalError as exc:
            if in_transaction:
                conn.execute("ROLLBACK")
            # database is locked → 交给上层按 DbLocked 处理（可重试）
            if "locked" in str(exc).lower():
                raise DbLocked(f"数据库被占用，迁移失败：{exc}") from exc
            raise
        except Exception:
            if in_transaction:
                conn.execute("ROLLBACK")
            raise

        info("migration applied", version=version)

    final = current_version(conn)
    info("db migrated", from_version=applied, to_version=final)
    return final
