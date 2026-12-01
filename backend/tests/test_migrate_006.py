from __future__ import annotations

from pathlib import Path

import pytest

from app.store import check_integrity, connect, current_version, index_names, migrate

TS = "2026-12-01T00:00:00+08:00"


@pytest.fixture()
def conn(tmp_path: Path):
    c = connect(tmp_path / "m006.db")
    yield c
    c.close()


def test_migration_reaches_version_six(conn) -> None:
    assert migrate(conn) == 8
    assert current_version(conn) == 8


def test_chunks_gains_structured_columns(conn) -> None:
    migrate(conn)
    cols = {r["name"] for r in conn.execute("PRAGMA table_info('chunks')")}
    assert {"heading_path", "content_type", "char_start", "char_end"} <= cols


def test_documents_gains_source_columns(conn) -> None:
    migrate(conn)
    cols = {r["name"] for r in conn.execute("PRAGMA table_info('documents')")}
    assert {"source_root", "source_path", "content_hash"} <= cols


def test_heading_path_defaults_to_empty_array(conn) -> None:
    migrate(conn)
    conn.execute(
        "INSERT INTO profiles (id, name, created_at, updated_at) VALUES ('p1','x',?,?)", (TS, TS)
    )
    conn.execute(
        "INSERT INTO documents (id, profile_id, kind, filename, bytes, created_at) "
        "VALUES ('d1','p1','resume','a.md',1,?)",
        (TS,),
    )
    conn.execute(
        "INSERT INTO chunks (id, document_id, profile_id, kind, ordinal, text, char_count) "
        "VALUES ('c1','d1','p1','resume',1,'t',1)"
    )
    row = conn.execute("SELECT heading_path, content_type FROM chunks WHERE id='c1'").fetchone()
    assert row["heading_path"] == "[]"
    assert row["content_type"] == "paragraph"


def test_new_indexes_exist(conn) -> None:
    migrate(conn)
    idx = index_names(conn)
    assert "idx_documents_workspace_source" in idx
    assert "idx_chunks_document_ordinal" in idx


def test_migration_is_idempotent(conn) -> None:
    assert migrate(conn) == 8
    assert migrate(conn) == 8


def test_integrity_after_migration(conn) -> None:
    migrate(conn)
    check_integrity(conn)
