import { Caller, flowOn, refuse, service } from "@psytogen/flow";
import { Effect, Schema, Stream } from "effect";
import { starterAt, watchFlow } from "../../Journal/follow.ts";
import { starterOf } from "../../Journal/registry.ts";
import { FOLLOW_REFUSED, mayFollow } from "../rule.ts";

const FLOW = "Order.triage";

export const triageFollow = service({
	name: "triageFollow",
	description:
		"Follows the triage on one Order: each event a page shows, from its start or after `lastEventId`, once the module's rule admits the caller.",
	input: Schema.Struct({
		id: Schema.String,
		lastEventId: Schema.optional(Schema.String),
	}),
	run: ({ id, lastEventId }) =>
		Effect.gen(function* () {
			const caller = yield* Caller;
			const started = yield* starterOf(FLOW, id);
			if (
				started === undefined ||
				!mayFollow(caller, { starter: started.by })
			) {
				return yield* refuse(
					FOLLOW_REFUSED.reason(flowOn(FLOW, id)),
					FOLLOW_REFUSED.next,
				);
			}
			const from = yield* starterAt(lastEventId);
			const after = mayFollow(caller, { starter: from?.by })
				? lastEventId
				: undefined;
			return Stream.flatMap(
				yield* watchFlow(FLOW, id, after),
				({ starter, events }) =>
					mayFollow(caller, { starter })
						? events(caller)
						: Stream.drain(events(caller)),
			);
		}),
});
