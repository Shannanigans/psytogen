// A migration that leaves out the flow's first step runs it again: a
// {{Module}} already made stages nothing, never a refusal.

import { Caller, refuse, service } from "@psytogen/flow";
import { Effect, Schema } from "effect";
import { decide } from "../decide.ts";
import { append, load } from "../repository.ts";
import { CREATE_REFUSED, mayCreate } from "../rule.ts";
import { sampleCreate } from "../samples.ts";

export const make = service({
	name: "make",
	description:
		"Makes one {{Module}} for its caller inside the flow that carries it, and stages nothing for one already made.",
	input: Schema.Struct({ id: Schema.String.check(Schema.isMinLength(1)) }),
	run: ({ id }) =>
		Effect.gen(function* () {
			const caller = yield* Caller;
			if (!mayCreate(caller)) {
				return yield* refuse(CREATE_REFUSED.reason(id), CREATE_REFUSED.next);
			}
			const record = yield* load(id);
			if (record.state.id !== null) return 0;
			const facts = yield* Effect.try({
				try: () => decide(record.state, sampleCreate(id, caller.user?.id)),
				catch: (error) => ({
					reason: error instanceof Error ? error.message : String(error),
					next: "send a command its decide takes",
					kind: "invalid" as const,
				}),
			});
			yield* append(id, facts, record.seq);
			return facts.length;
		}),
});
