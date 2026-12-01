from __future__ import annotations

from pathlib import Path

import pytest

from app.core.protocol import dispatch
from app.store import connect, current_version, migrate, table_names

TS = "2026-12-01T00:00:00+08:00"


@pytest.fixture()
def db(tmp_path: Path) -> str:
    path = tmp_path / "smoke.db"
    conn = connect(path)
    migrate(conn)
    conn.close()
    return str(path)


def call(db: str, method: str, params: dict | None = None) -> dict:
    merged = {"dbPath": db}
    if params:
        merged.update(params)
    return dispatch({"id": "1", "method": method, "params": merged})


def test_full_flow_import_interview_report(db: str, tmp_path: Path) -> None:
    ws = call(db, "workspace.save", {"workspace": {"name": "冒烟工作区"}})
    assert ws["ok"], ws
    workspace_id = ws["data"]["workspace"]["id"]

    call(db, "profile.save", {"profile": {"id": workspace_id, "name": "冒烟工作区"}})

    jd = tmp_path / "jd.md"
    jd.write_text("# 岗位\n\n负责后端服务。\n", encoding="utf-8")
    resume = tmp_path / "resume.md"
    resume.write_text("# 简历\n\n## 技能\n\n- Redis\n", encoding="utf-8")

    for path, kind in ((jd, "jd"), (resume, "resume")):
        res = call(db, "doc.ingest", {"workspaceId": workspace_id, "kind": kind, "path": str(path)})
        assert res["ok"], res

    hits = call(db, "retrieval.search", {"workspaceId": workspace_id, "query": "Redis"})
    assert hits["ok"], hits
    assert hits["data"]["chunks"], "检索应命中简历里的 Redis"

    saved = call(
        db,
        "session.save",
        {
            "session": {
                "id": "s-smoke",
                "profileId": workspace_id,
                "workspaceId": workspace_id,
                "preset": "quick",
                "followupLevel": "standard",
                "state": "finished",
                "phase": "closing",
                "plannedTurns": 3,
                "turns": [
                    {
                        "id": "t1",
                        "idx": 1,
                        "questionNo": 1,
                        "phase": "intro",
                        "question": "介绍一下自己",
                        "questionSources": [],
                        "answerSource": "voice",
                        "followupDepth": 0,
                        "skipped": False,
                        "answer": "我是后端工程师",
                        "answerDisplay": "我是后端工程师",
                    }
                ],
                "scores": [
                    {
                        "turnId": "t1",
                        "dimensions": [
                            {
                                "dimension": "technical_depth",
                                "score": 82,
                                "comment": "讲清楚了",
                                "evidence": [
                                    {
                                        "quote": "我是后端工程师",
                                        "source": "candidate",
                                        "sourceRef": "t1",
                                    }
                                ],
                            }
                        ],
                    }
                ],
            }
        },
    )
    assert saved["ok"], saved

    got = call(db, "session.get", {"sessionId": "s-smoke"})
    assert got["ok"], got
    assert got["data"]["session"]["state"] == "finished"
    assert got["data"]["scores"][0]["score"] == 82

    report_payload = {
        "id": "r-smoke",
        "payloadVersion": 1,
        "sessionId": "s-smoke",
        "scenarioSnapshot": {"schemaVersion": "1.0.0", "scenarioId": "x", "version": "1.0.0"},
        "overall": 82,
        "overallAvailable": True,
        "dims": [
            {
                "dimensionId": "technical_depth",
                "name": "技术深度",
                "weight": 1,
                "score": 82,
                "comment": "",
                "valid": True,
            }
        ],
        "turns": [],
        "coverage": {
            "intentCoverage": 1.0,
            "completionRate": 1.0,
            "qaCoverage": None,
            "planned": 1,
            "completed": 1,
            "covered": 0,
            "skipped": 0,
            "invalidated": 0,
            "unfinished": 0,
            "skippedReasons": [],
        },
        "versions": {
            "scoringRules": "1.0.0",
            "engine": "e",
            "prompt": "p",
            "blueprint": "1",
            "scenario": "1.0.0",
        },
        "partial": False,
        "generatedAt": TS,
    }
    rep = call(
        db,
        "report.save",
        {"sessionId": "s-smoke", "status": "ready", "report": report_payload, "md": "# 报告"},
    )
    assert rep["ok"], rep

    view = call(db, "report.get", {"sessionId": "s-smoke"})
    assert view["ok"], view
    assert view["data"]["status"] == "ready"
    assert view["data"]["report"]["intentCoverage"] == 1.0


def test_schema_reaches_expected_version(db: str) -> None:
    conn = connect(db)
    try:
        assert current_version(conn) == 7
        names = set(table_names(conn))
    finally:
        conn.close()

    for expected in (
        "workspaces",
        "scenarios",
        "sessions",
        "turns",
        "turn_scores_v2",
        "question_intents",
        "reports",
        "chunks",
        "chunks_fts",
        "rag_index_meta",
    ):
        assert expected in names, expected


def test_missing_workspace_fails_cleanly(db: str) -> None:
    res = call(db, "session.get", {"sessionId": "nope"})
    assert res["ok"] is False
    assert res["error"]["code"] == "NOT_FOUND"


def test_report_payload_round_trips_as_source_of_truth(db: str, tmp_path: Path) -> None:
    conn = connect(db)
    try:
        conn.execute(
            "INSERT INTO profiles (id, name, created_at, updated_at) VALUES ('p1','x',?,?)", (TS, TS)
        )
        conn.execute("INSERT INTO sessions (id, profile_id, created_at) VALUES ('s1','p1',?)", (TS,))
    finally:
        conn.close()

    payload = {
        "id": "r1",
        "payloadVersion": 1,
        "overallAvailable": False,
        "partial": True,
        "overall": None,
        "coverage": {"intentCoverage": None, "completionRate": None, "qaCoverage": 0.5},
        "turns": [],
        "dims": [],
    }
    call(db, "report.save", {"sessionId": "s1", "status": "ready", "report": payload, "md": ""})

    got = call(db, "report.get", {"sessionId": "s1"})["data"]["report"]
    assert got["payload"]["coverage"]["intentCoverage"] is None
    assert got["intentCoverage"] is None
    assert got["partial"] is True
    assert got["overallAvailable"] is False
