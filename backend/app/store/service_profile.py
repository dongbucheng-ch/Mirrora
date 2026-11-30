
from __future__ import annotations

import uuid

from ..core.config import RuntimeConfig
from ..core.errors import NotFound
from ..store import connect, now_iso
from . import repository_profile as repo


def _to_dict(row) -> dict:
    return {
        "id": row["id"],
        "name": row["name"],
        "targetRole": row["target_role"],
        "createdAt": row["created_at"],
        "updatedAt": row["updated_at"],
    }


def save_profile(
    cfg: RuntimeConfig, *, profile_id: str | None, name: str, target_role: str | None
) -> dict:
    conn = connect(cfg.db_path)
    ts = now_iso()

    try:
        if profile_id:
            if repo.update_profile(
                conn, profile_id=profile_id, name=name, target_role=target_role, ts=ts
            ) == 0:
                raise NotFound(f"档案不存在: {profile_id}")
        else:
            profile_id = str(uuid.uuid4())
            repo.insert_profile(
                conn, profile_id=profile_id, name=name, target_role=target_role, ts=ts
            )

        row = repo.get_profile(conn, profile_id)
        assert row is not None   
        return _to_dict(row)
    finally:
        conn.close()


def list_profiles(cfg: RuntimeConfig) -> list[dict]:
    conn = connect(cfg.db_path)
    try:
        out = []
        for row in repo.list_profiles(conn):
            counts = repo.doc_counts_by_kind(conn, row["id"])
            out.append(
                {
                    **_to_dict(row),
                    "hasJd": counts["jd"] > 0,
                    "resumeCount": counts["resume"],
                    "qaCount": counts["qa"],
                }
            )
        return out
    finally:
        conn.close()


def delete_profile_by_id(cfg: RuntimeConfig, profile_id: str) -> None:
    conn = connect(cfg.db_path)
    try:
        if repo.delete_profile(conn, profile_id) == 0:
            raise NotFound(f"档案不存在: {profile_id}")
    finally:
        conn.close()
