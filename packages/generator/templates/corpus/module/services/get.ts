import { Caller, refuse, service } from "@psytogen/flow";
import { Effect, Schema } from "effect";
import { isHeld } from "../decide.ts";
import { load, ownerOf } from "../repository.ts";
import { mayRead, REFUSED } from "../rule.ts";
import { initial } from "../state.ts";

export const get = service({
	name: "get",
	description:
		"Reads one {{Module}} document by its id: its current state and the seq of its last fact; a withdrawn document is answered as one never added.",
	input: Schema.Struct({ id: Schema.String }),
	run: ({ id }) =>
		Effect.gen(function* () {
			if (!mayRead(yield* Caller, { owner: yield* ownerOf(id) })) {
				return yield* refuse(REFUSED.reason(id), REFUSED.next);
			}
			const document = yield* load(id);
			return isHeld(document.state.stage)
				? document
				: { state: initial, seq: 0 };
		}),
});
