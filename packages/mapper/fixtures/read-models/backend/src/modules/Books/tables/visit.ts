import { repository, stageStatement } from "@psytogen/flow";

export const visit = repository((book: string) =>
	stageStatement((sql) => sql`UPDATE "Visit" SET count = 1 WHERE id = ${book}`),
);
