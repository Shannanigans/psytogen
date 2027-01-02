import { isDeepStrictEqual } from "node:util";
import {
	type AnyFlow,
	currentSegment,
	type FailedVersion,
	failedVersions,
	type Migrated,
	migrate,
	migration,
	type Opening,
	type PartyId,
	type PostgresStore,
	type Refusal,
	refuse,
	type Store,
	type StoreError,
	shown,
	stepsLeft,
} from "@psytogen/flow";
import type { Manifest } from "@psytogen/mapper";
import { Cause, Effect, Exit } from "effect";
import { NO_FLOW, unreadable } from "./journal-read.js";
import { eachOpenRow, failedNamed } from "./journal-rows.js";
import { tellProgress } from "./progress.js";
import type { OpenPostgres, OpenStore } from "./resume.js";
import { reached } from "./segments.js";
import { refusalText } from "./served.js";
import { firstLineOf, oneLine, redact } from "./text.js";

export type Registrations = Readonly<Record<string, string>>;

export type FlowOf = (name: string) => Promise<AnyFlow>;

export type MigrateOptions = {
	readonly before?: string | undefined;
	readonly to?: number | undefined;
	readonly apply: boolean;
	readonly by?: PartyId | undefined;
};

export type Code = {
	readonly flowOf: FlowOf;
	readonly standing: readonly string[];
};

export type Crossed = {
	readonly id: string;
	readonly segment: string;
	readonly next: string;
	readonly from: string;
	readonly to: string;
	readonly applied: boolean;
	readonly carries: readonly {
		readonly name: string;
		readonly count: number;
	}[];
	readonly input?: string;
	readonly asksFor?: string;
	readonly exhausted?: Migrated["exhausted"];
	readonly notReached: readonly string[];
	readonly leavesOut: Migrated["leftOut"];
	readonly runsAgain: readonly string[];
	readonly told?: string;
};

export type NotCrossed = { readonly id: string; readonly reason: string };

export type FlowMigrated = {
	readonly flow: string;
	readonly version: string;
	readonly migrated: readonly Crossed[];
	readonly refused: readonly NotCrossed[];
	readonly failed: readonly FailedVersion[];
	readonly stopped?: string;
};

export type MigrateAnswer = FlowMigrated & { readonly of: "instance" | "flow" };

export function registrationsOf(manifest: Manifest): Registrations {
	const files: Record<string, string> = {};
	for (const module of manifest.modules) {
		const file = `${module.path}/registration.ts`;
		for (const flow of module.flows ?? []) files[flow.name] = file;
		for (const { delivery } of module.gateways ?? []) {
			if (delivery !== undefined) files[delivery.name] = file;
		}
	}
	return files;
}

type Opened = {
	readonly opening: Opening<unknown>;
	readonly changed: boolean;
	readonly again: readonly string[];
};

const watched = (
	definition: AnyFlow,
	seen: (opened: Opened) => void,
): AnyFlow => {
	const { version, migrations } = definition;
	const stated = {
		[version]: migration(),
		...migrations,
	};
	return {
		...definition,
		migrations: Object.fromEntries(
			Object.entries(stated).map(([from, { opening }]) => [
				from,
				{
					opening: (old) => {
						const input = structuredClone(old.input);
						const opened = opening(old);
						seen({
							opening: opened,
							changed: !isDeepStrictEqual(opened.input, input),
							again: [
								...new Set(
									stepsLeft(old.facts, opened.passed).map(({ payload }) =>
										String(payload.step),
									),
								),
							],
						});
						return opened;
					},
				},
			]),
		),
	};
};

const carriedIn = (
	opening: Opening<unknown> | undefined,
): Crossed["carries"] => {
	const times = new Map<string, number>();
	for (const { payload } of opening?.passed ?? []) {
		const name = String(payload.step ?? payload.name);
		times.set(name, (times.get(name) ?? 0) + 1);
	}
	return [...times].map(([name, count]) => ({ name, count }));
};

const carriedNames = (carries: Crossed["carries"]): string =>
	carries.length === 0
		? "nothing"
		: carries
				.map(({ name, count }) => (count === 1 ? name : `${name} (${count})`))
				.join(", ");

const crossedOf = (
	asked: string,
	migrated: Migrated,
	opened: Opened | undefined,
): Crossed => ({
	id: asked,
	segment: migrated.id,
	next: migrated.next,
	from: migrated.from,
	to: migrated.to,
	applied: migrated.applied,
	carries: carriedIn(opened?.opening),
	...(opened?.changed === true
		? { input: shown(JSON.stringify(opened.opening.input) ?? "nothing") }
		: {}),
	...(migrated.live === undefined ? {} : { asksFor: migrated.live }),
	...(migrated.exhausted === undefined
		? {}
		: { exhausted: migrated.exhausted }),
	notReached: migrated.unreached,
	leavesOut: migrated.leftOut,
	runsAgain: opened?.again ?? [],
	...(migrated.told === undefined ? {} : { told: migrated.told }),
});

