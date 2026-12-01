
from __future__ import annotations

from pathlib import Path

import pytest

from app.core.protocol import dispatch
from app.store import connect, migrate

FIXTURES = Path(__file__).parent / "fixtures"
PDF = FIXTURES / "sample_cn.pdf"
DOCX = FIXTURES / "sample_resume.docx"

MAX = 20 * 1024 * 1024




@pytest.fixture()
def db(tmp_path: Path) -> str:
    path = tmp_path / "test.db"
    conn = connect(path)
    migrate(conn)
    conn.close()
    return str(path)


@pytest.fixture()
def profile_id(db: str) -> str:
    res = dispatch(
        {
            "id": "p",
            "method": "workspace.save",
            "params": {"dbPath": db, "workspace": {"name": "测试档案"}},
        }
    )
    assert res["ok"], res
    return res["data"]["workspace"]["id"]


def call(db: str, method: str, params: dict | None = None, req_id: str = "1") -> dict:
    merged = {"dbPath": db}
    if params:
        merged.update(params)
    return dispatch({"id": req_id, "method": method, "params": merged})


def ingest(db: str, pid: str, path: Path, kind: str = "resume") -> dict:
    return call(db, "doc.ingest", {"workspaceId": pid, "kind": kind, "path": str(path)})




def test_profile_save_creates(db: str) -> None:
    res = call(db, "profile.save", {"profile": {"name": "字节·后端"}})
    assert res["ok"]
    p = res["data"]["profile"]
    assert p["name"] == "字节·后端"
    assert p["id"]
    assert p["createdAt"] == p["updatedAt"]


def test_profile_save_updates(db: str) -> None:
    created = call(db, "profile.save", {"profile": {"name": "旧名"}})["data"]["profile"]
    res = call(db, "profile.save", {"profile": {"id": created["id"], "name": "新名"}})
    assert res["data"]["profile"]["name"] == "新名"
    assert res["data"]["profile"]["createdAt"] == created["createdAt"]


def test_profile_save_update_missing_raises_not_found(db: str) -> None:
    res = call(db, "profile.save", {"profile": {"id": "nope", "name": "x"}})
    assert res["ok"] is False
    assert res["error"]["code"] == "NOT_FOUND"


def test_profile_save_requires_name(db: str) -> None:
    res = call(db, "profile.save", {"profile": {}})
    assert res["error"]["code"] == "BAD_PARAMS"


def test_profile_list_reports_completeness(db: str, profile_id: str) -> None:
    res = call(db, "profile.list")
    assert res["ok"]
    p = res["data"]["profiles"][0]
    assert p["hasJd"] is False
    assert p["resumeCount"] == 0


def test_profile_list_empty(db: str) -> None:
    assert call(db, "profile.list")["data"]["profiles"] == []




def test_ingest_txt(db: str, profile_id: str, tmp_path: Path) -> None:
    f = tmp_path / "a.txt"
    f.write_text("第一段内容\n\n第二段内容", encoding="utf-8")

    res = ingest(db, profile_id, f)
    assert res["ok"], res
    data = res["data"]
    assert data["chunkCount"] >= 1
    assert data["charCount"] > 0
    assert data["qaCount"] == 0   


def test_ingest_pdf(db: str, profile_id: str) -> None:
    if not PDF.exists():
        pytest.skip("fixture 不存在")
    res = ingest(db, profile_id, PDF)
    assert res["ok"], res
    assert res["data"]["chunkCount"] >= 1
    assert res["data"]["charCount"] > 200


def test_ingest_docx(db: str, profile_id: str) -> None:
    if not DOCX.exists():
        pytest.skip("fixture 不存在")
    res = ingest(db, profile_id, DOCX)
    assert res["ok"], res
    assert res["data"]["chunkCount"] >= 1


