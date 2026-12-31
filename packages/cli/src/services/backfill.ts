import { service } from "@psytogen/flow";
import { Effect, Schema } from "effect";
import { peopleBackfilled } from "../gateways/peopleBackfilled.js";

export const backfill = service({
	name: "backfill",
	description:
		"Every marked fact of a journal, read by the project's marks for whose data each stream holds: how many of each marked kind.",
	input: Schema.Struct({
		root: Schema.String,
		database: Schema.String,
	}),
	run: ({ root, database }) =>
		Effect.gen(function* () {
			return yield* peopleBackfilled(database, root);
		}),
});
