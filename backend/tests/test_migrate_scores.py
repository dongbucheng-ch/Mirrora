from __future__ import annotations

from pathlib import Path

import pytest

from app.store import check_integrity, connect, index_names, migrate

TS = "2026-12-01T00:00:00+08:00"


@pytest.fixture()
def conn(tmp_path: Path):
    c = connect(tmp_path / "scores.db")
    yield c
    c.close()


def seed(conn) -> None:
    conn.execute(
        "INSERT INTO profiles (id, name, created_at, updated_at) VALUES ('p1','x',?,?)", (TS, TS)
    )
    conn.execute("INSERT INTO sessions (id, profile_id, created_at) VALUES ('s1','p1',?)", (TS,))
    conn.execute(
        "INSERT INTO turns (id, session_id, idx, phase, question) VALUES ('t1','s1',1,'intro','q')"
    )


def test_turn_scores_v2_exists(conn) -> None:
    migrate(conn)
    names = {r["name"] for r in conn.execute("SELECT name FROM sqlite_master WHERE type='table'")}
    assert "turn_scores_v2" in names


def test_legacy_turn_scores_is_untouched(conn) -> None:
    migrate(conn)
    cols = {r["name"] for r in conn.execute("PRAGMA table_info('turn_scores')")}
    assert cols == {"id", "turn_id", "dimension", "score", "comment", "evidence", "model", "scored_at"}


def test_legacy_scores_still_readable(conn) -> None:
    migrate(conn)
    seed(conn)
    conn.execute(
        "INSERT INTO turn_scores (id, turn_id, dimension, score, comment, scored_at) "
        "VALUES ('old1','t1','accuracy',4,'历史','2026-01-01T00:00:00+08:00')"
    )
    row = conn.execute("SELECT score FROM turn_scores WHERE id='old1'").fetchone()
    assert row["score"] == 4


def test_v2_scores_coexist_with_legacy(conn) -> None:
    migrate(conn)
    seed(conn)
    conn.execute(
        "INSERT INTO turn_scores (id, turn_id, dimension, score, comment, scored_at) "
        "VALUES ('old1','t1','accuracy',4,'历史',?)",
        (TS,),
    )
    conn.execute(
        "INSERT INTO turn_scores_v2 (id, turn_id, dimension, score, comment, scored_at) "
        "VALUES ('new1','t1','technical_depth',88,'新的',?)",
        (TS,),
    )
    assert conn.execute("SELECT COUNT(*) FROM turn_scores").fetchone()[0] == 1
    assert conn.execute("SELECT COUNT(*) FROM turn_scores_v2").fetchone()[0] == 1


def test_v2_accepts_zero_and_hundred(conn) -> None:
    migrate(conn)
    seed(conn)
    for score, ident in ((0, "a"), (100, "b")):
        conn.execute(
            "INSERT INTO turn_scores_v2 (id, turn_id, dimension, score, comment, scored_at) "
            f"VALUES ('{ident}','t1','dim_{ident}',?,'',?)",
            (score, TS),
        )
    assert conn.execute("SELECT COUNT(*) FROM turn_scores_v2").fetchone()[0] == 2


def test_v2_index_exists(conn) -> None:
    migrate(conn)
    assert "idx_scores_v2_turn" in index_names(conn)


def test_integrity_after_migrate(conn) -> None:
    migrate(conn)
    check_integrity(conn)
