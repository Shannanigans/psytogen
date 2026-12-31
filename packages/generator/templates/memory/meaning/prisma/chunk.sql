-- External to Prisma's migrations (`prisma.config.ts`, `tables.external`): a column
-- changed in the model `MeaningChunk` is changed in a migration of its own, by hand.
CREATE EXTENSION IF NOT EXISTS vector;

CREATE TABLE "meaning_chunk" (
    "document_id" TEXT NOT NULL,
    "chunk" INTEGER NOT NULL,
    "text" TEXT NOT NULL,
    "embedding" halfvec({{dims}}),
    CONSTRAINT "meaning_chunk_pkey" PRIMARY KEY ("document_id","chunk")
);

ALTER TABLE "meaning_chunk" ADD CONSTRAINT "meaning_chunk_document_id_fkey" FOREIGN KEY ("document_id") REFERENCES "meaning_index"("id") ON DELETE CASCADE ON UPDATE CASCADE;
