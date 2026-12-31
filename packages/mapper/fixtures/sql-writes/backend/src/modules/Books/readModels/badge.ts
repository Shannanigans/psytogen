import type { PostgresStore } from "@psytogen/flow";

type Sql = PostgresStore["sql"];

export const projectBadge =
	(sql: Sql) => (written: ReadonlyArray<{ entityId: string }>) =>
		written.map((fact) => sql`DELETE FROM badge WHERE id = ${fact.entityId}`);
