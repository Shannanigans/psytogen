import {
	JournalStore,
	type PartyId,
	personStreams,
	repository,
} from "@psytogen/flow";
import {
	erasePersonStreams,
	type HeldAsked,
	readPersonStreams,
	refuseAndTell,
} from "@psytogen/runtime";
import { Effect } from "effect";
import { registeredFlow } from "../../providers/offers/offers.ts";
import { stillQuiet } from "../Auth/activity.ts";
import type { Period } from "./holding.ts";
import { UNKNOWN_YET } from "./rule.ts";

export const allKnown = repository((person: string) =>
	Effect.gen(function* () {
		yield* personStreams(yield* JournalStore, { person });
	}).pipe(
		Effect.catchTag("StoreError", Effect.die),
		Effect.catchTag("PeopleUnread", ({ message }) =>
			refuseAndTell(
				message,
				UNKNOWN_YET.reason,
				UNKNOWN_YET.next,
				"unavailable",
			),
		),
	),
);

const startersWait = (flow: string, wait: string): boolean =>
	registeredFlow(flow).waits[wait]?.answer === "starter";

export const eraseStreams = repository(
	(
		person: string,
		{
			by,
			period,
		}: { readonly by: PartyId; readonly period?: Period | undefined },
	) =>
		erasePersonStreams(person, {
			by,
			reason:
				period === undefined
					? "the person is being erased"
					: "its person has been quiet past the period it is kept",
			only: period && {
				kind: period.kind,
				still: stillQuiet(person, period.day),
				starters: startersWait,
			},
		}).pipe(
			Effect.map(
				({ ended, withdrawn, facts, undelivered, left, whenOver, kept }) => ({
					erased: {
						"flows ended": ended,
						"requests withdrawn": withdrawn,
						"facts emptied": facts,
						"messages not sent": undelivered,
					},
					left,
					whenOver,
					kept,
				}),
			),
			Effect.catchTag("PeopleUnread", Effect.die),
		),
);

export const exportStreams = repository((person: string, asked: HeldAsked) =>
	readPersonStreams(person, asked).pipe(
		Effect.catchTag("PeopleUnread", ({ message }) =>
			refuseAndTell(
				message,
				UNKNOWN_YET.reason,
				UNKNOWN_YET.next,
				"unavailable",
			),
		),
	),
);
