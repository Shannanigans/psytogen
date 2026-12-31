import { partyIn, refuse, service } from "@psytogen/flow";
import { Effect, Schema } from "effect";
import { flowsMigrated } from "../gateways/flowsMigrated.js";

export const migrate = service({
	name: "migrate",
	description:
		"A flow instance, or every open instance of a flow started at another version, shown as it would open at the version its code states now, or migrated to it: a line an instance, and whether one was refused.",
	input: Schema.Struct({
		target: Schema.String,
		before: Schema.optional(Schema.String),
		to: Schema.optional(Schema.Number),
		apply: Schema.Boolean,
		by: Schema.optional(Schema.String),
		root: Schema.String,
		registrations: Schema.Record(Schema.String, Schema.String),
		standing: Schema.Array(Schema.String),
		database: Schema.String,
	}),
	run: ({ target, before, to, apply, by, database, ...project }) =>
		Effect.gen(function* () {
			const party = by === undefined ? undefined : partyIn(by);
			if (by !== undefined && party === undefined) {
				return yield* refuse(
					`${by} is no party id`,
					"name who migrates it as <kind>:<name>, such as user:<id>",
					"invalid",
				);
			}
			return yield* flowsMigrated(database, project, target, {
				before,
				to,
				apply,
				by: party,
			});
		}),
});
