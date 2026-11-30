
from __future__ import annotations

import re
import sqlite3
import sys
from pathlib import Path

from ..core.errors import DbLocked
from ..core.logging import debug, info

_MIGRATION_RE = re.compile(r"^(\d{3})_.+\.sql$")


def migrations_dir() -> Path:
    if getattr(sys, "frozen", False):
        base = Path(getattr(sys, "_MEIPASS", Path(sys.executable).parent))
        return base / "app" / "store" / "schema"
    return Path(__file__).parent / "schema"


MIGRATIONS_DIR = migrations_dir()


def current_version(conn: sqlite3.Connection) -> int:
    row = conn.execute("PRAGMA user_version").fetchone()
    return int(row[0]) if row else 0


def _discover(mdir: Path) -> list[tuple[int, Path]]:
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
    target_dir = mdir or migrations_dir()
    applied = current_version(conn)
    pending = [(v, p) for v, p in _discover(target_dir) if v > applied]

    if not pending:
        debug("db up to date", version=applied)
        return applied

    for version, path in pending:
        sql = path.read_text(encoding="utf-8")
        info("applying migration", version=version, file=path.name)

        statements = _split_statements(sql)
        in_transaction = False

        try:
            conn.execute("BEGIN")
            in_transaction = True
            for stmt in statements:
                conn.execute(stmt)
            conn.execute(f"PRAGMA user_version = {version:d}")
            conn.execute("COMMIT")
            in_transaction = False
        except sqlite3.OperationalError as exc:
            if in_transaction:
                conn.execute("ROLLBACK")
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
