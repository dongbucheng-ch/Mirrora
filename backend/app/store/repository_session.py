from __future__ import annotations

import sqlite3


def upsert_session(conn: sqlite3.Connection, row: dict) -> None:
    conn.execute(
        """
        INSERT INTO sessions (
          id, profile_id, workspace_id, scenario_id, scenario_snapshot, preset, followup_level,
          effective_config, scoring_rules_version, state, phase, planned_turns, model_chat,
          model_score, started_at, ended_at, total_score, created_at, updated_at
        ) VALUES (
          :id, :profile_id, :workspace_id, :scenario_id, :scenario_snapshot, :preset, :followup_level,
          :effective_config, :scoring_rules_version, :state, :phase, :planned_turns, :model_chat,
          :model_score, :started_at, :ended_at, :total_score, :created_at, :updated_at
        )
        ON CONFLICT(id) DO UPDATE SET
          workspace_id = excluded.workspace_id,
          scenario_id = excluded.scenario_id,
          scenario_snapshot = excluded.scenario_snapshot,
          preset = excluded.preset,
          followup_level = excluded.followup_level,
          effective_config = excluded.effective_config,
          scoring_rules_version = excluded.scoring_rules_version,
          state = excluded.state,
          phase = excluded.phase,
          planned_turns = excluded.planned_turns,
          started_at = excluded.started_at,
          ended_at = excluded.ended_at,
          total_score = excluded.total_score,
          updated_at = excluded.updated_at
        """,
        row,
    )


def upsert_turn(conn: sqlite3.Connection, row: dict) -> None:
    conn.execute(
        """
        INSERT INTO turns (
          id, session_id, idx, question_no, phase, question, question_sources, qa_item_id,
          answer, answer_display, answer_source, followup_depth, skipped, scoring_failed,
          qa_hit, started_at, answered_at
        ) VALUES (
          :id, :session_id, :idx, :question_no, :phase, :question, :question_sources, :qa_item_id,
          :answer, :answer_display, :answer_source, :followup_depth, :skipped, :scoring_failed,
          :qa_hit, :started_at, :answered_at
        )
        ON CONFLICT(id) DO UPDATE SET
          idx = excluded.idx,
          question_no = excluded.question_no,
          phase = excluded.phase,
          question = excluded.question,
          question_sources = excluded.question_sources,
          qa_item_id = excluded.qa_item_id,
          answer = excluded.answer,
          answer_display = excluded.answer_display,
          answer_source = excluded.answer_source,
          followup_depth = excluded.followup_depth,
          skipped = excluded.skipped,
          scoring_failed = excluded.scoring_failed,
          qa_hit = excluded.qa_hit,
          started_at = excluded.started_at,
          answered_at = excluded.answered_at
        """,
        row,
    )


def upsert_score_v2(conn: sqlite3.Connection, row: dict) -> None:
    conn.execute(
        """
        INSERT INTO turn_scores_v2 (
          id, turn_id, dimension, score, comment, evidence, model, scoring_rules_version, invalid, scored_at
        ) VALUES (
          :id, :turn_id, :dimension, :score, :comment, :evidence, :model, :scoring_rules_version, :invalid, :scored_at
        )
        ON CONFLICT(turn_id, dimension) DO UPDATE SET
          score = excluded.score,
          comment = excluded.comment,
          evidence = excluded.evidence,
          model = excluded.model,
          scoring_rules_version = excluded.scoring_rules_version,
          invalid = excluded.invalid,
          scored_at = excluded.scored_at
        """,
        row,
    )


def get_session(conn: sqlite3.Connection, session_id: str) -> sqlite3.Row | None:
    return conn.execute("SELECT * FROM sessions WHERE id = ?", (session_id,)).fetchone()


def list_sessions(
    conn: sqlite3.Connection, limit: int, offset: int, workspace_id: str | None = None
) -> list[sqlite3.Row]:
    if workspace_id:
        return conn.execute(
            "SELECT * FROM sessions WHERE workspace_id = ? "
            "ORDER BY updated_at DESC, created_at DESC LIMIT ? OFFSET ?",
            (workspace_id, limit, offset),
        ).fetchall()
    return conn.execute(
        "SELECT * FROM sessions ORDER BY updated_at DESC, created_at DESC LIMIT ? OFFSET ?",
        (limit, offset),
    ).fetchall()


def list_turns(conn: sqlite3.Connection, session_id: str) -> list[sqlite3.Row]:
    return conn.execute(
        "SELECT * FROM turns WHERE session_id = ? ORDER BY idx ASC", (session_id,)
    ).fetchall()


def list_scores_v2(conn: sqlite3.Connection, turn_ids: list[str]) -> list[sqlite3.Row]:
    if not turn_ids:
        return []
    marks = ",".join("?" for _ in turn_ids)
    return conn.execute(
        f"SELECT * FROM turn_scores_v2 WHERE turn_id IN ({marks}) ORDER BY turn_id, dimension",
        turn_ids,
    ).fetchall()
