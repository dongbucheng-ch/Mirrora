from __future__ import annotations

import json

from ..core.config import RuntimeConfig
from ..core.errors import BadParams, NotFound
from ..store import connect, now_iso
from . import repository_report as repo

STATUSES = {'pending', 'generating', 'ready', 'failed', 'not_applicable'}


def save_report(cfg: RuntimeConfig, *, session_id: str, status: str, payload: dict | None,
                md: str | None, error: str | None) -> dict:
    if status not in STATUSES:
        raise BadParams(f'未知报告状态: {status}')

    conn = connect(cfg.db_path)
    ts = now_iso()
    in_tx = False
    try:
        row = conn.execute('SELECT id FROM sessions WHERE id = ?', (session_id,)).fetchone()
        if row is None:
            raise NotFound(f'会话不存在: {session_id}')

        conn.execute('BEGIN')
        in_tx = True
        if status == 'ready':
            if not isinstance(payload, dict):
                raise BadParams('ready 状态必须提供 payload')
            coverage = payload.get('coverage') or {}
            repo.upsert_report(
                conn,
                {
                    'id': payload['id'],
                    'session_id': session_id,
                    'overall': payload['overall'] if payload.get('overall') is not None else 0.0,
                    'dims': json.dumps(payload.get('dims') or [], ensure_ascii=False),
                    'coverage': payload.get('payloadVersion', 1),
                    'md': md or '',
                    'payload': json.dumps(payload, ensure_ascii=False),
                    'created_at': payload.get('generatedAt') or ts,
                    'intent_coverage': coverage.get('intentCoverage'),
                    'completion_rate': coverage.get('completionRate'),
                    'qa_coverage': coverage.get('qaCoverage'),
                    'payload_version': payload.get('payloadVersion'),
                    'partial': 1 if payload.get('partial') else 0,
                    'overall_available': 1 if payload.get('overallAvailable') else 0,
                },
            )
        repo.update_report_status(conn, session_id=session_id, status=status, error=error)
        conn.execute('COMMIT')
        in_tx = False
        return {'saved': True, 'status': status}
    except Exception:
        if in_tx:
            conn.execute('ROLLBACK')
        raise
    finally:
        conn.close()


def get_report(cfg: RuntimeConfig, session_id: str) -> dict:
    conn = connect(cfg.db_path)
    try:
        status_row = repo.get_report_status(conn, session_id)
        if status_row is None:
            raise NotFound(f'会话不存在: {session_id}')

        status = status_row['report_status']
        error = status_row['report_error']
        row = repo.get_report(conn, session_id)

        return {
            'status': status,
            'error': error,
            'report': None if row is None else {
                'id': row['id'],
                'sessionId': row['session_id'],
                'overall': row['overall'],
                'dims': json.loads(row['dims']),
                'payload': json.loads(row['payload']),
                'md': row['md'],
                'intentCoverage': row['intent_coverage'],
                'completionRate': row['completion_rate'],
                'qaCoverage': row['qa_coverage'],
                'payloadVersion': row['payload_version'],
                'partial': None if row['partial'] is None else bool(row['partial']),
                'overallAvailable': None if row['overall_available'] is None else bool(row['overall_available']),
                'createdAt': row['created_at'],
            },
        }
    finally:
        conn.close()
