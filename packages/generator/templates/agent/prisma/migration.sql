-- CreateTable
CREATE TABLE "agents" (
    "id" TEXT NOT NULL,
    "seq" INTEGER NOT NULL,
    "state" JSONB NOT NULL,
    "persona" TEXT NOT NULL,
    "model" TEXT NOT NULL,
    "by" TEXT NOT NULL,
    "retired" BOOLEAN NOT NULL,

    CONSTRAINT "agents_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "agent_tools" (
    "agent_id" TEXT NOT NULL,
    "tool" TEXT NOT NULL,

    CONSTRAINT "agent_tools_pkey" PRIMARY KEY ("agent_id","tool")
);

-- CreateTable
CREATE TABLE "agent_delegates" (
    "agent_id" TEXT NOT NULL,
    "delegate_id" TEXT NOT NULL,

    CONSTRAINT "agent_delegates_pkey" PRIMARY KEY ("agent_id","delegate_id")
);

-- AddForeignKey
ALTER TABLE "agent_tools" ADD CONSTRAINT "agent_tools_agent_id_fkey" FOREIGN KEY ("agent_id") REFERENCES "agents"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "agent_delegates" ADD CONSTRAINT "agent_delegates_agent_id_fkey" FOREIGN KEY ("agent_id") REFERENCES "agents"("id") ON DELETE CASCADE ON UPDATE CASCADE;
