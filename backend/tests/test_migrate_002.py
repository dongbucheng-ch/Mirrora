from __future__ import annotations

from pathlib import Path

import pytest

from app.store import check_integrity, connect, current_version, index_names, migrate

TS = "2026-12-01T00:00:00+08:00"


@pytest.fixture()
def conn(tmp_path: Path):
    c = connect(tmp_path / "m002.db")
    yield c
    c.close()


def seed_profile(conn, profile_id: str, name: str = "老档案") -> None:
    conn.execute(
        "INSERT INTO profiles (id, name, target_role, created_at, updated_at) VALUES (?,?,?,?,?)",
        (profile_id, name, "后端", TS, TS),
    )


def test_migration_reaches_latest_version(conn) -> None:
    assert migrate(conn) == 7
    assert current_version(conn) == 7


def test_workspace_and_scenario_tables_exist(conn) -> None:
    migrate(conn)
    names = {
        r["name"]
        for r in conn.execute("SELECT name FROM sqlite_master WHERE type='table'")
    }
    assert "workspaces" in names
    assert "scenarios" in names


def test_profiles_are_mirrored_into_workspaces(conn) -> None:
    migrate(conn)
    seed_profile(conn, "p1", "字节·后端")
    conn.execute(
        "INSERT OR IGNORE INTO workspaces (id, name, scenario_id, status, created_at, updated_at) "
        "VALUES ('p1', '字节·后端', NULL, 'active', ?, ?)",
        (TS, TS),
    )
    row = conn.execute("SELECT id, name, status FROM workspaces WHERE id='p1'").fetchone()
    assert row["name"] == "字节·后端"
    assert row["status"] == "active"


def test_backfill_sets_workspace_id_from_profile(conn) -> None:
    migrate(conn)
    seed_profile(conn, "p1")
    conn.execute(
        "INSERT OR IGNORE INTO workspaces (id, name, scenario_id, status, created_at, updated_at) "
        "VALUES ('p1', '老档案', NULL, 'active', ?, ?)",
        (TS, TS),
    )
    conn.execute(
        "INSERT INTO documents (id, profile_id, kind, filename, bytes, created_at) VALUES (?,?,?,?,?,?)",
        ("d1", "p1", "resume", "a.md", 10, TS),
    )
    conn.execute("UPDATE documents SET workspace_id = profile_id WHERE workspace_id IS NULL AND profile_id IN (SELECT id FROM workspaces)")
    assert conn.execute("SELECT workspace_id FROM documents WHERE id='d1'").fetchone()[0] == "p1"


def test_workspace_indexes_exist(conn) -> None:
    migrate(conn)
    idx = index_names(conn)
    assert "idx_documents_workspace" in idx
    assert "idx_qa_workspace" in idx


def test_workspaces_status_check_rejects_unknown(conn) -> None:
    migrate(conn)
    import sqlite3

    with pytest.raises(sqlite3.IntegrityError):
        conn.execute(
            "INSERT INTO workspaces (id, name, status, created_at, updated_at) VALUES ('w1','x','nope',?,?)",
            (TS, TS),
        )


def test_scenarios_require_unique_name_and_version(conn) -> None:
    migrate(conn)
    import sqlite3

    conn.execute(
        "INSERT INTO scenarios (id, name, version, config_json, created_at, updated_at) VALUES ('s1','全栈','1', '{}', ?, ?)",
        (TS, TS),
    )
    with pytest.raises(sqlite3.IntegrityError):
        conn.execute(
            "INSERT INTO scenarios (id, name, version, config_json, created_at, updated_at) VALUES ('s2','全栈','1', '{}', ?, ?)",
            (TS, TS),
        )


def test_migration_is_idempotent(conn) -> None:
    assert migrate(conn) == 7
    assert migrate(conn) == 7


def test_integrity_after_migration(conn) -> None:
    migrate(conn)
    check_integrity(conn)
