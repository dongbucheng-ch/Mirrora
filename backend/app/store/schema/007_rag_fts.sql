CREATE VIRTUAL TABLE IF NOT EXISTS chunks_fts USING fts5(
  chunk_id UNINDEXED,
  profile_id UNINDEXED,
  kind UNINDEXED,
  title,
  heading_path,
  body,
  code,
  tokenize = 'unicode61'
);

CREATE TABLE IF NOT EXISTS rag_index_meta (
  profile_id    TEXT PRIMARY KEY,
  provider      TEXT NOT NULL DEFAULT 'fts5',
  schema_version INTEGER NOT NULL DEFAULT 1,
  status        TEXT NOT NULL DEFAULT 'pending'
                CHECK (status IN ('pending','indexing','ready','failed')),
  chunk_count   INTEGER NOT NULL DEFAULT 0,
  error         TEXT,
  updated_at    TEXT NOT NULL
);
