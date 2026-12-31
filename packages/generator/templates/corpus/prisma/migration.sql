-- External to Prisma's migrations (`prisma.config.ts`, `tables.external`): a column
-- changed in the model `{{Module}}Chunk` is changed in a migration of its own, by hand.
CREATE EXTENSION IF NOT EXISTS vector;

CREATE TABLE "{{chunk}}" (
    "document_id" TEXT NOT NULL,
    "chunk" INTEGER NOT NULL,
    "text" TEXT NOT NULL,
    "tsv" tsvector GENERATED ALWAYS AS (to_tsvector('english', "text")) STORED,
    "embedding" halfvec({{dims}}) NOT NULL,
    CONSTRAINT "{{chunk}}_pkey" PRIMARY KEY ("document_id","chunk")
);

ALTER TABLE "{{chunk}}" ADD CONSTRAINT "{{chunk}}_document_id_fkey" FOREIGN KEY ("document_id") REFERENCES "{{index}}"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE INDEX "{{chunk}}_embedding_hnsw" ON "{{chunk}}" USING hnsw ("embedding" halfvec_cosine_ops);

CREATE INDEX "{{chunk}}_tsv_gin" ON "{{chunk}}" USING gin ("tsv");
