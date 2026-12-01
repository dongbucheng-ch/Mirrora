from __future__ import annotations

import sqlite3


def list_workspaces(conn: sqlite3.Connection) -> list[sqlite3.Row]:
    return conn.execute(
        "SELECT id, name, scenario_id, status, created_at, updated_at FROM workspaces "
        "ORDER BY updated_at DESC"
    ).fetchall()


def get_workspace(conn: sqlite3.Connection, workspace_id: str) -> sqlite3.Row | None:
    return conn.execute(
        "SELECT id, name, scenario_id, status, created_at, updated_at FROM workspaces WHERE id = ?",
        (workspace_id,),
    ).fetchone()


def insert_workspace(
    conn: sqlite3.Connection,
    *,
    workspace_id: str,
    name: str,
    scenario_id: str | None,
    ts: str,
) -> None:
    conn.execute(
        "INSERT INTO workspaces (id, name, scenario_id, status, created_at, updated_at) "
        "VALUES (?, ?, ?, 'active', ?, ?)",
        (workspace_id, name, scenario_id, ts, ts),
    )


def update_workspace(
    conn: sqlite3.Connection,
    *,
    workspace_id: str,
    name: str,
    scenario_id: str | None,
    ts: str,
) -> int:
    cur = conn.execute(
        "UPDATE workspaces SET name = ?, scenario_id = ?, updated_at = ? WHERE id = ?",
        (name, scenario_id, ts, workspace_id),
    )
    return cur.rowcount


def mirror_profile(conn: sqlite3.Connection, *, workspace_id: str, name: str, ts: str) -> None:
    conn.execute(
        "INSERT OR IGNORE INTO profiles (id, name, target_role, created_at, updated_at) "
        "VALUES (?, ?, NULL, ?, ?)",
        (workspace_id, name, ts, ts),
    )


def scenario_exists(conn: sqlite3.Connection, scenario_id: str) -> bool:
    return conn.execute("SELECT 1 FROM scenarios WHERE id = ?", (scenario_id,)).fetchone() is not None


def dependent_counts(conn: sqlite3.Connection, workspace_id: str) -> dict[str, int]:
    docs = conn.execute(
        "SELECT COUNT(*) FROM documents WHERE workspace_id = ?", (workspace_id,)
    ).fetchone()[0]
    qa = conn.execute(
        "SELECT COUNT(*) FROM qa_items WHERE workspace_id = ?", (workspace_id,)
    ).fetchone()[0]
    return {"documents": int(docs), "qaItems": int(qa)}


def delete_workspace(conn: sqlite3.Connection, workspace_id: str) -> int:
    conn.execute("DELETE FROM profiles WHERE id = ?", (workspace_id,))
    cur = conn.execute("DELETE FROM workspaces WHERE id = ?", (workspace_id,))
    return cur.rowcount


def insert_scenario(conn: sqlite3.Connection, row: dict) -> None:
    conn.execute(
        "INSERT INTO scenarios (id, name, version, category, role, seniority, config_json, created_at, updated_at) "
        "VALUES (:id, :name, :version, :category, :role, :seniority, :config_json, :created_at, :updated_at) "
        "ON CONFLICT(id) DO UPDATE SET "
        "name = excluded.name, version = excluded.version, category = excluded.category, "
        "role = excluded.role, seniority = excluded.seniority, config_json = excluded.config_json, "
        "updated_at = excluded.updated_at",
        row,
    )


def list_scenarios(conn: sqlite3.Connection) -> list[sqlite3.Row]:
    return conn.execute(
        "SELECT id, name, version, category, role, seniority, config_json, created_at, updated_at "
        "FROM scenarios ORDER BY name, version"
    ).fetchall()


def get_scenario(conn: sqlite3.Connection, scenario_id: str) -> sqlite3.Row | None:
    return conn.execute(
        "SELECT id, name, version, category, role, seniority, config_json, created_at, updated_at "
        "FROM scenarios WHERE id = ?",
        (scenario_id,),
    ).fetchone()
