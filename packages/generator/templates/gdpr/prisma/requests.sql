-- CreateTable
CREATE TABLE "erasure_request" (
    "id" TEXT NOT NULL,
    "person" TEXT,
    "state" TEXT NOT NULL,
    "asked_at" TEXT NOT NULL,
    "runs_at" TEXT NOT NULL,
    "walked" BOOLEAN NOT NULL DEFAULT false,
    "still_left" JSONB NOT NULL DEFAULT '[]',

    CONSTRAINT "erasure_request_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "erasure_request_person_key" ON "erasure_request"("person");

-- CreateIndex
CREATE INDEX "erasure_request_state_id_idx" ON "erasure_request"("state", "id");

-- CreateTable
CREATE TABLE "erasure_remainder" (
    "person" TEXT NOT NULL,

    CONSTRAINT "erasure_remainder_pkey" PRIMARY KEY ("person")
);
