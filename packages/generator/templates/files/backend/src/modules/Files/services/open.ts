import { Caller, refuse, service } from "@psytogen/flow";
import { Effect, Schema } from "effect";
import { opened } from "../gateways/opened.ts";
import { mayKeep, NOT_KEPT } from "../rule.ts";

export const open = service({
	name: "open",
	description:
		"Opens a file the caller keeps, by its hash: their own alone, or by an agent for the person it acts for. Another person's, one nobody keeps and one asked for by nobody signed in are all not found, in the same words.",
	input: Schema.Struct({ sha256: Schema.String }),
	run: ({ sha256 }) =>
		Effect.gen(function* () {
			const caller = yield* Caller;
			if (mayKeep(caller) && caller.user !== undefined) {
				const file = yield* opened(caller.user.id, sha256);
				if (file !== undefined) return file;
			}
			return yield* refuse(NOT_KEPT.reason, NOT_KEPT.next, "not found");
		}),
});
