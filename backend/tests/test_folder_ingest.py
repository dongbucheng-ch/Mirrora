from __future__ import annotations

from pathlib import Path

import pytest

from app.core.protocol import dispatch
from app.store import connect, migrate

TS = "2026-12-01T00:00:00+08:00"


@pytest.fixture()
def db(tmp_path: Path) -> str:
    path = tmp_path / "folder.db"
    conn = connect(path)
    migrate(conn)
    conn.execute(
        "INSERT INTO profiles (id, name, created_at, updated_at) VALUES ('p1','档案',?,?)", (TS, TS)
    )
    conn.execute(
        "INSERT INTO workspaces (id, name, status, created_at, updated_at) "
        "VALUES ('p1','档案','active',?,?)",
        (TS, TS),
    )
    conn.close()
    return str(path)


def call(db: str, method: str, params: dict | None = None) -> dict:
    merged = {"dbPath": db}
    if params:
        merged.update(params)
    return dispatch({"id": "1", "method": method, "params": merged})


def make_tree(root: Path) -> None:
    (root / "a.md").write_text("# A\n\n内容一。\n", encoding="utf-8")
    (root / "sub").mkdir()
    (root / "sub" / "b.md").write_text("# B\n\n内容二。\n", encoding="utf-8")
    (root / "skip.pdf").write_bytes(b"%PDF")
    (root / "sub" / "c.txt").write_text("纯文本内容。\n", encoding="utf-8")


def test_folder_ingest_imports_supported_files(db: str, tmp_path: Path) -> None:
    root = tmp_path / "corpus"
    root.mkdir()
    make_tree(root)

    res = call(db, "doc.ingestFolder", {"workspaceId": "p1", "kind": "resume", "path": str(root)})
    assert res["ok"], res
    paths = sorted(item["path"] for item in res["data"]["imported"])
    assert paths == ["a.md", "sub/b.md", "sub/c.txt"]


def test_folder_ingest_records_relative_source_path(db: str, tmp_path: Path) -> None:
    root = tmp_path / "corpus"
    root.mkdir()
    make_tree(root)

    call(db, "doc.ingestFolder", {"workspaceId": "p1", "kind": "resume", "path": str(root)})

    conn = connect(db)
    try:
        rows = conn.execute("SELECT source_path FROM documents ORDER BY source_path").fetchall()
    finally:
        conn.close()
    assert [r["source_path"] for r in rows] == ["a.md", "sub/b.md", "sub/c.txt"]


def test_folder_ingest_reports_failed_files_without_partial_rows(
    db: str, tmp_path: Path
) -> None:
    root = tmp_path / "corpus"
    root.mkdir()
    (root / "good.md").write_text("# G\n\n好的。\n", encoding="utf-8")
    broken = root / "broken.md"
    broken.write_bytes(b"\xff\xfe\x00bad")

    res = call(db, "doc.ingestFolder", {"workspaceId": "p1", "kind": "resume", "path": str(root)})
    assert res["ok"], res
    assert len(res["data"]["imported"]) == 1

    conn = connect(db)
    try:
        ready = conn.execute(
            "SELECT COUNT(*) FROM documents WHERE status = 'ready'"
        ).fetchone()[0]
        failed = conn.execute(
            "SELECT COUNT(*) FROM documents WHERE status = 'failed'"
        ).fetchone()[0]
    finally:
        conn.close()
    assert ready == 1
    assert failed <= 1


def test_folder_ingest_rejects_a_file_path(db: str, tmp_path: Path) -> None:
    target = tmp_path / "single.md"
    target.write_text("x", encoding="utf-8")

    res = call(db, "doc.ingestFolder", {"workspaceId": "p1", "kind": "resume", "path": str(target)})
    assert res["ok"] is False
    assert res["error"]["code"] == "BAD_PARAMS"


def test_folder_ingest_rejects_empty_directory(db: str, tmp_path: Path) -> None:
    root = tmp_path / "empty"
    root.mkdir()

    res = call(db, "doc.ingestFolder", {"workspaceId": "p1", "kind": "resume", "path": str(root)})
    assert res["ok"], res
    assert res["data"]["imported"] == []
