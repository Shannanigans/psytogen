-- CreateTable
CREATE TABLE "meaning_index" (
    "id" TEXT NOT NULL,
    "seq" INTEGER NOT NULL,
    "agent" TEXT NOT NULL,
    "party" TEXT NOT NULL,
    "day" TEXT NOT NULL,
    "model" TEXT,

    CONSTRAINT "meaning_index_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "meaning_index_party_agent_day_idx" ON "meaning_index"("party", "agent", "day");
