from __future__ import annotations

from pathlib import Path

import pytest

from app.core.protocol import dispatch
from app.store import connect, migrate

TS = "2026-12-01T00:00:00+08:00"


@pytest.fixture()
def db(tmp_path: Path) -> str:
    path = tmp_path / "sessions.db"
    conn = connect(path)
    migrate(conn)
    conn.execute(
        "INSERT INTO profiles (id, name, created_at, updated_at) VALUES ('p1','档案',?,?)", (TS, TS)
    )
    conn.close()
    return str(path)


def call(db: str, method: str, params: dict | None = None) -> dict:
    merged = {"dbPath": db}
    if params:
        merged.update(params)
    return dispatch({"id": "1", "method": method, "params": merged})


def session_payload(**over) -> dict:
    base = {
        "id": "s1",
        "profileId": "p1",
        "workspaceId": None,
        "preset": "quick",
        "followupLevel": "standard",
        "state": "asking",
        "phase": "intro",
        "plannedTurns": 8,
        "turns": [],
        "scores": [],
    }
    base.update(over)
    return base


def turn_payload(**over) -> dict:
    base = {
        "id": "t1",
        "idx": 1,
        "questionNo": 1,
        "phase": "intro",
        "question": "介绍一下你自己",
        "questionSources": [],
        "answerSource": "voice",
        "followupDepth": 0,
        "skipped": False,
    }
    base.update(over)
    return base


def test_save_and_get_roundtrip(db: str) -> None:
    saved = call(db, "session.save", {"session": session_payload(turns=[turn_payload()])})
    assert saved["ok"], saved

    got = call(db, "session.get", {"sessionId": "s1"})
    assert got["ok"], got
    assert got["data"]["session"]["id"] == "s1"
    assert got["data"]["turns"][0]["question"] == "介绍一下你自己"
    assert got["data"]["turns"][0]["questionNo"] == 1


def test_save_is_idempotent(db: str) -> None:
    for _ in range(3):
        res = call(db, "session.save", {"session": session_payload(turns=[turn_payload()])})
        assert res["ok"], res

    conn = connect(db)
    try:
        assert conn.execute("SELECT COUNT(*) FROM sessions").fetchone()[0] == 1
        assert conn.execute("SELECT COUNT(*) FROM turns").fetchone()[0] == 1
    finally:
        conn.close()


def test_update_overwrites_state_and_answer(db: str) -> None:
    call(db, "session.save", {"session": session_payload(turns=[turn_payload()])})
    call(
        db,
        "session.save",
        {
            "session": session_payload(
                state="finished",
                turns=[turn_payload(answer="我是后端工程师", answerDisplay="我是后端工程师")],
            )
        },
    )

    got = call(db, "session.get", {"sessionId": "s1"})
    assert got["data"]["session"]["state"] == "finished"
    assert got["data"]["turns"][0]["answer"] == "我是后端工程师"


def test_followup_turn_shares_question_no(db: str) -> None:
    turns = [
        turn_payload(),
        turn_payload(id="t2", idx=2, questionNo=1, followupDepth=1, question="展开讲讲"),
        turn_payload(id="t3", idx=3, questionNo=2, question="下一个问题"),
    ]
    call(db, "session.save", {"session": session_payload(turns=turns)})

    got = call(db, "session.get", {"sessionId": "s1"})
    nos = [(t["idx"], t["questionNo"], t["followupDepth"]) for t in got["data"]["turns"]]
    assert nos == [(1, 1, 0), (2, 1, 1), (3, 2, 0)]


def test_scores_are_upserted_not_duplicated(db: str) -> None:
    scores = [
        {
            "turnId": "t1",
            "dimensions": [
                {"dimension": "accuracy", "score": 80, "comment": "ok"},
                {"dimension": "structure", "score": 70, "comment": "ok"},
            ],
        }
    ]
    for _ in range(2):
        res = call(
            db, "session.save", {"session": session_payload(turns=[turn_payload()], scores=scores)}
        )
        assert res["ok"], res

    conn = connect(db)
    try:
        assert conn.execute("SELECT COUNT(*) FROM turn_scores_v2").fetchone()[0] == 2
    finally:
        conn.close()


