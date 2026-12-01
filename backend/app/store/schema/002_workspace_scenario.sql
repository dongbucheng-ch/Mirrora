CREATE TABLE IF NOT EXISTS scenarios (
  id            TEXT PRIMARY KEY,
  name          TEXT NOT NULL,
  version       TEXT NOT NULL,
  category      TEXT,
  role          TEXT,
  seniority     TEXT,
  config_json   TEXT NOT NULL,
  created_at    TEXT NOT NULL,
  updated_at    TEXT NOT NULL,
  UNIQUE(name, version)
);

CREATE TABLE IF NOT EXISTS workspaces (
  id            TEXT PRIMARY KEY,
  name          TEXT NOT NULL,
  scenario_id   TEXT REFERENCES scenarios(id) ON DELETE SET NULL,
  status        TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active','archived')),
  created_at    TEXT NOT NULL,
  updated_at    TEXT NOT NULL
);

ALTER TABLE documents ADD COLUMN workspace_id TEXT REFERENCES workspaces(id) ON DELETE CASCADE;

ALTER TABLE qa_items ADD COLUMN workspace_id TEXT REFERENCES workspaces(id) ON DELETE CASCADE;

INSERT OR IGNORE INTO workspaces (id, name, scenario_id, status, created_at, updated_at)
SELECT id, name, NULL, 'active', created_at, updated_at FROM profiles;

UPDATE documents
SET workspace_id = profile_id
WHERE workspace_id IS NULL AND profile_id IN (SELECT id FROM workspaces);

UPDATE qa_items
SET workspace_id = profile_id
WHERE workspace_id IS NULL AND profile_id IN (SELECT id FROM workspaces);

CREATE INDEX IF NOT EXISTS idx_documents_workspace ON documents(workspace_id, kind);

CREATE INDEX IF NOT EXISTS idx_qa_workspace ON qa_items(workspace_id);
