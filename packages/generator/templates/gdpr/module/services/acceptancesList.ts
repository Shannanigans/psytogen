import { Caller, refuse, service } from "@psytogen/flow";
import { Effect, Schema } from "effect";
import { PageInput, pageOf } from "../../Journal/page.ts";
import { listAcceptances } from "../readModels/acceptances.ts";
import { LIST_ALL_REFUSED, mayListAll } from "../rule.ts";

export const acceptancesList = service({
	name: "acceptancesList",
	description:
		"Lists who accepted a version of a policy, a page at a time (before: the next a full page answers): each person, when, the hash of the text, and whether they have withdrawn it since.",
	input: Schema.Struct({
		policy: Schema.String,
		version: Schema.Int,
		...PageInput.fields,
	}),
	run: ({ policy, version, ...page }) =>
		Effect.gen(function* () {
			if (!mayListAll(yield* Caller)) {
				return yield* refuse(LIST_ALL_REFUSED.reason, LIST_ALL_REFUSED.next);
			}
			return yield* listAcceptances({ policy, version }, pageOf(page));
		}),
});
