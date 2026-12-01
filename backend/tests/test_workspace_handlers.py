from __future__ import annotations

import uuid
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


def _bind_scenario(db: str, ws_id: str, scenario_id: str) -> None:
    conn = connect(db)
    try:
        conn.execute(
            "INSERT OR IGNORE INTO scenarios (id, name, version, config_json, created_at, updated_at) "
            "VALUES (?,?,?,?,?,?)",
            (scenario_id, scenario_id, "1.0.0", "{}", TS, TS),
        )
        conn.execute("UPDATE workspaces SET scenario_id = ? WHERE id = ?", (scenario_id, ws_id))
    finally:
        conn.close()


def _insert_session(db: str, ws_id: str, session_id: str, state: str = "finished") -> None:
    conn = connect(db)
    try:
        conn.execute(
            "INSERT INTO sessions (id, profile_id, workspace_id, state, created_at, updated_at) "
            "VALUES (?,?,?,?,?,?)",
            (session_id, ws_id, ws_id, state, TS, TS),
        )
    finally:
        conn.close()


def _insert_report(db: str, session_id: str, report_id: str) -> None:
    conn = connect(db)
    try:
        conn.execute(
            "INSERT INTO reports (id, session_id, overall, dims, coverage, md, payload, created_at) "
            "VALUES (?,?,?,?,?,?,?,?)",
            (report_id, session_id, 8.0, "{}", 0.5, "# r", "{}", TS),
        )
    finally:
        conn.close()


def test_rename_keeps_scenario_binding_when_scenario_id_omitted(db: str) -> None:
    ws = call(db, "workspace.save", {"workspace": {"name": "原名"}})["data"]["workspace"]
    _bind_scenario(db, ws["id"], "s-keep")

    renamed = call(db, "workspace.save", {"workspace": {"id": ws["id"], "name": "新名"}})
    assert renamed["ok"], renamed
    assert renamed["data"]["workspace"]["name"] == "新名"
    assert renamed["data"]["workspace"]["scenarioId"] == "s-keep"


def test_explicit_null_scenario_id_unbinds(db: str) -> None:
    ws = call(db, "workspace.save", {"workspace": {"name": "解绑"}})["data"]["workspace"]
    _bind_scenario(db, ws["id"], "s-drop")

    res = call(
        db, "workspace.save", {"workspace": {"id": ws["id"], "name": "解绑", "scenarioId": None}}
    )
    assert res["ok"], res
    assert res["data"]["workspace"]["scenarioId"] is None


def test_rename_syncs_profile_mirror_name(db: str) -> None:
    ws = call(db, "workspace.save", {"workspace": {"name": "旧镜像"}})["data"]["workspace"]
    call(db, "workspace.save", {"workspace": {"id": ws["id"], "name": "新镜像"}})

    conn = connect(db)
    try:
        row = conn.execute("SELECT name FROM profiles WHERE id = ?", (ws["id"],)).fetchone()
        assert row is not None
        assert row["name"] == "新镜像"
    finally:
        conn.close()


@pytest.mark.parametrize(
    "state",
    [
        "created",
        "preparing",
        "asking",
        "listening",
        "transcribing",
        "evaluating",
        "finished",
        "closed",
        "interrupted",
        "failed",
    ],
)
def test_delete_with_any_session_state_is_conflict(db: str, state: str) -> None:
    ws = call(db, "workspace.save", {"workspace": {"name": "有会话"}})["data"]["workspace"]
    _insert_session(db, ws["id"], f"ses-{state}", state)

    res = call(db, "workspace.delete", {"workspaceId": ws["id"]})
    assert res["ok"] is False
    assert res["error"]["code"] == "CONFLICT"


def test_delete_with_session_and_report_is_conflict(db: str) -> None:
    ws = call(db, "workspace.save", {"workspace": {"name": "有报告"}})["data"]["workspace"]
    _insert_session(db, ws["id"], "ses-r")
    _insert_report(db, "ses-r", "rep-1")

    res = call(db, "workspace.delete", {"workspaceId": ws["id"]})
    assert res["ok"] is False
    assert res["error"]["code"] == "CONFLICT"
    assert "1 份报告" in res["error"]["message"]


