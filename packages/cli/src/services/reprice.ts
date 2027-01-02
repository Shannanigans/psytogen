import { service } from "@psytogen/flow";
import { Effect, Schema } from "effect";
import { callsRepriced } from "../gateways/callsRepriced.js";

const Text = Schema.optional(Schema.String);

export const reprice = service({
	name: "reprice",
	description:
		"Recorded model calls priced again by the rate each one's adapter answers now, at the call's own usage and instant: each whose credits would change, and each it cannot price, corrected by a fact appended where asked to apply.",
	input: Schema.Struct({
		flowId: Text,
		since: Text,
		until: Text,
		model: Text,
		adapter: Text,
		seq: Schema.optional(Schema.Number),
		credits: Schema.optional(Schema.Number),
		apply: Schema.Boolean,
		reason: Text,
		by: Text,
		root: Schema.String,
		adapters: Schema.Record(Schema.String, Schema.String),
		database: Schema.String,
	}),
	run: ({ database, root, adapters, ...asked }) =>
		Effect.gen(function* () {
			return yield* callsRepriced(database, { root, adapters }, asked);
		}),
});
