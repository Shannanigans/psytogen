import { service } from "@psytogen/flow";
import { Effect, Schema } from "effect";
import { Counts, Left, mayHaveGone, Stage, Trouble } from "../issue.ts";
import { updateSending } from "../tables/sending.ts";
import { now } from "../tables/subscriber.ts";

export const noteSending = service({
	name: "noteSending",
	description:
		"Records how far an issue's sending has come, by counts alone, and forgets its text once it is done.",
	input: Schema.Struct({
		id: Schema.String,
		after: Schema.String,
		left: Schema.Array(Left),
		stage: Stage,
		trouble: Schema.NullOr(Trouble),
		counts: Counts,
	}),
	run: ({ id, after, left, stage, trouble, counts }) =>
		Effect.gen(function* () {
			const at = yield* now();
			yield* updateSending(id, {
				...counts,
				after,
				left: left.length,
				stage,
				trouble,
				at,
				fixed: mayHaveGone(counts, left),
			});
			return { noted: true };
		}),
});
