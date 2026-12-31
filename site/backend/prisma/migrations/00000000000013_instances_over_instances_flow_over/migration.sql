BEGIN;

-- The indexes @psytogen/flow's shape added in its form 13, as its own setup adds them (`ddl`), and the indexes it dropped there, the rows there brought to it first: stop every process on the package before it, since one still running writes its rows as before.
UPDATE instances SET state = 'ended', fold = jsonb_set(fold, '{now,how}', '"ended"') WHERE state = 'failed' AND (SELECT payload ? 'reason' FROM facts WHERE entity_id = instances.id AND seq = (instances.fold #>> '{now,end,seq}'::text[])::integer) AND to_regclass(quote_ident(current_schema()) || '.instances_over') IS NULL;

CREATE INDEX IF NOT EXISTS instances_over ON instances (state, (fold #> '{now,end,at}'::text[]), id COLLATE "C") WHERE state = ANY (ARRAY['completed'::text, 'failed'::text, 'ended'::text, 'closed'::text]);

DROP INDEX IF EXISTS instances_ended, instances_failed;

CREATE INDEX IF NOT EXISTS instances_flow_over ON instances (flow, state, (fold #> '{now,end,at}'::text[]), id COLLATE "C") WHERE state = ANY (ARRAY['completed'::text, 'failed'::text, 'ended'::text, 'closed'::text]);

DROP INDEX IF EXISTS instances_flow_ended;

COMMIT;
