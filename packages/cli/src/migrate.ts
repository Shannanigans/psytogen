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

export type MigrateAnswer = {
	readonly code: 0 | 1;
	readonly stdout: string;
	readonly stderr: string;
};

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

const carriedNames = (opening: Opening<unknown> | undefined): string => {
	const times = new Map<string, number>();
	for (const { payload } of opening?.passed ?? []) {
		const name = String(payload.step ?? payload.name);
		times.set(name, (times.get(name) ?? 0) + 1);
	}
	return times.size === 0
		? "nothing"
		: [...times]
				.map(([name, count]) => (count === 1 ? name : `${name} (${count})`))
				.join(", ");
};

const migratedLine = (
	asked: string,
	migrated: Migrated,
	opened: Opened | undefined,
): string =>
	[
		`${migrated.applied ? "migrated" : "would migrate"} ${reached(asked, migrated.id)} from version "${migrated.from}" to "${migrated.to}" as ${migrated.next}: carries ${carriedNames(opened?.opening)}`,
		...(opened?.changed === true
			? [
					`its input is now ${shown(JSON.stringify(opened.opening.input) ?? "nothing")}`,
				]
			: []),
		migrated.live === undefined
			? "asks for nothing more"
			: `first asks for ${migrated.live}`,
		...(migrated.exhausted === undefined
			? []
			: [
					`its budget of ${migrated.exhausted.budget} credits is spent already (${migrated.exhausted.spent}), so no model is called until it is given a larger one`,
				]),
		...unreachedPart(migrated),
		...migrated.leftOut.map(
			({ step, entities }) =>
				`leaves out ${step}, what it wrote to ${entities.join(", ")} kept`,
		),
		...againPart(migrated, opened?.again ?? []),
		...(migrated.told === undefined
			? []
			: [`${migrated.told}, told of its failure, is told of the next end too`]),
	].join("; ");

const againPart = (
	{ applied, to }: Migrated,
	again: readonly string[],
): string[] =>
	again.length === 0
		? []
		: [
				`runs again ${again.join(", ")} where version "${to}" has ${again.length === 1 ? "it" : "them"}${applied ? "" : ", and a dry run cannot know whether a step may run twice"}`,
			];

const unreachedPart = ({ unreached }: Migrated): string[] =>
	unreached.length === 0 ? [] : [`not reached: ${unreached.join(", ")}`];

const crossed = (
	store: Store,
	definition: AnyFlow,
	id: string,
	options: MigrateOptions & { readonly standing?: boolean },
	databaseUrl: string,
): Effect.Effect<string, Refusal> =>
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
					? Effect.succeed(migratedLine(id, migrated, opened))
					: refuse(
							[
								`${migrated.id} is not migrated: ${migrated.problem.reason}`,
								`it carries ${carriedNames(opened?.opening)}`,
								...unreachedPart(migrated),
								`next: ${migrated.problem.next}`,
							].join("; "),
							migrated.problem.next,
							"conflict",
						),
			),
			Effect.mapBoth({
				onSuccess: oneLine,
				onFailure: (refusal) => ({
					...refusal,
					reason: oneLine(refusal.reason),
				}),
			}),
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
			const line = yield* crossed(
				store,
				definition,
				id,
				{ ...options, standing: standing.includes(row.flow) },
				databaseUrl,
			);
			return { code: 0 as const, stdout: `${line}\n`, stderr: "" };
		}),
	).pipe(Effect.catchTag("StoreError", unreadable(databaseUrl)));

export const eachCrossed = (
	store: PostgresStore,
	definition: AnyFlow,
	options: MigrateOptions,
	databaseUrl: string,
	told: {
		readonly migrated: (line: string) => Effect.Effect<void>;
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
		let stdout = "";
		let stderr = "";
		let migrated = 0;
		let refused = 0;
		const each = (store: PostgresStore) =>
			eachCrossed(store, definition, options, databaseUrl, {
				migrated: (line) =>
					Effect.sync(() => {
						migrated += 1;
						stdout += `${line}\n`;
					}),
				refused: (reason) =>
					Effect.sync(() => {
						refused += 1;
						stderr += refusalText("migrate", reason);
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
		const tried = migrated + refused;
		if (Exit.isFailure(exit)) {
			if (tried === 0) return yield* Effect.failCause(exit.cause);
			const refusal = Cause.findErrorOption(exit.cause);
			stderr += refusalText(
				"migrate",
				oneLine(
					refusal._tag === "Some"
						? refusal.value.reason
						: redact(firstLineOf(Cause.squash(exit.cause)), databaseUrl),
				),
			);
		}
		const { apply } = options;
		const ends = [
			`${apply ? "migrated" : "would migrate"} ${migrated} of ${name}'s open instances of another version than "${definition.version}"`,
			...(refused === 0 ? [] : [`${refused} not migrated`]),
			...(Exit.isFailure(exit) ? ["stopped, the rest not read"] : []),
			...(apply || migrated === 0
				? []
				: ["nothing written, --apply migrates them"]),
		].join("; ");
		return {
			code: refused > 0 || Exit.isFailure(exit) ? 1 : 0,
			stdout: `${stdout}${ends}${tried === 0 ? ": there is none" : ""}\n${Exit.isSuccess(exit) ? failedLine(exit.value, name) : ""}`,
			stderr,
		};
	});
