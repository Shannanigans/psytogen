import { gateway } from "@psytogen/flow";
import { Effect } from "effect";
import { openJournal, unreadable } from "../journal-read.js";
import { segmentShown } from "../segments.js";

export const segmentAt = gateway(
	(databaseUrl: string, flowId: string) =>
		Effect.scoped(
			Effect.flatMap(openJournal(databaseUrl), (store) =>
				segmentShown(store, flowId),
			),
		).pipe(Effect.catchTag("StoreError", unreadable(databaseUrl))),
	{ sends: false, reaches: "Postgres" },
);
