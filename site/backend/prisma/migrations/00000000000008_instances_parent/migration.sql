-- The indexes @psytogen/flow's shape added in its form 8, as its own setup adds them (`ddl`).
CREATE INDEX IF NOT EXISTS instances_parent ON instances (parent, started_at, id COLLATE "C") WHERE parent IS NOT NULL AND state <> 'closed'::text;