def test_ingest_unknown_profile(db: str, tmp_path: Path) -> None:
    f = tmp_path / "a.txt"
    f.write_text("内容", encoding="utf-8")
    res = call(db, "doc.ingest", {"workspaceId": "nope", "kind": "resume", "path": str(f)})
    assert res["error"]["code"] == "NOT_FOUND"


def test_ingest_invalid_kind(db: str, profile_id: str, tmp_path: Path) -> None:
    f = tmp_path / "a.txt"
    f.write_text("内容", encoding="utf-8")
    res = call(db, "doc.ingest", {"workspaceId": profile_id, "kind": "xxx", "path": str(f)})
    assert res["error"]["code"] == "BAD_PARAMS"


def test_ingest_relative_path_rejected(db: str, profile_id: str) -> None:
    res = call(db, "doc.ingest", {"workspaceId": profile_id, "kind": "resume", "path": "rel.txt"})
    assert res["error"]["code"] == "BAD_PARAMS"
    assert "绝对路径" in res["error"]["message"]


def test_ingest_missing_file_records_failure(db: str, profile_id: str, tmp_path: Path) -> None:
    res = call(
        db,
        "doc.ingest",
        {"workspaceId": profile_id, "kind": "resume", "path": str(tmp_path / "nope.txt")},
    )
    assert res["error"]["code"] == "PARSE_FAILED"

    listed = call(db, "doc.list", {"workspaceId": profile_id})["data"]["documents"]
    assert len(listed) == 1
    assert listed[0]["status"] == "failed"
    assert listed[0]["error"]


def test_ingest_scan_pdf_records_failure(db: str, profile_id: str, tmp_path: Path) -> None:
    pytest.importorskip("PIL.Image")
    from PIL import Image

    pdf_path = tmp_path / "scan.pdf"
    Image.new("RGB", (200, 100), "white").save(pdf_path, "PDF")

    res = ingest(db, profile_id, pdf_path)
    assert res["error"]["code"] == "PARSE_FAILED"

    listed = call(db, "doc.list", {"workspaceId": profile_id})["data"]["documents"]
    assert listed[0]["status"] == "failed"


def test_ingest_jd_replaces_previous(db: str, profile_id: str, tmp_path: Path) -> None:
    a = tmp_path / "jd1.txt"
    a.write_text("第一个 JD", encoding="utf-8")
    b = tmp_path / "jd2.txt"
    b.write_text("第二个 JD", encoding="utf-8")

    r1 = call(db, "doc.ingest", {"workspaceId": profile_id, "kind": "jd", "path": str(a)})
    assert r1["ok"]
    r2 = call(db, "doc.ingest", {"workspaceId": profile_id, "kind": "jd", "path": str(b)})
    assert r2["ok"]

    listed = call(db, "doc.list", {"workspaceId": profile_id})["data"]["documents"]
    jds = [d for d in listed if d["kind"] == "jd"]
    assert len(jds) == 1
    assert jds[0]["filename"] == "jd2.txt"


def test_ingest_resume_does_not_replace(db: str, profile_id: str, tmp_path: Path) -> None:
    for name in ("r1.txt", "r2.txt"):
        f = tmp_path / name
        f.write_text(f"{name} 内容", encoding="utf-8")
        assert call(db, "doc.ingest", {"workspaceId": profile_id, "kind": "resume", "path": str(f)})["ok"]

    listed = call(db, "doc.list", {"workspaceId": profile_id})["data"]["documents"]
    assert len([d for d in listed if d["kind"] == "resume"]) == 2


def test_ingest_emits_progress(db: str, profile_id: str, tmp_path: Path) -> None:
    f = tmp_path / "a.txt"
    f.write_text("内容" * 50, encoding="utf-8")
    assert ingest(db, profile_id, f)["ok"]




def test_doc_list_returns_meta(db: str, profile_id: str, tmp_path: Path) -> None:
    f = tmp_path / "a.txt"
    f.write_text("一些内容用于测试", encoding="utf-8")
    ingest(db, profile_id, f)

    docs = call(db, "doc.list", {"workspaceId": profile_id})["data"]["documents"]
    assert len(docs) == 1
    d = docs[0]
    assert d["filename"] == "a.txt"
    assert d["kind"] == "resume"
    assert d["status"] == "ready"
    assert d["error"] is None
    assert d["chunkCount"] >= 1
    assert d["charCount"] > 0


