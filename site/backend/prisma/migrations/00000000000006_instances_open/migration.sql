-- The indexes @psytogen/flow's shape added in its form 6, as its own setup adds them (`ddl`).
CREATE INDEX IF NOT EXISTS instances_open ON instances (state, COALESCE(due, 'infinity'::timestamp with time zone), id COLLATE "C") WHERE state = ANY (ARRAY['open'::text, 'running'::text, 'retrying'::text, 'waiting'::text, 'failing'::text, 'held'::text]);
