from __future__ import annotations

import sqlite3
from pathlib import Path

import pytest

from app.core.protocol import dispatch
from app.store import connect, migrate

TS = "2026-12-01T00:00:00+08:00"

MD = """# 后端技能

精通 Redis 缓存设计与 MySQL 索引优化。

## 项目

把接口 RT 从 800ms 降到 120ms。

## 工具

C++ 与 .NET 都有涉猎。
"""


@pytest.fixture()
def db(tmp_path: Path) -> str:
    path = tmp_path / "rag.db"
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


def ingest_md(db: str, tmp_path: Path, text: str = MD, name: str = "skills.md") -> None:
    md = tmp_path / name
    md.write_text(text, encoding="utf-8")
    res = call(db, "doc.ingest", {"workspaceId": "p1", "kind": "resume", "path": str(md)})
    assert res["ok"], res


def search(db: str, query: str, **over) -> list[dict]:
    params = {"workspaceId": "p1", "query": query}
    params.update(over)
    res = call(db, "retrieval.search", params)
    assert res["ok"], res
    return res["data"]["chunks"]


def test_migration_creates_fts_tables(db: str) -> None:
    conn = connect(db)
    try:
        names = {
            r["name"] for r in conn.execute("SELECT name FROM sqlite_master WHERE type='table'")
        }
    finally:
        conn.close()
    assert "chunks_fts" in names
    assert "rag_index_meta" in names


def test_ingest_populates_fts(db: str, tmp_path: Path) -> None:
    ingest_md(db, tmp_path)
    conn = connect(db)
    try:
        count = conn.execute("SELECT COUNT(*) FROM chunks_fts").fetchone()[0]
    finally:
        conn.close()
    assert count > 0


def test_chinese_query_hits(db: str, tmp_path: Path) -> None:
    ingest_md(db, tmp_path)
    hits = search(db, "缓存")
    assert hits, "应当命中中文关键词"
    assert any("Redis" in h["text"] for h in hits)


def test_result_carries_source_trace(db: str, tmp_path: Path) -> None:
    ingest_md(db, tmp_path)
    hit = search(db, "缓存")[0]
    assert hit["chunkId"]
    assert hit["sourcePath"] == "skills.md"
    assert isinstance(hit["headingPath"], list)


def test_title_match_ranks_first(db: str, tmp_path: Path) -> None:
    ingest_md(db, tmp_path)
    hits = search(db, "后端技能")
    assert hits
    assert "后端技能" in hits[0]["headingPath"] or hits[0]["text"] == "后端技能"


def test_special_characters_do_not_raise(db: str, tmp_path: Path) -> None:
    ingest_md(db, tmp_path)
    for query in ("C++", ".NET", "3.5"):
        hits = search(db, query)
        assert isinstance(hits, list)


def test_reingest_does_not_duplicate_fts_rows(db: str, tmp_path: Path) -> None:
    ingest_md(db, tmp_path)
    conn = connect(db)
    try:
        first = conn.execute("SELECT COUNT(*) FROM chunks_fts").fetchone()[0]
    finally:
        conn.close()

    ingest_md(db, tmp_path)
    conn = connect(db)
    try:
        second = conn.execute("SELECT COUNT(*) FROM chunks_fts").fetchone()[0]
    finally:
        conn.close()

    assert second == first


def test_doc_delete_removes_fts_rows(db: str, tmp_path: Path) -> None:
    ingest_md(db, tmp_path)
    conn = connect(db)
    try:
        doc_id = conn.execute("SELECT id FROM documents LIMIT 1").fetchone()["id"]
    finally:
        conn.close()

    assert call(db, "doc.delete", {"documentId": doc_id})["ok"]

    conn = connect(db)
    try:
        assert conn.execute("SELECT COUNT(*) FROM chunks_fts").fetchone()[0] == 0
    finally:
        conn.close()


def test_index_meta_reports_ready(db: str, tmp_path: Path) -> None:
    ingest_md(db, tmp_path)
    conn = connect(db)
    try:
        row = conn.execute("SELECT status FROM rag_index_meta WHERE profile_id='p1'").fetchone()
    finally:
        conn.close()
    assert row is not None
    assert row["status"] == "ready"


def test_empty_query_returns_empty_list(db: str, tmp_path: Path) -> None:
    ingest_md(db, tmp_path)
    assert search(db, "   ") == []


def test_unknown_profile_is_not_found(db: str) -> None:
    res = call(db, "retrieval.search", {"workspaceId": "nope", "query": "x"})
    assert res["ok"] is False
    assert res["error"]["code"] == "NOT_FOUND"


def test_fts5_is_available_in_this_build() -> None:
    from app.rag.selfcheck import assert_fts5, has_fts5

    conn = sqlite3.connect(":memory:")
    try:
        assert has_fts5(conn) is True
        assert_fts5(conn)
    finally:
        conn.close()


def test_selfcheck_reports_missing_fts5() -> None:
    from app.rag.selfcheck import assert_fts5_options

    with pytest.raises(RuntimeError, match="FTS5"):
        assert_fts5_options(["ENABLE_JSON1", "THREADSAFE=1"])


