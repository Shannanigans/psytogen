import { type JournalStore, query, repository } from "@psytogen/flow";
import { Effect } from "effect";
import { entityId } from "./facts.ts";
import { initial, type State } from "./state.ts";

export const answersOf = repository(
	(id: string): Effect.Effect<State, never, JournalStore> =>
		Effect.map(
			query(
				(sql) =>
					sql<{
						state: State;
					}>`SELECT state FROM "acceptances" WHERE id = ${entityId(id)}`,
			),
			([row]) => row?.state ?? initial,
		),
);
