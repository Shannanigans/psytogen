-- The indexes @psytogen/flow's shape added in its form 4, as its own setup adds them (`ddl`).
CREATE INDEX IF NOT EXISTS facts_message_from ON facts (entity_id, (payload ->> 'from'::text), recorded_at) WHERE kind = 'message_received'::text AND (payload ->> 'name'::text) = 'message'::text;
