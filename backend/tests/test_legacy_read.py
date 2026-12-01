from __future__ import annotations

from pathlib import Path

import pytest

from app.core.protocol import dispatch
from app.store import connect, migrate

TS = "2026-12-01T00:00:00+08:00"


@pytest.fixture()
def db(tmp_path: Path) -> str:
    path = tmp_path / "legacy.db"
    conn = connect(path)
    migrate(conn)
    conn.execute(
        "INSERT INTO profiles (id, name, created_at, updated_at) VALUES ('p1','老档案',?,?)", (TS, TS)
    )
    conn.close()
    return str(path)


def call(db: str, method: str, params: dict | None = None) -> dict:
    merged = {"dbPath": db}
    if params:
        merged.update(params)
    return dispatch({"id": "1", "method": method, "params": merged})


def seed_legacy_session(conn, state: str = "aborted", session_id: str = "old1") -> None:
    conn.execute(
        "INSERT INTO sessions (id, profile_id, state, created_at) VALUES (?,?,?,?)",
        (session_id, "p1", state, TS),
    )


def test_aborted_session_reads_back_unchanged(db: str) -> None:
    conn = connect(db)
    try:
        seed_legacy_session(conn, "aborted")
    finally:
        conn.close()

    got = call(db, "session.get", {"sessionId": "old1"})
    assert got["ok"], got
    assert got["data"]["session"]["state"] == "aborted"
    assert got["data"]["session"]["legacy"] is True


def test_live_state_is_not_marked_legacy(db: str) -> None:
    conn = connect(db)
    try:
        seed_legacy_session(conn, "finished", "new1")
    finally:
        conn.close()

    got = call(db, "session.get", {"sessionId": "new1"})
    assert got["data"]["session"]["legacy"] is False


def test_legacy_read_does_not_rewrite_state(db: str) -> None:
    conn = connect(db)
    try:
        seed_legacy_session(conn, "aborted")
    finally:
        conn.close()

    call(db, "session.get", {"sessionId": "old1"})

    conn = connect(db)
    try:
        row = conn.execute("SELECT state FROM sessions WHERE id='old1'").fetchone()
    finally:
        conn.close()
    assert row["state"] == "aborted"


def test_legacy_scores_are_read_only_and_not_converted(db: str) -> None:
    conn = connect(db)
    try:
        conn.execute(
            "INSERT INTO sessions (id, profile_id, state, created_at) VALUES ('s1','p1','finished',?)",
            (TS,),
        )
        conn.execute(
            "INSERT INTO turns (id, session_id, idx, phase, question) VALUES ('t1','s1',1,'intro','q')"
        )
        conn.execute(
            "INSERT INTO turn_scores (id, turn_id, dimension, score, comment, scored_at) "
            "VALUES ('o1','t1','accuracy',4,'历史',?)",
            (TS,),
        )
    finally:
        conn.close()

    got = call(db, "session.get", {"sessionId": "s1"})
    assert got["ok"], got
    assert got["data"]["scores"] == []
    assert got["data"]["legacyScores"][0]["score"] == 4
    assert got["data"]["legacyScores"][0]["model"] == "legacy"


def test_legacy_scores_are_not_rewritten_on_read(db: str) -> None:
    conn = connect(db)
    try:
        conn.execute(
            "INSERT INTO sessions (id, profile_id, state, created_at) VALUES ('s1','p1','finished',?)",
            (TS,),
        )
        conn.execute(
            "INSERT INTO turns (id, session_id, idx, phase, question) VALUES ('t1','s1',1,'intro','q')"
        )
        conn.execute(
            "INSERT INTO turn_scores (id, turn_id, dimension, score, comment, scored_at) "
            "VALUES ('o1','t1','accuracy',4,'历史',?)",
            (TS,),
        )
    finally:
        conn.close()

    call(db, "session.get", {"sessionId": "s1"})

    conn = connect(db)
    try:
        assert conn.execute("SELECT COUNT(*) FROM turn_scores").fetchone()[0] == 1
        assert conn.execute("SELECT COUNT(*) FROM turn_scores_v2").fetchone()[0] == 0
        assert conn.execute("SELECT score FROM turn_scores WHERE id='o1'").fetchone()[0] == 4
    finally:
        conn.close()


def test_unassigned_documents_are_listed_as_unattached(db: str) -> None:
    conn = connect(db)
    try:
        conn.execute(
            "INSERT INTO documents (id, profile_id, kind, filename, bytes, created_at, status) "
            "VALUES ('d1','p1','resume','old.md',10,?,'ready')",
            (TS,),
        )
    finally:
        conn.close()

    res = call(db, "doc.list", {"workspaceId": "p1"})
    assert res["ok"], res
    doc = res["data"]["documents"][0]
    assert doc["workspaceId"] is None
    assert doc["unattached"] is True


def test_attached_document_is_not_marked_unattached(db: str) -> None:
    conn = connect(db)
    try:
        conn.execute(
            "INSERT INTO workspaces (id, name, status, created_at, updated_at) VALUES ('w1','ws','active',?,?)",
            (TS, TS),
        )
        conn.execute(
            "INSERT INTO documents (id, profile_id, workspace_id, kind, filename, bytes, created_at, status) "
            "VALUES ('d1','p1','w1','resume','new.md',10,?,'ready')",
            (TS,),
        )
    finally:
        conn.close()

    conn = connect(db)
    try:
        conn.execute(
            "INSERT INTO profiles (id, name, created_at, updated_at) VALUES ('p2','x',?,?)",
            (TS, TS),
        )
        conn.execute(
            "INSERT INTO documents (id, profile_id, workspace_id, kind, filename, bytes, created_at, status) "
            "VALUES ('d2','p2','w1','resume','mine.md',10,?,'ready')",
            (TS,),
        )
    finally:
        conn.close()

    res = call(db, "doc.list", {"workspaceId": "w1"})
    doc = res["data"]["documents"][0]
    assert doc["workspaceId"] == "w1"
    assert doc["unattached"] is False


def test_legacy_session_list_includes_aborted(db: str) -> None:
    conn = connect(db)
    try:
        seed_legacy_session(conn, "aborted", "old1")
        seed_legacy_session(conn, "finished", "new1")
    finally:
        conn.close()

    res = call(db, "session.list", {"limit": 10})
    ids = {s["id"] for s in res["data"]["sessions"]}
    assert ids == {"old1", "new1"}
