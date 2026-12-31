import { Caller, refuse, service } from "@psytogen/flow";
import { Effect, Schema } from "effect";
import { decide } from "../decide.ts";
import { append, load } from "../repository.ts";
import { CREATE_REFUSED, mayCreate } from "../rule.ts";
import { holdsEntry } from "../tables/address.ts";

/** Answers how many facts it staged: 0 for an entry recorded already or holding no address. */
export const join = service({
	name: "join",
	description:
		"Records that an entry joined the waitlist, inside the flow that carries it, and stages nothing for one recorded already or holding no address.",
	input: Schema.Struct({ id: Schema.String }),
	run: ({ id }) =>
		Effect.gen(function* () {
			const caller = yield* Caller;
			if (!mayCreate(caller)) {
				return yield* refuse(CREATE_REFUSED.reason(id), CREATE_REFUSED.next);
			}
			// docs:step
			// The address was on the list already, or has been taken off.
			if (!(yield* holdsEntry(id))) return 0;
			const record = yield* load(id);
			if (record.state.id !== null) return 0;
			const facts = yield* Effect.try({
				try: () => decide(record.state, { type: "join", id }),
				catch: (error) => ({
					reason: String(error),
					next: "send a command its decide takes",
					kind: "invalid" as const,
				}),
			});
			yield* append(id, facts, record.seq);
			return facts.length;
			// docs:end
		}),
});
