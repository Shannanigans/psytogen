-- The columns @psytogen/flow's shape added in its form 2, as its own setup adds them (`ddl`).
ALTER TABLE facts ADD COLUMN IF NOT EXISTS version integer NOT NULL DEFAULT 1;