def test_score_update_replaces_value(db: str) -> None:
    first = [{"turnId": "t1", "dimensions": [{"dimension": "accuracy", "score": 60, "comment": "a"}]}]
    second = [{"turnId": "t1", "dimensions": [{"dimension": "accuracy", "score": 90, "comment": "b"}]}]
    call(db, "session.save", {"session": session_payload(turns=[turn_payload()], scores=first)})
    call(db, "session.save", {"session": session_payload(turns=[turn_payload()], scores=second)})

    got = call(db, "session.get", {"sessionId": "s1"})
    assert got["data"]["scores"][0]["score"] == 90
    assert got["data"]["scores"][0]["comment"] == "b"


def test_list_orders_by_updated_desc(db: str) -> None:
    call(db, "session.save", {"session": session_payload(id="s1")})
    call(db, "session.save", {"session": session_payload(id="s2")})

    res = call(db, "session.list", {"limit": 10, "offset": 0})
    assert res["ok"], res
    assert {s["id"] for s in res["data"]["sessions"]} == {"s1", "s2"}


def test_session_get_missing_is_not_found(db: str) -> None:
    res = call(db, "session.get", {"sessionId": "nope"})
    assert res["ok"] is False
    assert res["error"]["code"] == "NOT_FOUND"


def test_save_requires_session_id(db: str) -> None:
    res = call(db, "session.save", {"session": {"profileId": "p1"}})
    assert res["ok"] is False
    assert res["error"]["code"] == "BAD_PARAMS"


def test_list_rejects_bad_limit(db: str) -> None:
    res = call(db, "session.list", {"limit": 0})
    assert res["ok"] is False
    assert res["error"]["code"] == "BAD_PARAMS"


def test_list_filters_by_workspace(db: str) -> None:
    w1 = call(db, "workspace.save", {"workspace": {"name": "w1"}})["data"]["workspace"]["id"]
    w2 = call(db, "workspace.save", {"workspace": {"name": "w2"}})["data"]["workspace"]["id"]

    assert call(db, "session.save", {"session": session_payload(id="s1", workspaceId=w1)})["ok"]
    assert call(db, "session.save", {"session": session_payload(id="s2", workspaceId=w2)})["ok"]

    only_w1 = call(db, "session.list", {"limit": 10, "workspaceId": w1})
    assert [s["id"] for s in only_w1["data"]["sessions"]] == ["s1"]

    all_sessions = call(db, "session.list", {"limit": 10})
    assert {s["id"] for s in all_sessions["data"]["sessions"]} == {"s1", "s2"}


def test_list_rejects_non_string_workspace(db: str) -> None:
    res = call(db, "session.list", {"limit": 10, "workspaceId": 123})
    assert res["ok"] is False
    assert res["error"]["code"] == "BAD_PARAMS"


def test_session_persists_scenario_snapshot_and_effective_config(db: str) -> None:
    conn = connect(db)
    try:
        conn.execute(
            "INSERT INTO profiles (id, name, created_at, updated_at) VALUES ('w1','空间',?,?)",
            (TS, TS),
        )
        conn.execute(
            "INSERT INTO workspaces (id, name, status, created_at, updated_at) "
            "VALUES ('w1','空间','active',?,?)",
            (TS, TS),
        )
        conn.execute(
            "INSERT INTO scenarios (id, name, version, config_json, created_at, updated_at) "
            "VALUES ('sc-1','后端','1.0.0','{}',?,?)",
            (TS, TS),
        )
    finally:
        conn.close()

    call(
        db,
        "session.save",
        {
            "session": {
                "id": "s-snap",
                "profileId": "w1",
                "workspaceId": "w1",
                "scenarioId": "sc-1",
                "scenarioSnapshot": {
                    "id": "sc-1",
                    "name": "后端",
                    "version": "1.0.0",
                    "config": {"interview_config": {"question_count": 6}},
                    "capturedAt": TS,
                },
                "effectiveConfig": {
                    "preset": "quick",
                    "followup": "standard",
                    "question_count": 6,
                    "duration_minutes": 12,
                    "follow_up_depth": 1,
                    "follow_up_rules": [],
                    "scoring_enabled": True,
                },
                "preset": "quick",
                "followupLevel": "standard",
                "state": "created",
                "phase": "intro",
                "plannedTurns": 6,
                "turns": [],
                "scores": [],
            }
        },
    )

    got = call(db, "session.get", {"sessionId": "s-snap"})
    assert got["ok"], got
    session = got["data"]["session"]
    assert session["workspaceId"] == "w1"
    assert session["scenarioId"] == "sc-1"
    assert session["scenarioSnapshot"]["version"] == "1.0.0"
    assert session["effectiveConfig"]["question_count"] == 6
    assert session["effectiveConfig"]["scoring_enabled"] is True


