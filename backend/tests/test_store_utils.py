from __future__ import annotations

from pathlib import Path

import pytest

from app.store import connect, migrate
from app.store.rows import pick, to_camel
from app.store.transaction import transaction


@pytest.fixture()
def conn(tmp_path: Path):
    c = connect(tmp_path / "utils.db")
    migrate(c)
    yield c
    c.close()


def test_transaction_commits(conn) -> None:
    with transaction(conn):
        conn.execute("INSERT INTO settings_kv (key, value) VALUES ('k','1')")
    assert conn.execute("SELECT value FROM settings_kv WHERE key='k'").fetchone()[0] == "1"


def test_transaction_rolls_back_on_error(conn) -> None:
    with pytest.raises(RuntimeError):
        with transaction(conn):
            conn.execute("INSERT INTO settings_kv (key, value) VALUES ('k','1')")
            raise RuntimeError("boom")
    assert conn.execute("SELECT COUNT(*) FROM settings_kv").fetchone()[0] == 0


def test_rollback_guard_leaves_connection_usable(conn) -> None:
    try:
        with transaction(conn):
            conn.execute("INSERT INTO settings_kv (key, value) VALUES ('k','1')")
            raise RuntimeError("boom")
    except RuntimeError:
        pass

    with transaction(conn):
        conn.execute("INSERT INTO settings_kv (key, value) VALUES ('k2','2')")
    assert conn.execute("SELECT COUNT(*) FROM settings_kv").fetchone()[0] == 1


def test_to_camel_converts_snake_case(conn) -> None:
    row = conn.execute("SELECT 1 AS session_id, 2 AS followup_depth").fetchone()
    assert to_camel(row) == {"sessionId": 1, "followupDepth": 2}


def test_to_camel_keeps_single_word_keys(conn) -> None:
    row = conn.execute("SELECT 1 AS id, 2 AS phase").fetchone()
    assert to_camel(row) == {"id": 1, "phase": 2}


def test_to_camel_handles_digits(conn) -> None:
    row = conn.execute("SELECT 1 AS turn_scores_v2").fetchone()
    assert to_camel(row) == {"turnScoresV2": 1}


def test_pick_only_returns_declared_columns(conn) -> None:
    row = conn.execute("SELECT 1 AS a, 2 AS b, 3 AS c").fetchone()
    assert pick(row, {"a": "first"}) == {"first": 1}


def test_pick_skips_missing_columns(conn) -> None:
    row = conn.execute("SELECT 1 AS a").fetchone()
    assert pick(row, {"a": "first", "zzz": "nope"}) == {"first": 1}
