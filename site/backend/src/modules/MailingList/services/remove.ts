import { service } from "@psytogen/flow";
import { Effect, Schema } from "effect";
import { decide } from "../decide.ts";
import { Why } from "../facts.ts";
import { append, load } from "../repository.ts";
import { deleteSubscriber } from "../tables/subscriber.ts";

/** Answers whether it deleted the entry's address: never one confirmed, unless the person leaves. */
export const remove = service({
	name: "remove",
	description:
		"Deletes an entry's address and records why, where its stage allows it.",
	input: Schema.Struct({ id: Schema.String, why: Why }),
	run: ({ id, why }) =>
		Effect.gen(function* () {
			const record = yield* load(id);
			const facts = decide(record.state, { type: "remove", id, why });
			if (facts.length === 0) return false;
			yield* append(id, facts, record.seq);
			yield* deleteSubscriber(id);
			return true;
		}),
});
