import { gateway } from "@psytogen/flow";
import { Effect } from "effect";
import { openJournal, unreadable } from "../journal-read.js";

export const rowsRefolded = gateway(
	(databaseUrl: string, apply: boolean) =>
		Effect.scoped(
			Effect.flatMap(openJournal(databaseUrl), (store) =>
				Effect.gen(function* () {
					const rows = yield* store.refoldRows({ apply });
					return { ...rows, costs: yield* store.refoldCosts({ apply }) };
				}),
			),
		).pipe(Effect.catch(unreadable(databaseUrl))),
	{ sends: true, reaches: "Postgres" },
);
