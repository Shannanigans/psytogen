-- The indexes @psytogen/flow's shape added in its form 7, as its own setup adds them (`ddl`), and the indexes it dropped there.
CREATE INDEX IF NOT EXISTS instances_ended ON instances (state, (fold #> '{now,end,at}'::text[]), id COLLATE "C") WHERE state = ANY (ARRAY['completed'::text, 'failed'::text, 'closed'::text]);

DROP INDEX IF EXISTS instances_failed;
