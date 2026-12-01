from __future__ import annotations

import sqlite3
from pathlib import Path

import pytest

from app.store import connect, migrate
from app.store.types import IntentRow, ReportRow, SessionRow, TurnRow, WorkspaceRow

TS = "2026-12-01T00:00:00+08:00"


@pytest.fixture()
def conn(tmp_path: Path):
    c = connect(tmp_path / "rows.db")
    migrate(c)
    yield c
    c.close()


def columns(conn: sqlite3.Connection, table: str) -> set[str]:
    return {r["name"] for r in conn.execute(f"PRAGMA table_info('{table}')")}


def typed_keys(model: type) -> set[str]:
    return set(model.__annotations__.keys())


def test_workspace_row_covers_required_columns(conn) -> None:
    assert typed_keys(WorkspaceRow) <= columns(conn, "workspaces")


def test_session_row_covers_required_columns(conn) -> None:
    assert typed_keys(SessionRow) <= columns(conn, "sessions")


def test_turn_row_covers_required_columns(conn) -> None:
    assert typed_keys(TurnRow) <= columns(conn, "turns")


def test_intent_row_covers_required_columns(conn) -> None:
    assert typed_keys(IntentRow) <= columns(conn, "question_intents")


def test_report_row_covers_required_columns(conn) -> None:
    assert typed_keys(ReportRow) <= columns(conn, "reports")


def test_every_typed_row_matches_a_real_table(conn) -> None:
    tables = {
        r["name"] for r in conn.execute("SELECT name FROM sqlite_master WHERE type='table'")
    }
    for table in ("workspaces", "sessions", "turns", "question_intents", "reports"):
        assert table in tables
