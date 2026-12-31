import { repository, stageStatement, type Writes } from "@psytogen/flow";
import type { Effect } from "effect";

export const endSessions = repository(
	(before: Date): Effect.Effect<void, never, Writes> =>
		stageStatement(
			(sql) => sql`DELETE FROM "session" WHERE "createdAt" < ${before}`,
		),
);
