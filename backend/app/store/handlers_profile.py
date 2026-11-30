
from __future__ import annotations

from ..core.config import RuntimeConfig
from ..core.errors import BadParams
from ..core.protocol import method
from .service_profile import delete_profile_by_id, list_profiles, save_profile


def _require_str(params: dict, key: str) -> str:
    value = params.get(key)
    if not isinstance(value, str) or not value.strip():
        raise BadParams(f"缺少参数 {key}（非空字符串）")
    return value


@method("profile.save")
def profile_save(params: dict) -> dict:
    cfg = RuntimeConfig.from_params(params)

    raw = params.get("profile")
    if not isinstance(raw, dict):
        raise BadParams("profile 必须是对象")

    name = _require_str(raw, "name")

    target_role = raw.get("targetRole")
    if target_role is not None and not isinstance(target_role, str):
        raise BadParams(f"targetRole 必须是字符串或 null，收到 {target_role!r}")

    profile_id = raw.get("id")
    if profile_id is not None and not isinstance(profile_id, str):
        raise BadParams(f"id 必须是字符串或 null，收到 {profile_id!r}")

    return {
        "profile": save_profile(
            cfg, profile_id=profile_id, name=name, target_role=target_role
        )
    }


@method("profile.list")
def profile_list(params: dict) -> dict:
    cfg = RuntimeConfig.from_params(params)
    return {"profiles": list_profiles(cfg)}


@method("profile.delete")
def profile_delete(params: dict) -> dict:
    cfg = RuntimeConfig.from_params(params)
    profile_id = _require_str(params, "profileId")
    delete_profile_by_id(cfg, profile_id)
    return {"deleted": True}