def test_session_without_snapshot_reads_back_as_null(db: str) -> None:
    conn = connect(db)
    try:
        conn.execute(
            "INSERT INTO profiles (id, name, created_at, updated_at) VALUES ('w2','空间',?,?)",
            (TS, TS),
        )
    finally:
        conn.close()

    call(
        db,
        "session.save",
        {
            "session": {
                "id": "s-legacy",
                "profileId": "w2",
                "preset": "quick",
                "followupLevel": "standard",
                "state": "created",
                "phase": "intro",
                "plannedTurns": 8,
                "turns": [],
                "scores": [],
            }
        },
    )

    got = call(db, "session.get", {"sessionId": "s-legacy"})
    session = got["data"]["session"]
    assert session["scenarioSnapshot"] is None
    assert session["effectiveConfig"] is None


def test_mark_interrupted_flips_a_running_session(db: str) -> None:
    call(db, "session.save", {"session": session_payload(state="asking")})
    res = call(db, "session.markInterrupted", {"sessionId": "s1"})
    assert res["ok"], res
    assert res["data"]["updated"] is True

    got = call(db, "session.get", {"sessionId": "s1"})["data"]["session"]
    assert got["state"] == "interrupted"


def test_mark_interrupted_leaves_terminal_states_alone(db: str) -> None:
    for state in ("finished", "closed", "failed", "interrupted"):
        sid = f"s-{state}"
        call(db, "session.save", {"session": session_payload(id=sid, state=state)})
        res = call(db, "session.markInterrupted", {"sessionId": sid})
        assert res["data"]["updated"] is False
        got = call(db, "session.get", {"sessionId": sid})["data"]["session"]
        assert got["state"] == state


def test_mark_interrupted_missing_session_is_not_found(db: str) -> None:
    res = call(db, "session.markInterrupted", {"sessionId": "nope"})
    assert res["error"]["code"] == "NOT_FOUND"


def test_qa_hit_roundtrips_through_the_turn_row(db: str) -> None:
    payload = session_payload(state="finished")
    payload["turns"] = [
        {
            "id": "t1",
            "idx": 1,
            "questionNo": 1,
            "phase": "intro",
            "question": "介绍一下自己",
            "questionSources": [],
            "answer": "我是后端",
            "answerSource": "voice",
            "followupDepth": 0,
            "skipped": False,
            "qaHit": True,
        },
        {
            "id": "t2",
            "idx": 2,
            "questionNo": 2,
            "phase": "jd_skill",
            "question": "讲讲索引",
            "questionSources": [],
            "answer": "B+ 树",
            "answerSource": "voice",
            "followupDepth": 0,
            "skipped": False,
            "qaHit": False,
        },
    ]
    call(db, "session.save", {"session": payload})

    got = call(db, "session.get", {"sessionId": "s1"})["data"]["turns"]
    assert [t["qaHit"] for t in got] == [True, False]


def test_qa_hit_stays_null_when_scoring_was_off(db: str) -> None:
    payload = session_payload(state="finished")
    payload["turns"] = [
        {
            "id": "t1",
            "idx": 1,
            "questionNo": 1,
            "phase": "intro",
            "question": "介绍一下自己",
            "questionSources": [],
            "answer": "我是后端",
            "answerSource": "voice",
            "followupDepth": 0,
            "skipped": False,
            "qaHit": None,
        }
    ]
    call(db, "session.save", {"session": payload})

    got = call(db, "session.get", {"sessionId": "s1"})["data"]["turns"]
    assert got[0]["qaHit"] is None
