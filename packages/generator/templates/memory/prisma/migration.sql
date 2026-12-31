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
