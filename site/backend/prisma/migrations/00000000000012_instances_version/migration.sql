BEGIN;

-- The columns @psytogen/flow's shape added in its form 12, as its own setup adds them (`ddl`), and fills them: once it has run, a process on the package before it adds no row there.
ALTER TABLE instances ADD COLUMN IF NOT EXISTS version text;

UPDATE instances SET version = (SELECT payload ->> 'version' FROM facts WHERE entity_id = instances.id AND seq = 1) WHERE version IS NULL;

ALTER TABLE instances ALTER COLUMN version SET NOT NULL;

COMMIT;
