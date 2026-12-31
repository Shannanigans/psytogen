import {
	type FlowEnded,
	inboxOf,
	refuse,
	service,
	standingOn,
} from "@psytogen/flow";
import { Effect, Schema } from "effect";
import { UNREADABLE_NEXT, unreadableLine } from "../journal-read.js";
import { retried } from "../journal-resume.js";

const ONLY_HELD = "only a held flow is resumed";
const RESUME_HELD = "resume it once it is held";
const NOT_HELD = `${ONLY_HELD}; next: ${RESUME_HELD}`;

const NO_FLOW =
	"no flow is recorded there, and no agent type the project's map reads is named so: only a held flow, or an agent type's held instances, is resumed; next: give a held flow's id, or an agent type's name, <Module>.<agent type>";

const afterEnd = (
	{ id, flow, end }: FlowEnded,
	standing: readonly string[],
): string =>
	(end === "ended" || end === "failed") &&
	standing.includes(flow) &&
	inboxOf(id) === inboxOf(standingOn(flow))
		? `begin this standing flow again, psytogen migrate ${id} --apply --by user:<id>`
		: RESUME_HELD;

export const resume = service({
	name: "resume",
	description:
		"A held flow instance resumed by a retry on its inbox, admitted by the rule of whoever holds the database, who resumed it recorded as the retry's sender: the segment resumed, its thread's current one, and its inbox's highest seq before the retry.",
	input: Schema.Struct({
		flowId: Schema.String,
		retries: Schema.Record(Schema.String, Schema.String),
		standing: Schema.Array(Schema.String),
		database: Schema.String,
	}),
	run: ({ flowId, retries, standing, database }) =>
		Effect.gen(function* () {
			return yield* retried(flowId, retries).pipe(
				Effect.catchTag("NoSuchFlow", () =>
					refuse(
						`${flowId} is not held: ${NO_FLOW}`,
						"give a held flow's id, or an agent type's name",
						"conflict",
					),
				),
				Effect.catchTag("FlowEnded", (failure) =>
					refuse(
						`${failure.id} is not held (${failure.end}): ${ONLY_HELD}; next: ${afterEnd(failure, standing)}`,
						afterEnd(failure, standing),
						"conflict",
					),
				),
				Effect.catchTag("NotAdmitted", (failure) =>
					refuse(
						failure.kind === "conflict"
							? `${failure.reason}: ${NOT_HELD}`
							: `${failure.reason}; next: ${failure.next}`,
						failure.next,
						"conflict",
					),
				),
				Effect.catchTag("NoSuchWait", (failure) =>
					refuse(
						`${failure.flow}'s code lists no retry among its waits, as the map reads it, so nothing resumes ${flowId}; next: list retry in its waits, or end it`,
						"list retry in the flow's waits",
						"invalid",
					),
				),
				Effect.catchTag("PayloadRefused", (failure) =>
					refuse(failure.message, "resume it again", "invalid"),
				),
				Effect.catchTag("KeyReused", (failure) =>
					refuse(failure.message, "resume it again", "conflict"),
				),
				Effect.catchTag("StoreError", (failure) =>
					refuse(
						unreadableLine(failure, database),
						UNREADABLE_NEXT,
						"unavailable",
					),
				),
			);
		}),
});
