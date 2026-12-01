from __future__ import annotations

from pathlib import Path

import pytest

from app.core.protocol import dispatch
from app.store import connect, migrate

TS = "2026-12-01T00:00:00+08:00"


@pytest.fixture()
def db(tmp_path: Path) -> str:
    path = tmp_path / "ws.db"
    conn = connect(path)
    migrate(conn)
    conn.close()
    return str(path)


def call(db: str, method: str, params: dict | None = None) -> dict:
    merged = {"dbPath": db}
    if params:
        merged.update(params)
    return dispatch({"id": "1", "method": method, "params": merged})


def test_workspace_save_creates_and_lists(db: str) -> None:
    created = call(db, "workspace.save", {"workspace": {"name": "字节·后端"}})
    assert created["ok"], created
    ws = created["data"]["workspace"]
    assert ws["name"] == "字节·后端"
    assert ws["status"] == "active"

    listed = call(db, "workspace.list")
    assert [w["id"] for w in listed["data"]["workspaces"]] == [ws["id"]]


def test_workspace_save_creates_profile_mirror(db: str) -> None:
    ws = call(db, "workspace.save", {"workspace": {"name": "镜像"}})["data"]["workspace"]
    conn = connect(db)
    try:
        row = conn.execute("SELECT id, name FROM profiles WHERE id = ?", (ws["id"],)).fetchone()
        assert row is not None
        assert row["name"] == "镜像"
    finally:
        conn.close()


def test_workspace_save_requires_name(db: str) -> None:
    res = call(db, "workspace.save", {"workspace": {}})
    assert res["ok"] is False
    assert res["error"]["code"] == "BAD_PARAMS"


def test_workspace_save_update_missing_is_not_found(db: str) -> None:
    res = call(db, "workspace.save", {"workspace": {"id": "nope", "name": "x"}})
    assert res["ok"] is False
    assert res["error"]["code"] == "NOT_FOUND"


def test_workspace_can_bind_scenario(db: str) -> None:
    conn = connect(db)
    try:
        conn.execute(
            "INSERT INTO scenarios (id, name, version, config_json, created_at, updated_at) VALUES (?,?,?,?,?,?)",
            ("s1", "全栈", "1.0.0", '{"interview_config":{}}', TS, TS),
        )
    finally:
        conn.close()

    res = call(db, "workspace.save", {"workspace": {"name": "带场景", "scenarioId": "s1"}})
    assert res["ok"], res
    assert res["data"]["workspace"]["scenarioId"] == "s1"


def test_binding_unknown_scenario_is_bad_params(db: str) -> None:
    res = call(db, "workspace.save", {"workspace": {"name": "x", "scenarioId": "nope"}})
    assert res["ok"] is False
    assert res["error"]["code"] == "BAD_PARAMS"


def test_delete_workspace_without_dependents_succeeds(db: str) -> None:
    ws = call(db, "workspace.save", {"workspace": {"name": "空"}})["data"]["workspace"]
    res = call(db, "workspace.delete", {"workspaceId": ws["id"]})
    assert res["ok"], res
    assert res["data"]["deleted"] is True


def test_delete_workspace_with_documents_is_conflict(db: str) -> None:
    ws = call(db, "workspace.save", {"workspace": {"name": "有资料"}})["data"]["workspace"]
    conn = connect(db)
    try:
        conn.execute(
            "INSERT INTO documents (id, profile_id, workspace_id, kind, filename, bytes, created_at) "
            "VALUES (?,?,?,?,?,?,?)",
            ("d1", ws["id"], ws["id"], "resume", "a.md", 5, TS),
        )
    finally:
        conn.close()

    res = call(db, "workspace.delete", {"workspaceId": ws["id"]})
    assert res["ok"] is False
    assert res["error"]["code"] == "CONFLICT"


def test_force_delete_cascades_documents(db: str) -> None:
    ws = call(db, "workspace.save", {"workspace": {"name": "强制删"}})["data"]["workspace"]
    conn = connect(db)
    try:
        conn.execute(
            "INSERT INTO documents (id, profile_id, workspace_id, kind, filename, bytes, created_at) "
            "VALUES (?,?,?,?,?,?,?)",
            ("d1", ws["id"], ws["id"], "resume", "a.md", 5, TS),
        )
    finally:
        conn.close()

    res = call(db, "workspace.delete", {"workspaceId": ws["id"], "force": True})
    assert res["ok"], res
    conn = connect(db)
    try:
        assert conn.execute("SELECT COUNT(*) FROM documents").fetchone()[0] == 0
    finally:
        conn.close()


def test_scenario_list_returns_rows(db: str) -> None:
    conn = connect(db)
    try:
        conn.execute(
            "INSERT INTO scenarios (id, name, version, config_json, created_at, updated_at) VALUES (?,?,?,?,?,?)",
            ("s1", "后端", "1.0.0", "{}", TS, TS),
        )
    finally:
        conn.close()

    res = call(db, "scenario.list")
    assert res["ok"], res
    assert [s["id"] for s in res["data"]["scenarios"]] == ["s1"]


def test_scenario_get_missing_is_not_found(db: str) -> None:
    res = call(db, "scenario.get", {"scenarioId": "nope"})
    assert res["ok"] is False
    assert res["error"]["code"] == "NOT_FOUND"


def test_scenario_save_creates(db: str) -> None:
    res = call(db, "scenario.save", {"scenario": {"name": "后端", "version": "1.0.0", "config": {}}})
    assert res["ok"], res
    scenario = res["data"]["scenario"]
    assert scenario["name"] == "后端"
    assert scenario["version"] == "1.0.0"


def test_scenario_save_requires_name_and_version(db: str) -> None:
    assert call(db, "scenario.save", {"scenario": {"version": "1"}})["error"]["code"] == "BAD_PARAMS"
    assert call(db, "scenario.save", {"scenario": {"name": "x"}})["error"]["code"] == "BAD_PARAMS"


def test_scenario_save_rejects_non_object_config(db: str) -> None:
    res = call(
        db, "scenario.save", {"scenario": {"name": "x", "version": "1", "config": "nope"}}
    )
    assert res["ok"] is False
    assert res["error"]["code"] == "BAD_PARAMS"


def test_scenario_save_updates_existing(db: str) -> None:
    created = call(
        db, "scenario.save", {"scenario": {"name": "旧", "version": "1", "config": {}}}
    )["data"]["scenario"]
    updated = call(
        db,
        "scenario.save",
        {"scenario": {"id": created["id"], "name": "新", "version": "2", "config": {}}},
    )
    assert updated["ok"], updated
    assert updated["data"]["scenario"]["name"] == "新"

    listed = call(db, "scenario.list")
    assert len(listed["data"]["scenarios"]) == 1


def test_scenario_save_is_listed_afterwards(db: str) -> None:
    call(db, "scenario.save", {"scenario": {"name": "可选中", "version": "1", "config": {}}})
    ids = [s["id"] for s in call(db, "scenario.list")["data"]["scenarios"]]
    assert ids
