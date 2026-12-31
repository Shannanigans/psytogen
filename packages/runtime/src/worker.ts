import {
	type AnyFlow,
	answeredBySignal,
	answers,
	type Calling,
	derivedTable,
	describeFailure,
	type FileStore,
	inboxOf,
	NO_STEP_TIMEOUT,
	type PostgresStore,
	type RequiredTable,
	reactionsOf,
	requiredTables,
	runFeeder,
	runWorker,
	SchemaMismatch,
	type StartFlow,
	type Store,
	SWEEP_INTERVAL,
	standingOn,
	type WorkerEvent,
} from "@psytogen/flow";
import type { Duration, Scope } from "effect";
import { Cause, Deferred, Effect, Exit, Fiber, Schedule } from "effect";
import { type Caps, capped } from "./caps.js";
import { register } from "./follow.js";
import { countInstancesBy, measured } from "./metrics.js";
import {
	STEPS_WITHIN,
	untilPaused,
	untilResumed,
	workerWrites,
} from "./pause.js";
import type { Registration } from "./registration.js";
import { traced } from "./traces.js";
import { type Trouble, troubleOf } from "./trouble.js";

export type StopWork = (within: Duration.Input) => Promise<number>;

export interface WorkerHost {
	readonly sessions: boolean;
	readonly closing: (stop: () => Promise<void>) => unknown;
	readonly stopping?: ((stop: StopWork) => unknown) | undefined;
	readonly close: () => unknown;
	readonly files?: FileStore | undefined;
}

export interface Limits extends Caps {
	/** `undefined` is the project's `NONE`: no deadline, where `runWorker` would take its default. */
	readonly STEP_TIMEOUT: Duration.Input | undefined;
	readonly MAX_FILE_BYTES?: number | undefined;
	readonly MAX_ASK_FILE_BYTES?: number | undefined;
}

export interface WorkerMount {
	readonly open: (
		required: readonly RequiredTable[],
		served: (store: PostgresStore) => Store,
	) => Effect.Effect<{ readonly store: PostgresStore }, unknown, Scope.Scope>;
	readonly mismatchLines: (mismatch: SchemaMismatch) => readonly string[];
	readonly limits: Limits;
	readonly worker: string;
}

export const keepRunning = (
	block: Effect.Effect<void, unknown>,
	every: Duration.Input,
): Effect.Effect<void, unknown> =>
	block.pipe(
		Effect.tapCause((cause) =>
			Effect.sync(() =>
				trouble.found(
					`it failed: ${describeFailure(Cause.squash(cause))}; begun again every 2 s`,
					stoppedSince,
				),
			),
		),
		Effect.catchDefect((defect) => Effect.fail(defect)),
		Effect.retry({ schedule: Schedule.spaced(every) }),
	);

export const stepTimeoutOf = (
	limit: Duration.Input | undefined,
): Duration.Input => (limit === undefined ? NO_STEP_TIMEOUT : limit);

class Unanswered extends Map<string, Date> {
	readonly #troubles = new Map<string, Trouble>();

	override set(id: string, since: Date): this {
		const trouble = troubleOf(`health: the start of ${id}`, {
			ended: "waited for no more, after a trouble",
		});
		this.#troubles.set(id, trouble);
		trouble.found(
			"the database has not answered it; tried again until it does, and the flow does not run meanwhile unless it was started before; next: see what holds it, in pg_stat_activity",
			since,
		);
		return super.set(id, since);
	}

	override delete(id: string): boolean {
		this.#troubles.get(id)?.over();
		this.#troubles.delete(id);
		return super.delete(id);
	}
}

const startsUnanswered = new Unanswered();

export const unansweredStarts = (): ReadonlyArray<{
	readonly id: string;
	readonly since: Date;
}> => [...startsUnanswered].map(([id, since]) => ({ id, since }));

const trouble = troubleOf("health: the worker");

let stoppedSince: Date | undefined;

export const workerStoppedSince = (): Date | undefined => stoppedSince;

