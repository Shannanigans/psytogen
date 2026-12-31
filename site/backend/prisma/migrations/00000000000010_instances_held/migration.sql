-- The indexes @psytogen/flow's shape added in its form 10, as its own setup adds them (`ddl`).
CREATE INDEX IF NOT EXISTS instances_held ON instances ((fold #>> '{now,hold,payload,reason}'::text[]), COALESCE(due, 'infinity'::timestamp with time zone), id COLLATE "C") WHERE state = 'held'::text;
