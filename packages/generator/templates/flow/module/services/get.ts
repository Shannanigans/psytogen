import { Caller, refuse, service } from "@psytogen/flow";
import { Effect, Schema } from "effect";
import { load, ownerOf } from "../repository.ts";
import { mayRead, REFUSED } from "../rule.ts";

export const get = service({
	name: "get",
	description:
		"Reads one {{Module}} by its id: its current state and the seq of its last fact.",
	input: Schema.Struct({ id: Schema.String }),
	run: ({ id }) =>
		Effect.gen(function* () {
			if (!mayRead(yield* Caller, { owner: yield* ownerOf(id) })) {
				return yield* refuse(REFUSED.reason(id), REFUSED.next);
			}
			return yield* load(id);
		}),
});
