-- CreateTable
CREATE TABLE "acceptances" (
    "id" TEXT NOT NULL,
    "seq" INTEGER NOT NULL,
    "state" JSONB NOT NULL,

    CONSTRAINT "acceptances_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "acceptance_answers" (
    "acceptance_id" TEXT NOT NULL,
    "person" TEXT NOT NULL,
    "policy" TEXT NOT NULL,
    "version" INTEGER NOT NULL,
    "standing" TEXT NOT NULL,
    "hash" TEXT NOT NULL,
    "at" TEXT NOT NULL,
    "withdrawn_at" TEXT,

    CONSTRAINT "acceptance_answers_pkey" PRIMARY KEY ("acceptance_id","policy","version")
);

-- CreateIndex
CREATE INDEX "acceptance_answers_policy_version_acceptance_id_idx" ON "acceptance_answers"("policy", "version", "acceptance_id");

-- AddForeignKey
ALTER TABLE "acceptance_answers" ADD CONSTRAINT "acceptance_answers_acceptance_id_fkey" FOREIGN KEY ("acceptance_id") REFERENCES "acceptances"("id") ON DELETE CASCADE ON UPDATE CASCADE;
