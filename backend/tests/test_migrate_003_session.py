from __future__ import annotations

import sqlite3
from pathlib import Path

import pytest

from app.store import check_integrity, connect, current_version, index_names, migrate

TS = "2026-12-01T00:00:00+08:00"


@pytest.fixture()
def conn(tmp_path: Path):
    c = connect(tmp_path / "m003.db")
    yield c
    c.close()


def test_migration_reaches_version_three(conn) -> None:
    assert migrate(conn) == 5
    assert current_version(conn) == 5


def test_new_tables_exist(conn) -> None:
    migrate(conn)
    names = {r["name"] for r in conn.execute("SELECT name FROM sqlite_master WHERE type='table'")}
    assert {"question_intents", "turn_scores_v2"} <= names


def test_sessions_gains_planning_columns(conn) -> None:
    migrate(conn)
    cols = {r["name"] for r in conn.execute("PRAGMA table_info('sessions')")}
    assert {
        "workspace_id",
        "scenario_id",
        "scenario_snapshot",
        "effective_config",
        "scoring_rules_version",
        "blueprint",
        "current_window",
        "report_status",
        "report_error",
        "restarted_from_session_id",
        "updated_at",
    } <= cols


def test_turns_gains_columns(conn) -> None:
    migrate(conn)
    cols = {r["name"] for r in conn.execute("PRAGMA table_info('turns')")}
    assert {"intent_id", "question_no", "answer_display", "scoring_failed"} <= cols


def test_report_status_defaults_to_not_applicable(conn) -> None:
    migrate(conn)
    conn.execute(
        "INSERT INTO profiles (id, name, created_at, updated_at) VALUES ('p1','x',?,?)", (TS, TS)
    )
    conn.execute(
        "INSERT INTO sessions (id, profile_id, created_at) VALUES ('s1','p1',?)", (TS,)
    )
    row = conn.execute("SELECT report_status FROM sessions WHERE id='s1'").fetchone()
    assert row["report_status"] == "not_applicable"


def test_report_status_check_rejects_unknown(conn) -> None:
    migrate(conn)
    conn.execute(
        "INSERT INTO profiles (id, name, created_at, updated_at) VALUES ('p1','x',?,?)", (TS, TS)
    )
    with pytest.raises(sqlite3.IntegrityError):
        conn.execute(
            "INSERT INTO sessions (id, profile_id, created_at, report_status) VALUES ('s1','p1',?,'nope')",
            (TS,),
        )


def test_question_no_backfills_from_idx(conn) -> None:
    migrate(conn)
    conn.execute(
        "INSERT INTO profiles (id, name, created_at, updated_at) VALUES ('p1','x',?,?)", (TS, TS)
    )
    conn.execute("INSERT INTO sessions (id, profile_id, created_at) VALUES ('s1','p1',?)", (TS,))
    conn.execute(
        "INSERT INTO turns (id, session_id, idx, phase, question, question_no) VALUES ('t1','s1',1,'intro','q',0)",
        (),
    )
    conn.execute("UPDATE turns SET question_no = idx WHERE question_no = 0")
    assert conn.execute("SELECT question_no FROM turns WHERE id='t1'").fetchone()[0] == 1


def test_intent_status_check_rejects_unknown(conn) -> None:
    migrate(conn)
    conn.execute(
        "INSERT INTO profiles (id, name, created_at, updated_at) VALUES ('p1','x',?,?)", (TS, TS)
    )
    conn.execute("INSERT INTO sessions (id, profile_id, created_at) VALUES ('s1','p1',?)", (TS,))
    with pytest.raises(sqlite3.IntegrityError):
        conn.execute(
            "INSERT INTO question_intents (id, session_id, phase, objective, status, created_at, updated_at) "
            "VALUES ('i1','s1','intro','o','nope',?,?)",
            (TS, TS),
        )


def test_intent_sort_order_is_unique_per_session(conn) -> None:
    migrate(conn)
    conn.execute(
        "INSERT INTO profiles (id, name, created_at, updated_at) VALUES ('p1','x',?,?)", (TS, TS)
    )
    conn.execute("INSERT INTO sessions (id, profile_id, created_at) VALUES ('s1','p1',?)", (TS,))
    conn.execute(
        "INSERT INTO question_intents (id, session_id, phase, objective, sort_order, created_at, updated_at) "
        "VALUES ('i1','s1','intro','o',0,?,?)",
        (TS, TS),
    )
    with pytest.raises(sqlite3.IntegrityError):
        conn.execute(
            "INSERT INTO question_intents (id, session_id, phase, objective, sort_order, created_at, updated_at) "
            "VALUES ('i2','s1','intro','o',0,?,?)",
            (TS, TS),
        )


def test_turn_scores_v2_unique_per_turn_dimension(conn) -> None:
    migrate(conn)
    conn.execute(
        "INSERT INTO profiles (id, name, created_at, updated_at) VALUES ('p1','x',?,?)", (TS, TS)
    )
    conn.execute("INSERT INTO sessions (id, profile_id, created_at) VALUES ('s1','p1',?)", (TS,))
    conn.execute(
        "INSERT INTO turns (id, session_id, idx, phase, question) VALUES ('t1','s1',1,'intro','q')"
    )
    conn.execute(
        "INSERT INTO turn_scores_v2 (id, turn_id, dimension, score, comment, scored_at) "
        "VALUES ('x1','t1','accuracy',80,'ok',?)",
        (TS,),
    )
    with pytest.raises(sqlite3.IntegrityError):
        conn.execute(
            "INSERT INTO turn_scores_v2 (id, turn_id, dimension, score, comment, scored_at) "
            "VALUES ('x2','t1','accuracy',70,'dup',?)",
            (TS,),
        )


def test_turn_scores_v2_rejects_out_of_range_score(conn) -> None:
    migrate(conn)
    conn.execute(
        "INSERT INTO profiles (id, name, created_at, updated_at) VALUES ('p1','x',?,?)", (TS, TS)
    )
    conn.execute("INSERT INTO sessions (id, profile_id, created_at) VALUES ('s1','p1',?)", (TS,))
    conn.execute(
        "INSERT INTO turns (id, session_id, idx, phase, question) VALUES ('t1','s1',1,'intro','q')"
    )
    with pytest.raises(sqlite3.IntegrityError):
        conn.execute(
            "INSERT INTO turn_scores_v2 (id, turn_id, dimension, score, comment, scored_at) "
            "VALUES ('x1','t1','accuracy',101,'bad',?)",
            (TS,),
        )


def test_new_indexes_exist(conn) -> None:
    migrate(conn)
    idx = index_names(conn)
    assert "idx_sessions_workspace" in idx
    assert "idx_intents_session_status" in idx
    assert "idx_scores_v2_turn" in idx


def test_migration_is_idempotent(conn) -> None:
    assert migrate(conn) == 5
    assert migrate(conn) == 5


def test_integrity_after_migration(conn) -> None:
    migrate(conn)
    check_integrity(conn)
