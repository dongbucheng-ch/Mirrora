from __future__ import annotations

from ..core.config import RuntimeConfig
from ..core.errors import BadParams
from ..core.protocol import method
from .service_intent import list_intents, save_intents, update_intent


def _require_str(params: dict, key: str) -> str:
    value = params.get(key)
    if not isinstance(value, str) or not value.strip():
        raise BadParams(f'缺少参数 {key}（非空字符串）')
    return value


@method('intent.save')
def intent_save(params: dict) -> dict:
    cfg = RuntimeConfig.from_params(params)
    raw = params.get('intents')
    if not isinstance(raw, list):
        raise BadParams('intents 必须是数组')
    return save_intents(cfg, raw)


@method('intent.list')
def intent_list(params: dict) -> dict:
    cfg = RuntimeConfig.from_params(params)
    session_id = _require_str(params, 'sessionId')
    return {'intents': list_intents(cfg, session_id)}


@method('intent.update')
def intent_update(params: dict) -> dict:
    cfg = RuntimeConfig.from_params(params)
    intent_id = _require_str(params, 'intentId')
    status = _require_str(params, 'status')

    reason = params.get('reason')
    covered_by_turn_id = params.get('coveredByTurnId')
    evidence = params.get('evidence')
    for name, value in (
        ('reason', reason),
        ('coveredByTurnId', covered_by_turn_id),
        ('evidence', evidence),
    ):
        if value is not None and not isinstance(value, str):
            raise BadParams(f'{name} 必须是字符串或 null')

    return {
        'intent': update_intent(
            cfg,
            intent_id=intent_id,
            status=status,
            reason=reason,
            covered_by_turn_id=covered_by_turn_id,
            evidence=evidence,
        )
    }
