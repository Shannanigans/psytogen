import { service } from "@psytogen/flow";
import { Effect, Schema } from "effect";
import { fixSending } from "../tables/sending.ts";
import { now } from "../tables/subscriber.ts";
import { turnTaken } from "../turns.ts";

export const takeTurn = service({
	name: "takeTurn",
	description:
		"Answers the time, recorded before an entry's mail is tried, and has the issue keep its subject and text: a try cut short leaves no other trace.",
	input: Schema.Struct({ id: Schema.String, entry: Schema.String }),
	run: ({ id, entry }) =>
		Effect.gen(function* () {
			yield* fixSending(id);
			turnTaken(id, entry);
			return yield* now();
		}),
});
