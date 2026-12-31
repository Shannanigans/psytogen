-- CreateTable
CREATE TABLE "{{index}}" (
    "id" TEXT NOT NULL,
    "seq" INTEGER NOT NULL,
    "state" JSONB NOT NULL,
    "by" TEXT,
    "stage" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "model" TEXT,

    CONSTRAINT "{{index}}_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "{{index}}_by_id_idx" ON "{{index}}"("by", "id");

