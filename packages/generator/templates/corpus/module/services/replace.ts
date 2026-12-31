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
import { begin } from "../../Journal/registry.ts";
import { decide } from "../decide.ts";
import { ingestionKey } from "../facts.ts";
import { append, load, ownerOf } from "../repository.ts";
import { CHANGE_REFUSED, mayChange } from "../rule.ts";

const FLOW = "{{Module}}.ingest";

export const replace = service({
	name: "replace",
	description:
		"Replaces one document's title and text under its id, then splits, embeds and indexes the new text; from the replace's commit no search finds the old.",
	input: Schema.Struct({
		id: Schema.String.check(Schema.isMinLength(1)),
		title: atMost(Schema.String, FLOWS[FLOW].TITLE),
		text: atMost(Schema.String, FLOWS[FLOW].TEXT),
	}),
	run: ({ id, title, text }) =>
		Effect.gen(function* () {
			const caller = yield* Caller;
			if (!mayChange(caller, { owner: yield* ownerOf(id) })) {
				return yield* refuse(CHANGE_REFUSED.reason(id), CHANGE_REFUSED.next);
			}
			const document = yield* load(id);
			const facts = yield* Effect.try({
				try: () => decide(document.state, { type: "replace", title, text }),
				catch: (error) => ({
					reason: error instanceof Error ? error.message : String(error),
					next: "replace a document that is held",
					kind: "conflict" as const,
				}),
			});
			const revision = document.state.revision + 1;
			const key = ingestionKey(id, revision);
			const problem = startIdProblem(flowOn(FLOW, key));
			if (problem !== undefined) {
				return yield* refuse(
					`the id "${id}" cannot be replaced: ${problem}`,
					"add the text as a document under a shorter id",
					"invalid",
				);
			}
			yield* append(id, facts, document.seq);
			yield* begin(FLOW, { id: key }, partyOf(caller));
			return { id, revision };
		}),
});
