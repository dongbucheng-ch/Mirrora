"""db 层单测：迁移、幂等、PRAGMA、外键级联。

全部用临时文件库，不碰用户数据。
"""

from __future__ import annotations

import sqlite3
from pathlib import Path

import pytest

from app.core.config import RuntimeConfig
from app.store import (
    MIGRATIONS_DIR,
    check_integrity,
    connect,
    current_version,
    index_names,
    migrate,
    now_iso,
    table_names,
)

EXPECTED_TABLES = [
    "chunks",
    "documents",
    "profiles",
    "qa_items",
    "reports",
    "sessions",
    "settings_kv",
    "turn_scores",
    "turns",
]


@pytest.fixture()
def db_path(tmp_path: Path) -> Path:
    return tmp_path / "test.db"


@pytest.fixture()
def conn(db_path: Path):
    c = connect(db_path)
    yield c
    c.close()


# ---------------- 连接 ----------------


def test_connect_rejects_relative_path() -> None:
    with pytest.raises(ValueError, match="绝对路径"):
        connect(Path("relative.db"))


def test_connect_creates_parent_dir(tmp_path: Path) -> None:
    nested = tmp_path / "a" / "b" / "c.db"
    c = connect(nested)
    try:
        assert nested.exists()
    finally:
        c.close()


def test_foreign_keys_enabled(conn: sqlite3.Connection) -> None:
    assert conn.execute("PRAGMA foreign_keys").fetchone()[0] == 1


def test_wal_mode(conn: sqlite3.Connection) -> None:
    assert conn.execute("PRAGMA journal_mode").fetchone()[0].lower() == "wal"


def test_busy_timeout_set(conn: sqlite3.Connection) -> None:
    assert conn.execute("PRAGMA busy_timeout").fetchone()[0] == 5000


# ---------------- 迁移 ----------------


def test_migrate_creates_all_tables(conn: sqlite3.Connection) -> None:
    version = migrate(conn)
    assert version == 1
    assert table_names(conn) == EXPECTED_TABLES


def test_migrate_creates_indexes(conn: sqlite3.Connection) -> None:
    migrate(conn)
    idx = index_names(conn)
    assert "idx_documents_profile" in idx
    assert "idx_chunks_profile" in idx
    assert "idx_qa_profile" in idx
    assert "idx_sessions_profile" in idx
    assert "idx_scores_turn" in idx


def test_migrate_is_idempotent(conn: sqlite3.Connection) -> None:
    assert migrate(conn) == 1
    assert migrate(conn) == 1
    assert table_names(conn) == EXPECTED_TABLES


def test_user_version_recorded(conn: sqlite3.Connection) -> None:
    assert current_version(conn) == 0
    migrate(conn)
    assert current_version(conn) == 1


def test_integrity_after_migrate(conn: sqlite3.Connection) -> None:
    migrate(conn)
    check_integrity(conn)  # 不抛异常即通过


def test_migrations_dir_exists() -> None:
    assert MIGRATIONS_DIR.is_dir()
    assert (MIGRATIONS_DIR / "001_init.sql").is_file()


# ---------------- 外键级联 ----------------


def test_delete_profile_cascades(conn: sqlite3.Connection) -> None:
    """删档案必须连带删掉 documents / chunks / sessions。"""
    migrate(conn)
    conn.execute(
        "INSERT INTO profiles (id, name, created_at, updated_at) VALUES (?,?,?,?)",
        ("p1", "测试档案", now_iso(), now_iso()),
    )
    conn.execute(
        "INSERT INTO documents (id, profile_id, kind, filename, bytes, created_at) "
        "VALUES (?,?,?,?,?,?)",
        ("d1", "p1", "jd", "jd.pdf", 1024, now_iso()),
    )
    conn.execute(
        "INSERT INTO chunks (id, document_id, profile_id, kind, ordinal, text, char_count) "
        "VALUES (?,?,?,?,?,?,?)",
        ("c1", "d1", "p1", "jd", 0, "内容", 2),
    )

    conn.execute("DELETE FROM profiles WHERE id = ?", ("p1",))

    assert conn.execute("SELECT count(*) FROM documents").fetchone()[0] == 0
    assert conn.execute("SELECT count(*) FROM chunks").fetchone()[0] == 0


def test_check_constraint_rejects_bad_kind(conn: sqlite3.Connection) -> None:
    """documents.kind 只允许 jd / resume / qa。"""
    migrate(conn)
    conn.execute(
        "INSERT INTO profiles (id, name, created_at, updated_at) VALUES (?,?,?,?)",
        ("p1", "x", now_iso(), now_iso()),
    )
    with pytest.raises(sqlite3.IntegrityError):
        conn.execute(
            "INSERT INTO documents (id, profile_id, kind, filename, bytes, created_at) "
            "VALUES (?,?,?,?,?,?)",
            ("d1", "p1", "bogus", "f.pdf", 1, now_iso()),
        )


def test_turn_unique_session_idx(conn: sqlite3.Connection) -> None:
    """同一会话内 idx 必须唯一。"""
    migrate(conn)
    conn.execute(
        "INSERT INTO profiles (id, name, created_at, updated_at) VALUES (?,?,?,?)",
        ("p1", "x", now_iso(), now_iso()),
    )
    conn.execute(
        "INSERT INTO sessions (id, profile_id, created_at) VALUES (?,?,?)",
        ("s1", "p1", now_iso()),
    )
    conn.execute(
        "INSERT INTO turns (id, session_id, idx, phase, question) VALUES (?,?,?,?,?)",
        ("t1", "s1", 1, "intro", "q"),
    )
    with pytest.raises(sqlite3.IntegrityError):
        conn.execute(
            "INSERT INTO turns (id, session_id, idx, phase, question) VALUES (?,?,?,?,?)",
            ("t2", "s1", 1, "intro", "q2"),
        )


# ---------------- 工具函数 ----------------


def test_now_iso_format() -> None:
    s = now_iso()
    # 形如 2026-11-26T16:03:32+08:00
    assert "T" in s
    assert len(s) >= 19
    assert s[4] == "-" and s[7] == "-"
    assert s[10] == "T"


def test_runtime_config_from_params(db_path: Path) -> None:
    cfg = RuntimeConfig.from_params({"dbPath": str(db_path)})
    assert cfg.db_path == db_path


def test_runtime_config_rejects_relative() -> None:
    with pytest.raises(ValueError):
        RuntimeConfig.from_params({"dbPath": "rel.db"})