def test_selfcheck_accepts_fts5_option() -> None:
    from app.rag.selfcheck import assert_fts5_options

    assert_fts5_options(["ENABLE_FTS5"]) is None


def test_search_filters_by_kind(db: str, tmp_path: Path) -> None:
    ingest_md(db, tmp_path)
    hits = search(db, "缓存", kinds=["qa"])
    assert hits == []


def test_search_respects_top_k(db: str, tmp_path: Path) -> None:
    ingest_md(db, tmp_path)
    hits = search(db, "缓存", topK=1)
    assert len(hits) <= 1


def test_fuse_prefers_chunks_found_by_both_routes() -> None:
    from app.rag.search import fuse

    fused = fuse([[("a", -1.0), ("b", -2.0)], [("a", -1.5)]])
    assert fused[0][0] == "a"


def test_fuse_breaks_ties_by_chunk_id() -> None:
    from app.rag.search import fuse

    fused = fuse([[("b", -1.0)], [("a", -1.0)]])
    assert [c for c, _ in fused] == ["a", "b"]


def test_escape_query_drops_special_characters() -> None:
    from app.rag.fts import escape_query

    assert escape_query("   ") == ""
    assert escape_query("C++") != ""


def test_escape_query_produces_quoted_tokens() -> None:
    from app.rag.fts import escape_query

    assert '"' in escape_query("Redis 缓存")


def test_meta_records_chunk_count(db: str, tmp_path: Path) -> None:
    ingest_md(db, tmp_path)
    conn = connect(db)
    try:
        row = conn.execute(
            "SELECT chunk_count FROM rag_index_meta WHERE profile_id='p1'"
        ).fetchone()
    finally:
        conn.close()
    assert row["chunk_count"] > 0


def test_reindex_after_delete_keeps_meta_consistent(db: str, tmp_path: Path) -> None:
    ingest_md(db, tmp_path)
    conn = connect(db)
    try:
        doc_id = conn.execute("SELECT id FROM documents LIMIT 1").fetchone()["id"]
    finally:
        conn.close()

    call(db, "doc.delete", {"documentId": doc_id})
    ingest_md(db, tmp_path)

    conn = connect(db)
    try:
        chunks = conn.execute("SELECT COUNT(*) FROM chunks_fts").fetchone()[0]
        meta = conn.execute(
            "SELECT chunk_count FROM rag_index_meta WHERE profile_id='p1'"
        ).fetchone()
    finally:
        conn.close()
    assert chunks > 0
    assert meta["chunk_count"] == chunks


def test_fts_rank_returns_empty_for_blank_query(db: str) -> None:
    from app.rag.search import fts_rank

    conn = connect(db)
    try:
        assert fts_rank(conn, profile_id="p1", query="   ", limit=5) == []
    finally:
        conn.close()


def test_fts_rank_converts_lock_errors(db: str) -> None:
    from app.core.errors import DbLocked
    from app.rag.search import fts_rank

    class Locked:
        def execute(self, *args, **kwargs):
            raise sqlite3.OperationalError("database is locked")

    with pytest.raises(DbLocked):
        fts_rank(Locked(), profile_id="p1", query="缓存", limit=5)


def test_fts_rank_swallows_unrelated_sql_errors(db: str) -> None:
    from app.rag.search import fts_rank

    class Broken:
        def execute(self, *args, **kwargs):
            raise sqlite3.OperationalError("no such column")

    assert fts_rank(Broken(), profile_id="p1", query="缓存", limit=5) == []


def test_load_chunk_details_empty_input(db: str) -> None:
    from app.rag.search import load_chunk_details

    conn = connect(db)
    try:
        assert load_chunk_details(conn, []) == {}
    finally:
        conn.close()


def test_load_chunk_details_survives_bad_heading_json(db: str, tmp_path: Path) -> None:
    from app.rag.search import load_chunk_details

    ingest_md(db, tmp_path)
    conn = connect(db)
    try:
        chunk_id = conn.execute("SELECT id FROM chunks LIMIT 1").fetchone()["id"]
        conn.execute("UPDATE chunks SET heading_path = 'not-json' WHERE id = ?", (chunk_id,))
        details = load_chunk_details(conn, [chunk_id])
    finally:
        conn.close()
    assert details[chunk_id]["headingPath"] == []


def test_drop_profile_clears_only_that_profile(db: str, tmp_path: Path) -> None:
    from app.rag.fts import drop_profile

    ingest_md(db, tmp_path)
    conn = connect(db)
    try:
        drop_profile(conn, "p1")
        assert conn.execute("SELECT COUNT(*) FROM chunks_fts").fetchone()[0] == 0
    finally:
        conn.close()


def test_set_meta_records_failed_status(db: str) -> None:
    from app.rag.fts import set_meta

    conn = connect(db)
    try:
        set_meta(conn, profile_id="p1", status="failed", chunk_count=0, ts=TS, error="boom")
        row = conn.execute("SELECT status, error FROM rag_index_meta WHERE profile_id='p1'").fetchone()
    finally:
        conn.close()
    assert row["status"] == "failed"
    assert row["error"] == "boom"
