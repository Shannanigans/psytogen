import { Caller, refuse, service } from "@psytogen/flow";
import { Effect, Schema } from "effect";
import { activeToday } from "../activity.ts";
import { MARK_ACTIVE_REFUSED, mayMarkActive } from "../rule.ts";

export const markActive = service({
	name: "markActive",
	description: "Keeps today as the last day its caller was active.",
	input: Schema.Struct({}),
	run: () =>
		Effect.gen(function* () {
			const caller = yield* Caller;
			if (caller.user === undefined || !mayMarkActive(caller)) {
				return yield* refuse(
					MARK_ACTIVE_REFUSED.reason,
					MARK_ACTIVE_REFUSED.next,
				);
			}
			yield* activeToday(caller.user.id);
		}),
});
