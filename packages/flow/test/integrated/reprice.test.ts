import { Deferred, Effect, Fiber, Schedule, Schema } from "effect";
import { expect, test } from "vitest";
import {
	ask,
	type Bound,
	correctCosts,
	costed,
	costOfSteps,
	type Fact,
	flatRate,
	flow,
	type Model,
	migrate,
	migration,
	type NewFact,
	type PostgresStore,
	postgresStore,
	priced,
	type Rate,
	RETRY,
	type Reprice,
	reprice,
	runFlow,
	runWorker,
	signal,
	type WorkerEvent,
	waitFor,
} from "../../src/index.js";
import { withTestDatabase } from "../database.js";
import { sentBy } from "../fixtures/callers.js";

const BOUND: Bound = { adapter: "model.xai", model: "grok-4.3" };

const onPostgres = <A, E>(
	use: (store: PostgresStore) => Effect.Effect<A, E>,
): Promise<void> =>
	withTestDatabase(async (url) => {
		await Effect.runPromise(
			Effect.scoped(
				Effect.gen(function* () {
					const store = yield* postgresStore(url);
					yield* store.setup;
					yield* use(store);
				}),
			),
		);
	});

const answering = (before: Effect.Effect<unknown> = Effect.void): Model => ({
	id: "grok",
	bound: BOUND,
	call: () =>
		Effect.as(before, {
			text: "hi",
			usage: { model: "grok-4.3", input: 1_000_000, output: 0 },
		}),
});

const ONE = flatRate({ input: 1, output: 0 });

const NAME = "Probe.asks";
const twoAsks = ({
	version = "1",
	budget = 3,
	rate = ONE,
	model = answering(),
}: {
	readonly version?: string;
	readonly budget?: number;
	readonly rate?: Rate;
	readonly model?: Model;
} = {}) =>
	priced(
		flow(
			NAME,
			() =>
				Effect.gen(function* () {
					yield* ask("a", model, { prompt: "p", key: 0 });
					yield* waitFor("go");
					return (yield* ask("a", model, { prompt: "p", key: 1 })).type;
				}),
			{
				version,
				input: Schema.Struct({}),
				waits: {
					go: { answer: "anyone" as const },
					retry: { answer: "anyone" as const },
				},
				migrations:
					version === "1" ? {} : { [String(Number(version) - 1)]: migration() },
			},
		),
		{ rates: { grok: rate }, budget },
	);

type Asks = ReturnType<typeof twoAsks>;

const stateOf = (store: PostgresStore, id: string) =>
	Effect.map(store.rows([id]), ([row]) => row?.state);

const settle = (
	store: PostgresStore,
	subject: Asks,
	id: string,
	state: string,
	{
		start = [],
		events = [],
	}: {
		readonly start?: ReadonlyArray<string>;
		readonly events?: Array<WorkerEvent>;
	} = {},
) =>
	Effect.gen(function* () {
		const worker = yield* Effect.forkChild(
			runWorker({
				store,
				worker: "w",
				flows: [subject],
				start: start.map((id) => ({ flow: subject, id, input: {} })),
				interval: "20 millis",
				onEvent: (event) => events.push(event),
			}),
		);
		yield* Effect.repeat(stateOf(store, id), {
			until: (now) => now === state,
			schedule: Schedule.spaced("20 millis"),
		});
		yield* Fiber.interrupt(worker);
	});

const go = (store: PostgresStore, subject: Asks, id: string, name = "go") =>
	signal(store, subject, id, name, name === RETRY ? {} : null).pipe(
		sentBy("ada"),
	);

const callIn = (facts: ReadonlyArray<Fact>, name: string): number =>
	Number(
		facts.find(
			({ kind, payload }) => kind === "step_completed" && payload.step === name,
		)?.seq,
	);

const correct = (
	store: PostgresStore,
	id: string,
	credits: number,
	name = "a-0",
) =>
	Effect.gen(function* () {
		const seq = callIn(yield* store.load(id), name);
		return yield* correctCosts(store, id, new Map([[seq, credits]]), {
			reason: "the page",
		});
	});

const kindsOf = (store: PostgresStore, id: string) =>
	Effect.map(store.load(id), (facts) => facts.map(({ kind }) => kind));

const AGENT = "agent:1b4e28ba-2fa1-41d2-883f-0016d3cca427";

test(
	"an agent corrected over its budget is held at its next ask; corrected down it stays held, and a resume sets it going",
	() =>
		onPostgres((store) =>
			Effect.gen(function* () {
				const agent = twoAsks();
				yield* settle(store, agent, AGENT, "waiting", { start: [AGENT] });
				expect(yield* correct(store, AGENT, 5)).toBe(1);
				expect(yield* stateOf(store, AGENT)).toBe("waiting");
				yield* go(store, agent, AGENT);
				yield* settle(store, agent, AGENT, "held");
				expect((yield* store.load(AGENT)).at(-1)?.payload).toMatchObject({
					type: "flow_held",
					reason: "budget",
					step: "a-1",
				});
				yield* correct(store, AGENT, 0.5);
				expect(yield* stateOf(store, AGENT)).toBe("held");
				yield* go(store, agent, AGENT, RETRY);
				yield* settle(store, agent, AGENT, "completed");
				expect((yield* store.load(AGENT)).at(-1)?.payload).toMatchObject({
					type: "flow_completed",
					result: "model_answered",
				});
			}),
		),
	60_000,
);

