import { Caller, refuse, service } from "@psytogen/flow";
import { Effect, Schema } from "effect";
import { decide } from "../decide.ts";
import { append, load, startersOf } from "../repository.ts";
import { mayRead } from "../rule.ts";

export const relate = service({
	name: "relate",
	description: "Relates two Orders by their ids, noting each on the other.",
	input: Schema.Struct({ a: Schema.String, b: Schema.String }),
	run: ({ a, b }) =>
		Effect.gen(function* () {
			const caller = yield* Caller;
			for (const id of [a, b]) {
				if (!mayRead(caller, { starters: yield* startersOf(id) })) {
					return yield* refuse(
						`${id}: not admitted`,
						"relate Orders you may read",
					);
				}
			}
			const first = yield* load(a);
			const second = yield* load(b);
			yield* append(
				a,
				decide(first.state, { type: "note", id: a, text: `related to ${b}` }),
				first.seq,
			);
			yield* append(
				b,
				decide(second.state, { type: "note", id: b, text: `related to ${a}` }),
				second.seq,
			);
			return { a, b };
		}),
});
