from __future__ import annotations

import json

from ..core.config import RuntimeConfig
from ..core.errors import BadParams, NotFound
from ..store import connect, now_iso
from . import repository_session as repo
from .legacy import mark_legacy
from .rows import pick
from .service_legacy_score import list_legacy_scores
from .transaction import transaction


def _session_row(payload: dict, ts: str) -> dict:
    return {
        "id": payload["id"],
        "profile_id": payload["profileId"],
        "workspace_id": payload.get("workspaceId"),
        "scenario_id": payload.get("scenarioId"),
        "scenario_snapshot": json.dumps(payload["scenarioSnapshot"], ensure_ascii=False)
        if payload.get("scenarioSnapshot") is not None
        else None,
        "preset": payload.get("preset", "quick"),
        "followup_level": payload.get("followupLevel", "standard"),
        "effective_config": json.dumps(payload["effectiveConfig"], ensure_ascii=False)
        if payload.get("effectiveConfig") is not None
        else None,
        "scoring_rules_version": payload.get("scoringRulesVersion"),
        "state": payload.get("state", "created"),
        "phase": payload.get("phase", "intro"),
        "planned_turns": int(payload.get("plannedTurns", 8)),
        "model_chat": payload.get("modelChat"),
        "model_score": payload.get("modelScore"),
        "started_at": payload.get("startedAt"),
        "ended_at": payload.get("endedAt"),
        "total_score": payload.get("totalScore"),
        "created_at": payload.get("createdAt") or ts,
        "updated_at": ts,
    }


def _turn_row(turn: dict, session_id: str) -> dict:
    return {
        "id": turn["id"],
        "session_id": session_id,
        "idx": int(turn["idx"]),
        "question_no": int(turn.get("questionNo") or turn["idx"]),
        "phase": turn["phase"],
        "question": turn.get("question") or "",
        "question_sources": json.dumps(turn.get("questionSources") or [], ensure_ascii=False),
        "qa_item_id": turn.get("qaItemId"),
        "answer": turn.get("answer"),
        "answer_display": turn.get("answerDisplay"),
        "answer_source": turn.get("answerSource", "voice"),
        "followup_depth": int(turn.get("followupDepth", 0)),
        "skipped": 1 if turn.get("skipped") else 0,
        "scoring_failed": 1 if turn.get("scoringFailed") else 0,
        "qa_hit": None if turn.get("qaHit") is None else (1 if turn.get("qaHit") else 0),
        "started_at": turn.get("startedAt"),
        "answered_at": turn.get("answeredAt"),
    }


def _score_row(turn_id: str, dimension: dict, ts: str) -> dict:
    return {
        "id": f"{turn_id}:{dimension['dimension']}",
        "turn_id": turn_id,
        "dimension": dimension["dimension"],
        "score": float(dimension["score"]),
        "comment": dimension.get("comment") or "",
        "evidence": json.dumps(dimension.get("evidence") or [], ensure_ascii=False),
        "model": dimension.get("model"),
        "scoring_rules_version": dimension.get("scoringRulesVersion"),
        "invalid": 1 if dimension.get("invalid") else 0,
        "scored_at": dimension.get("scoredAt") or ts,
    }


def save_session(cfg: RuntimeConfig, payload: dict) -> dict:
    if not isinstance(payload.get("id"), str) or not payload["id"]:
        raise BadParams("session.id 必须是非空字符串")
    if not isinstance(payload.get("profileId"), str) or not payload["profileId"]:
        raise BadParams("session.profileId 必须是非空字符串")

    turns = payload.get("turns") or []
    scores = payload.get("scores") or []
    if not isinstance(turns, list) or not isinstance(scores, list):
        raise BadParams("turns 与 scores 必须是数组")

    conn = connect(cfg.db_path)
    ts = now_iso()
    try:
        with transaction(conn):
            repo.upsert_session(conn, _session_row(payload, ts))
            for turn in turns:
                repo.upsert_turn(conn, _turn_row(turn, payload["id"]))
            for score in scores:
                turn_id = score["turnId"]
                for dim in score.get("dimensions") or []:
                    repo.upsert_score_v2(conn, _score_row(turn_id, dim, ts))
        return {"saved": True, "turnCount": len(turns), "scoreCount": len(scores)}
    finally:
        conn.close()


