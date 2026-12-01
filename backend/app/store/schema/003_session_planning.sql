ALTER TABLE sessions ADD COLUMN workspace_id TEXT REFERENCES workspaces(id) ON DELETE CASCADE;

ALTER TABLE sessions ADD COLUMN scenario_id TEXT REFERENCES scenarios(id) ON DELETE SET NULL;

ALTER TABLE sessions ADD COLUMN scenario_snapshot TEXT;

ALTER TABLE sessions ADD COLUMN effective_config TEXT;

ALTER TABLE sessions ADD COLUMN scoring_rules_version TEXT;

ALTER TABLE sessions ADD COLUMN blueprint TEXT;

ALTER TABLE sessions ADD COLUMN current_window TEXT;

ALTER TABLE sessions ADD COLUMN report_status TEXT NOT NULL DEFAULT 'not_applicable'
  CHECK (report_status IN ('pending','generating','ready','failed','not_applicable'));

ALTER TABLE sessions ADD COLUMN report_error TEXT;

ALTER TABLE sessions ADD COLUMN restarted_from_session_id TEXT
  REFERENCES sessions(id) ON DELETE SET NULL;

ALTER TABLE sessions ADD COLUMN updated_at TEXT NOT NULL DEFAULT '';

ALTER TABLE turns ADD COLUMN intent_id TEXT REFERENCES question_intents(id) ON DELETE SET NULL;

ALTER TABLE turns ADD COLUMN question_no INTEGER NOT NULL DEFAULT 0;

ALTER TABLE turns ADD COLUMN answer_display TEXT;

ALTER TABLE turns ADD COLUMN scoring_failed INTEGER NOT NULL DEFAULT 0 CHECK (scoring_failed IN (0,1));

CREATE TABLE IF NOT EXISTS question_intents (
  id                TEXT PRIMARY KEY,
  session_id        TEXT NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,
  phase             TEXT NOT NULL,
  dimension         TEXT,
  objective         TEXT NOT NULL,
  priority          INTEGER NOT NULL DEFAULT 0,
  difficulty        TEXT,
  constraints_json  TEXT NOT NULL DEFAULT '{}',
  status            TEXT NOT NULL DEFAULT 'pending'
                    CHECK (status IN ('pending','window','asked','completed','covered_by_answer','skipped','invalidated')),
  source            TEXT NOT NULL DEFAULT 'blueprint'
                    CHECK (source IN ('blueprint','opportunity')),
  sort_order        INTEGER NOT NULL DEFAULT 0,
  status_reason     TEXT,
  covered_by_turn_id TEXT REFERENCES turns(id) ON DELETE SET NULL,
  covered_evidence  TEXT,
  asked_at          TEXT,
  created_at        TEXT NOT NULL,
  updated_at        TEXT NOT NULL,
  UNIQUE(session_id, sort_order)
);

CREATE TABLE IF NOT EXISTS turn_scores_v2 (
  id                   TEXT PRIMARY KEY,
  turn_id              TEXT NOT NULL REFERENCES turns(id) ON DELETE CASCADE,
  dimension            TEXT NOT NULL,
  score                REAL NOT NULL CHECK (score >= 0 AND score <= 100),
  comment              TEXT NOT NULL,
  evidence             TEXT NOT NULL DEFAULT '[]',
  model                TEXT,
  scoring_rules_version TEXT,
  invalid              INTEGER NOT NULL DEFAULT 0 CHECK (invalid IN (0,1)),
  scored_at            TEXT NOT NULL,
  UNIQUE(turn_id, dimension)
);

UPDATE sessions SET updated_at = created_at WHERE updated_at = '';

UPDATE sessions SET report_status = 'not_applicable' WHERE report_status IS NULL;

UPDATE turns SET question_no = idx WHERE question_no = 0;

CREATE INDEX IF NOT EXISTS idx_sessions_workspace ON sessions(workspace_id, created_at);

CREATE INDEX IF NOT EXISTS idx_intents_session_status ON question_intents(session_id, status);

CREATE INDEX IF NOT EXISTS idx_intents_session_phase ON question_intents(session_id, phase);

CREATE INDEX IF NOT EXISTS idx_scores_v2_turn ON turn_scores_v2(turn_id);
