BEGIN;

-- Prisma's record of this migration ends in the migration's own transaction:
-- one that is still open left nothing of it.
DO $$ BEGIN
  IF to_regclass('_prisma_migrations') IS NOT NULL THEN
    UPDATE _prisma_migrations SET finished_at = now()
      WHERE migration_name = '20270101024450_sending_stage'
        AND finished_at IS NULL AND rolled_back_at IS NULL;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'Prisma has no record of 20270101024450_sending_stage begun; next: let Prisma apply it, its directory of that name';
    END IF;
  END IF;
END $$;

-- A row written before this held its time alone: it is an issue that is done.
ALTER TABLE "sending" ADD COLUMN     "began" TIMESTAMPTZ(3),
ADD COLUMN     "digest" TEXT NOT NULL DEFAULT '',
ADD COLUMN     "fixed" BOOLEAN NOT NULL DEFAULT true,
ADD COLUMN     "refused" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "sent" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "stage" TEXT NOT NULL DEFAULT 'done',
ADD COLUMN     "subject" TEXT NOT NULL DEFAULT '',
ADD COLUMN     "text" TEXT,
ADD COLUMN     "trouble" TEXT,
ADD COLUMN     "unknown" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "unsent" INTEGER NOT NULL DEFAULT 0,
ALTER COLUMN "at" DROP NOT NULL;

UPDATE "sending" SET "began" = "at";

ALTER TABLE "sending" ALTER COLUMN "began" SET NOT NULL,
ALTER COLUMN "digest" DROP DEFAULT,
ALTER COLUMN "fixed" DROP DEFAULT,
ALTER COLUMN "refused" DROP DEFAULT,
ALTER COLUMN "sent" DROP DEFAULT,
ALTER COLUMN "stage" DROP DEFAULT,
ALTER COLUMN "subject" DROP DEFAULT,
ALTER COLUMN "unknown" DROP DEFAULT,
ALTER COLUMN "unsent" DROP DEFAULT;

COMMIT;
