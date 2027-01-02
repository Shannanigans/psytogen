import { service } from "@psytogen/flow";
import { Effect, Schema } from "effect";
import { rowsRefolded } from "../gateways/rowsRefolded.js";

export const refold = service({
	name: "refold",
	description:
		"Every flow instance's row held against its journal folded again, and the rows of what model calls cost against every journal: how many were read and each that is wrong, written again from the journals where asked to apply.",
	input: Schema.Struct({
		database: Schema.String,
		apply: Schema.Boolean,
	}),
	run: ({ database, apply }) =>
		Effect.gen(function* () {
			return yield* rowsRefolded(database, apply);
		}),
});