const crossedLine = (one: Crossed): string =>
	oneLine(
		[
			`${one.applied ? "migrated" : "would migrate"} ${reached(one.id, one.segment)} from version "${one.from}" to "${one.to}" as ${one.next}: carries ${carriedNames(one.carries)}`,
			...(one.input === undefined ? [] : [`its input is now ${one.input}`]),
			one.asksFor === undefined
				? "asks for nothing more"
				: `first asks for ${one.asksFor}`,
			...(one.exhausted === undefined
				? []
				: [
						`its budget of ${one.exhausted.budget} credits is spent already (${one.exhausted.spent}), so no model is called until it is given a larger one`,
					]),
			...unreachedPart(one.notReached),
			...one.leavesOut.map(
				({ step, entities }) =>
					`leaves out ${step}, what it wrote to ${entities.join(", ")} kept`,
			),
			...againPart(one),
			...(one.told === undefined
				? []
				: [`${one.told}, told of its failure, is told of the next end too`]),
		].join("; "),
	);

const againPart = ({ applied, to, runsAgain: again }: Crossed): string[] =>
	again.length === 0
		? []
		: [
				`runs again ${again.join(", ")} where version "${to}" has ${again.length === 1 ? "it" : "them"}${applied ? "" : ", and a dry run cannot know whether a step may run twice"}`,
			];

const unreachedPart = (unreached: readonly string[]): string[] =>
	unreached.length === 0 ? [] : [`not reached: ${unreached.join(", ")}`];

const crossed = (
	store: Store,
	definition: AnyFlow,
	id: string,
	options: MigrateOptions & { readonly standing?: boolean },
	databaseUrl: string,
): Effect.Effect<Crossed, Refusal> =>
	Effect.suspend(() => {
		let opened: Opened | undefined;
		const told = watched(definition, (seen) => {
			opened = seen;
		});
		return migrate(store, told, id, options).pipe(
			Effect.catchTags({
				NotMigrated: (failure) =>
					refuse(failure.message, "read why it is refused", "conflict"),
				ThreadPassed: (failure) =>
					refuse(
						`${failure.flow} is not migrated: ${failure.holder} holds its thread now; next: migrate that one`,
						"migrate the one that holds the thread",
						"conflict",
					),
				StaleWrite: () =>
					refuse(
						`${id} is not migrated: it moved while it was read; next: migrate it again`,
						"migrate it again",
						"conflict",
					),
				StoreError: unreadable(databaseUrl),
			}),
			Effect.flatMap((migrated) =>
				migrated.problem === undefined
					? Effect.succeed(crossedOf(id, migrated, opened))
					: refuse(
							[
								`${migrated.id} is not migrated: ${migrated.problem.reason}`,
								`it carries ${carriedNames(carriedIn(opened?.opening))}`,
								...unreachedPart(migrated.unreached),
								`next: ${migrated.problem.next}`,
							].join("; "),
							migrated.problem.next,
							"conflict",
						),
			),
			Effect.mapError((refusal) => ({
				...refusal,
				reason: oneLine(refusal.reason),
			})),
		);
	});

export const flowNamed = (flowOf: FlowOf, name: string) =>
	Effect.tryPromise({
		try: () => flowOf(name),
		catch: (error): Refusal => ({
			reason: firstLineOf(error),
			next: "correct the project's code",
			kind: "invalid",
		}),
	});

export const instanceMigrated = (
	id: string,
	options: MigrateOptions,
	databaseUrl: string,
	{ flowOf, standing }: Code,
	open: OpenStore,
): Effect.Effect<MigrateAnswer, Refusal> =>
	Effect.scoped(
		Effect.gen(function* () {
			const store = yield* open(databaseUrl);
			const row = yield* store.instance(yield* currentSegment(store, id));
			if (row === undefined) {
				return yield* refuse(
					`${NO_FLOW.reason(id)}, and no flow the project's map reads is named so; next: give a flow instance's id, or a flow's name, <Module>.<flow>`,
					NO_FLOW.next,
					"not found",
				);
			}
			const definition = yield* flowNamed(flowOf, row.flow);
			const one = yield* crossed(
				store,
				definition,
				id,
				{ ...options, standing: standing.includes(row.flow) },
				databaseUrl,
			);
			tellProgress({ done: 1, refused: 0 });
			return {
				of: "instance" as const,
				flow: row.flow,
				version: definition.version,
				migrated: [one],
				refused: [],
				failed: [],
			};
		}),
	).pipe(Effect.catchTag("StoreError", unreadable(databaseUrl)));

