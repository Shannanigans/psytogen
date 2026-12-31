import { randomUUID } from "node:crypto";
import {
	type JournalStore,
	type Refusal,
	repository,
	stageStatement,
	type Writes,
} from "@psytogen/flow";
import { landNow } from "@psytogen/runtime";
import type { Effect } from "effect";
import type { RequestNote } from "../Backup/note.ts";
import { moveOf } from "./request.ts";

export const restoreRequests = repository(
	(
		notes: readonly RequestNote[],
	): Effect.Effect<void, Refusal, JournalStore | Writes> => {
		const off = moveOf("cancel").to;
		const notBegun = [...moveOf("ask").from, ...moveOf("cancel").from];
		return landNow(
			stageStatement(
				(sql) =>
					sql`INSERT INTO "erasure_request" AS held (id, person, state, asked_at, runs_at)
					SELECT * FROM unnest(
						${notes.map(() => randomUUID())}::text[],
						${notes.map(({ person }) => person)}::text[],
						${notes.map(({ state }) => state)}::text[],
						${notes.map(({ askedAt }) => askedAt)}::text[],
						${notes.map(({ runsAt }) => runsAt)}::text[])
					ON CONFLICT (person) DO UPDATE SET id = EXCLUDED.id, state = EXCLUDED.state,
						asked_at = EXCLUDED.asked_at, runs_at = EXCLUDED.runs_at
					WHERE held.state = ANY(${notBegun}::text[])
					AND (held.asked_at, held.state = ${off}) < (EXCLUDED.asked_at, EXCLUDED.state = ${off})`,
			),
		);
	},
);
