-- The indexes @psytogen/flow's shape added in its form 9, as its own setup adds them (`ddl`).
CREATE INDEX IF NOT EXISTS instances_flow_ended ON instances (flow, state, (fold #> '{now,end,at}'::text[]), id COLLATE "C") WHERE state = ANY (ARRAY['completed'::text, 'failed'::text, 'closed'::text]);
