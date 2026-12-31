import { NodeRuntime } from "@effect/platform-node";
import {
	Cause,
	Clock,
	Config,
	Deferred,
	Duration,
	Effect,
	Exit,
	Fiber,
	Latch,
	Option,
	Semaphore,
	Stream,
} from "effect";
import { missingIn } from "./condition.js";
import { environmentConfigProvider } from "./config.js";
import {
	HOLD_AFTER,
	retryDelay,
	STALE_AFTER,
	START_TIMEOUT,
	SWEEP_INTERVAL,
	WAKE_GATHER,
} from "./constants.js";
import { COSTED, unpricedIn } from "./cost.js";
import { describeRun, describeTagged } from "./describe.js";
import type { Flow, RunStop, Start } from "./flow.js";
import {
	currentSegment,
	DefinitionDiffers,
	FlowFailed,
	type InputRefused,
	isMistake,
	listingOf,
	lostAbove,
	type Mistake,
	runPass,
	Spent,
	StepFailed,
	startOf,
	stepDeadline,
	VersionDiffers,
	Waiting,
} from "./flow.js";
import { BadFlowId, inboxOf, OUTSIDE, startIdProblem } from "./id.js";
import {
	holdReasonOf,
	lastMove,
	lifecycleOf,
	over,
	retryAt,
} from "./lifecycle.js";
import { exclusive } from "./lock.js";
import type { FileStore } from "./model.js";
import type { Followers } from "./progress.js";
import { endedAs, type HoldReason, OPEN_STATES } from "./states.js";
import type {
	Fact,
	NewFact,
	PostgresStore,
	Store,
	Wake,
	Write,
} from "./store.js";
import {
	digestOf,
	headOf,
	LISTENING,
	postgresStore,
	StaleWrite,
	StoreError,
	visible,
} from "./store.js";

export type AnyFlow = Flow<never, unknown, unknown>;

export type WorkerEvent =
	| { readonly type: "lock-held"; readonly id: string }
	| { readonly type: "lock-busy"; readonly id: string }
	| {
			readonly type: "flow-done";
			readonly id: string;
			readonly result: unknown;
	  }
	| {
			/** Names nothing of the write: the entity written may be a person's, an address. */
			readonly type: "flow-conflicted";
			readonly id: string;
			readonly step: string;
	  }
	| {
			readonly type: "flow-failed";
			readonly id: string;
			readonly error: string;
			readonly over?: true;
	  }
	| {
			readonly type: "flow-held";
			readonly id: string;
			readonly reason: HoldReason;
			readonly failures: number;
			readonly error: string;
	  }
	| {
			readonly type: "flow-unrecorded";
			readonly id: string;
			readonly error: string;
			readonly failures: number;
			readonly retry: number;
	  }
	| {
			readonly type: "start-unanswered";
			readonly id: string;
			readonly waited: number;
	  }
	| {
			readonly type: "start-answered";
			readonly id: string;
			readonly waited: number;
	  }
	| {
			readonly type: "write-unanswered";
			readonly id: string;
			readonly step?: string | undefined;
			readonly waited: number;
	  }
	| {
			readonly type: "write-answered";
			readonly id: string;
			readonly step?: string | undefined;
			readonly waited: number;
	  }
	| {
			readonly type: "flow-waiting";
			readonly id: string;
			readonly name: string;
	  }
	| {
			readonly type: "sweep-failed";
			readonly error: string;
			readonly consecutive: number;
	  }
	| {
			readonly type: "sweep-recovered";
			readonly after: number;
	  }
	| {
			readonly type: "flow-unrun";
			readonly id: string;
			readonly flow: string;
			readonly version: string;
			readonly runs: ReadonlyArray<string>;
	  }
	| {
			readonly type: "count-missing";
			readonly id: string;
			readonly step: string;
			readonly model: string;
			readonly missing: ReadonlyArray<"input" | "output">;
	  }
	| {
			readonly type: "call-unpriced";
			readonly id: string;
			readonly step: string;
			readonly adapter: string;
			readonly model: string;
	  };

export interface StartFlow extends Pick<Start, "from" | "by" | "cut"> {
	readonly flow: AnyFlow;
	readonly id: string;
	readonly input: unknown;
}