def test_conflict_message_reports_all_dependent_counts(db: str) -> None:
    ws = call(db, "workspace.save", {"workspace": {"name": "全都有"}})["data"]["workspace"]
    conn = connect(db)
    try:
        conn.execute(
            "INSERT INTO documents (id, profile_id, workspace_id, kind, filename, bytes, created_at) "
            "VALUES (?,?,?,?,?,?,?)",
            ("d1", ws["id"], ws["id"], "resume", "a.md", 5, TS),
        )
    finally:
        conn.close()
    _insert_session(db, ws["id"], "ses-a")
    _insert_session(db, ws["id"], "ses-b")
    _insert_report(db, "ses-a", "rep-a")

    res = call(db, "workspace.delete", {"workspaceId": ws["id"]})
    assert res["ok"] is False
    message = res["error"]["message"]
    assert "资料" in message
    assert "会话" in message
    assert "报告" in message
    assert "2" in message


def test_force_delete_cascades_sessions_and_reports(db: str) -> None:
    ws = call(db, "workspace.save", {"workspace": {"name": "强制级联"}})["data"]["workspace"]
    _insert_session(db, ws["id"], "ses-x")
    _insert_report(db, "ses-x", "rep-x")

    res = call(db, "workspace.delete", {"workspaceId": ws["id"], "force": True})
    assert res["ok"], res

    conn = connect(db)
    try:
        assert conn.execute("SELECT COUNT(*) FROM sessions").fetchone()[0] == 0
        assert conn.execute("SELECT COUNT(*) FROM reports").fetchone()[0] == 0
    finally:
        conn.close()


def test_legacy_session_without_workspace_id_does_not_block_delete(db: str) -> None:
    other = call(db, "workspace.save", {"workspace": {"name": "别人的"}})["data"]["workspace"]
    conn = connect(db)
    try:
        conn.execute(
            "INSERT INTO sessions (id, profile_id, workspace_id, state, created_at, updated_at) "
            "VALUES (?,?,NULL,?,?,?)",
            ("legacy-1", other["id"], "finished", TS, TS),
        )
    finally:
        conn.close()

    target = call(db, "workspace.save", {"workspace": {"name": "空的"}})["data"]["workspace"]
    res = call(db, "workspace.delete", {"workspaceId": target["id"]})
    assert res["ok"], res

    conn = connect(db)
    try:
        assert conn.execute("SELECT COUNT(*) FROM sessions").fetchone()[0] == 1
    finally:
        conn.close()


def test_legacy_session_attributed_by_profile_id_blocks_delete(db: str) -> None:
    ws = call(db, "workspace.save", {"workspace": {"name": "旧会话空间"}})["data"]["workspace"]
    conn = connect(db)
    try:
        conn.execute(
            "INSERT INTO sessions (id, profile_id, workspace_id, state, created_at, updated_at) "
            "VALUES (?,?,NULL,?,?,?)",
            ("legacy-own", ws["id"], "finished", TS, TS),
        )
    finally:
        conn.close()

    res = call(db, "workspace.delete", {"workspaceId": ws["id"]})
    assert res["ok"] is False
    assert res["error"]["code"] == "CONFLICT"
    assert "1 个会话" in res["error"]["message"]


def test_document_attributed_only_by_profile_id_blocks_delete(db: str) -> None:
    ws = call(db, "workspace.save", {"workspace": {"name": "旧资料空间"}})["data"]["workspace"]
    conn = connect(db)
    try:
        conn.execute(
            "INSERT INTO documents "
            "(id, profile_id, kind, filename, bytes, created_at) VALUES (?,?,?,?,?,?)",
            ("doc-legacy", ws["id"], "resume", "旧简历.md", 5, TS),
        )
    finally:
        conn.close()

    res = call(db, "workspace.delete", {"workspaceId": ws["id"]})
    assert res["ok"] is False
    assert "1 份资料" in res["error"]["message"]