export const onEvent = (
	event: WorkerEvent,
	standing: readonly string[] = [],
): void => {
	const undone = (id: string) =>
		standing.some((each) => inboxOf(each) === inboxOf(id))
			? "; nothing does this standing flow's work until it runs again"
			: "";
	if (event.type === "flow-failed") {
		const waits = undone(event.id);
		const next =
			waits !== "" && event.over === true
				? `; next: psytogen migrate ${event.id} --apply --by user:<id>`
				: "";
		console.error(`flow ${event.id} failed: ${event.error}${waits}${next}`);
	}
	if (event.type === "flow-conflicted")
		console.error(
			`flow ${event.id} step ${event.step} conflicted: its write was stale; the step runs again at the next sweep`,
		);
	if (event.type === "flow-held")
		console.error(
			event.reason === "failures"
				? `flow ${event.id} held after ${event.failures} failed runs: ${event.error}; signal retry to resume${undone(event.id)}`
				: `flow ${event.id} held: ${event.error}${undone(event.id)}`,
		);
	if (event.type === "flow-unrecorded")
		console.error(
			`flow ${event.id} failed and its failure could not be recorded: ${event.error}; tried again in ${Math.ceil(event.retry / 1000)} s`,
		);
	if (event.type === "write-unanswered")
		console.error(
			`flow ${event.id}${event.step === undefined ? "" : ` step ${event.step}`}: the database has not answered its write for ${Math.round(event.waited / 1000)} s, and its slot is held meanwhile; next: see what holds it, in pg_stat_activity`,
		);
	if (event.type === "write-answered")
		console.error(
			`flow ${event.id}${event.step === undefined ? "" : ` step ${event.step}`}: its write was answered after ${Math.round(event.waited / 1000)} s`,
		);
	if (event.type === "sweep-failed")
		trouble.found(
			`the sweep cannot read the journal: ${event.error}; tried again every 2 s`,
			stoppedSince,
		);
	if (event.type === "flow-unrun")
		console.error(
			event.runs.length === 0
				? `flow ${event.id}: no flow this worker runs delivers to it, so its messages wait; next: register deliveryFlow("${event.flow}", <its gateway>, { waits }) in its module's flows`
				: `flow ${event.id} was started at version "${event.version}" of ${event.flow}, and this worker runs version "${event.runs.join('", "')}": each instance of "${event.version}" is left to a worker that runs it; next: keep one running until they end, or, where this version is the newer, write how they cross (psytogen add migration ${event.flow} --from ${event.version}) and carry them on (psytogen migrate ${event.flow} --apply), or end each (psytogen end <flow id> --reason <text>)`,
		);
	if (event.type === "count-missing")
		console.error(
			`flow ${event.id} step ${event.step}: ${event.model} gave no ${event.missing.join(" or ")} token count; it is recorded as 0, so the call's cost is understated`,
		);
	if (event.type === "call-unpriced")
		console.error(
			`flow ${event.id} step ${event.step}: the rate ${event.adapter} gives for ${event.model} answered no price, so the call is recorded with none and a budget that counts it asks no model; next: mend the rate, then psytogen reprice ${event.id} --apply --reason <text>`,
		);
};

export function required(
	registrations: readonly Registration[],
): RequiredTable[] {
	return [
		...Object.values(requiredTables),
		...registrations.flatMap((each) => each.tables).map(derivedTable),
	];
}

const feed = (
	store: PostgresStore,
	registrations: readonly Registration[],
	flows: readonly AnyFlow[],
): Effect.Effect<void, never, Scope.Scope> =>
	runFeeder(store, [
		...registrations.flatMap((each) => each.followers),
		...reactionsOf(store, flows),
	]);

export function standingOf(
	registrations: readonly Registration[],
	flows: readonly AnyFlow[],
): AnyFlow[] {
	return registrations
		.flatMap((each) => each.standing ?? [])
		.map((name) => {
			const found = flows.find((each) => each.name === name);
			if (found === undefined) {
				throw new Error(
					`a registration lists ${name} in standing and no module's flows hold it: list it in flows too`,
				);
			}
			return found;
		});
}

export const standingStarts = (flows: readonly AnyFlow[]): StartFlow[] =>
	flows.map((flow) => ({
		flow,
		id: standingOn(flow.name),
		input: {},
	}));

function refuse(host: WorkerHost, lines: readonly string[]): void {
	for (const line of lines) console.error(line);
	process.exitCode = 1;
	void host.close();
}

export function unanswerable(
	list: readonly AnyFlow[],
): { flow: string; wait: string; answer: string }[] {
	return list.flatMap((each) =>
		Object.entries(each.waits)
			.filter(
				([, rule]) =>
					answeredBySignal(rule.answer) &&
					!answers(rule.answer)(NOBODY, { starter: undefined }),
			)
			.map(([wait, rule]) => ({ flow: each.name, wait, answer: rule.answer })),
	);
}

const NOBODY: Calling = { source: "command", user: undefined };

export function unresumable(list: readonly AnyFlow[]): string | undefined {
	const first = list.find((each) => {
		const retry = Object.hasOwn(each.waits, "retry")
			? each.waits.retry
			: undefined;
		return retry === undefined || !answeredBySignal(retry.answer);
	});
	if (first === undefined) return undefined;
	return Object.hasOwn(first.waits, "retry")
		? `${first.name} lists retry answered "flow", which no signal answers: a held run of it could never be resumed`
		: `${first.name} lists no wait "retry": a held run of it could never be resumed; list retry in its waits with who may answer it`;
}

