import { service } from "@psytogen/flow";
import { Effect, Schema } from "effect";
import { Left } from "../issue.ts";
import { readSending } from "../tables/sending.ts";
import { readConfirmedAfter } from "../tables/subscriber.ts";

const BATCH = 25;

export const takeBatch = service({
	name: "takeBatch",
	description:
		"Answers the entries an issue is mailed to next: those left of the last batch, else the next confirmed ones by id.",
	input: Schema.Struct({
		id: Schema.String,
		after: Schema.String,
		left: Schema.Array(Left),
	}),
	run: ({ id, after, left }) =>
		Effect.gen(function* () {
			if (left.length > 0) return { after, entries: left };
			const sending = yield* readSending(id);
			const ids = yield* readConfirmedAfter({
				after,
				before: sending?.began ?? new Date(0),
				limit: BATCH,
			});
			return {
				after: ids.at(-1) ?? after,
				entries: ids.map((entry): Left => ({ entry, since: null })),
			};
		}),
});