def test_legacy_turn_scores_are_counted_as_dependents(db: str) -> None:
    ws = call(db, "workspace.save", {"workspace": {"name": "旧评分空间"}})["data"]["workspace"]
    conn = connect(db)
    try:
        conn.execute(
            "INSERT INTO sessions (id, profile_id, workspace_id, state, created_at, updated_at) "
            "VALUES (?,?,?,?,?,?)",
            ("ses-legacy-score", ws["id"], ws["id"], "finished", TS, TS),
        )
        conn.execute(
            "INSERT INTO turns (id, session_id, idx, phase, question) VALUES (?,?,?,?,?)",
            ("turn-legacy-score", "ses-legacy-score", 1, "intro", "旧题"),
        )
        conn.execute(
            "INSERT INTO turn_scores "
            "(id, turn_id, dimension, score, comment, evidence, model, scored_at) "
            "VALUES (?,?,?,?,?,?,?,?)",
            ("score-legacy", "turn-legacy-score", "accuracy", 4.0, "旧评分", "[]", "legacy", TS),
        )
    finally:
        conn.close()

    res = call(db, "workspace.delete", {"workspaceId": ws["id"]})
    assert res["ok"] is False
    assert "1 条评分" in res["error"]["message"]


def _workspace_with_status(db: str, name: str, scenario_id: str, status: str) -> str:
    conn = connect(db)
    try:
        ws_id = str(uuid.uuid4())
        conn.execute(
            "INSERT INTO workspaces (id, name, scenario_id, status, created_at, updated_at) "
            "VALUES (?,?,?,?,?,?)",
            (ws_id, name, scenario_id, status, TS, TS),
        )
    finally:
        conn.close()
    return ws_id


def test_scenario_usage_returns_active_and_archived(db: str) -> None:
    sc = call(db, "scenario.save", {"scenario": {"name": "共用", "version": "1", "config": {}}})[
        "data"
    ]["scenario"]["id"]
    _workspace_with_status(db, "在用", sc, "active")
    _workspace_with_status(db, "归档", sc, "archived")

    res = call(db, "scenario.usage", {"scenarioId": sc})
    assert res["ok"], res
    rows = res["data"]["workspaces"]
    assert len(rows) == 2
    assert {r["status"] for r in rows} == {"active", "archived"}


def test_scenario_usage_excludes_other_scenarios(db: str) -> None:
    a = call(db, "scenario.save", {"scenario": {"name": "A", "version": "1", "config": {}}})[
        "data"
    ]["scenario"]["id"]
    b = call(db, "scenario.save", {"scenario": {"name": "B", "version": "1", "config": {}}})[
        "data"
    ]["scenario"]["id"]
    _workspace_with_status(db, "用 A", a, "active")
    _workspace_with_status(db, "用 B", b, "active")

    rows = call(db, "scenario.usage", {"scenarioId": a})["data"]["workspaces"]
    assert [r["name"] for r in rows] == ["用 A"]


def test_scenario_usage_empty_when_nobody_uses_it(db: str) -> None:
    sc = call(db, "scenario.save", {"scenario": {"name": "没人用", "version": "1", "config": {}}})[
        "data"
    ]["scenario"]["id"]
    res = call(db, "scenario.usage", {"scenarioId": sc})
    assert res["ok"], res
    assert res["data"]["workspaces"] == []


def test_scenario_usage_missing_scenario_is_not_found(db: str) -> None:
    res = call(db, "scenario.usage", {"scenarioId": "nope"})
    assert res["error"]["code"] == "NOT_FOUND"


def test_scenario_usage_does_not_change_bindings(db: str) -> None:
    sc = call(db, "scenario.save", {"scenario": {"name": "只读", "version": "1", "config": {}}})[
        "data"
    ]["scenario"]["id"]
    ws_id = _workspace_with_status(db, "绑定中", sc, "active")
    before = connect(db).execute(
        "SELECT scenario_id, name FROM workspaces WHERE id = ?", (ws_id,)
    ).fetchone()

    call(db, "scenario.usage", {"scenarioId": sc})
    call(db, "scenario.usage", {"scenarioId": sc})

    after = connect(db).execute(
        "SELECT scenario_id, name FROM workspaces WHERE id = ?", (ws_id,)
    ).fetchone()
    assert before["scenario_id"] == after["scenario_id"]
    assert before["name"] == after["name"]
