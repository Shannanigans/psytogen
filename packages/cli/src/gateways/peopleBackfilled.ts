import { backfillPeople, gateway, refuse } from "@psytogen/flow";
import { Effect } from "effect";
import { openJournal, unreadable } from "../journal-read.js";
import { registeredMarks } from "../pipeline.js";
import { firstLineOf } from "../text.js";

export const peopleBackfilled = gateway(
	(databaseUrl: string, root: string) =>
		Effect.tryPromise({
			try: () => registeredMarks(root),
			catch: (cause) => cause,
		}).pipe(
			Effect.catch((cause) =>
				refuse(
					firstLineOf(cause),
					"run it in the project, its packages installed",
					"invalid",
				),
			),
			Effect.flatMap((marks) =>
				Effect.scoped(
					Effect.flatMap(openJournal(databaseUrl), (store) =>
						backfillPeople(store, marks),
					),
				).pipe(Effect.catch(unreadable(databaseUrl))),
			),
		),
	{ sends: true, reaches: "Postgres" },
);
