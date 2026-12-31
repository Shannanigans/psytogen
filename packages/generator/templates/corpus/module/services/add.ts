import {
	Caller,
	flowOn,
	partyOf,
	refuse,
	service,
	startIdProblem,
} from "@psytogen/flow";
import { Effect, Schema } from "effect";
import { atMost, FLOWS } from "../../Journal/limits.ts";
import { begin, starterOf } from "../../Journal/registry.ts";
import { decide, takes } from "../decide.ts";
import { revisionOf } from "../facts.ts";
import { append, load } from "../repository.ts";
import { mayWrite, WRITE_REFUSED } from "../rule.ts";

const FLOW = "{{Module}}.ingest";

export const TAKEN = {
	reason: (id: string) => `{{Module}} ${id} is taken`,
	next: "add the document under another id",
};

export const add = service({
	name: "add",
	description:
		"Adds one document to the corpus under an id no document holds, then splits, embeds and indexes it.",
	input: Schema.Struct({
		id: Schema.String.check(Schema.isMinLength(1)),
		title: atMost(Schema.String, FLOWS[FLOW].TITLE),
		text: atMost(Schema.String, FLOWS[FLOW].TEXT),
	}),
	run: ({ id, title, text }) =>
		Effect.gen(function* () {
			const caller = yield* Caller;
			if (!mayWrite(caller)) {
				return yield* refuse(WRITE_REFUSED.reason, WRITE_REFUSED.next);
			}
			const document = yield* load(id);
			if (!takes(document.state.stage, "receive")) {
				return yield* refuse(TAKEN.reason(id), TAKEN.next, "conflict");
			}
			const problem =
				revisionOf(id).id === id
					? startIdProblem(flowOn(FLOW, id))
					: "it ends @ and a number, the key a replaced document's ingestion takes";
			if (problem !== undefined) {
				return yield* refuse(
					`the id "${id}" cannot be a flow's: ${problem}`,
					"add the document under an id of another form",
					"invalid",
				);
			}
			const by = caller.user?.id;
			const facts = yield* Effect.try({
				try: () =>
					decide(document.state, {
						type: "receive",
						id,
						title,
						text,
						...(by === undefined ? {} : { by }),
					}),
				catch: (error) => ({
					reason: error instanceof Error ? error.message : String(error),
					next: "send a document its decide takes",
					kind: "invalid" as const,
				}),
			});
			yield* append(id, facts, document.seq);
			yield* begin(FLOW, { id }, partyOf(caller));
			if ((yield* starterOf(FLOW, id)) !== undefined) {
				return yield* refuse(TAKEN.reason(id), TAKEN.next, "conflict");
			}
			return { id };
		}),
});
