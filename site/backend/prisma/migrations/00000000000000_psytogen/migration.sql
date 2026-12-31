-- The tables @psytogen/flow requires, as its own setup creates them (`ddl`).
CREATE TABLE IF NOT EXISTS facts (
	id bigserial PRIMARY KEY,
	entity_id text NOT NULL,
	seq integer NOT NULL,
	kind text NOT NULL,
	payload jsonb NOT NULL,
	recorded_at timestamptz NOT NULL DEFAULT now(),
	UNIQUE (entity_id, seq)
);

CREATE INDEX IF NOT EXISTS facts_kind_entity ON facts (kind, entity_id);

CREATE TABLE IF NOT EXISTS instances (
	id text PRIMARY KEY,
	flow text NOT NULL,
	by text,
	thread text NOT NULL,
	segment integer NOT NULL,
	parent text,
	started_at timestamptz NOT NULL,
	state text NOT NULL,
	head integer NOT NULL,
	inbox integer NOT NULL,
	due timestamptz,
	fold jsonb NOT NULL
);

CREATE INDEX IF NOT EXISTS instances_state ON instances (state, flow);

CREATE INDEX IF NOT EXISTS instances_due ON instances (due, flow);

CREATE INDEX IF NOT EXISTS instances_by ON instances (by, flow, started_at);
