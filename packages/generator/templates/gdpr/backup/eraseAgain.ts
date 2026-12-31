import { Caller, refuse, service } from "@psytogen/flow";
import { Effect, Schema } from "effect";
import { endSessions } from "../../Auth/endSessions.ts";
import { notesSince } from "../../Backup/gateways/remembered.ts";
import { isOfRequest } from "../../Backup/note.ts";
import { RESTORE_REFUSED } from "../again.ts";
import { isOpen, mayCancel } from "../request.ts";
import { restoreRequests } from "../restoreRequests.ts";
import { mayRunWalk } from "../rule.ts";
import { eraseRestored } from "./erasePerson.ts";

const TOLD_EACH = 1_000;

const Instant = Schema.String.check(
	Schema.isPattern(/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(\.\d+)?Z$/),
);

export const eraseAgain = service({
	name: "eraseAgain",
	description:
		"Erases again, in the database it runs on, everybody erased since `since`, or all who are remembered, whom a copy brought back, and signs everybody out of the sessions begun before `before`, or now. Sets each request to be erased as its person left it since: waiting until the time they were told, or called off. For the operator's shell: a restore runs it by itself. What is left of anybody is finished by the walk.",
	input: Schema.Struct({
		since: Schema.optional(Instant),
		before: Schema.optional(Instant),
	}),
	run: ({ since, before }) =>
		Effect.gen(function* () {
			const caller = yield* Caller;
			if (caller.source !== "command" && !mayRunWalk(caller)) {
				return yield* refuse(RESTORE_REFUSED.reason, RESTORE_REFUSED.next);
			}
			const notes = yield* notesSince(new Date(since ?? 0));
			yield* endSessions(new Date(before ?? Date.now()));
			const requests = notes.filter(isOfRequest);
			yield* restoreRequests(requests);
			const people = notes.filter((note) => !isOfRequest(note));
			let unfinished = 0;
			for (const [done, { person }] of people.entries()) {
				if (done > 0 && done % TOLD_EACH === 0) {
					console.error(`${done} of ${people.length} erased again`);
				}
				const { state } = yield* eraseRestored.run({ person });
				if (isOpen(state)) unfinished += 1;
			}
			const waiting = requests.filter(({ state }) => mayCancel(state)).length;
			return {
				erased: people.length - unfinished,
				unfinished,
				waiting,
				calledOff: requests.length - waiting,
			};
		}),
});
