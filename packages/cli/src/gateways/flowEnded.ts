import { endFlow, gateway, type PartyId, StoreError } from "@psytogen/flow";
import { Effect } from "effect";
import { openJournal } from "../journal-read.js";

export const flowEnded = gateway(
	(
		databaseUrl: string,
		flowId: string,
		options: { readonly by?: PartyId | undefined; readonly reason: string },
	) =>
		Effect.scoped(
			Effect.flatMap(openJournal(databaseUrl), (store) =>
				endFlow(store, flowId, options),
			),
		).pipe(
			Effect.catchDefect((defect) =>
				Effect.fail(new StoreError({ cause: defect })),
			),
		),
	{ sends: true, reaches: "Postgres" },
);