test(
	"an agent whose rate fails at the tokens a call used keeps the answer, the worker telling it once, and is held at its next ask until the call is priced and it is resumed",
	() =>
		onPostgres((store) =>
			Effect.gen(function* () {
				const failing = twoAsks({
					rate: ({ input }) => (input > 0 ? Number.NaN : 0),
				});
				const events: Array<WorkerEvent> = [];
				yield* settle(store, failing, AGENT, "waiting", {
					start: [AGENT],
					events,
				});
				yield* go(store, failing, AGENT);
				yield* settle(store, failing, AGENT, "held", { events });
				expect(events.filter(({ type }) => type === "call-unpriced")).toEqual([
					{ type: "call-unpriced", id: AGENT, step: "a-0", ...BOUND },
				]);
				const mended = twoAsks();
				const told: Array<Reprice> = [];
				const totals = yield* reprice(
					store,
					{ rateOf: () => Effect.succeed(ONE), apply: "mended" },
					(call) => Effect.sync(() => void told.push(call)),
				);
				expect(totals).toEqual({ read: 1, was: 0, now: 1, corrected: 1 });
				expect(told.map(({ was, found }) => [was, found])).toEqual([
					[undefined, { now: 1 }],
				]);
				expect(yield* stateOf(store, AGENT)).toBe("held");
				yield* go(store, mended, AGENT, RETRY);
				yield* settle(store, mended, AGENT, "completed");
			}),
		),
	60_000,
);

test(
	"a thread migrated twice and corrected in its first segment refuses the third's next ask",
	() =>
		onPostgres((store) =>
			Effect.gen(function* () {
				const id = `${NAME}:1`;
				yield* settle(store, twoAsks(), id, "waiting", { start: [id] });
				for (const version of ["2", "3"]) {
					yield* migrate(store, twoAsks({ version }), id, { apply: true });
				}
				const third = twoAsks({ version: "3" });
				const recorded = yield* store.load(id);
				expect(yield* correct(store, id, 5)).toBe(1);
				expect(yield* store.load(id)).toEqual([
					...recorded,
					expect.objectContaining({ kind: "cost_corrected" }),
				]);
				yield* go(store, third, `${id}#3`);
				yield* settle(store, third, `${id}#3`, "completed");
				expect((yield* store.load(`${id}#3`)).at(-1)?.payload).toMatchObject({
					type: "flow_completed",
					result: "ask_refused",
				});
				const thread = yield* Effect.forEach(
					[id, `${id}#2`, `${id}#3`],
					(each) => store.load(each),
				);
				expect(
					thread.map((facts) => costOfSteps(costed(facts)).credits),
				).toEqual([5, 0, 0]);
			}),
		),
	60_000,
);

test(
	"a correction landing while a worker holds the instance fences out nobody: its next step lands, no run failed",
	() =>
		onPostgres((store) =>
			Effect.gen(function* () {
				const id = `${NAME}:held`;
				const asked = yield* Deferred.make<void>();
				const landed = yield* Deferred.make<void>();
				let calls = 0;
				const model = answering(
					Effect.suspend(() => {
						calls += 1;
						return calls === 2
							? Effect.andThen(
									Deferred.succeed(asked, undefined),
									Deferred.await(landed),
								)
							: Effect.void;
					}),
				);
				const subject = twoAsks({ model });
				yield* settle(store, subject, id, "waiting", { start: [id] });
				yield* go(store, subject, id);
				const events: Array<WorkerEvent> = [];
				const [, corrected] = yield* Effect.all(
					[
						settle(store, subject, id, "completed", { events }),
						Effect.gen(function* () {
							yield* Deferred.await(asked);
							const wrote = yield* correct(store, id, 2);
							yield* Deferred.succeed(landed, undefined);
							return wrote;
						}),
					],
					{ concurrency: 2 },
				);
				expect(corrected).toBe(1);
				expect((yield* kindsOf(store, id)).slice(-5)).toEqual([
					"wait_ended",
					"step_started",
					"cost_corrected",
					"step_completed",
					"flow_completed",
				]);
				expect(events.filter(({ type }) => type.includes("fail"))).toEqual([]);
				expect(calls).toBe(2);
			}),
		),
	60_000,
);

