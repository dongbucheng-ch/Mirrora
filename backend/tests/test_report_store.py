from __future__ import annotations

from pathlib import Path

import pytest

from app.core.protocol import dispatch
from app.store import connect, migrate

TS = "2026-12-01T00:00:00+08:00"


@pytest.fixture()
def db(tmp_path: Path) -> str:
    path = tmp_path / "reports.db"
    conn = connect(path)
    migrate(conn)
    conn.execute(
        "INSERT INTO profiles (id, name, created_at, updated_at) VALUES ('p1','档案',?,?)", (TS, TS)
    )
    conn.execute("INSERT INTO sessions (id, profile_id, created_at) VALUES ('s1','p1',?)", (TS,))
    conn.close()
    return str(path)


def call(db: str, method: str, params: dict | None = None) -> dict:
    merged = {"dbPath": db}
    if params:
        merged.update(params)
    return dispatch({"id": "1", "method": method, "params": merged})


def payload(**over) -> dict:
    base = {
        "id": "r1",
        "payloadVersion": 1,
        "sessionId": "s1",
        "scenarioSnapshot": {"schemaVersion": "1.0.0", "scenarioId": "x", "version": "1.0.0"},
        "overall": 78.5,
        "overallAvailable": True,
        "dims": [{"dimensionId": "technical_depth", "name": "技术深度", "weight": 1, "score": 78.5, "comment": "", "valid": True}],
        "turns": [],
        "coverage": {
            "intentCoverage": 0.75,
            "completionRate": 0.5,
            "qaCoverage": None,
            "planned": 4,
            "completed": 2,
            "covered": 1,
            "skipped": 1,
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
    base.update(over)
    return base


def test_save_ready_report_derives_projection(db: str) -> None:
    res = call(db, "report.save", {"sessionId": "s1", "status": "ready", "report": payload(), "md": "# h"})
    assert res["ok"], res

    got = call(db, "report.get", {"sessionId": "s1"})
    assert got["ok"], got
    report = got["data"]["report"]
    assert report["intentCoverage"] == 0.75
    assert report["completionRate"] == 0.5
    assert report["payloadVersion"] == 1
    assert report["partial"] is False
    assert report["overallAvailable"] is True


def test_status_lifecycle_is_recorded(db: str) -> None:
    assert call(db, "report.save", {"sessionId": "s1", "status": "pending"})["ok"]
    assert call(db, "report.get", {"sessionId": "s1"})["data"]["status"] == "pending"

    assert call(db, "report.save", {"sessionId": "s1", "status": "generating"})["ok"]
    assert call(db, "report.get", {"sessionId": "s1"})["data"]["status"] == "generating"


def test_failed_status_keeps_error(db: str) -> None:
    call(db, "report.save", {"sessionId": "s1", "status": "failed", "error": "timeout"})
    got = call(db, "report.get", {"sessionId": "s1"})["data"]
    assert got["status"] == "failed"
    assert got["error"] == "timeout"
    assert got["report"] is None


def test_not_applicable_when_scoring_disabled(db: str) -> None:
    call(db, "report.save", {"sessionId": "s1", "status": "not_applicable"})
    got = call(db, "report.get", {"sessionId": "s1"})["data"]
    assert got["status"] == "not_applicable"
    assert got["report"] is None


def test_ready_requires_payload(db: str) -> None:
    res = call(db, "report.save", {"sessionId": "s1", "status": "ready"})
    assert res["ok"] is False
    assert res["error"]["code"] == "BAD_PARAMS"


def test_unknown_status_is_rejected(db: str) -> None:
    res = call(db, "report.save", {"sessionId": "s1", "status": "nonsense"})
    assert res["ok"] is False
    assert res["error"]["code"] == "BAD_PARAMS"


def test_unknown_session_is_not_found(db: str) -> None:
    res = call(db, "report.save", {"sessionId": "nope", "status": "pending"})
    assert res["ok"] is False
    assert res["error"]["code"] == "NOT_FOUND"


def test_repeated_ready_save_updates_single_row(db: str) -> None:
    for score in (70.0, 85.0):
        p = payload(overall=score)
        p["dims"][0]["score"] = score
        assert call(db, "report.save", {"sessionId": "s1", "status": "ready", "report": p, "md": "#"})["ok"]

    conn = connect(db)
    try:
        assert conn.execute("SELECT COUNT(*) FROM reports").fetchone()[0] == 1
        assert conn.execute("SELECT overall FROM reports").fetchone()[0] == 85.0
    finally:
        conn.close()


def test_payload_is_the_source_of_truth(db: str) -> None:
    p = payload()
    call(db, "report.save", {"sessionId": "s1", "status": "ready", "report": p, "md": "#"})
    got = call(db, "report.get", {"sessionId": "s1"})["data"]["report"]
    assert got["payload"]["coverage"]["intentCoverage"] == p["coverage"]["intentCoverage"]
    assert got["intentCoverage"] == p["coverage"]["intentCoverage"]
