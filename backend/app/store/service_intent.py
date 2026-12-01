from __future__ import annotations

import json

from ..core.config import RuntimeConfig
from ..core.errors import BadParams, NotFound
from ..store import connect, now_iso
from . import repository_intent as repo

STATUSES = {
    'pending',
    'window',
    'asked',
    'completed',
    'covered_by_answer',
    'skipped',
    'invalidated',
}
TERMINAL = {'completed', 'covered_by_answer', 'skipped', 'invalidated'}
SOURCES = {'blueprint', 'opportunity'}


def _row(intent: dict, ts: str) -> dict:
    status = intent.get('status', 'pending')
    if status not in STATUSES:
        raise BadParams(f'未知意图状态: {status}')
    source = intent.get('source', 'blueprint')
    if source not in SOURCES:
        raise BadParams(f'未知意图来源: {source}')

    return {
        'id': intent['id'],
        'session_id': intent['sessionId'],
        'phase': intent['phase'],
        'dimension': intent.get('dimension'),
        'objective': intent['objective'],
        'priority': int(intent.get('priority', 0)),
        'difficulty': intent.get('difficulty'),
        'constraints_json': json.dumps(intent.get('constraints') or {}, ensure_ascii=False),
        'status': status,
        'source': source,
        'sort_order': int(intent.get('order', 0)),
        'status_reason': intent.get('statusReason'),
        'covered_by_turn_id': intent.get('coveredByTurnId'),
        'covered_evidence': intent.get('evidence'),
        'asked_at': intent.get('askedAt'),
        'created_at': intent.get('createdAt') or ts,
        'updated_at': ts,
    }


def save_intents(cfg: RuntimeConfig, intents: list[dict]) -> dict:
    if not isinstance(intents, list) or not intents:
        raise BadParams('intents 必须是非空数组')

    conn = connect(cfg.db_path)
    ts = now_iso()
    try:
        conn.execute('BEGIN')
        for item in intents:
            repo.upsert_intent(conn, _row(item, ts))
        conn.execute('COMMIT')
        return {'saved': True, 'count': len(intents)}
    except Exception:
        conn.execute('ROLLBACK')
        raise
    finally:
        conn.close()


def _dict(row) -> dict:
    return {
        'id': row['id'],
        'sessionId': row['session_id'],
        'phase': row['phase'],
        'dimension': row['dimension'],
        'objective': row['objective'],
        'priority': row['priority'],
        'difficulty': row['difficulty'],
        'constraints': json.loads(row['constraints_json']),
        'status': row['status'],
        'source': row['source'],
        'order': row['sort_order'],
        'statusReason': row['status_reason'],
        'coveredByTurnId': row['covered_by_turn_id'],
        'evidence': row['covered_evidence'],
        'askedAt': row['asked_at'],
    }


def list_intents(cfg: RuntimeConfig, session_id: str) -> list[dict]:
    conn = connect(cfg.db_path)
    try:
        return [_dict(r) for r in repo.list_intents(conn, session_id)]
    finally:
        conn.close()


def update_intent(
    cfg: RuntimeConfig,
    *,
    intent_id: str,
    status: str,
    reason: str | None = None,
    covered_by_turn_id: str | None = None,
    evidence: str | None = None,
) -> dict:
    if status not in STATUSES:
        raise BadParams(f'未知意图状态: {status}')

    conn = connect(cfg.db_path)
    ts = now_iso()
    try:
        current = repo.get_intent(conn, intent_id)
        if current is None:
            raise NotFound(f'意图不存在: {intent_id}')

        current_status = current['status']
        if current_status in TERMINAL:
            raise BadParams(f'终态意图不可再变更: {current_status}')
        if current_status == 'asked' and status == 'covered_by_answer':
            raise BadParams('已问过的意图不能转为“被他答覆盖”')
        if status == 'covered_by_answer' and (not covered_by_turn_id or not evidence):
            raise BadParams('covered_by_answer 必须提供来源轮次与原文证据')
        if status in {'skipped', 'invalidated'} and not (reason and reason.strip()):
            raise BadParams(f'{status} 必须给出原因')

        repo.update_status(
            conn,
            intent_id=intent_id,
            status=status,
            reason=reason,
            covered_by_turn_id=covered_by_turn_id,
            covered_evidence=evidence,
            ts=ts,
        )
        row = repo.get_intent(conn, intent_id)
        assert row is not None
        return _dict(row)
    finally:
        conn.close()
