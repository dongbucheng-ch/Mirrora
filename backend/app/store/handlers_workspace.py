from __future__ import annotations

from ..core.config import RuntimeConfig
from ..core.errors import BadParams
from ..core.protocol import method
from .service_workspace import (
    delete_workspace_by_id,
    save_scenario,
    get_scenario,
    list_scenarios,
    list_workspaces,
    save_workspace,
    scenario_usage,
)


def _require_str(params: dict, key: str) -> str:
    value = params.get(key)
    if not isinstance(value, str) or not value.strip():
        raise BadParams(f"缺少参数 {key}（非空字符串）")
    return value


@method("workspace.save")
def workspace_save(params: dict) -> dict:
    cfg = RuntimeConfig.from_params(params)

    raw = params.get("workspace")
    if not isinstance(raw, dict):
        raise BadParams("workspace 必须是对象")

    name = _require_str(raw, "name")

    has_scenario_key = "scenarioId" in raw
    scenario_id = raw.get("scenarioId")
    if scenario_id is not None and not isinstance(scenario_id, str):
        raise BadParams("scenarioId 必须是字符串或 null")

    workspace_id = raw.get("id")
    if workspace_id is not None and not isinstance(workspace_id, str):
        raise BadParams("id 必须是字符串或 null")

    return {
        "workspace": save_workspace(
            cfg,
            workspace_id=workspace_id,
            name=name,
            scenario_id=scenario_id,
            scenario_provided=has_scenario_key,
        )
    }


@method("workspace.list")
def workspace_list(params: dict) -> dict:
    cfg = RuntimeConfig.from_params(params)
    return {"workspaces": list_workspaces(cfg)}


@method("workspace.delete")
def workspace_delete(params: dict) -> dict:
    cfg = RuntimeConfig.from_params(params)
    workspace_id = _require_str(params, "workspaceId")
    force = params.get("force", False)
    if not isinstance(force, bool):
        raise BadParams("force 必须是布尔值")
    delete_workspace_by_id(cfg, workspace_id, force=force)
    return {"deleted": True}


@method("scenario.save")
def scenario_save(params: dict) -> dict:
    cfg = RuntimeConfig.from_params(params)

    raw = params.get("scenario")
    if not isinstance(raw, dict):
        raise BadParams("scenario 必须是对象")

    name = _require_str(raw, "name")
    version = _require_str(raw, "version")

    config = raw.get("config")
    if config is None:
        config = {}
    if not isinstance(config, dict):
        raise BadParams("config 必须是对象")

    for key in ("category", "role", "seniority"):
        value = raw.get(key)
        if value is not None and not isinstance(value, str):
            raise BadParams(f"{key} 必须是字符串或 null")

    scenario_id = raw.get("id")
    if scenario_id is not None and not isinstance(scenario_id, str):
        raise BadParams("id 必须是字符串或 null")

    return {
        "scenario": save_scenario(
            cfg,
            scenario_id=scenario_id,
            name=name,
            version=version,
            category=raw.get("category"),
            role=raw.get("role"),
            seniority=raw.get("seniority"),
            config=config,
        )
    }


@method("scenario.list")
def scenario_list(params: dict) -> dict:
    cfg = RuntimeConfig.from_params(params)
    return {"scenarios": list_scenarios(cfg)}


@method("scenario.get")
def scenario_get(params: dict) -> dict:
    cfg = RuntimeConfig.from_params(params)
    scenario_id = _require_str(params, "scenarioId")
    return {"scenario": get_scenario(cfg, scenario_id)}


@method("scenario.usage")
def scenario_usage_handler(params: dict) -> dict:
    cfg = RuntimeConfig.from_params(params)
    scenario_id = _require_str(params, "scenarioId")
    return {"workspaces": scenario_usage(cfg, scenario_id)}
