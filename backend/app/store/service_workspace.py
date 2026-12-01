from __future__ import annotations

import json
import uuid

from ..core.config import RuntimeConfig
from ..core.errors import BadParams, Conflict, NotFound
from ..store import connect, now_iso
from . import repository_workspace as repo
from .transaction import transaction
from .rows import pick


WORKSPACE_COLUMNS = {
    "id": "id",
    "name": "name",
    "scenario_id": "scenarioId",
    "status": "status",
    "created_at": "createdAt",
    "updated_at": "updatedAt",
}

SCENARIO_COLUMNS = {
    "id": "id",
    "name": "name",
    "version": "version",
    "category": "category",
    "role": "role",
    "seniority": "seniority",
    "created_at": "createdAt",
    "updated_at": "updatedAt",
}


def _workspace_dict(row) -> dict:
    return pick(row, WORKSPACE_COLUMNS)


def _scenario_dict(row) -> dict:
    out = pick(row, SCENARIO_COLUMNS)
    out["config"] = json.loads(row["config_json"])
    return out


def save_workspace(
    cfg: RuntimeConfig,
    *,
    workspace_id: str | None,
    name: str,
    scenario_id: str | None,
    scenario_provided: bool,
) -> dict:
    conn = connect(cfg.db_path)
    ts = now_iso()
    try:
        if scenario_id is not None and not repo.scenario_exists(conn, scenario_id):
            raise BadParams(f"场景不存在: {scenario_id}")

        if workspace_id:
            with transaction(conn):
                if (
                    repo.update_workspace(
                        conn,
                        workspace_id=workspace_id,
                        name=name,
                        scenario_id=scenario_id,
                        scenario_provided=scenario_provided,
                        ts=ts,
                    )
                    == 0
                ):
                    raise NotFound(f"工作区不存在: {workspace_id}")
                repo.sync_profile_name(conn, workspace_id=workspace_id, name=name, ts=ts)
        else:
            with transaction(conn):
                workspace_id = str(uuid.uuid4())
                repo.insert_workspace(
                    conn, workspace_id=workspace_id, name=name, scenario_id=scenario_id, ts=ts
                )
                repo.mirror_profile(conn, workspace_id=workspace_id, name=name, ts=ts)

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
        if not force and any(counts.values()):
            raise Conflict(
                f"工作区仍有 {counts['documents']} 份资料、{counts['qaItems']} 条题库、"
                f"{counts['sessions']} 个会话、{counts['reports']} 份报告、"
                f"{counts['scores']} 条评分，需显式 force=true 才会级联删除"
            )

        with transaction(conn):
            repo.delete_workspace(conn, workspace_id)
    finally:
        conn.close()


def save_scenario(
    cfg: RuntimeConfig,
    *,
    scenario_id: str | None,
    name: str,
    version: str,
    category: str | None,
    role: str | None,
    seniority: str | None,
    config: dict,
) -> dict:
    conn = connect(cfg.db_path)
    ts = now_iso()
    try:
        sid = scenario_id or str(uuid.uuid4())
        repo.insert_scenario(
            conn,
            {
                "id": sid,
                "name": name,
                "version": version,
                "category": category,
                "role": role,
                "seniority": seniority,
                "config_json": json.dumps(config, ensure_ascii=False),
                "created_at": ts,
                "updated_at": ts,
            },
        )
        row = repo.get_scenario(conn, sid)
        assert row is not None
        return _scenario_dict(row)
    finally:
        conn.close()


def list_scenarios(cfg: RuntimeConfig) -> list[dict]:
    conn = connect(cfg.db_path)
    try:
        return [_scenario_dict(r) for r in repo.list_scenarios(conn)]
    finally:
        conn.close()


def scenario_usage(cfg: RuntimeConfig, scenario_id: str) -> list[dict]:
    conn = connect(cfg.db_path)
    try:
        if repo.get_scenario(conn, scenario_id) is None:
            raise NotFound(f"场景不存在: {scenario_id}")
        return [
            {"id": r["id"], "name": r["name"], "status": r["status"]}
            for r in repo.list_workspaces_by_scenario(conn, scenario_id)
        ]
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
