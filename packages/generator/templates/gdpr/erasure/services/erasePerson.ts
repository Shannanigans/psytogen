import {
	Caller,
	type PartyId,
	refuse,
	service,
	userParty,
} from "@psytogen/flow";
import { tellLog } from "@psytogen/runtime";
import { Effect, Schema } from "effect";
import { signOut } from "../../Auth/account.ts";
import { type Erasing, NOTHING, tookOf } from "../holding.ts";
import { holdings } from "../holdings.ts";
import { endOf, isDue, isOpen, wasStopped } from "../request.ts";
import {
	ERASE_PERSON_REFUSED,
	mayErasePerson,
	mayRunWalk,
	WALK_REFUSED,
} from "../rule.ts";
import { isWalk, WALK } from "../standing.ts";
import { allKnown } from "../streams.ts";
import {
	endRequest,
	finishLater,
	requestAt,
	requestOf,
	runRequest,
	takeRequest,
} from "../tables/erasureRequest.ts";

// psytogen:imports

const STOPPED = {
	id: "erasure",
	why: "the erasure stopped before it was done; it is tried again by itself",
};

const eraseWhole = (person: string, by: PartyId, again = false) =>
	Effect.gen(function* () {
		const held = yield* requestOf(person);
		const request = held && isOpen(held.state) ? held : undefined;
		yield* allKnown(person);
		const running =
			request === undefined
				? undefined
				: yield* runRequest(request, by === WALK);
		const signedOut = yield* signOut(person);
		let taken = NOTHING;
		for (const [name, holding] of Object.entries(holdings)) {
			const { left, whenOver } = taken;
			const so: Erasing = {
				by,
				left,
				whenOver,
				running,
				again,
			};
			taken = tookOf(taken, name, yield* holding.erase(person, so));
		}
		const { left, whenOver, kept } = taken;
		const erased = { ...taken.erased, ...signedOut };
		const state = endOf(left);
		if (isOpen(state)) yield* finishLater(person);
		return {
			person,
			state,
			erased,
			left,
			whenOver,
			kept,
		} as const;
	});

export const erasePerson = service({
	name: "erasePerson",
	description:
		"Erases a person whole, by their account's id, and cannot be undone: signs them out for good, ends what of theirs runs, takes their text from every record, deletes their rows, their files and, last, their account. Answers state erased, or unfinished with what is left and why, the account then kept: the walk tries it again at each wake until it is done, and a call by the same id does it sooner. What a flow they did not start still holds is whenOver: call it again once that flow is over.",
	input: Schema.Struct({
		person: Schema.String.check(Schema.isPattern(/^[A-Za-z0-9_-]{1,128}$/)),
	}),
	run: ({ person }) =>
		Effect.gen(function* () {
			const caller = yield* Caller;
			if (caller.user === undefined || !mayErasePerson(caller)) {
				return yield* refuse(
					ERASE_PERSON_REFUSED.reason,
					ERASE_PERSON_REFUSED.next,
				);
			}
			return yield* eraseWhole(person, userParty(caller.user.id));
		}),
});

export const eraseRequested = service({
	name: "eraseRequested",
	description:
		"Erases the person of a request that is due, for the walk alone, and nobody whose request is not; one whose erasure stopped the walk is left unfinished with why. Answers the request's state alone, since the walk's journal outlives them.",
	input: Schema.Struct({ id: Schema.String }),
	run: ({ id }) =>
		Effect.gen(function* () {
			const caller = yield* Caller;
			if (!isWalk(caller) && !mayRunWalk(caller)) {
				return yield* refuse(WALK_REFUSED.reason, WALK_REFUSED.next);
			}
			const held = yield* requestAt(id);
			if (held === undefined) return { state: undefined };
			// Whatever stopped the walk at this request is not met again until its
			// next wake, so that it erases everybody else.
			if (wasStopped(held)) {
				tellLog(
					"an erasure stopped before it was done; next: read why by psytogen trace Erasure.walk:standing, and correct it: the walk tries again at its next wake",
				);
				yield* endRequest(held, [STOPPED]);
				return { state: endOf([STOPPED]) };
			}
			if (held.person === null || !isDue(held, new Date())) {
				return { state: held.state };
			}
			const taken = yield* takeRequest(held);
			if (taken === undefined) return { state: undefined };
			const { state } = yield* eraseWhole(held.person, WALK);
			return { state };
		}),
});
// psytogen:erasing-again
