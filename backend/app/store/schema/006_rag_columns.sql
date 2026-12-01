ALTER TABLE chunks ADD COLUMN heading_path TEXT NOT NULL DEFAULT '[]';

ALTER TABLE chunks ADD COLUMN content_type TEXT NOT NULL DEFAULT 'paragraph';

ALTER TABLE chunks ADD COLUMN char_start INTEGER;

ALTER TABLE chunks ADD COLUMN char_end INTEGER;

ALTER TABLE documents ADD COLUMN source_root TEXT;

ALTER TABLE documents ADD COLUMN source_path TEXT;

ALTER TABLE documents ADD COLUMN content_hash TEXT;

CREATE INDEX IF NOT EXISTS idx_documents_workspace_source
  ON documents(workspace_id, source_path);

CREATE INDEX IF NOT EXISTS idx_chunks_document_ordinal ON chunks(document_id, ordinal);
