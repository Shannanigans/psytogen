import { flow, inStep, step, wait } from "@psytogen/flow";
import { Effect, Schema } from "effect";
import type { Deps } from "../deps.ts";
import { LINK_LASTS_MS } from "../periods.ts";
import { ask } from "../services/ask.ts";
import { mailLink } from "../services/mailLink.ts";
import { remove } from "../services/remove.ts";
// psytogen:imports

export const NAME = "MailingList.join";

export const Input = Schema.Struct({
	id: Schema.String,
});
export type Input = typeof Input.Type;

const TRIES = [
	{ key: "1", rest: "1 minute" },
	{ key: "2", rest: "10 minutes" },
	{ key: "3", rest: "1 hour" },
	{ key: "4", rest: "3 hours" },
	{ key: "5", rest: undefined },
] as const;

export const definition = (_deps: Deps) =>
	flow(
		NAME,
		({ id }, { waitFor }) =>
			Effect.gen(function* () {
				const entry = yield* step("ask", inStep(ask, { id }));
				if (entry === null) return { ended: "nothing to mail" as const };
				let mailed = "unreachable";
				for (const { key, rest } of TRIES) {
					if (mailed === "unreachable") {
						mailed = yield* step(
							"mail",
							inStep(mailLink, { press: id, id: entry }),
							{ key },
						);
						if (mailed === "unreachable" && rest !== undefined) {
							yield* wait("rest", rest, { key });
						}
					}
				}
				if (mailed === "gone") return { ended: "removed" as const };
				if (mailed !== "sent") {
					if (entry === id) {
						yield* step("drop", inStep(remove, { id, why: "unmailed" }));
					}
					return { ended: "unmailed" as const };
				}
				if (entry !== id) return { ended: "mailed again" as const };
				const answer = yield* waitFor("confirmed", { within: LINK_LASTS_MS });
				if (!("timedOut" in answer)) return { ended: "confirmed" as const };
				yield* step("lapse", inStep(remove, { id, why: "unconfirmed" }));
				return { ended: "unconfirmed" as const };
			}),
		// Change `version` with any change to the body that a waiting run would
		// not replay.
		{
			version: "1",
			input: Input,
			waits: {
				confirmed: { answer: "anyone" },
				retry: { answer: "anyone" },
			},
			migrations: {
				// psytogen:migrations
			},
		},
	);
