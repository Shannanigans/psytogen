import { Caller, refuse, service } from "@psytogen/flow";
import { Effect, Schema } from "effect";
import { isQuiet, type Quiet, quietSince } from "../../Auth/activity.ts";
import { dayOf } from "../../Auth/day.ts";
import { apart } from "../apart.ts";
import type { Erasing } from "../holding.ts";
import { holdings } from "../holdings.ts";
import { entryOf, pagesOf, periodsIn } from "../keeping.ts";
import * as stated from "../retentions.ts";
import { mayRunWalk, WALK_REFUSED } from "../rule.ts";
import { isWalk, WALK } from "../standing.ts";
import { eraseStreams } from "../streams.ts";
import { remainders, settleRemainder } from "../tables/erasureRemainder.ts";

// psytogen:imports

const periods = periodsIn(stated, holdings);

const PAGE = 100;
const DAY = 86_400_000;

const takeRemainder = (person: string) =>
	Effect.gen(function* () {
		const { left, whenOver } = yield* eraseStreams(person, { by: WALK });
		yield* settleRemainder(person, { whenOver: [...left, ...whenOver] });
	});

const eraseKind = (person: string, kind: string, day: string) =>
	Effect.gen(function* () {
		if (!(yield* isQuiet(person, day))) return undefined;
		const so: Erasing = {
			by: WALK,
			left: [],
			whenOver: [],
			running: undefined,
			period: { kind, day },
		};
		for (const [name, holding] of Object.entries(holdings)) {
			if (name === entryOf(kind, holdings)) {
				return yield* holding.erase(person, so);
			}
		}
		return undefined;
	});

// psytogen:noting
export const keep = service({
	name: "keep",
	description:
		"Once a day, for the walk alone: takes what an erasure left in a flow that is over since, then, of each person quiet past a period, their data of its kind. Answers the day alone, since the walk's journal outlives them.",
	input: Schema.Struct({ day: Schema.optional(Schema.String) }),
	run: ({ day }) =>
		Effect.gen(function* () {
			const caller = yield* Caller;
			if (!isWalk(caller) && !mayRunWalk(caller)) {
				return yield* refuse(WALK_REFUSED.reason, WALK_REFUSED.next);
			}
			const now = new Date();
			const today = dayOf(now);
			if (day === today) return { day };
			const left: { next?: string | undefined } = {};
			for (const after of pagesOf(left)) {
				const page = yield* remainders({ after, limit: PAGE });
				for (const person of page.items) {
					yield* apart("what an erasure left", takeRemainder(person));
				}
				left.next = page.next;
			}
			for (const { kind, days } of periods) {
				const since = dayOf(new Date(now.getTime() - days * DAY));
				const quiet: { next?: Quiet | undefined } = {};
				for (const after of pagesOf(quiet)) {
					const page = yield* quietSince(since, { after, limit: PAGE });
					for (const { id } of page.items) {
						yield* apart(kind, eraseKind(id, kind, since));
					}
					quiet.next = page.next;
				}
			}
			// psytogen:kept
			return { day: today };
		}),
});
