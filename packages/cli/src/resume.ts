import {
	answerRefused,
	type Calling,
	HOLD_ACT_TRIES,
	type InstanceRead,
	inboxOf,
	type PostgresStore,
	partyIn,
	partyKindOf,
	RETRY,
	refuse,
	runService,
	StaleWrite,
	type Store,
	type StoreError,
	staleRefused,
	type WaitAnswer,
} from "@psytogen/flow";
import { isAgentType, type Manifest } from "@psytogen/mapper";
import { Cause, Effect, Exit, type Scope } from "effect";
import { openJournal, unreadable } from "./journal-read.js";
import { RESUMES, type Retries } from "./journal-resume.js";
import { eachOpenRow } from "./journal-rows.js";
import { reached } from "./segments.js";
import { refusalText, served } from "./served.js";
import { resume } from "./services/resume.js";
import { firstLineOf, oneLine, redact } from "./text.js";

export type OpenStore = (
	databaseUrl: string,
) => Effect.Effect<Store, StoreError, Scope.Scope>;

export type OpenPostgres = (
	databaseUrl: string,
) => Effect.Effect<PostgresStore, StoreError, Scope.Scope>;

export type Rules = {
	readonly retries: Retries;
	readonly standing: readonly string[];
};

export type ResumeAnswer =
	| { readonly code: 0; readonly stdout: string }
	| { readonly code: 2; readonly stderr: string };

export type AgentTypeResumeAnswer = {
	readonly code: 0 | 1 | 2;
	readonly stdout: string;
	readonly stderr: string;
};

export const personIn = (by: string): string | undefined => {
	const party = partyIn(by);
	return party !== undefined && partyKindOf(party) === "user"
		? party.slice("user:".length)
		: undefined;
};

export function retryAnswers(manifest: Manifest): Retries {
	const answers: Record<string, string> = {};
	for (const module of manifest.modules) {
		for (const flow of module.flows ?? []) {
			const retry = flow.waits?.retry;
			if (retry !== undefined) answers[flow.name] = retry.answer;
		}
		for (const gateway of module.gateways ?? []) {
			const delivery = gateway.delivery;
			if (delivery?.retry !== undefined) {
				answers[delivery.name] = delivery.retry;
			}
		}
	}
	return answers;
}

export const standingIn = (manifest: Manifest): readonly string[] =>
	manifest.modules.flatMap(({ flows }) =>
		(flows ?? []).filter((flow) => flow.standing === true).map((f) => f.name),
	);

export const rulesOf = (manifest: Manifest): Rules => ({
	retries: retryAnswers(manifest),
	standing: standingIn(manifest),
});

export const agentTypeNamed = (manifest: Manifest, name: string): boolean =>
	manifest.modules.some((module) =>
		(module.flows ?? []).some(
			(flow) => flow.name === name && isAgentType(flow),
		),
	);

const callingOf = (by: string | undefined): Calling => {
	const person = by === undefined ? undefined : personIn(by);
	return {
		source: "command",
		user: person === undefined ? undefined : { id: person },
	};
};

const resumedLine = (
	flowId: string,
	{
		segment,
		seq,
	}: { readonly segment: string; readonly seq: number | undefined },
	by: string | undefined,
): string =>
	`resumed ${reached(flowId, segment)}: retry ${seq === undefined ? "on its inbox" : `at inbox seq ${seq}`}${by === undefined ? "" : `, from ${by}`}\n`;

const resumedOn = (
	store: Store,
	flowId: string,
	calling: Calling,
	{ retries, standing }: Rules,
	databaseUrl: string,
) => {
	const inboxMoved = (failure: unknown): failure is StaleWrite =>
		failure instanceof StaleWrite && failure.entityId === inboxOf(flowId);
	return Effect.flatMap(
		runService(
			resume,
			{ flowId, retries, standing, database: databaseUrl },
			calling,
			store,
		).pipe(
			Effect.retry({ times: HOLD_ACT_TRIES - 1, while: inboxMoved }),
			Effect.catchIf(inboxMoved, () =>
				refuse(
					`${flowId}'s inbox moved while it was read, at each of ${HOLD_ACT_TRIES} tries; next: resume it again`,
					"resume it again",
					"conflict",
				),
			),
		),
		({ segment, after }) =>
			Effect.map(store.load(inboxOf(flowId), { after }), (facts) => ({
				segment,
				seq: facts.find(
					(fact) =>
						fact.kind === "message_received" && fact.payload.name === RETRY,
				)?.seq,
			})),
	);
};

