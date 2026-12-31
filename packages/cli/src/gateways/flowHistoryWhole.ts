import { gateway, refuse } from "@psytogen/flow";
import { Effect } from "effect";
import { historyFileText } from "../history.js";
import { journalRead, NO_FLOW } from "../journal-read.js";

export const flowHistoryWhole = gateway(
	(flowId: string, databaseUrl: string, by: string | undefined) =>
		Effect.succeed((write: (part: string) => void) =>
			journalRead(databaseUrl, () =>
				historyFileText(flowId, databaseUrl, { by, write }),
			).pipe(
				Effect.flatMap((found) =>
					found === undefined
						? refuse(NO_FLOW.reason(flowId), NO_FLOW.next, "not found")
						: Effect.void,
				),
			),
		),
	{ sends: false, reaches: "Postgres" },
);