export const startFlow = <I>(
	store: Store,
	start: Omit<StartFlow, "flow" | "input"> & {
		readonly flow: Flow<I, unknown, unknown>;
		readonly input: I;
	},
): Effect.Effect<boolean, BadFlowId | InputRefused | StoreError> =>
	Effect.gen(function* () {
		const reason = startIdProblem(start.id);
		if (reason !== undefined) {
			return yield* Effect.fail(new BadFlowId({ id: start.id, reason }));
		}
		const fact = yield* startOf(`startFlow ${start.id}`, start.id, {
			flow: start.flow.name,
			input: start.input,
			takes: start.flow.input,
			version: start.flow.version,
			from: start.from,
			by: start.by,
			cut: start.cut,
			listing: listingOf(start.flow),
		});
		return yield* store
			.append([
				{
					entityId: start.id,
					facts: [fact],
					after: 0,
				},
			])
			.pipe(
				Effect.as(true),
				Effect.catchIf(
					(error): error is StaleWrite => error instanceof StaleWrite,
					() => Effect.succeed(false),
				),
			);
	});

export interface WorkerOptions {
	readonly store: PostgresStore;
	readonly worker: string;
	readonly flows: ReadonlyArray<AnyFlow>;
	readonly start?: ReadonlyArray<StartFlow> | undefined;
	readonly startTimeout?: Duration.Input | undefined;
	readonly unanswered?: Map<string, Date> | undefined;
	readonly interval?: Duration.Input | undefined;
	readonly untilIdle?: boolean | undefined;
	readonly onEvent?: ((event: WorkerEvent) => void) | undefined;
	readonly followers?: Followers | undefined;
	readonly files?: FileStore | undefined;
	readonly concurrency?: number | undefined;
	readonly stepTimeout?: Duration.Input | undefined;
	readonly stopping?: Deferred.Deferred<Duration.Input> | undefined;
}

export const concurrency = (store: PostgresStore): number =>
	Math.max(1, store.maxConnections - 2);

export interface OpenFlow {
	readonly id: string;
	readonly flow: string;
}

const failure = (cause: unknown) => new StoreError({ cause });

const briefly = (
	store: PostgresStore,
	within: Duration.Duration,
): PostgresStore => {
	const bounded = <A>(read: Effect.Effect<A, StoreError>) =>
		Effect.timeoutOrElse(read, {
			duration: within,
			orElse: () =>
				Effect.fail(
					failure(
						new Error(
							`the database did not answer a read within ${Duration.toMillis(within)} ms; next: see what holds it, in pg_stat_activity`,
						),
					),
				),
		});
	return {
		...store,
		append: (writes, options) => store.append(writes, { ...options, within }),
		load: (id, range) => bounded(store.load(id, range)),
		highest: (id) => bounded(store.highest(id)),
	};
};

const PASSED: unique symbol = Symbol("passed");

const described = (error: unknown): string => describeRun(error);

const UNRECORDED = "the run failed and its failure could not be recorded";

const fencedOut = (exit: Exit.Exit<unknown, unknown>): boolean =>
	Exit.isFailure(exit) && Cause.squash(exit.cause) instanceof StaleWrite;

interface Unrecorded {
	count: number;
	at: number;
	error: string;
	recorded: number;
	moved?: number | undefined;
	inbox?: number | undefined;
}

type Note = Wake | { readonly waited: string };

export const mistakeIn = (cause: Cause.Cause<unknown>): Mistake | undefined => {
	for (const reason of cause.reasons) {
		const error = Cause.isFailReason(reason)
			? reason.error
			: Cause.isDieReason(reason)
				? reason.defect
				: undefined;
		if (isMistake(error)) {
			return error;
		}
	}
	return undefined;
};

const describe = (cause: Cause.Cause<unknown>): string =>
	described(mistakeIn(cause) ?? Cause.squash(cause));

