from __future__ import annotations

from pathlib import Path

import pytest

from app.core.protocol import dispatch
from app.store import connect, migrate

TS = "2026-12-01T00:00:00+08:00"


@pytest.fixture()
def db(tmp_path: Path) -> str:
    path = tmp_path / "intents.db"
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


def intent(intent_id: str, order: int, **over) -> dict:
    base = {
        "id": intent_id,
        "sessionId": "s1",
        "phase": "intro",
        "dimension": "technical_depth",
        "objective": f"考察 {order}",
        "priority": 3,
        "difficulty": "medium",
        "status": "pending",
        "source": "blueprint",
        "order": order,
    }
    base.update(over)
    return base


def test_save_and_list_intents(db: str) -> None:
    saved = call(db, "intent.save", {"intents": [intent("i1", 1), intent("i2", 2)]})
    assert saved["ok"], saved

    listed = call(db, "intent.list", {"sessionId": "s1"})
    assert listed["ok"], listed
    assert [i["id"] for i in listed["data"]["intents"]] == ["i1", "i2"]


def test_save_is_idempotent(db: str) -> None:
    for _ in range(3):
        res = call(db, "intent.save", {"intents": [intent("i1", 1)]})
        assert res["ok"], res

    conn = connect(db)
    try:
        assert conn.execute("SELECT COUNT(*) FROM question_intents").fetchone()[0] == 1
    finally:
        conn.close()


def test_status_update_is_persisted(db: str) -> None:
    call(db, "intent.save", {"intents": [intent("i1", 1)]})
    res = call(
        db,
        "intent.update",
        {"intentId": "i1", "status": "skipped", "reason": "redundant"},
    )
    assert res["ok"], res

    listed = call(db, "intent.list", {"sessionId": "s1"})
    row = listed["data"]["intents"][0]
    assert row["status"] == "skipped"
    assert row["statusReason"] == "redundant"


def test_unknown_status_is_rejected(db: str) -> None:
    call(db, "intent.save", {"intents": [intent("i1", 1)]})
    res = call(db, "intent.update", {"intentId": "i1", "status": "nonsense"})
    assert res["ok"] is False
    assert res["error"]["code"] == "BAD_PARAMS"


def test_asked_intent_cannot_become_covered_by_answer(db: str) -> None:
    call(db, "intent.save", {"intents": [intent("i1", 1, status="asked")]})
    res = call(
        db,
        "intent.update",
        {"intentId": "i1", "status": "covered_by_answer", "coveredByTurnId": "t1", "evidence": "原文"},
    )
    assert res["ok"] is False
    assert res["error"]["code"] == "BAD_PARAMS"


def test_terminal_intent_cannot_be_revived(db: str) -> None:
    call(db, "intent.save", {"intents": [intent("i1", 1, status="completed")]})
    res = call(db, "intent.update", {"intentId": "i1", "status": "window"})
    assert res["ok"] is False
    assert res["error"]["code"] == "BAD_PARAMS"


def test_covered_by_answer_requires_evidence(db: str) -> None:
    call(db, "intent.save", {"intents": [intent("i1", 1)]})
    res = call(db, "intent.update", {"intentId": "i1", "status": "covered_by_answer"})
    assert res["ok"] is False
    assert res["error"]["code"] == "BAD_PARAMS"


def test_skip_requires_reason(db: str) -> None:
    call(db, "intent.save", {"intents": [intent("i1", 1)]})
    res = call(db, "intent.update", {"intentId": "i1", "status": "skipped"})
    assert res["ok"] is False
    assert res["error"]["code"] == "BAD_PARAMS"


def test_duplicate_sort_order_is_rejected(db: str) -> None:
    res = call(db, "intent.save", {"intents": [intent("i1", 1), intent("i2", 1)]})
    assert res["ok"] is False
