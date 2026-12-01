from __future__ import annotations

from pathlib import Path

import pytest

from app.store import check_integrity, connect, current_version, migrate

TS = "2026-12-01T00:00:00+08:00"


@pytest.fixture()
def conn(tmp_path: Path):
    c = connect(tmp_path / "m005.db")
    yield c
    c.close()


def test_migration_reaches_version_five(conn) -> None:
    assert migrate(conn) == 8
    assert current_version(conn) == 8


def test_projection_columns_exist(conn) -> None:
    migrate(conn)
    cols = {r["name"] for r in conn.execute("PRAGMA table_info('reports')")}
    assert {
        "intent_coverage",
        "completion_rate",
        "qa_coverage",
        "payload_version",
        "partial",
        "overall_available",
    } <= cols


def test_projection_columns_are_nullable(conn) -> None:
    migrate(conn)
    info = {r["name"]: r for r in conn.execute("PRAGMA table_info('reports')")}
    for name in ("intent_coverage", "completion_rate", "qa_coverage", "payload_version"):
        assert info[name]["notnull"] == 0


def test_legacy_report_keeps_null_projections(conn) -> None:
    migrate(conn)
    conn.execute(
        "INSERT INTO profiles (id, name, created_at, updated_at) VALUES ('p1','x',?,?)", (TS, TS)
    )
    conn.execute("INSERT INTO sessions (id, profile_id, created_at) VALUES ('s1','p1',?)", (TS,))
    conn.execute(
        "INSERT INTO reports (id, session_id, overall, dims, coverage, md, payload, created_at) "
        "VALUES ('r1','s1',3.8,'{}',0.5,'# md','{}',?)",
        (TS,),
    )
    row = conn.execute(
        "SELECT intent_coverage, completion_rate, qa_coverage, payload_version, "
        "partial, overall_available FROM reports WHERE id='r1'"
    ).fetchone()
    assert row["intent_coverage"] is None
    assert row["completion_rate"] is None
    assert row["payload_version"] is None
    assert row["partial"] is None
    assert row["overall_available"] is None


def test_partial_check_rejects_unknown(conn) -> None:
    migrate(conn)
    import sqlite3

    conn.execute(
        "INSERT INTO profiles (id, name, created_at, updated_at) VALUES ('p1','x',?,?)", (TS, TS)
    )
    conn.execute("INSERT INTO sessions (id, profile_id, created_at) VALUES ('s1','p1',?)", (TS,))
    with pytest.raises(sqlite3.IntegrityError):
        conn.execute(
            "INSERT INTO reports (id, session_id, overall, dims, coverage, md, payload, created_at, partial) "
            "VALUES ('r1','s1',3.8,'{}',0.5,'#','{}',?,9)",
            (TS,),
        )


def test_migration_is_idempotent(conn) -> None:
    assert migrate(conn) == 8
    assert migrate(conn) == 8


def test_integrity_after_migration(conn) -> None:
    migrate(conn)
    check_integrity(conn)
