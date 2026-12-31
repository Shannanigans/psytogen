import { openedByEnd, partyIn, refuse, service } from "@psytogen/flow";
import { Effect, Schema } from "effect";
import { flowEnded } from "../gateways/flowEnded.js";
import { UNREADABLE_NEXT, unreadableLine } from "../journal-read.js";

export const end = service({
	name: "end",
	description:
		"A flow instance ended for good on its journal, recording who ended it and why: the segment that ended, its thread's current one, the end's seq, and the segment a delivery goes on as.",
	input: Schema.Struct({
		flowId: Schema.String,
		by: Schema.optional(Schema.String),
		reason: Schema.String,
		database: Schema.String,
	}),
	run: ({ flowId, by, reason, database }) =>
		Effect.gen(function* () {
			const party = by === undefined ? undefined : partyIn(by);
			if (by !== undefined && party === undefined) {
				return yield* refuse(
					`${by} is no party id`,
					"name who ended it as <kind>:<name>, such as user:<id>",
					"invalid",
				);
			}
			const fact = yield* flowEnded(database, flowId, {
				by: party,
				reason,
			}).pipe(
				Effect.catchTag("NotEnded", (failure) =>
					refuse(
						failure.message,
						"end an instance that is not over and that no worker is running",
						"conflict",
					),
				),
				Effect.catchTag("StaleWrite", () =>
					refuse(
						`${flowId} moved while it was read; read it again`,
						"read it again",
						"conflict",
					),
				),
				Effect.catchTag("StoreError", (failure) =>
					refuse(
						unreadableLine(failure, database),
						UNREADABLE_NEXT,
						"unavailable",
					),
				),
			);
			return {
				segment: fact.entityId,
				seq: fact.seq,
				next: openedByEnd(fact.entityId),
			};
		}),
});