export const eachCrossed = (
	store: PostgresStore,
	definition: AnyFlow,
	options: MigrateOptions,
	databaseUrl: string,
	told: {
		readonly migrated: (one: Crossed) => Effect.Effect<void>;
		readonly refused: (
			reason: string,
			id: string,
		) => Effect.Effect<void, StoreError>;
	},
): Effect.Effect<void, Refusal | StoreError> =>
	eachOpenRow<Refusal | StoreError>(
		store,
		{ flow: definition.name },
		({ id, version }) =>
			version === definition.version
				? Effect.void
				: crossed(store, definition, id, options, databaseUrl).pipe(
						Effect.matchEffect({
							onSuccess: told.migrated,
							onFailure: (
								refusal,
							): Effect.Effect<void, Refusal | StoreError> =>
								refusal.kind === "conflict"
									? told.refused(refusal.reason, id)
									: Effect.fail(refusal),
						}),
					),
	);

const failedLine = (
	every: ReadonlyArray<FailedVersion>,
	name: string,
): string => {
	const versions = every.filter((each) => each.erased === undefined);
	const erased = every
		.filter((each) => each.erased === true)
		.reduce((sum, each) => sum + each.count, 0);
	const gone =
		erased === 0
			? ""
			: `${erased} of ${name}'s failed instances are erased, which no migration takes\n`;
	if (versions.length === 0) return gone;
	const count = versions.reduce((sum, each) => sum + each.count, 0);
	const named = versions.map(
		(each) =>
			`version "${each.version}", ${failedNamed(each.count, each.newest)}`,
	);
	return `not among them, ${count} of ${name}'s instances failed at another version: ${named.join("; ")}; next: migrate each by its id, psytogen migrate <flow id>\n${gone}`;
};

export const flowMigrated = (
	name: string,
	options: MigrateOptions,
	databaseUrl: string,
	{ flowOf }: Code,
	open: OpenPostgres,
): Effect.Effect<MigrateAnswer, Refusal> =>
	Effect.gen(function* () {
		const definition = yield* flowNamed(flowOf, name);
		const migrated: Crossed[] = [];
		const refused: NotCrossed[] = [];
		const each = (store: PostgresStore) =>
			eachCrossed(store, definition, options, databaseUrl, {
				migrated: (one) =>
					Effect.sync(() => {
						migrated.push(one);
						tellProgress({ done: 1, refused: 0 });
					}),
				refused: (reason, id) =>
					Effect.sync(() => {
						refused.push({ id, reason });
						tellProgress({ done: 0, refused: 1 });
					}),
			}).pipe(
				Effect.andThen(
					failedVersions(store, { flow: name, version: definition.version }),
				),
			);
		const exit = yield* Effect.exit(
			Effect.scoped(Effect.flatMap(open(databaseUrl), each)).pipe(
				Effect.catchTag("StoreError", unreadable(databaseUrl)),
			),
		);
		const answer = {
			of: "flow" as const,
			flow: name,
			version: definition.version,
			migrated,
			refused,
		};
		if (Exit.isSuccess(exit)) return { ...answer, failed: exit.value };
		if (migrated.length + refused.length === 0)
			return yield* Effect.failCause(exit.cause);
		const refusal = Cause.findErrorOption(exit.cause);
		return {
			...answer,
			failed: [],
			stopped: oneLine(
				refusal._tag === "Some"
					? refusal.value.reason
					: redact(firstLineOf(Cause.squash(exit.cause)), databaseUrl),
			),
		};
	});

export const nothingOf = (answer: MigrateAnswer): boolean =>
	answer.of === "flow" &&
	answer.migrated.length + answer.refused.length + answer.failed.length === 0;

export const migrateCode = ({ refused, stopped }: FlowMigrated): 0 | 1 =>
	refused.length > 0 || stopped !== undefined ? 1 : 0;

export const migrateText = (
	answer: MigrateAnswer,
	apply: boolean,
): { readonly stdout: string; readonly stderr: string } => {
	const { of, flow, version, migrated, refused, failed, stopped } = answer;
	const lines = migrated.map((one) => `${crossedLine(one)}\n`).join("");
	if (of === "instance") return { stdout: lines, stderr: "" };
	const ends = [
		`${apply ? "migrated" : "would migrate"} ${migrated.length} of ${flow}'s open instances of another version than "${version}"`,
		...(refused.length === 0 ? [] : [`${refused.length} not migrated`]),
		...(stopped === undefined ? [] : ["stopped, the rest not read"]),
		...(apply || migrated.length === 0
			? []
			: ["nothing written, --apply migrates them"]),
	].join("; ");
	return {
		stdout: `${lines}${ends}${migrated.length + refused.length === 0 ? ": there is none" : ""}\n${failedLine(failed, flow)}`,
		stderr: [
			...refused.map(({ reason }) => reason),
			...(stopped === undefined ? [] : [stopped]),
		]
			.map((reason) => refusalText("migrate", reason))
			.join(""),
	};
};
