import type { PostgresStore } from "@psytogen/flow";

type Sql = PostgresStore["sql"];

export const projectTally =
	(sql: Sql) => (written: ReadonlyArray<{ entityId: string }>) => {
		for (const fact of written) {
			sql`UPDATE tally SET count = count + 1 WHERE id = ${fact.entityId}`;
		}
	};