export const failureFacts = (
	shown: ReadonlyArray<{
		readonly entityId?: string;
		readonly seq: number;
		readonly kind: string;
		readonly payload: { readonly [key: string]: unknown };
	}>,
	error: unknown,
	worker: string,
	inbox: number,
	endedOf?: string,
): ReadonlyArray<NewFact> => {
	const life = lifecycleOf(shown);
	if (over(life)) return [];
	if (error instanceof Waiting || error instanceof FlowFailed) return [];
	const facts: Array<NewFact> = [];
	let failed: string;
	if (error instanceof StaleWrite) {
		const { step, entityId, seq } = error;
		if (step === undefined || entityId === shown[0]?.entityId) return [];
		facts.push({ type: "step_conflicted", step, entityId, seq, worker });
		const moved = lastMove(shown);
		const count =
			shown.filter(
				(fact) =>
					fact.kind === "step_conflicted" &&
					fact.payload.step === step &&
					(moved === undefined || fact.seq > moved.seq),
			).length + 1;
		if (count < STALE_AFTER) return facts;
		failed = `StaleWrite ×${count} on step ${step}: ${entityId} at seq ${seq}`;
	} else {
		failed = described(error);
	}
	facts.push({
		type: "run_failed",
		worker,
		error: failed,
		...(endedOf === undefined ? {} : { step: endedOf }),
	});
	const failures = life.failures + 1;
	const reason: HoldReason | undefined =
		error instanceof DefinitionDiffers
			? "definition"
			: isMistake(error)
				? "body"
				: error instanceof StepFailed
					? "step"
					: error instanceof Spent
						? "budget"
						: failures >= HOLD_AFTER
							? "failures"
							: undefined;
	if (reason !== undefined) {
		facts.push({
			type: "flow_held",
			reason,
			...((error instanceof StepFailed && reason === "step") ||
			error instanceof Spent
				? { step: error.step }
				: {}),
			failures,
			error: failed,
			inbox,
			worker,
		});
	}
	return facts;
};

export const failureWrite = (
	id: string,
	journal: ReadonlyArray<Fact>,
	error: unknown,
	worker: string,
	inbox: number,
	endedOf?: string,
): Write | undefined => {
	const facts = failureFacts(visible(journal), error, worker, inbox, endedOf);
	if (facts.length === 0) return undefined;
	return { entityId: id, facts, after: headOf(journal) };
};

const keyOf = (flow: string, version: string): string =>
	`${flow}\u0000${version}`;

export type FlowVersion = Pick<AnyFlow, "name" | "version">;

export interface DueFlow extends OpenFlow {
	readonly version: string;
	readonly inbox: number;
}

const namesOf = (flows: ReadonlyArray<FlowVersion>) =>
	flows.map(({ name }) => name);

const versionsOf = (flows: ReadonlyArray<FlowVersion>) =>
	flows.map(({ version }) => version);

export const dueFlows = (
	store: PostgresStore,
	flows: ReadonlyArray<FlowVersion>,
	at: number,
	told: ReadonlyArray<FlowVersion> = [],
): Effect.Effect<ReadonlyArray<DueFlow>, StoreError> =>
	flows.length === 0
		? Effect.succeed([])
		: store.sql<DueFlow>`
			SELECT id, flow, version, inbox FROM instances
			WHERE due <= ${new Date(at)}
			AND (flow IN ${store.sql.in(namesOf(flows))} OR thread LIKE ${`${OUTSIDE}%`})
			AND (flow, version) NOT IN (SELECT * FROM unnest(${namesOf(told)}::text[], ${versionsOf(told)}::text[]))
			ORDER BY started_at, id`.pipe(
				Effect.map((rows) =>
					rows.map(({ id, flow, version, inbox }) => ({
						id,
						flow,
						version,
						inbox,
					})),
				),
				Effect.mapError(failure),
			);

export const runnable = (
	store: Store,
	id: string,
	at?: number,
): Effect.Effect<boolean, StoreError> =>
	Effect.gen(function* () {
		const row = yield* store.instance(id);
		if (row?.due === undefined) return false;
		return row.due.getTime() <= (at ?? (yield* store.clock));
	});