test(
	"no instance's row is found wrong after a correction of a waiting, a held, a closed and a completed one",
	() =>
		onPostgres((store) =>
			Effect.gen(function* () {
				const subject = twoAsks();
				const agent = twoAsks({ budget: 1 });
				const ids = {
					waiting: `${NAME}:waiting`,
					completed: `${NAME}:completed`,
					closed: `${NAME}:closed`,
				};
				for (const id of Object.values(ids)) {
					yield* settle(store, subject, id, "waiting", { start: [id] });
				}
				yield* go(store, subject, ids.completed);
				yield* settle(store, subject, ids.completed, "completed");
				yield* settle(store, agent, AGENT, "waiting", { start: [AGENT] });
				yield* go(store, agent, AGENT);
				yield* settle(store, agent, AGENT, "held");
				yield* migrate(store, twoAsks({ version: "2" }), ids.closed, {
					apply: true,
				});
				const all = [...Object.values(ids), AGENT];
				const states = () => Effect.forEach(all, (id) => stateOf(store, id));
				const before = yield* states();
				expect(before).toEqual(["waiting", "completed", "closed", "held"]);
				for (const id of all) expect(yield* correct(store, id, 2)).toBe(1);
				expect(yield* states()).toEqual(before);
				expect((yield* store.refoldRows({ apply: false })).wrong).toEqual([]);
			}),
		),
	60_000,
);

const COST = {
	model: "grok",
	reason: "the one model given",
	answered: "grok-4.3",
	at: "2026-12-01T00:00:00.000Z",
	bound: BOUND,
	input: 1_000_000,
	output: 0,
	credits: 1,
};

const recordedCalls = (count: number): ReadonlyArray<NewFact> =>
	Array.from({ length: count }, (_, n) => ({
		type: n % 5 === 0 ? "answer_lost" : "step_completed",
		step: `s-${n}`,
		result: null,
		entities: [],
		worker: "w",
		cost: COST,
	}));

test(
	"250 calls of two flows are each read once; a run stopped after its first page and run again corrects the rest, and a third finds nothing",
	() =>
		onPostgres((store) =>
			Effect.gen(function* () {
				for (const [id, count] of [
					["Bulk.a:1", 130],
					["Bulk.b:1", 120],
				] as const) {
					yield* store.append([
						{
							entityId: id,
							facts: [
								{ type: "flow_started", flow: id, input: {}, version: "1" },
								...recordedCalls(count),
							],
							after: 0,
						},
					]);
				}
				const read = (options: {
					readonly apply?: string;
					readonly stopAfter?: number;
				}) => {
					const seen: Array<string> = [];
					return Effect.map(
						Effect.exit(
							reprice(
								store,
								{
									rateOf: () =>
										Effect.succeed(flatRate({ input: 2, output: 0 })),
									apply: options.apply,
								},
								({ id, seq }) =>
									Effect.suspend(() => {
										if (seen.length === options.stopAfter)
											return Effect.fail("stopped");
										seen.push(`${id}#${seq}`);
										return Effect.void;
									}),
							),
						),
						(exit) => ({ exit, seen }),
					);
				};
				const dry = yield* read({});
				expect(dry.exit).toMatchObject({
					value: { read: 250, was: 250, now: 500, corrected: 0 },
				});
				expect(new Set(dry.seen).size).toBe(250);
				expect(dry.seen).toHaveLength(250);
				const stopped = yield* read({ apply: "moved", stopAfter: 150 });
				expect(stopped.exit._tag).toBe("Failure");
				const again = yield* read({ apply: "moved" });
				const already = 250 - again.seen.length;
				expect(already).toBeGreaterThan(0);
				expect(again.exit).toMatchObject({
					value: { read: 250, now: 500, corrected: 250 - already },
				});
				const last = yield* read({ apply: "moved" });
				expect(last).toMatchObject({
					exit: { value: { read: 250, was: 500, now: 500, corrected: 0 } },
					seen: [],
				});
				for (const id of ["Bulk.a:1", "Bulk.b:1"]) {
					const facts = yield* store.load(id);
					const calls = costed(facts);
					expect(costOfSteps(calls).credits).toBe(2 * calls.length);
					expect(
						facts.filter(({ kind }) => kind === "cost_corrected"),
					).toHaveLength(calls.length);
				}
			}),
		),
	60_000,
);

test(
	"two corrections of one call at once both land, in turn, and the later stands",
	() =>
		onPostgres((store) =>
			Effect.gen(function* () {
				const id = `${NAME}:raced`;
				yield* Effect.exit(
					runFlow(twoAsks(), { store, id, input: {}, worker: "w" }),
				);
				yield* Effect.all([correct(store, id, 2), correct(store, id, 3)], {
					concurrency: 2,
				});
				const facts = yield* store.load(id);
				const corrections = facts.filter(
					({ kind }) => kind === "cost_corrected",
				);
				expect(
					corrections.map(({ payload }) => payload.credits).sort(),
				).toEqual([2, 3]);
				expect(costOfSteps(costed(facts)).credits).toBe(
					corrections.at(-1)?.payload.credits,
				);
			}),
		),
	60_000,
);
