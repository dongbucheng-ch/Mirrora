from __future__ import annotations

from pathlib import Path

import pytest

from app.store import check_integrity, connect, current_version, migrate

TS = "2026-12-01T00:00:00+08:00"


@pytest.fixture()
def conn(tmp_path: Path):
    c = connect(tmp_path / "m008.db")
    yield c
    c.close()


def test_migration_reaches_version_eight(conn) -> None:
    assert migrate(conn) == 8
    assert current_version(conn) == 8


def test_qa_hit_column_exists_and_is_nullable(conn) -> None:
    migrate(conn)
    info = {r["name"]: r for r in conn.execute("PRAGMA table_info('turns')")}
    assert "qa_hit" in info
    assert info["qa_hit"]["notnull"] == 0


def test_qa_hit_rejects_values_outside_zero_and_one(conn) -> None:
    migrate(conn)
    conn.execute(
        "INSERT INTO profiles (id, name, created_at, updated_at) VALUES ('p1','x',?,?)", (TS, TS)
    )
    conn.execute("INSERT INTO sessions (id, profile_id, created_at) VALUES ('s1','p1',?)", (TS,))
    with pytest.raises(Exception):
        conn.execute(
            "INSERT INTO turns (id, session_id, idx, phase, question, qa_hit) "
            "VALUES ('t1','s1',1,'intro','q',2)"
        )


def test_history_rows_keep_null_after_migration(conn) -> None:
    migrate(conn)
    conn.execute(
        "INSERT INTO profiles (id, name, created_at, updated_at) VALUES ('p1','x',?,?)", (TS, TS)
    )
    conn.execute("INSERT INTO sessions (id, profile_id, created_at) VALUES ('s1','p1',?)", (TS,))
    conn.execute(
        "INSERT INTO turns (id, session_id, idx, phase, question) VALUES ('t1','s1',1,'intro','q')"
    )
    row = conn.execute("SELECT qa_hit FROM turns WHERE id='t1'").fetchone()
    assert row["qa_hit"] is None


def test_migrate_is_idempotent(conn) -> None:
    migrate(conn)
    assert migrate(conn) == 8
    check_integrity(conn)


def test_no_orphan_foreign_keys(conn) -> None:
    migrate(conn)
    assert conn.execute("PRAGMA foreign_key_check").fetchall() == []