export const runWorker = (
	options: WorkerOptions,
): Effect.Effect<ReadonlyArray<string>, StoreError> =>
	Effect.scoped(
		Effect.gen(function* () {
			const { store, worker } = options;
			const tell = options.onEvent ?? (() => {});
			const runs = new Map(
				options.flows.map((each) => [keyOf(each.name, each.version), each]),
			);
			const flows = [...runs.values()];
			const unrun = new Map<string, FlowVersion>();
			const leave = (id: string, flow: string, version: string) => {
				const key = keyOf(flow, version);
				if (unrun.has(key)) return;
				unrun.set(key, { name: flow, version });
				tell({
					type: "flow-unrun",
					id,
					flow,
					version,
					runs: flows
						.filter((each) => each.name === flow)
						.map((each) => each.version),
				});
			};
			const interval = options.interval ?? SWEEP_INTERVAL;
			const running = new Set<string>();
			let starting = 0;
			const within = Duration.fromInputUnsafe(
				options.startTimeout ?? START_TIMEOUT,
			);
			const unanswered = options.unanswered ?? new Map<string, Date>();
			const begins = new Set(
				(options.start ?? []).map(({ id }) => inboxOf(id)),
			);
			const ran = new Set<string>();
			const ranOf = (id: string) =>
				[...ran].some((each) => inboxOf(each) === inboxOf(id));
			const answered = (id: string) =>
				Effect.map(Clock.currentTimeMillis, (now) => {
					const since = unanswered.get(id);
					if (since === undefined) return;
					unanswered.delete(id);
					tell({ type: "start-answered", id, waited: now - since.getTime() });
				});
			const bound = options.concurrency ?? concurrency(store);
			const most = store.maxConnections - 2;
			if (most < 1) {
				return yield* Effect.die(
					new Error(
						`worker ${worker}: the store's ${store.maxConnections} connections are fewer than three, one the worker's listener, one a run's statements and one a running flow's lock; next: give postgresStore a larger maxConnections`,
					),
				);
			}
			if (!Number.isInteger(bound) || bound < 1 || bound > most) {
				return yield* Effect.die(
					new Error(
						`worker ${worker}: concurrency ${String(bound)} is not a whole number from 1 to ${most}, the store's ${store.maxConnections} connections less two, one the worker's listener and one a run's statements; next: lower it, or give postgresStore a larger maxConnections`,
					),
				);
			}
			const deadline = stepDeadline(options.stepTimeout);
			if (deadline === undefined) {
				return yield* Effect.die(
					new Error(
						`worker ${worker}: stepTimeout ${describeTagged(options.stepTimeout)} is not a positive duration; next: give one such as "30 minutes", or NO_STEP_TIMEOUT for none`,
					),
				);
			}
			const longest = Duration.max(deadline, within);
			const brief = briefly(store, within);
			const slots = yield* Semaphore.make(bound);
			const scope = yield* Effect.scope;
			const stopping =
				options.stopping ?? Deferred.makeUnsafe<Duration.Input>();
			const none = Latch.makeUnsafe();
			const unrecorded = new Map<string, Unrecorded>();
			// An array, not a queue: a note is never lost to a wait that timed out as it arrived.
			const notes: Array<Note> = [];
			const arrived = yield* Latch.make();
			const note = (each: Note) => {
				notes.push(each);
				arrived.openUnsafe();
			};

			const countUnrecorded = (
				id: string,
				error: string,
				at: number,
				read:
					| { readonly shown: ReadonlyArray<Fact>; readonly inbox: number }
					| undefined,
			) => {
				const moved =
					read === undefined ? undefined : (lastMove(read.shown)?.seq ?? 0);
				const inbox = read?.inbox;
				const kept = unrecorded.get(id);
				const fresh =
					kept === undefined ||
					(moved !== undefined &&
						kept.moved !== undefined &&
						moved > kept.moved) ||
					(inbox !== undefined &&
						kept.inbox !== undefined &&
						inbox > kept.inbox);
				const recorded =
					read === undefined
						? fresh
							? 0
							: kept.recorded
						: lifecycleOf(read.shown).failures;
				const entry: Unrecorded = fresh
					? { count: 1, at, error, recorded, moved, inbox }
					: {
							...kept,
							count: kept.count + 1,
							at,
							error,
							recorded,
							moved: kept.moved ?? moved,
							inbox: kept.inbox ?? inbox,
						};
				unrecorded.set(id, entry);
				const failures = entry.recorded + entry.count;
				return { failures, retry: retryAt(at, failures) - at };
			};

			const leftToCount = (id: string, inbox: number) =>
				Effect.gen(function* () {
					const entry = unrecorded.get(id);
					if (entry === undefined) return false;
					if (entry.inbox !== undefined && inbox > entry.inbox) {
						unrecorded.delete(id);
						return false;
					}
					entry.inbox ??= inbox;
					return (
						(yield* Clock.currentTimeMillis) <
						retryAt(entry.at, entry.recorded + entry.count)
					);
				});

			const told = <A, E>(
				id: string,
				writes: ReadonlyArray<Write>,
				write: Effect.Effect<A, E>,
			) =>
				Effect.gen(function* () {
					const since = yield* Clock.currentTimeMillis;
					const facts = writes.find((each) => each.entityId === id)?.facts;
					const step = facts?.find((fact) => "step" in fact)?.step;
					const of = {
						id,
						...(typeof step === "string" ? { step } : {}),
					};
					let late = false;
					const timer = yield* Effect.forkChild(
						Effect.andThen(
							Effect.sleep(within),
							Effect.map(Clock.currentTimeMillis, (now) => {
								late = true;
								tell({ type: "write-unanswered", ...of, waited: now - since });
							}),
						),
					);
					const written = yield* Effect.ensuring(
						write,
						Effect.sync(() => timer.interruptUnsafe()),
					);
					if (late) {
						const waited = (yield* Clock.currentTimeMillis) - since;
						tell({ type: "write-answered", ...of, waited });
					}
					return written;
				});

			const take = (id: string, definition: AnyFlow, at: number) => {
				let held:
					| {
							reason: HoldReason;
							failures: number;
							error: string;
					  }
					| undefined;
				let unrecordedRun:
					| { readonly failures: number; readonly retry: number }
					| undefined;
				let conflicted: string | undefined;
				let waited = false;
				const priced = "rates" in definition;
				const watched: PostgresStore = {
					...store,
					append: (writes, appendOptions) =>
						told(
							id,
							writes,
							store.append(writes, { ...appendOptions, within: longest }),
						).pipe(
							Effect.tap(() =>
								Effect.sync(() => {
									for (const write of writes) {
										if (write.entityId !== id) continue;
										for (const fact of write.facts) {
											if (!COSTED.has(fact.type)) continue;
											const step = String(fact.step);
											const bound = priced ? unpricedIn(fact.cost) : undefined;
											if (bound !== undefined) {
												tell({ type: "call-unpriced", id, step, ...bound });
											}
											const missing = missingIn(fact.cost);
											if (missing.length === 0) continue;
											tell({
												type: "count-missing",
												id,
												step,
												model: String((fact.cost as { model?: unknown }).model),
												missing,
											});
										}
									}
								}),
							),
						),
				};
				let read:
					| {
							readonly shown: ReadonlyArray<Fact>;
							readonly head: number;
							readonly inbox: number;
					  }
					| undefined;
				const recordFailure = (
					failed: unknown,
					endedOf?: string,
				): Effect.Effect<void, StaleWrite | StoreError> =>
					Effect.gen(function* () {
						const journal = yield* brief.load(id);
						const inbox = yield* brief.highest(inboxOf(id));
						read = { shown: visible(journal), head: headOf(journal), inbox };
						const write = failureWrite(
							id,
							journal,
							failed,
							worker,
							inbox,
							endedOf,
						);
						if (write === undefined) return;
						const refused = yield* brief.append([write]).pipe(
							Effect.as(undefined),
							Effect.catchTag("StaleWrite", (stale) => Effect.succeed(stale)),
						);
						if (refused !== undefined) {
							const lost = yield* lostAbove(brief, id, read.head);
							return yield* lost.length > 0
								? recordFailure(failed, endedOf)
								: Effect.fail(refused);
						}
						const { facts } = write;
						const conflict = facts.find(
							(fact) => fact.type === "step_conflicted",
						);
						conflicted =
							conflict !== undefined &&
							!facts.some((fact) => fact.type === "run_failed")
								? String(conflict.step)
								: undefined;
						const hold = facts.find((fact) => fact.type === "flow_held");
						if (hold !== undefined) {
							held = {
								reason: hold.reason as HoldReason,
								failures: Number(hold.failures),
								error: String(hold.error),
							};
						}
					});
				const leftIn = (error: unknown): error is VersionDiffers =>
					error instanceof VersionDiffers && error.id === id;
				const stop: RunStop = {
					told: stopping,
					left: Latch.makeUnsafe(),
					keep: Effect.void,
					trying: 0,
					asked: false,
				};
				const passed = Effect.succeed(Option.some(PASSED));
				const locked = exclusive(
					store.sql,
					id,
					Effect.gen(function* () {
						const row = yield* store.instance(id);
						if (row?.due === undefined || row.due.getTime() > at) return PASSED;
						tell({ type: "lock-held", id });
						if (starting > 0 && begins.has(inboxOf(id))) {
							ran.add(id);
							for (const each of [...unanswered.keys()]) {
								if (inboxOf(each) === inboxOf(id)) yield* answered(each);
							}
						}
						let endedOf: string | undefined;
						const run = {
							store: watched,
							id,
							input: undefined as never,
							worker,
							followers: options.followers,
							files: options.files,
							interval,
							stepTimeout: options.stepTimeout,
						};
						return yield* runPass(
							definition,
							run,
							(step) => {
								endedOf = step;
							},
							stop,
						).pipe(
							Effect.raceFirst(
								stop.left.await.pipe(
									Effect.andThen(Effect.suspend(() => stop.keep)),
									Effect.as(PASSED),
								),
							),
							Effect.tapCause((cause) => {
								if (Cause.hasInterruptsOnly(cause)) return Effect.void;
								const error = mistakeIn(cause) ?? Cause.squash(cause);
								if (
									error instanceof Waiting ||
									error instanceof FlowFailed ||
									leftIn(error) ||
									(error instanceof StaleWrite && error.step === undefined)
								) {
									return Effect.void;
								}
								return Effect.gen(function* () {
									const first = yield* Effect.exit(
										recordFailure(error, endedOf),
									);
									if (Exit.isSuccess(first) || fencedOut(first)) return;
									const fallback = yield* Effect.exit(
										recordFailure(new Error(UNRECORDED)),
									);
									if (Exit.isSuccess(fallback) || fencedOut(fallback)) return;
									const lone =
										read === undefined
											? undefined
											: yield* Effect.exit(
													brief.append([
														{
															entityId: id,
															facts: [
																{
																	type: "run_failed",
																	worker,
																	error: UNRECORDED,
																},
															],
															after: read.head,
														},
													]),
												);
									if (
										lone !== undefined &&
										(Exit.isSuccess(lone) || fencedOut(lone))
									) {
										return;
									}
									unrecordedRun = countUnrecorded(
										id,
										described(error),
										yield* Clock.currentTimeMillis,
										read,
									);
								}).pipe(Effect.catchCause(() => Effect.void));
							}),
						);
					}),
					within,
				);
				return Effect.suspend(() =>
					Deferred.isDoneUnsafe(stopping) ? passed : locked,
				).pipe(
					Effect.tap((result) =>
						Effect.sync(() =>
							Option.isNone(result)
								? tell({ type: "lock-busy", id })
								: result.value === PASSED
									? undefined
									: tell({ type: "flow-done", id, result: result.value }),
						),
					),
					Effect.catchCause((cause) =>
						Effect.sync(() => {
							const error = mistakeIn(cause) ?? Cause.squash(cause);
							if (error instanceof Waiting) waited = true;
							if (leftIn(error)) {
								leave(id, error.flow, error.recorded);
								return;
							}
							tell(
								error instanceof Waiting
									? { type: "flow-waiting", id, name: error.name }
									: held !== undefined
										? { type: "flow-held", id, ...held }
										: conflicted !== undefined
											? { type: "flow-conflicted", id, step: conflicted }
											: unrecordedRun !== undefined
												? {
														type: "flow-unrecorded",
														id,
														error: describe(cause),
														...unrecordedRun,
													}
												: {
														type: "flow-failed",
														id,
														error: describe(cause),
														...(error instanceof FlowFailed && error.id === id
															? { over: true as const }
															: {}),
													},
							);
						}),
					),
					// Noted once it is no longer running, so that a signal landed since the run read its inbox is taken at once.
					Effect.ensuring(
						Effect.sync(() => {
							running.delete(id);
							if (running.size === 0) none.openUnsafe();
							if (waited) note({ waited: id });
						}),
					),
				);
			};

			const launch = (id: string, definition: AnyFlow, at: number) =>
				Effect.uninterruptibleMask((restore) => {
					running.add(id);
					return Effect.forkIn(
						restore(slots.withPermits(1)(take(id, definition, at))),
						scope,
					);
				});

			// Before the first sweep reads: a fact committed after that read is woken.
			if (store.wakes !== undefined) {
				const heard = yield* store.wakes;
				yield* Effect.forkScoped(
					Stream.runForEach(heard, (wake) => Effect.sync(() => note(wake))),
				);
			}

			for (const start of options.start ?? []) {
				const { name, version } = start.flow;
				if (!runs.has(keyOf(name, version))) {
					return yield* Effect.die(
						new Error(
							`worker ${worker} has no flow named ${name} at version "${version}"`,
						),
					);
				}
			}

			const found = (id: string, flow: string) =>
				Effect.gen(function* () {
					const row = yield* store.instance(yield* currentSegment(store, id));
					if (row?.flow !== flow) {
						const reason =
							row === undefined
								? "it holds facts already, and a flow's journal opens with its flow_started"
								: `it is a ${row.flow} flow's, not ${flow}'s`;
						return yield* Effect.fail(new BadFlowId({ id, reason }));
					}
					const ended = endedAs(row.state) !== undefined;
					if (!ended && !runs.has(keyOf(flow, row.version))) {
						return leave(row.id, flow, row.version);
					}
					if (ran.has(row.id) || (!ended && row.state !== "held")) return;
					const life = lifecycleOf(visible(yield* store.load(row.id)));
					if (life.state === "held") {
						const { failures, error } = life.hold.payload;
						tell({
							type: "flow-held",
							id: row.id,
							reason: holdReasonOf(life.hold) ?? "failures",
							failures: Number(failures),
							error: String(error),
						});
					} else if (over(life) && life.how !== "closed") {
						const { result, error } = life.end.payload;
						tell(
							life.how === "completed"
								? { type: "flow-done", id: row.id, result }
								: {
										type: "flow-failed",
										id: row.id,
										error: String(error),
										over: true,
									},
						);
					}
				});

			/** A try cut short is waited for in its slot: its connection may still be held, and the runs would fill the pool. */
			const begin = (start: StartFlow) =>
				Effect.gen(function* () {
					const { id, flow } = start;
					const input = start.input as never;
					const make = Effect.gen(function* () {
						if (yield* startFlow(brief, { ...start, input })) return;
						yield* found(id, flow.name);
					});
					for (let failures = 1; ; failures += 1) {
						const made = yield* slots.withPermits(1)(
							Effect.gen(function* () {
								const since = yield* Clock.currentTimeMillis;
								const tried = yield* Effect.forkChild(make);
								const answer = yield* Effect.timeoutOption(
									Fiber.await(tried),
									within,
								);
								if (Option.isSome(answer)) return answer.value;
								if (!ranOf(id) && !unanswered.has(id)) {
									unanswered.set(id, new Date(since));
									const waited = (yield* Clock.currentTimeMillis) - since;
									tell({ type: "start-unanswered", id, waited });
								}
								yield* Fiber.interrupt(tried);
								return undefined;
							}),
						);
						if (made === undefined) {
							if (!ranOf(id)) yield* Effect.sleep(retryDelay(failures));
							if (ranOf(id)) break;
							continue;
						}
						if (Exit.isSuccess(made)) {
							yield* answered(id);
							break;
						}
						unanswered.delete(id);
						const failed = Cause.squash(made.cause);
						const error = described(failed);
						if (!(failed instanceof StoreError)) {
							tell({ type: "flow-failed", id, error });
							break;
						}
						const retry = retryDelay(failures);
						tell({ type: "flow-unrecorded", id, error, failures, retry });
						yield* Effect.sleep(retry);
					}
					starting -= 1;
					if (starting === 0) ran.clear();
				}).pipe(
					Effect.ensuring(Effect.sync(() => unanswered.delete(start.id))),
				);

			const launchDue = (named: ((id: string) => boolean) | undefined) =>
				Effect.gen(function* () {
					const at = yield* store.clock;
					const due = yield* dueFlows(store, flows, at, [...unrun.values()]);
					const ids = new Set(due.map((each) => each.id));
					for (const id of unrecorded.keys()) {
						if (!ids.has(id)) unrecorded.delete(id);
					}
					for (const { id, flow, version, inbox } of due) {
						const definition = runs.get(keyOf(flow, version));
						if (definition === undefined) {
							leave(id, flow, version);
							continue;
						}
						if (running.has(id)) continue;
						if (named !== undefined && !named(id)) continue;
						if (yield* leftToCount(id, inbox)) continue;
						yield* launch(id, definition, at);
					}
				});

			const namedBy = (drained: ReadonlyArray<Note>) => {
				const waited = new Set<string>();
				const woken = new Set<string>();
				const started = new Set<string>();
				for (const each of drained) {
					if (each === LISTENING) continue;
					if ("waited" in each) {
						waited.add(each.waited);
					} else {
						woken.add(each.digest);
						if (each.seq === 1) started.add(each.digest);
					}
				}
				return (id: string) =>
					waited.has(id) ||
					woken.has(digestOf(inboxOf(id))) ||
					started.has(digestOf(id));
			};

			const idle = Effect.gen(function* () {
				if (running.size > 0 || starting > 0) return false;
				if (flows.length === 0) return true;
				const open = yield* store.sql`
					SELECT 1 FROM instances
					WHERE state IN ${store.sql.in(OPEN_STATES)} AND (flow, version) IN (SELECT * FROM unnest(${namesOf(flows)}::text[], ${versionsOf(flows)}::text[]))
					LIMIT 1`.pipe(Effect.mapError(failure));
				return open.length === 0;
			});

			const every = Duration.toMillis(interval);
			let failed = 0;
			let next = Number.NEGATIVE_INFINITY;
			const decide = Effect.gen(function* () {
				for (const start of options.start ?? []) {
					starting += 1;
					yield* Effect.forkScoped(begin(start));
				}
				for (;;) {
					const now = yield* Clock.currentTimeMillis;
					if (now >= next) {
						const swept = yield* Effect.result(
							Effect.gen(function* () {
								yield* launchDue(undefined);
								return options.untilIdle === true && (yield* idle);
							}),
						);
						if (swept._tag === "Failure") {
							failed += 1;
							tell({
								type: "sweep-failed",
								error: described(swept.failure),
								consecutive: failed,
							});
						} else {
							if (failed > 0) tell({ type: "sweep-recovered", after: failed });
							failed = 0;
							if (swept.success) return;
						}
						next = (yield* Clock.currentTimeMillis) + every;
						continue;
					}
					// Closed before the notes are looked at: one arriving after opens it again.
					arrived.closeUnsafe();
					if (notes.length === 0) {
						yield* Effect.timeoutOption(
							arrived.await,
							Duration.millis(next - now),
						);
						if (notes.length === 0) continue;
					}
					yield* Effect.sleep(WAKE_GATHER);
					const drained = notes.splice(0);
					if (drained.includes(LISTENING)) {
						next = yield* Clock.currentTimeMillis;
						continue;
					}
					// The notes are let go: what they name would wait behind the flow already waiting for a slot, and the
					// next sweep finds it due.
					if (running.size > bound) continue;
					yield* Effect.result(launchDue(namedBy(drained)));
				}
			}).pipe(Effect.scoped);
			const deciding = yield* Effect.forkScoped(decide);
			const rest = yield* Effect.raceFirst(
				Effect.as(Fiber.join(deciding), undefined),
				Deferred.await(stopping),
			);
			if (rest === undefined) return [];
			// Not waited for: a store that does not answer the start it makes would hold the steps' time.
			deciding.interruptUnsafe();
			yield* slots.resize(Number.MAX_SAFE_INTEGER);
			if (running.size === 0) return [];
			none.closeUnsafe();
			yield* Effect.timeoutOption(none.await, rest);
			return [...running];
		}),
	);

export interface WorkerMainOptions
	extends Omit<WorkerOptions, "store" | "worker"> {
	readonly store?: ((store: PostgresStore) => PostgresStore) | undefined;
}

export const workerMain = (options: WorkerMainOptions): void => {
	const program = Effect.scoped(
		Effect.gen(function* () {
			const config = yield* Config.all({
				databaseUrl: Config.option(Config.Redacted("DATABASE_URL")),
				worker: Config.option(Config.String("WORKER")),
			}).parse(environmentConfigProvider);
			if (Option.isNone(config.databaseUrl) || Option.isNone(config.worker)) {
				return yield* Effect.die(
					new Error(
						"a worker needs DATABASE_URL and WORKER in its environment",
					),
				);
			}
			const base = yield* postgresStore(config.databaseUrl.value);
			yield* base.setup;
			const store = options.store ? options.store(base) : base;
			yield* runWorker({
				...options,
				store,
				worker: config.worker.value,
			});
		}),
	);
	NodeRuntime.runMain(program);
};