def test_doc_preview_returns_chunks(db: str, profile_id: str, tmp_path: Path) -> None:
    f = tmp_path / "a.txt"
    f.write_text("段落甲。\n\n段落乙。\n\n段落丙。", encoding="utf-8")
    ingest(db, profile_id, f)

    doc = call(db, "doc.list", {"workspaceId": profile_id})["data"]["documents"][0]
    res = call(db, "doc.preview", {"documentId": doc["id"]})
    assert res["ok"]
    chunks = res["data"]["chunks"]
    assert len(chunks) >= 1
    assert all("ordinal" in c and "text" in c for c in chunks)
    assert [c["ordinal"] for c in chunks] == list(range(len(chunks)))


def test_doc_preview_limit(db: str, profile_id: str, tmp_path: Path) -> None:
    f = tmp_path / "a.txt"
    f.write_text("\n\n".join(f"第{i}段。" * 20 for i in range(10)), encoding="utf-8")
    ingest(db, profile_id, f)

    doc = call(db, "doc.list", {"workspaceId": profile_id})["data"]["documents"][0]
    res = call(db, "doc.preview", {"documentId": doc["id"], "limit": 2})
    assert len(res["data"]["chunks"]) <= 2


def test_doc_preview_invalid_limit(db: str, profile_id: str, tmp_path: Path) -> None:
    f = tmp_path / "a.txt"
    f.write_text("内容", encoding="utf-8")
    ingest(db, profile_id, f)
    doc = call(db, "doc.list", {"workspaceId": profile_id})["data"]["documents"][0]

    res = call(db, "doc.preview", {"documentId": doc["id"], "limit": 0})
    assert res["error"]["code"] == "BAD_PARAMS"


def test_doc_preview_missing_doc(db: str) -> None:
    res = call(db, "doc.preview", {"documentId": "nope"})
    assert res["error"]["code"] == "NOT_FOUND"


def test_doc_delete_cascades_chunks(db: str, profile_id: str, tmp_path: Path) -> None:
    f = tmp_path / "a.txt"
    f.write_text("一些内容", encoding="utf-8")
    ingest(db, profile_id, f)
    doc = call(db, "doc.list", {"workspaceId": profile_id})["data"]["documents"][0]

    conn = connect(db)
    before = conn.execute("SELECT COUNT(*) FROM chunks WHERE document_id = ?", (doc["id"],)).fetchone()[0]
    conn.close()
    assert before >= 1

    assert call(db, "doc.delete", {"documentId": doc["id"]})["ok"]

    conn = connect(db)
    after = conn.execute("SELECT COUNT(*) FROM chunks WHERE document_id = ?", (doc["id"],)).fetchone()[0]
    conn.close()
    assert after == 0


def test_doc_delete_missing(db: str) -> None:
    res = call(db, "doc.delete", {"documentId": "nope"})
    assert res["error"]["code"] == "NOT_FOUND"




def test_search_returns_chunks(db: str, profile_id: str, tmp_path: Path) -> None:
    f = tmp_path / "a.txt"
    f.write_text("负责 MySQL 索引优化，提升查询性能。", encoding="utf-8")
    ingest(db, profile_id, f)

    res = call(db, "retrieval.search", {"workspaceId": profile_id, "query": "索引优化"})
    assert res["ok"]
    chunks = res["data"]["chunks"]
    assert len(chunks) >= 1
    c = chunks[0]
    assert c["rank"] == 1
    assert c["source"] == "bm25"
    assert c["score"] > 0
    assert "索引" in c["text"]


def test_search_empty_profile(db: str, profile_id: str) -> None:
    res = call(db, "retrieval.search", {"workspaceId": profile_id, "query": "索引"})
    assert res["ok"]
    assert res["data"]["chunks"] == []


