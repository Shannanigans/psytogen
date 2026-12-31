BEGIN;

-- Prisma's record of this migration ends in the migration's own transaction:
-- one that is still open left nothing of it.
DO $$ BEGIN
  IF to_regclass('_prisma_migrations') IS NOT NULL THEN
    UPDATE _prisma_migrations SET finished_at = now()
      WHERE migration_name = '20261230171023_address'
        AND finished_at IS NULL AND rolled_back_at IS NULL;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'Prisma has no record of 20261230171023_address begun; next: let Prisma apply it, its directory of that name';
    END IF;
  END IF;
END $$;

-- CreateTable
CREATE TABLE "address" (
    "id" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "address" TEXT NOT NULL,

    CONSTRAINT "address_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "address_address_key" ON "address"("address");

-- An entry's id was its address, which no erasure reaches: each is given a
-- random one, and its address a row, the one place left that holds it.
CREATE TEMPORARY TABLE crossed ON COMMIT DROP AS
  SELECT entity_id AS was,
         replace(gen_random_uuid()::text, '-', '') AS id,
         payload->>'email' AS email,
         payload->>'id' AS address
    FROM facts
   WHERE kind = 'WaitlistJoined' AND seq = 1;

INSERT INTO "address" (id, email, address)
  SELECT id, email, address FROM crossed;

-- A press whose flow has not recorded it, waiting still or failed: whoever
-- pressed was told that they are on the list.
INSERT INTO "address" (id, email, address)
  SELECT payload->'input'->>'id',
         btrim(payload->'input'->>'email'),
         lower(btrim(payload->'input'->>'email'))
    FROM facts
   WHERE kind = 'flow_started' AND payload->>'flow' = 'Waitlist.join'
     AND payload->'input' ? 'email'
   ORDER BY recorded_at
  ON CONFLICT DO NOTHING;

UPDATE facts
   SET entity_id = 'Waitlist:' || crossed.id,
       payload = jsonb_build_object('type', 'WaitlistJoined', 'id', crossed.id)
  FROM crossed
 WHERE facts.entity_id = crossed.was;

-- A finished step names each entity it recorded on, and the seq it read there.
UPDATE facts
   SET payload = payload || jsonb_build_object(
         'from', jsonb_build_object('Waitlist:' || crossed.id, payload->'from'->crossed.was),
         'entities', jsonb_build_array('Waitlist:' || crossed.id))
  FROM crossed
 WHERE facts.kind = 'step_completed' AND facts.entity_id LIKE 'Waitlist.join:%'
   AND facts.payload->'entities' ? crossed.was;

UPDATE facts
   SET payload = payload #- '{input,email}'
 WHERE kind = 'flow_started' AND payload->>'flow' = 'Waitlist.join';

DO $$ BEGIN
  IF EXISTS (SELECT FROM facts WHERE entity_id LIKE 'Waitlist%'
              AND strpos(entity_id || payload::text, '@') > 0) THEN
    RAISE EXCEPTION 'a fact of the waitlist still holds an address, and nothing was changed; next: read the facts whose entity_id begins Waitlist and hold an @, and add what holds it to this migration';
  END IF;
END $$;

COMMIT;