SESSION_COLUMNS = {
    "id": "id",
    "profile_id": "profileId",
    "workspace_id": "workspaceId",
    "scenario_id": "scenarioId",
    "state": "state",
    "phase": "phase",
    "preset": "preset",
    "followup_level": "followupLevel",
    "planned_turns": "plannedTurns",
    "total_score": "totalScore",
    "report_status": "reportStatus",
    "report_error": "reportError",
    "created_at": "createdAt",
    "updated_at": "updatedAt",
}


def _session_dict(row) -> dict:
    out = pick(row, SESSION_COLUMNS)
    out.setdefault("workspaceId", None)
    out.setdefault("scenarioId", None)
    out.setdefault("updatedAt", row["created_at"])
    out["scenarioSnapshot"] = _load_json(row["scenario_snapshot"])
    out["effectiveConfig"] = _load_json(row["effective_config"])
    return out


def _load_json(raw) -> dict | None:
    if raw is None:
        return None
    try:
        value = json.loads(raw)
    except (TypeError, json.JSONDecodeError):
        return None
    return value if isinstance(value, dict) else None


def get_session(cfg: RuntimeConfig, session_id: str) -> dict:
    conn = connect(cfg.db_path)
    try:
        row = repo.get_session(conn, session_id)
        if row is None:
            raise NotFound(f"会话不存在: {session_id}")
        turns = repo.list_turns(conn, session_id)
        scores = repo.list_scores_v2(conn, [t["id"] for t in turns])
        legacy_scores = list_legacy_scores(conn, [t["id"] for t in turns])
        return {
            "session": mark_legacy(_session_dict(row)),
            "legacyScores": legacy_scores,
            "turns": [
                {
                    "id": t["id"],
                    "idx": t["idx"],
                    "questionNo": t["question_no"],
                    "phase": t["phase"],
                    "question": t["question"],
                    "answer": t["answer"],
                    "answerDisplay": t["answer_display"],
                    "followupDepth": t["followup_depth"],
                    "skipped": bool(t["skipped"]),
                    "qaHit": None if t["qa_hit"] is None else bool(t["qa_hit"]),
                }
                for t in turns
            ],
            "scores": [
                {
                    "turnId": s["turn_id"],
                    "dimension": s["dimension"],
                    "score": s["score"],
                    "comment": s["comment"],
                    "evidence": json.loads(s["evidence"]),
                    "invalid": bool(s["invalid"]),
                }
                for s in scores
            ],
        }
    finally:
        conn.close()


def list_sessions(
    cfg: RuntimeConfig, limit: int, offset: int, workspace_id: str | None = None
) -> list[dict]:
    conn = connect(cfg.db_path)
    try:
        return [
            _session_dict(r) for r in repo.list_sessions(conn, limit, offset, workspace_id)
        ]
    finally:
        conn.close()

TERMINAL_STATES = {'finished', 'closed', 'interrupted', 'failed'}


def mark_interrupted(cfg: RuntimeConfig, session_id: str) -> dict:
    conn = connect(cfg.db_path)
    ts = now_iso()
    try:
        row = repo.get_session(conn, session_id)
        if row is None:
            raise NotFound(f'会话不存在: {session_id}')
        if row['state'] in TERMINAL_STATES:
            return {'updated': False}
        with transaction(conn):
            conn.execute(
                "UPDATE sessions SET state = 'interrupted', updated_at = ? WHERE id = ?",
                (ts, session_id),
            )
        return {'updated': True}
    finally:
        conn.close()