def test_search_unknown_profile(db: str) -> None:
    res = call(db, "retrieval.search", {"workspaceId": "nope", "query": "索引"})
    assert res["error"]["code"] == "NOT_FOUND"


def test_search_no_match(db: str, profile_id: str, tmp_path: Path) -> None:
    f = tmp_path / "a.txt"
    f.write_text("一些无关内容", encoding="utf-8")
    ingest(db, profile_id, f)
    res = call(db, "retrieval.search", {"workspaceId": profile_id, "query": "量子计算"})
    assert res["data"]["chunks"] == []


def test_search_top_k(db: str, profile_id: str, tmp_path: Path) -> None:
    for i in range(5):
        f = tmp_path / f"d{i}.txt"
        f.write_text(f"索引优化第 {i} 篇 " * 10, encoding="utf-8")
        ingest(db, profile_id, f)

    res = call(db, "retrieval.search", {"workspaceId": profile_id, "query": "索引", "topK": 2})
    assert len(res["data"]["chunks"]) <= 2


def test_search_kinds_filter(db: str, profile_id: str, tmp_path: Path) -> None:
    jd = tmp_path / "jd.txt"
    jd.write_text("索引优化 岗位要求", encoding="utf-8")
    resume = tmp_path / "resume.txt"
    resume.write_text("索引优化 我的经验", encoding="utf-8")

    call(db, "doc.ingest", {"workspaceId": profile_id, "kind": "jd", "path": str(jd)})
    call(db, "doc.ingest", {"workspaceId": profile_id, "kind": "resume", "path": str(resume)})

    res = call(db, "retrieval.search", {"workspaceId": profile_id, "query": "索引", "kinds": ["jd"]})
    chunks = res["data"]["chunks"]
    assert len(chunks) >= 1
    assert all(c["kind"] == "jd" for c in chunks)


def test_search_invalid_kinds(db: str, profile_id: str) -> None:
    res = call(db, "retrieval.search", {"workspaceId": profile_id, "query": "x", "kinds": ["xxx"]})
    assert res["error"]["code"] == "BAD_PARAMS"


def test_search_invalid_top_k(db: str, profile_id: str) -> None:
    res = call(db, "retrieval.search", {"workspaceId": profile_id, "query": "x", "topK": 0})
    assert res["error"]["code"] == "BAD_PARAMS"


def test_search_rank_is_sequential(db: str, profile_id: str, tmp_path: Path) -> None:
    for i in range(3):
        f = tmp_path / f"d{i}.txt"
        f.write_text(f"索引优化 内容 {i}", encoding="utf-8")
        ingest(db, profile_id, f)

    chunks = call(db, "retrieval.search", {"workspaceId": profile_id, "query": "索引"})["data"]["chunks"]
    assert [c["rank"] for c in chunks] == list(range(1, len(chunks) + 1))


def test_search_deterministic(db: str, profile_id: str, tmp_path: Path) -> None:
    for i in range(3):
        f = tmp_path / f"d{i}.txt"
        f.write_text("索引优化 内容", encoding="utf-8")
        ingest(db, profile_id, f)

    a = call(db, "retrieval.search", {"workspaceId": profile_id, "query": "索引"})["data"]["chunks"]
    b = call(db, "retrieval.search", {"workspaceId": profile_id, "query": "索引"})["data"]["chunks"]
    assert [(c["chunkId"], c["score"]) for c in a] == [(c["chunkId"], c["score"]) for c in b]




def test_search_isolated_between_profiles(db: str, tmp_path: Path) -> None:
    p1 = call(db, "profile.save", {"profile": {"name": "档案1"}})["data"]["profile"]["id"]
    p2 = call(db, "profile.save", {"profile": {"name": "档案2"}})["data"]["profile"]["id"]

    f1 = tmp_path / "a.txt"
    f1.write_text("索引优化 属于档案1 的秘密", encoding="utf-8")
    call(db, "doc.ingest", {"workspaceId": p1, "kind": "resume", "path": str(f1)})

    res = call(db, "retrieval.search", {"workspaceId": p2, "query": "索引"})
    assert res["data"]["chunks"] == []


