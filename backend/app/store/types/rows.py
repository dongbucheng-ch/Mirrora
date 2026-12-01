from __future__ import annotations

from typing import TypedDict


class WorkspaceRow(TypedDict):
    id: str
    name: str
    scenario_id: str | None
    status: str
    created_at: str
    updated_at: str


class SessionRow(TypedDict):
    id: str
    profile_id: str
    state: str
    phase: str
    preset: str
    followup_level: str
    planned_turns: int
    total_score: float | None
    created_at: str


class TurnRow(TypedDict):
    id: str
    session_id: str
    idx: int
    phase: str
    question: str
    answer: str | None
    answer_display: str | None
    followup_depth: int
    skipped: int


class IntentRow(TypedDict):
    id: str
    session_id: str
    phase: str
    objective: str
    status: str
    source: str
    sort_order: int


class ReportRow(TypedDict):
    id: str
    session_id: str
    overall: float
    md: str
    created_at: str
