from __future__ import annotations

from ..core.config import RuntimeConfig
from ..core.errors import BadParams
from ..core.protocol import method
from .service_report import get_report, save_report


def _require_str(params: dict, key: str) -> str:
    value = params.get(key)
    if not isinstance(value, str) or not value.strip():
        raise BadParams(f'缺少参数 {key}（非空字符串）')
    return value


@method('report.save')
def report_save(params: dict) -> dict:
    cfg = RuntimeConfig.from_params(params)
    session_id = _require_str(params, 'sessionId')
    status = _require_str(params, 'status')

    payload = params.get('report')
    if payload is not None and not isinstance(payload, dict):
        raise BadParams('report 必须是对象或 null')

    md = params.get('md')
    if md is not None and not isinstance(md, str):
        raise BadParams('md 必须是字符串或 null')

    error = params.get('error')
    if error is not None and not isinstance(error, str):
        raise BadParams('error 必须是字符串或 null')

    return save_report(cfg, session_id=session_id, status=status, payload=payload, md=md, error=error)


@method('report.get')
def report_get(params: dict) -> dict:
    cfg = RuntimeConfig.from_params(params)
    session_id = _require_str(params, 'sessionId')
    return get_report(cfg, session_id)