export function mountWorker(
	registrations: readonly Registration[],
	host: WorkerHost,
	mount: WorkerMount,
): Promise<void> {
	if (new Set(registrations).size !== registrations.length) {
		throw new Error(
			"a registration is listed twice in backend/src/wiring/worker/registrations.ts: list each module's once",
		);
	}
	const list = registrations.flatMap((each) => each.flows);
	const twice = list.find(
		(each, at) => list.findIndex((other) => other.name === each.name) !== at,
	);
	if (twice !== undefined) {
		throw new Error(
			`the flow ${twice.name} is registered twice: one module's registration lists each of its flows once`,
		);
	}
	const start = standingStarts(standingOf(registrations, list));
	const ids = start.map(({ id }) => id);
	const [first] = host.sessions ? [] : unanswerable(list);
	if (first !== undefined) {
		throw new Error(
			`${first.flow}'s wait "${first.wait}" is answered by ${first.answer}; this project has no sessions: answer it anyone, or add auth`,
		);
	}
	const stranded = unresumable(list);
	if (stranded !== undefined) throw new Error(stranded);
	const { MAX_FILE_BYTES: kept, MAX_ASK_FILE_BYTES: sent } = mount.limits;
	if (kept !== undefined && sent !== undefined && kept > sent) {
		throw new Error(
			`MAX_FILE_BYTES, ${kept}, is more than MAX_ASK_FILE_BYTES, ${sent}: a file kept that large would never be sent to an agent type's model; next: set MAX_ASK_FILE_BYTES to at least MAX_FILE_BYTES, or MAX_FILE_BYTES to at most it: as generated, both in backend/src/modules/Journal/limits.ts`,
		);
	}
	const opened = Deferred.makeUnsafe<void, unknown>();
	const told = Deferred.makeUnsafe<Duration.Input>();
	let working: Fiber.Fiber<ReadonlyArray<string>, unknown> | undefined;
	host.stopping?.(async (within) => {
		Deferred.doneUnsafe(told, Effect.succeed(within));
		if (working === undefined) return 0;
		const ended = await Effect.runPromise(Fiber.await(working));
		return Exit.isSuccess(ended) ? ended.value.length : 0;
	});
	const stopped = () => {
		stoppedSince ??= new Date();
	};
	stoppedSince = new Date();
	const attempt = Effect.scoped(
		Effect.gen(function* () {
			let sweeping = true;
			const runs = () => {
				if (!sweeping) return;
				stoppedSince = undefined;
				trouble.over();
			};
			const { store: journal } = yield* mount.open(
				required(registrations),
				(raw) => capped(raw, mount.limits),
			);
			const names = list.map((each) => each.name);
			const store = traced(measured(journal, names), list);
			yield* Effect.acquireRelease(
				Effect.sync(() => countInstancesBy(store.sql)),
				() => Effect.sync(() => countInstancesBy(undefined)),
			);
			yield* Deferred.succeed(opened, undefined);
			while (!Deferred.isDoneUnsafe(told)) {
				yield* Effect.raceFirst(
					untilResumed,
					Effect.asVoid(Deferred.await(told)),
				);
				if (Deferred.isDoneUnsafe(told)) break;
				sweeping = true;
				workerWrites(true);
				yield* Effect.scoped(
					Effect.gen(function* () {
						const halted = Deferred.makeUnsafe<Duration.Input>();
						yield* feed(store, registrations, list);
						// One that fails as it begins is begun again at every interval: it
						// runs once it has outlived one.
						yield* Effect.sleep(SWEEP_INTERVAL).pipe(
							Effect.andThen(Effect.sync(runs)),
							Effect.forkScoped,
						);
						working = yield* runWorker({
							store,
							worker: mount.worker,
							flows: list,
							start,
							unanswered: startsUnanswered,
							untilIdle: false,
							onEvent: (event) => {
								if (event.type === "sweep-failed") {
									sweeping = false;
									stopped();
								}
								if (event.type === "sweep-recovered") {
									sweeping = true;
									runs();
								}
								onEvent(event, ids);
							},
							followers: register,
							stepTimeout: stepTimeoutOf(mount.limits.STEP_TIMEOUT),
							...(host.files === undefined ? {} : { files: host.files }),
							stopping: halted,
						}).pipe(Effect.forkScoped);
						yield* Effect.raceFirst(
							Deferred.await(told),
							Effect.as(untilPaused, STEPS_WITHIN),
						).pipe(
							Effect.flatMap((within) => Deferred.succeed(halted, within)),
							Effect.forkScoped,
						);
						yield* Fiber.join(working);
					}),
				).pipe(
					Effect.ensuring(
						Effect.sync(() => {
							working = undefined;
							workerWrites(false);
							stopped();
						}),
					),
				);
			}
			yield* Effect.never;
		}),
	).pipe(
		Effect.onExit(() =>
			Effect.sync(() => {
				working = undefined;
				stopped();
			}),
		),
		Effect.catchIf(
			(error): error is SchemaMismatch => error instanceof SchemaMismatch,
			(mismatch) =>
				Deferred.isDoneUnsafe(opened)
					? Effect.sync(() => refuse(host, mount.mismatchLines(mismatch)))
					: Effect.fail(mismatch),
		),
	);
	const fiber = Effect.runFork(
		keepRunning(
			attempt.pipe(
				Effect.catchCause((cause) =>
					Cause.hasInterrupts(cause) || Deferred.isDoneUnsafe(opened)
						? Effect.failCause(cause)
						: Deferred.fail(opened, Cause.squash(cause)).pipe(Effect.asVoid),
				),
			),
			SWEEP_INTERVAL,
		),
	);
	host.closing(async () => {
		await Effect.runPromise(Fiber.interrupt(fiber));
		trouble.drop();
	});
	return Effect.runPromise(Deferred.await(opened));
}