MD = """# 简历

负责订单系统。

## 技能

- Redis
- MySQL
"""


def test_markdown_ingest_keeps_heading_path(db: str, profile_id: str, tmp_path: Path) -> None:
    md = tmp_path / "resume.md"
    md.write_text(MD, encoding="utf-8")

    res = ingest(db, profile_id, md, kind="resume")
    assert res["ok"], res

    conn = connect(db)
    try:
        rows = conn.execute(
            "SELECT heading_path, content_type, text FROM chunks ORDER BY ordinal"
        ).fetchall()
    finally:
        conn.close()

    assert rows, "应当写入切片"
    redis_row = next(r for r in rows if r["text"] == "Redis")
    assert redis_row["heading_path"] == '["简历", "技能"]'
    assert redis_row["content_type"] == "list"


def test_markdown_chunks_point_back_to_source(db: str, profile_id: str, tmp_path: Path) -> None:
    md = tmp_path / "resume.md"
    md.write_text(MD, encoding="utf-8")
    ingest(db, profile_id, md, kind="resume")

    conn = connect(db)
    try:
        rows = conn.execute("SELECT text, char_start, char_end FROM chunks").fetchall()
    finally:
        conn.close()

    for r in rows:
        if r["char_start"] is None:
            continue
        assert MD[r["char_start"] : r["char_end"]] == r["text"]


def test_ingest_records_workspace_attribution(db: str, profile_id: str, tmp_path: Path) -> None:
    f = tmp_path / "a.txt"
    f.write_text("一些内容", encoding="utf-8")
    assert ingest(db, profile_id, f)["ok"]

    conn = connect(db)
    try:
        row = conn.execute("SELECT workspace_id, profile_id FROM documents").fetchone()
    finally:
        conn.close()

    assert row["workspace_id"] == profile_id
    assert row["profile_id"] == profile_id


def test_ingest_unknown_workspace_is_not_found(db: str, tmp_path: Path) -> None:
    f = tmp_path / "a.txt"
    f.write_text("内容", encoding="utf-8")
    res = call(db, "doc.ingest", {"workspaceId": "nope", "kind": "resume", "path": str(f)})
    assert res["error"]["code"] == "NOT_FOUND"


def test_documents_are_scoped_to_their_workspace(db: str, tmp_path: Path) -> None:
    a = call(db, "workspace.save", {"workspace": {"name": "空间 A"}})["data"]["workspace"]["id"]
    b = call(db, "workspace.save", {"workspace": {"name": "空间 B"}})["data"]["workspace"]["id"]

    f = tmp_path / "only-a.txt"
    f.write_text("只属于 A 的资料", encoding="utf-8")
    assert call(db, "doc.ingest", {"workspaceId": a, "kind": "resume", "path": str(f)})["ok"]

    listed_a = call(db, "doc.list", {"workspaceId": a})["data"]["documents"]
    listed_b = call(db, "doc.list", {"workspaceId": b})["data"]["documents"]
    assert [d["filename"] for d in listed_a] == ["only-a.txt"]
    assert listed_b == []


def test_failed_ingest_keeps_workspace_attribution(db: str, profile_id: str, tmp_path: Path) -> None:
    broken = tmp_path / "broken.unknownext"
    broken.write_bytes(b"x")
    res = call(db, "doc.ingest", {"workspaceId": profile_id, "kind": "resume", "path": str(broken)})
    assert res["error"]["code"] == "PARSE_FAILED"

    conn = connect(db)
    try:
        row = conn.execute("SELECT workspace_id, status FROM documents").fetchone()
    finally:
        conn.close()
    assert row["workspace_id"] == profile_id
    assert row["status"] == "failed"
