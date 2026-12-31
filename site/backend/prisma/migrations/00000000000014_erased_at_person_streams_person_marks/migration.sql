BEGIN;

-- The columns and tables @psytogen/flow's shape added in its form 14, as its own setup adds them (`ddl`).
ALTER TABLE facts ADD COLUMN IF NOT EXISTS erased_at timestamptz;

CREATE TABLE IF NOT EXISTS person_streams (
	entity_id text NOT NULL,
	person text NOT NULL,
	holds boolean NOT NULL,
	PRIMARY KEY (entity_id, person)
);

CREATE INDEX IF NOT EXISTS person_streams_person ON person_streams (person, entity_id);

CREATE TABLE IF NOT EXISTS person_marks (
	kind text PRIMARY KEY,
	marks text NOT NULL
);

COMMIT;
