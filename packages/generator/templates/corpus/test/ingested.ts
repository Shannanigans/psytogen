import {
	type Flow,
	flowOn,
	runFlow,
	runService,
	type Store,
} from "@psytogen/flow";
import { Effect } from "effect";
import { add } from "../src/modules/{{Module}}/services/add.ts";
import { ADMIN } from "../src/providers/procedures/roles.ts";

export const ingestedAsAdmin = <E>(
	ingestion: Flow<{ readonly id: string }, unknown, E>,
	store: Store,
	document: {
		readonly id: string;
		readonly title: string;
		readonly text: string;
	},
	by = "writer",
) =>
	Effect.flatMap(
		runService(
			add,
			document,
			{ source: "command", user: { id: by, role: ADMIN } },
			store,
		),
		() =>
			runFlow(ingestion, {
				store,
				id: flowOn(ingestion.name, document.id),
				input: { id: document.id },
				worker: "test",
			}),
	);
