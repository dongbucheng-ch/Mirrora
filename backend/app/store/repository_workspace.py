from __future__ import annotations

import sqlite3


def list_workspaces(conn: sqlite3.Connection) -> list[sqlite3.Row]:
    return conn.execute(
        "SELECT id, name, scenario_id, status, created_at, updated_at FROM workspaces "
        "ORDER BY updated_at DESC"
    ).fetchall()


def list_workspaces_by_scenario(
    conn: sqlite3.Connection, scenario_id: str
) -> list[sqlite3.Row]:
    return conn.execute(
        "SELECT id, name, status FROM workspaces WHERE scenario_id = ? ORDER BY status, name",
        (scenario_id,),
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
    scenario_provided: bool,
    ts: str,
) -> int:
    if scenario_provided:
        cur = conn.execute(
            "UPDATE workspaces SET name = ?, scenario_id = ?, updated_at = ? WHERE id = ?",
            (name, scenario_id, ts, workspace_id),
        )
    else:
        cur = conn.execute(
            "UPDATE workspaces SET name = ?, updated_at = ? WHERE id = ?",
            (name, ts, workspace_id),
        )
    return cur.rowcount


def mirror_profile(conn: sqlite3.Connection, *, workspace_id: str, name: str, ts: str) -> None:
    conn.execute(
        "INSERT OR IGNORE INTO profiles (id, name, target_role, created_at, updated_at) "
        "VALUES (?, ?, NULL, ?, ?)",
        (workspace_id, name, ts, ts),
    )


def sync_profile_name(conn: sqlite3.Connection, *, workspace_id: str, name: str, ts: str) -> None:
    conn.execute(
        "UPDATE profiles SET name = ?, updated_at = ? WHERE id = ?",
        (name, ts, workspace_id),
    )


def scenario_exists(conn: sqlite3.Connection, scenario_id: str) -> bool:
    return conn.execute("SELECT 1 FROM scenarios WHERE id = ?", (scenario_id,)).fetchone() is not None


def _owner_predicate(alias: str) -> str:
    return f"{alias}.workspace_id = ? OR ({alias}.workspace_id IS NULL AND {alias}.profile_id = ?)"


def _count_owned(conn: sqlite3.Connection, from_clause: str, alias: str, workspace_id: str) -> int:
    row = conn.execute(
        f"SELECT COUNT(*) FROM {from_clause} WHERE {_owner_predicate(alias)}",
        (workspace_id, workspace_id),
    ).fetchone()
    return int(row[0])


def dependent_counts(conn: sqlite3.Connection, workspace_id: str) -> dict[str, int]:
    scores = _count_owned(
        conn,
        "turn_scores_v2 t JOIN turns u ON u.id = t.turn_id JOIN sessions s ON s.id = u.session_id",
        "s",
        workspace_id,
    ) + _count_owned(
        conn,
        "turn_scores t JOIN turns u ON u.id = t.turn_id JOIN sessions s ON s.id = u.session_id",
        "s",
        workspace_id,
    )
    return {
        "documents": _count_owned(conn, "documents d", "d", workspace_id),
        "qaItems": _count_owned(conn, "qa_items q", "q", workspace_id),
        "sessions": _count_owned(conn, "sessions s", "s", workspace_id),
        "reports": _count_owned(
            conn, "reports r JOIN sessions s ON s.id = r.session_id", "s", workspace_id
        ),
        "scores": scores,
    }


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
