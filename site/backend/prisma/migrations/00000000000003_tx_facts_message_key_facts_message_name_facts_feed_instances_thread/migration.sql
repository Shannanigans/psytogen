-- The columns and indexes @psytogen/flow's shape added in its form 3, as its own setup adds them (`ddl`).
ALTER TABLE facts ADD COLUMN IF NOT EXISTS tx bigint NOT NULL DEFAULT ((pg_current_xact_id())::text)::bigint;

CREATE INDEX IF NOT EXISTS facts_message_key ON facts (entity_id, (payload ->> 'key'::text)) WHERE kind = 'message_received'::text AND payload ? 'key'::text;

CREATE INDEX IF NOT EXISTS facts_message_name ON facts (entity_id, (payload ->> 'name'::text), seq) WHERE kind = 'message_received'::text;

CREATE INDEX IF NOT EXISTS facts_feed ON facts (kind, tx, id);

CREATE INDEX IF NOT EXISTS instances_thread ON instances (thread, segment);
