from __future__ import annotations

CURRENT_STATES = frozenset(
    {
        "created",
        "preparing",
        "asking",
        "listening",
        "transcribing",
        "evaluating",
        "finished",
        "closed",
        "interrupted",
        "failed",
        "error",
    }
)


def is_legacy_state(state: str) -> bool:
    return state not in CURRENT_STATES


def mark_legacy(session: dict) -> dict:
    return {**session, "legacy": is_legacy_state(str(session.get("state", "")))}
