from __future__ import annotations

import json
import uuid

from ..core.config import RuntimeConfig
from ..core.errors import BadParams, Conflict, NotFound
from ..store import connect, now_iso
from . import repository_workspace as repo


def _workspace_dict(row) -> dict:
    return {
        "id": row["id"],
        "name": row["name"],
        "scenarioId": row["scenario_id"],
        "status": row["status"],
        "createdAt": row["created_at"],
        "updatedAt": row["updated_at"],
    }


def _scenario_dict(row) -> dict:
    return {
        "id": row["id"],
        "name": row["name"],
        "version": row["version"],
        "category": row["category"],
        "role": row["role"],
        "seniority": row["seniority"],
        "config": json.loads(row["config_json"]),
        "createdAt": row["created_at"],
        "updatedAt": row["updated_at"],
    }


def save_workspace(
    cfg: RuntimeConfig,
    *,
    workspace_id: str | None,
    name: str,
    scenario_id: str | None,
) -> dict:
    conn = connect(cfg.db_path)
    ts = now_iso()
    try:
        if scenario_id is not None and not repo.scenario_exists(conn, scenario_id):
            raise BadParams(f"场景不存在: {scenario_id}")

        if workspace_id:
            if (
                repo.update_workspace(
                    conn,
                    workspace_id=workspace_id,
                    name=name,
                    scenario_id=scenario_id,
                    ts=ts,
                )
                == 0
            ):
                raise NotFound(f"工作区不存在: {workspace_id}")
        else:
            workspace_id = str(uuid.uuid4())
            repo.insert_workspace(
                conn, workspace_id=workspace_id, name=name, scenario_id=scenario_id, ts=ts
            )
            conn.execute(
                "INSERT OR IGNORE INTO profiles (id, name, target_role, created_at, updated_at) "
                "VALUES (?, ?, NULL, ?, ?)",
                (workspace_id, name, ts, ts),
            )

        row = repo.get_workspace(conn, workspace_id)
        assert row is not None
        return _workspace_dict(row)
    finally:
        conn.close()


def list_workspaces(cfg: RuntimeConfig) -> list[dict]:
    conn = connect(cfg.db_path)
    try:
        return [_workspace_dict(r) for r in repo.list_workspaces(conn)]
    finally:
        conn.close()


def delete_workspace_by_id(cfg: RuntimeConfig, workspace_id: str, *, force: bool = False) -> None:
    conn = connect(cfg.db_path)
    try:
        if repo.get_workspace(conn, workspace_id) is None:
            raise NotFound(f"工作区不存在: {workspace_id}")

        counts = repo.dependent_counts(conn, workspace_id)
        if not force and (counts["documents"] or counts["qaItems"]):
            raise Conflict(
                f"工作区仍有 {counts['documents']} 份资料、{counts['qaItems']} 条题库，"
                "需显式 force=true 才会级联删除"
            )

        repo.delete_workspace(conn, workspace_id)
    finally:
        conn.close()


def list_scenarios(cfg: RuntimeConfig) -> list[dict]:
    conn = connect(cfg.db_path)
    try:
        return [_scenario_dict(r) for r in repo.list_scenarios(conn)]
    finally:
        conn.close()


def get_scenario(cfg: RuntimeConfig, scenario_id: str) -> dict:
    conn = connect(cfg.db_path)
    try:
        row = repo.get_scenario(conn, scenario_id)
        if row is None:
            raise NotFound(f"场景不存在: {scenario_id}")
        return _scenario_dict(row)
    finally:
        conn.close()
