import { Caller, refuse, service } from "@psytogen/flow";
import { Effect, Schema } from "effect";
import { registry, versionOf } from "../registry.ts";
import { mayRead, READ_REFUSED } from "../rule.ts";

export const read = service({
	name: "read",
	description:
		"Answers a policy's version in force today, or an earlier one by its number, with its text, its hash and the versions in force so far, newest first.",
	input: Schema.Struct({
		name: Schema.String,
		version: Schema.optional(Schema.Int),
	}),
	run: ({ name, version }) =>
		Effect.gen(function* () {
			if (!mayRead(yield* Caller)) {
				return yield* refuse(READ_REFUSED.reason, READ_REFUSED.next);
			}
			const found = versionOf(registry, name, version, new Date());
			if (found === undefined) {
				return yield* refuse(
					"no such policy, or no such version of it in force so far",
					"name a policy, and a version only to read an earlier one",
					"not found",
				);
			}
			const { version: number, from, text, hash } = found.version;
			return {
				name: found.policy.name,
				asks: found.policy.asks,
				version: number,
				from,
				text,
				hash,
				versions: found.held.map((each) => ({
					version: each.version,
					from: each.from,
				})),
			};
		}),
});