export async function resumeAnswer(
	flowId: string,
	options: { readonly by?: string | undefined },
	databaseUrl: string,
	rules: Rules,
	open: OpenStore = openJournal,
): Promise<ResumeAnswer> {
	const { by } = options;
	const ran =
		by !== undefined && personIn(by) === undefined
			? refuse(
					`${by} is no person's party id; next: name who resumed it as user:<id>`,
					"name who resumed it as user:<id>",
					"invalid",
				)
			: Effect.scoped(
					Effect.flatMap(open(databaseUrl), (store) =>
						resumedOn(store, flowId, callingOf(by), rules, databaseUrl),
					),
				).pipe(Effect.catchTag("StoreError", unreadable(databaseUrl)));
	let stderr = "";
	const answered = await served(
		"resume",
		ran,
		{ stderr: { write: (text: string) => (stderr += text) } },
		(line) => redact(line, databaseUrl),
	);
	return answered === undefined
		? { code: 2, stderr }
		: { code: 0, stdout: resumedLine(flowId, answered.answer, by) };
}

export async function agentTypeResumeAnswer(
	agentType: string,
	options: { readonly by?: string | undefined },
	databaseUrl: string,
	retries: Retries,
	open: OpenPostgres = openJournal,
): Promise<AgentTypeResumeAnswer> {
	const { by } = options;
	const calling = callingOf(by);
	const answer = Object.hasOwn(retries, agentType)
		? retries[agentType]
		: undefined;
	const barred =
		answer === undefined
			? undefined
			: answerRefused(
					{ flow: agentType, name: RETRY, answer: answer as WaitAnswer },
					calling,
					undefined,
					RESUMES,
				);
	if (barred !== undefined) {
		return {
			code: 2,
			stdout: "",
			stderr: refusalText("resume", `${barred.reason}; next: ${barred.next}`),
		};
	}
	let stdout = "";
	let stderr = "";
	let resumed = 0;
	let refused = 0;
	const one = (store: Store, row: InstanceRead) =>
		Effect.exit(
			staleRefused(
				resumedOn(
					store,
					row.id,
					calling,
					{ retries, standing: [] },
					databaseUrl,
				).pipe(Effect.catchTag("StoreError", unreadable(databaseUrl))),
				[],
			),
		);
	const run = Effect.scoped(
		Effect.flatMap(open(databaseUrl), (store) =>
			eachOpenRow(store, { state: "held", flow: agentType }, (row) =>
				Effect.gen(function* () {
					const exit = yield* one(store, row);
					if (Exit.isSuccess(exit)) {
						resumed += 1;
						stdout += `${oneLine(resumedLine(row.id, exit.value, by).trimEnd())}\n`;
						return;
					}
					const refusal = Cause.findErrorOption(exit.cause);
					if (refusal._tag === "None")
						return yield* Effect.failCause(exit.cause);
					if (refusal.value.kind !== "conflict") {
						return yield* Effect.fail(refusal.value);
					}
					refused += 1;
					stderr += refusalText("resume", oneLine(refusal.value.reason));
				}),
			),
		),
	).pipe(Effect.catchTag("StoreError", unreadable(databaseUrl)));
	const exit = await Effect.runPromiseExit(run);
	let stopped = false;
	if (Exit.isFailure(exit)) {
		stopped = true;
		const refusal = Cause.findErrorOption(exit.cause);
		stderr +=
			refusal._tag === "Some"
				? refusalText("resume", oneLine(refusal.value.reason))
				: `psytogen: ${redact(firstLineOf(Cause.squash(exit.cause)), databaseUrl)}\n`;
	}
	const tried = resumed + refused;
	if (stopped && tried === 0) return { code: 2, stdout: "", stderr };
	const count = `resumed ${resumed} of ${agentType}'s held instances${by === undefined ? "" : `, from ${by}`}${refused > 0 ? `; ${refused} not resumed` : ""}${stopped ? "; stopped, the rest not read" : tried === 0 ? ": none is held" : ""}\n`;
	return {
		code: refused > 0 || stopped ? 1 : 0,
		stdout: `${stdout}${count}`,
		stderr,
	};
}
