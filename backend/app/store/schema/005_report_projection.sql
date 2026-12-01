ALTER TABLE reports ADD COLUMN intent_coverage REAL;

ALTER TABLE reports ADD COLUMN completion_rate REAL;

ALTER TABLE reports ADD COLUMN qa_coverage REAL;

ALTER TABLE reports ADD COLUMN payload_version INTEGER;

ALTER TABLE reports ADD COLUMN partial INTEGER CHECK (partial IN (0,1));

ALTER TABLE reports ADD COLUMN overall_available INTEGER CHECK (overall_available IN (0,1));
