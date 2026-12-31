BEGIN;

-- Prisma's record of this migration ends in the migration's own transaction:
-- one that is still open left nothing of it.
DO $$ BEGIN
  IF to_regclass('_prisma_migrations') IS NOT NULL THEN
    UPDATE _prisma_migrations SET finished_at = now()
      WHERE migration_name = '20261221120000_memory'
        AND finished_at IS NULL AND rolled_back_at IS NULL;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'Prisma has no record of 20261221120000_memory begun; next: let Prisma apply it, its directory of that name';
    END IF;
  END IF;
END $$;

-- CreateTable
CREATE TABLE "memory" (
    "id" TEXT NOT NULL,
    "seq" INTEGER NOT NULL,
    "state" JSONB NOT NULL,
    "agent" TEXT NOT NULL,
    "party" TEXT NOT NULL,
    "day" TEXT NOT NULL,

    CONSTRAINT "memory_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "memory_party_agent_day_idx" ON "memory"("party", "agent", "day");

COMMIT;
