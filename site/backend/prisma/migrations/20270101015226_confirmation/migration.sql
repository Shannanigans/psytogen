BEGIN;

-- Prisma's record of this migration ends in the migration's own transaction:
-- one that is still open left nothing of it.
DO $$ BEGIN
  IF to_regclass('_prisma_migrations') IS NOT NULL THEN
    UPDATE _prisma_migrations SET finished_at = now()
      WHERE migration_name = '20270101015226_confirmation'
        AND finished_at IS NULL AND rolled_back_at IS NULL;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'Prisma has no record of 20270101015226_confirmation begun; next: let Prisma apply it, its directory of that name';
    END IF;
  END IF;
END $$;

-- CreateTable
CREATE TABLE "confirmation" (
    "id" TEXT NOT NULL,
    "entry" TEXT NOT NULL,
    "mark" TEXT NOT NULL,
    "at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "confirmation_pkey" PRIMARY KEY ("id")
);

COMMIT;
