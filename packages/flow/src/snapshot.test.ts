import { Effect, Schema } from "effect";
import { describe, expect, it } from "vitest";
import { sentBy } from "../test/fixtures/callers.js";
import { spentBy, spentOf } from "../test/fixtures/spent.ts";
import { conditionsOf } from "./condition.js";
import { changedStart, evaluate, modelJudge, scriptedPerson } from "./eval.js";
import {
	endFlow,
	flow,
	GuardVerdict,
	guard,
	now,
	pause,
	replay,
	roleRecorded,
	runFlow,
	signal,
	step,
	wait,
} from "./flow.js";
import { inboxOf, requestAt } from "./id.js";
import { journalFact } from "./lifecycle.js";
import { memoryStore } from "./memory.js";
import { migrate, migration } from "./migration.js";
import { scriptedModel } from "./model.js";
import { flatRate, rates } from "./rate.js";
import { type AnyFlow, failureFacts } from "./runner.js";
import type { Fixed } from "./separators.js";
import { laid, type Snapshot } from "./snapshot.js";
import type { Fact, NewFact, Store } from "./store.js";
import { ask, priced } from "./tool.js";
import { traceOf } from "./trace.js";

const run = <A, E>(effect: Effect.Effect<A, E>) => Effect.runPromise(effect);

const ID = "Snap.long:1";
const NEXT = `${ID}#2`;
const MINUTE = 60_000;

const waits = {
	g: { answer: "anyone" as const, payload: GuardVerdict },
	m: { answer: "anyone" as const, payload: Schema.Unknown },
};

const clocked = () => {
	const clock = { at: 1_000_000 };
	return { clock, store: memoryStore({ clock: () => clock.at }) };
};

const pass = (store: Store, definition: AnyFlow, id: string) =>
	Effect.match(
		runFlow(definition as never, {
			store,
			id,
			input: {} as never,
			worker: "w",
			interval: "1 millis",
		}),
		{
			onSuccess: (answer): unknown => answer,
			onFailure: (error) => {
				const { _tag, name } = error as { _tag: string; name?: string };
				return _tag === "Waiting" ? `waiting ${name}` : _tag;
			},
		},
	);

const crossed = (store: Store, definition: AnyFlow, id: string) =>
	Effect.map(
		migrate(store, { migrations: { "1": migration() }, ...definition }, id, {
			apply: true,
		}),
		({ next, applied }) => {
			expect(applied).toBe(true);
			return next;
		},
	);

const own = (facts: ReadonlyArray<Fact>) =>
	facts.map((fact) =>
		`${fact.kind} ${String(fact.payload.step ?? fact.payload.name ?? "")}`.trim(),
	);

const send = (
	store: Store,
	to: AnyFlow,
	id: string,
	name: string,
	x: unknown,
) => signal(store, to, id, name, x).pipe(sentBy("ada"));

const clean = (id: string) => ({ id, divergence: undefined });

const logged = <const N>(ran: Array<string>, name: Fixed<N>) =>
	step(
		name,
		Effect.sync(() => {
			ran.push(name);
			return { result: name };
		}),
	);

const segment = (
	snapshot: Partial<Snapshot> | undefined,
	...facts: ReadonlyArray<readonly [string, object]>
): ReadonlyArray<Fact> =>
	[
		["flow_started", { flow: "Snap.long", version: "1", input: {}, snapshot }],
		...facts,
	].map(([kind, payload], i) => ({
		entityId: NEXT,
		seq: i + 1,
		kind: kind as string,
		payload: { type: kind, ...(payload as object) } as NewFact,
		recordedAt: new Date(5_000 + i),
		version: 1,
	}));

describe("a segment opened from a snapshot", () => {
	it("runs the bridge step and passes the answers around it, live, resumed and replayed", async () => {
		const { clock, store } = clocked();
		const ran: Array<string> = [];
		const times: Array<number> = [];
		const make = (version: string) =>
			flow(
				"Snap.long",
				(_, { waitFor }) =>
					Effect.gen(function* () {
						times.push(yield* now());
						yield* logged(ran, "a");
						if (version === "2") yield* logged(ran, "bridge");
						yield* logged(ran, "b");
						const one = yield* waitFor("m");
						const two = yield* waitFor("m");
						yield* logged(ran, "c");
						return [one, two];
					}),
				{ version, input: Schema.Struct({}), waits },
			);
		const [v1, v2] = [make("1"), make("2")];
		await run(
			Effect.gen(function* () {
				yield* pass(store, v1, ID);
				yield* send(store, v1, ID, "m", "one");
				expect(yield* pass(store, v1, ID)).toBe("waiting m");
				clock.at += 30 * MINUTE;
				yield* crossed(store, v2, ID);
				expect(yield* pass(store, v2, NEXT)).toBe("waiting m");
				expect(yield* replay(v2, { store, id: NEXT })).toEqual(clean(NEXT));
				yield* send(store, v2, NEXT, "m", "two");
				expect(yield* pass(store, v2, NEXT)).toEqual(["one", "two"]);
				expect(ran).toEqual(["a", "b", "bridge", "c"]);
				expect(own(yield* store.load(NEXT))).toEqual([
					"flow_started",
					"step_started bridge",
					"step_completed bridge",
					"wait_started m",
					"wait_ended m",
					"step_started c",
					"step_completed c",
					"flow_completed",
				]);
				expect(yield* replay(v2, { store, id: NEXT })).toEqual(clean(NEXT));
				expect(new Set(times.slice(1))).toEqual(new Set([times.at(-1)]));
				const without = flow("Snap.long", v1.body, {
					version: "2",
					input: Schema.Struct({}),
					waits,
				});
				expect(
					(yield* replay(without, { store, id: NEXT })).divergence,
				).toContain("the journal holds step bridge here");
			}),
		);
	});

	it("keeps an open timer's and an open pause's deadline, and the pause's above, across two crossings", async () => {
		const { clock, store } = clocked();
		const make = (version: string) =>
			flow(
				"Snap.long",
				() =>
					Effect.gen(function* () {
						yield* wait("t", "30 minutes");
						yield* guard("g", Effect.succeed(pause("look")), {
							within: "30 minutes",
						});
						return "through";
					}),
				{ version, input: Schema.Struct({}), waits },
			);
		const v1 = make("1");
		const opened = (id: string, name: string) =>
			Effect.map(store.load(id), (facts) => {
				const payload = facts.find(
					(fact) => fact.kind === "wait_started" && fact.payload.name === name,
				)?.payload;
				return { until: payload?.until, above: payload?.above };
			});
		await run(
			Effect.gen(function* () {
				yield* pass(store, v1, ID);
				const timer = yield* opened(ID, "t");
				clock.at += 10 * MINUTE;
				yield* crossed(store, v1, ID);
				yield* crossed(store, v1, NEXT);
				const third = `${ID}#3`;
				expect(yield* pass(store, v1, third)).toBe("waiting t");
				expect(yield* opened(third, "t")).toEqual(timer);
				yield* send(store, v1, third, "g", { pass: true });
				clock.at += 21 * MINUTE;
				expect(yield* pass(store, v1, third)).toBe("waiting g");
				const paused = yield* opened(third, "g");
				expect(paused.above).toBe(1);
				clock.at += 10 * MINUTE;
				yield* send(store, v1, third, "g", { pass: true });
				const fourth = yield* crossed(store, v1, third);
				expect(yield* pass(store, v1, fourth)).toBe("through");
				expect(yield* opened(fourth, "g")).toEqual(paused);
				expect(yield* replay(v1, { store, id: fourth })).toEqual(clean(fourth));
			}),
		);
	});

	it("takes the answers a changed snapshot holds in their order, and asks the wait it left out afresh", async () => {
		const { clock, store } = clocked();
		const make = (version: string) =>
			flow(
				"Snap.long",
				(_, { waitFor }) =>
					Effect.gen(function* () {
						const took: Array<unknown> = [];
						for (let k = 0; k < 4; k += 1) {
							took.push(yield* waitFor("m", { within: "30 minutes" }));
						}
						return took;
					}),
				{
					version,
					input: Schema.Union([Schema.Struct({}), Schema.Undefined]),
					waits,
				},
			);
		const [v1, v2] = [make("1"), make("2")];
		await run(
			Effect.gen(function* () {
				for (const said of ["one", "two", "three"]) {
					yield* pass(store, v1, ID);
					yield* send(store, v1, ID, "m", said);
				}
				yield* pass(store, v1, ID);
				clock.at += MINUTE;
				const turned = migration({
					snapshot: (old) => {
						const taken = old.snapshot();
						return { ...taken, passed: taken.passed.slice(1).toReversed() };
					},
				});
				yield* crossed(store, { ...v2, migrations: { "1": turned } }, ID);
				const third = yield* crossed(store, v2, NEXT);
				for (const said of ["four", "five"]) {
					expect(yield* pass(store, v2, third)).toBe("waiting m");
					expect(yield* replay(v2, { store, id: third })).toEqual(clean(third));
					yield* send(store, v2, third, "m", said);
				}
				expect(yield* pass(store, v2, third)).toEqual(
					["three", "two", "four", "five"].map((payload) =>
						expect.objectContaining({ payload }),
					),
				);
				expect(yield* replay(v2, { store, id: third })).toEqual(clean(third));
				const untils = (yield* store.load(third)).flatMap(
					({ kind, payload }) =>
						kind === "wait_started" ? [payload.until] : [],
				);
				expect(untils).toEqual([
					1_000_000 + 31 * MINUTE,
					1_000_000 + 31 * MINUTE,
				]);
			}),
		);
	});

	it("answers a caught failure, a caught refusal and a deadline the new body no longer states, live and in replay alike", async () => {
		const { clock, store } = clocked();
		const ran: Array<string> = [];
		const make = (version: string) =>
			flow(
				"Snap.long",
				(_, { waitFor }) =>
					Effect.gen(function* () {
						if (version === "2") yield* logged(ran, "bridge");
						const failed = yield* step(
							"f",
							Effect.suspend(() => {
								ran.push("f");
								return Effect.fail("no");
							}),
							{ attempts: 1 },
						).pipe(Effect.catch((error) => Effect.succeed(error._tag)));
						const refused = yield* guard(
							"g",
							Effect.succeed(pause("look")),
							version === "1" ? { within: "1 minute" } : {},
						).pipe(Effect.catch((error) => Effect.succeed(error._tag)));
						const late = yield* waitFor(
							"m",
							version === "1" ? { within: "1 minute" } : {},
						);
						yield* waitFor("m");
						return [failed, refused, late];
					}),
				{ version, input: Schema.Struct({}), waits },
			);
		const [v1, v2] = [make("1"), make("2")];
		await run(
			Effect.gen(function* () {
				yield* pass(store, v1, ID);
				clock.at += 2 * MINUTE;
				yield* pass(store, v1, ID);
				clock.at += 2 * MINUTE;
				yield* pass(store, v1, ID);
				yield* crossed(store, v2, ID);
				expect(yield* pass(store, v2, NEXT)).toBe("waiting m");
				yield* send(store, v2, NEXT, "m", "x");
				expect(yield* pass(store, v2, NEXT)).toEqual([
					"StepFailed",
					"GuardRefused",
					{ timedOut: true },
				]);
				expect(ran).toEqual(["f", "bridge"]);
				expect(yield* replay(v2, { store, id: NEXT })).toEqual(clean(NEXT));
			}),
		);
	});

	it("refuses an ask by the spend it was opened with", async () => {
		const RATES = rates({
			scripted: flatRate({ input: 1_000_000, output: 3_000_000 }),
		});
		const usage = { model: "scripted", input: 10, output: 5 };
		const make = (budget: number) => {
			const model = scriptedModel([
				{ text: "one", usage },
				{ text: "two", usage },
			]);
			return {
				model,
				of: priced(
					flow(
						"Snap.long",
						() =>
							Effect.gen(function* () {
								yield* ask("first", model, { prompt: "1" });
								yield* wait("t", "1 minute");
								return yield* ask("second", model, { prompt: "2" });
							}),
						{ version: "1", input: Schema.Struct({}), waits },
					),
					{ rates: RATES, budget },
				),
			};
		};
		const { clock, store } = clocked();
		const [before, after] = [make(25), make(25)];
		await run(
			Effect.gen(function* () {
				yield* pass(store, before.of, ID);
				yield* crossed(store, after.of, ID);
				yield* crossed(store, after.of, NEXT);
				clock.at += 2 * MINUTE;
				const third = `${ID}#3`;
				expect(yield* pass(store, after.of, third)).toMatchObject({
					type: "ask_refused",
					reason: "budget",
					spent: 25,
				});
				expect(after.model.calls).toHaveLength(0);
				const facts = yield* store.load(third);
				expect(spentOf(laid(facts))).toBe(0);
			}),
		);
	});

	describe("counts what each step spent before it, by the step's name", () => {
		const RATES = rates({
			scripted: flatRate({ input: 1_000_000, output: 3_000_000 }),
		});
		const usage = { model: "scripted", input: 10, output: 5 };
		const COST = 25;
		const again = {
			"1": migration({
				snapshot: (old) => old.snapshot({ before: "sum" }),
			}),
		};
		const summing = (
			of: {
				readonly version?: string;
				readonly spent: number;
				readonly most: number;
				readonly migrations?: typeof again;
				readonly shape?: Schema.Codec<{ readonly n: number }>;
			},
			...texts: ReadonlyArray<string>
		) => {
			const model = scriptedModel(texts.map((text) => ({ text, usage })));
			const { version = "1", spent, most, migrations, shape } = of;
			return {
				model,
				of: priced(
					flow(
						"Snap.long",
						() =>
							Effect.gen(function* () {
								const answer = yield* ask("sum", model, {
									prompt: "1",
									budget: { spent, most },
									shape,
								});
								const summed = yield* spentBy("sum", spent);
								yield* wait("t", "1 minute");
								return [answer.type, summed];
							}),
						{
							version,
							input: Schema.Struct({}),
							...(migrations === undefined ? {} : { migrations }),
							waits: { ...waits, retry: { answer: "anyone" as const } },
						},
					),
					{ rates: RATES },
				),
			};
		};
		const opens = (facts: ReadonlyArray<Fact>) =>
			(facts[0]?.payload.snapshot as Snapshot | undefined)?.spentBy;

		it("a carried answer's is handed on across two crossings, and a crossing before the step refills no budget", async () => {
			const { clock, store } = clocked();
			const first = summing({ spent: 5, most: 30 }, "one");
			const carried = summing({ spent: 5, most: 30 });
			const cut = { version: "2", spent: 5, migrations: again };
			const refused = summing({ ...cut, most: 5 + COST });
			const asked = summing({ ...cut, most: 6 + COST }, "two");
			const other = "Snap.long:2";
			await run(
				Effect.gen(function* () {
					yield* pass(store, first.of, ID);
					yield* crossed(store, carried.of, ID);
					const third = yield* crossed(store, carried.of, NEXT);
					yield* pass(store, carried.of, third);
					expect(yield* migrate(store, refused.of, third)).toMatchObject({
						live: "step sum",
						exhausted: { spent: 5 + COST, budget: 5 + COST },
					});
					const fourth = yield* crossed(store, refused.of, third);
					yield* pass(store, refused.of, fourth);
					clock.at += 2 * MINUTE;
					expect(yield* pass(store, refused.of, fourth)).toEqual([
						"ask_refused",
						5 + COST,
					]);
					expect(opens(yield* store.load(third))).toEqual([
						{ step: "sum", spent: COST },
					]);

					const once = summing({ spent: 5, most: 30 }, "one");
					yield* pass(store, once.of, other);
					expect(yield* migrate(store, asked.of, other)).not.toHaveProperty(
						"exhausted",
					);
					const next = yield* crossed(store, asked.of, other);
					yield* pass(store, asked.of, next);
					expect(asked.model.calls).toHaveLength(1);
					const last = yield* crossed(store, asked.of, next);
					yield* pass(store, asked.of, last);
					clock.at += 2 * MINUTE;
					expect(yield* pass(store, asked.of, last)).toEqual([
						"model_answered",
						5 + 2 * COST,
					]);
					expect(yield* replay(asked.of, { store, id: last })).toEqual(
						clean(last),
					);
				}),
			);
			expect(carried.model.calls).toHaveLength(0);
			expect(refused.model.calls).toHaveLength(0);
			expect(asked.model.calls).toHaveLength(1);
		});

		it("a misfit's is counted, the step carrying no answer", async () => {
			const { store } = clocked();
			const shape = Schema.Struct({ n: Schema.Finite });
			const first = summing({ spent: 0, most: COST, shape }, "none");
			const second = summing({ spent: 0, most: COST, shape });
			await run(
				Effect.gen(function* () {
					expect(yield* pass(store, first.of, ID)).toBe("AnswerMisfit");
					yield* crossed(store, second.of, ID);
					yield* pass(store, second.of, NEXT);
					expect((yield* store.load(NEXT))[2]?.payload).toMatchObject({
						result: { type: "ask_refused", spent: COST },
					});
				}),
			);
			expect(second.model.calls).toHaveLength(0);
		});

		it("a budget hold resumed before the crossing leaves what the body hands in uncounted after it, whether or not the step has spent since", async () => {
			const { store } = clocked();
			const id = "agent:sum";
			const next = `${id}#2`;
			const third = `${id}#3`;
			const held = (of: AnyFlow, at: string) =>
				Effect.gen(function* () {
					const error = yield* Effect.flip(
						runFlow(of as never, {
							store,
							id: at,
							input: {} as never,
							worker: "w",
						}),
					);
					yield* store.append([
						{
							entityId: at,
							facts: failureFacts(
								yield* store.load(at),
								error,
								"w",
								yield* store.highest(inboxOf(at)),
							),
						},
					]);
					return error;
				});
			const spent = { spent: 30, most: COST };
			const none = summing(spent);
			const one = summing(spent, "one");
			const cut = summing({ ...spent, version: "2", migrations: again }, "two");
			await run(
				Effect.gen(function* () {
					expect(yield* held(none.of, id)).toMatchObject({ spent: 30 });
					yield* send(store, none.of, id, "retry", null);
					yield* Effect.exit(pass(store, none.of, id));
					expect(none.model.calls).toHaveLength(1);
					yield* crossed(store, one.of, id);
					expect(opens(yield* store.load(next))).toEqual([
						{ step: "sum", spent: 0, resumed: true },
					]);
					expect(yield* pass(store, one.of, next)).toBe("waiting t");
					yield* crossed(store, cut.of, next);
					expect(opens(yield* store.load(third))).toEqual([
						{ step: "sum", spent: COST, resumed: true },
					]);
					expect(yield* held(cut.of, third)).toMatchObject({ spent: COST });
					expect(cut.model.calls).toHaveLength(0);
					yield* send(store, cut.of, third, "retry", null);
					expect(yield* pass(store, cut.of, third)).toBe("waiting t");
				}),
			);
			expect(one.model.calls).toHaveLength(1);
			expect(cut.model.calls).toHaveLength(1);
		});

		it("a snapshot that names no step's spend reads as none spent", async () => {
			const { clock, store } = clocked();
			const { model, of } = summing({ spent: 5, most: 30 }, "one");
			await run(
				Effect.gen(function* () {
					yield* store.append([
						{
							entityId: NEXT,
							facts: segment({
								from: ID,
								at: 0,
								spent: COST,
								passed: [],
								open: [],
							}).map(({ payload }) => payload),
						},
					]);
					yield* pass(store, of, NEXT);
					clock.at += 2 * MINUTE;
					expect(yield* pass(store, of, NEXT)).toEqual([
						"model_answered",
						5 + COST,
					]);
				}),
			);
			expect(model.calls).toHaveLength(1);
		});
	});
});

describe("what reads a snapshot", () => {
	const passed = [
		{
			kind: "step_completed" as const,
			at: 10,
			payload: {
				type: "step_completed",
				step: "ask",
				role: "admin",
				reads: ["Order:1"],
				result: { type: "tool_chosen", name: "look", input: {} },
			},
		},
	];

	it("lays the answers at seq 0 and below, and a lifecycle is the segment's own", () => {
		const facts = segment({ from: ID, passed });
		expect(laid(facts).map(({ seq, kind }) => [seq, kind])).toEqual([
			[0, "step_completed"],
			[1, "flow_started"],
		]);
		expect(laid(facts)[0]?.recordedAt).toEqual(new Date(10));
		expect(laid(segment(undefined))).toEqual(segment(undefined));
		expect(roleRecorded(laid(facts).map(journalFact))).toEqual({
			role: "admin",
		});
	});

	it("draws a carried choice's run as the tool's, and the snapshot as one event", () => {
		const facts = segment(
			{ from: ID, passed },
			["step_started", { step: "ask/look", worker: "w" }],
			["step_completed", { step: "ask/look", result: 1, worker: "w" }],
		);
		const trace = traceOf(NEXT, facts, undefined);
		expect(trace?.spans.map(({ name }) => name)).toEqual([
			"flow Snap.long",
			expect.stringContaining("look"),
		]);
		expect(trace?.spans[0]?.events).toEqual([
			{
				name: "flow_started",
				seq: 1,
				time: new Date(5_000).toISOString(),
				attributes: {
					"psytogen.snapshot.from": ID,
					"psytogen.snapshot.answers": 1,
				},
			},
		]);
		expect(trace?.spans[1]?.attributes).toMatchObject({
			"psytogen.ask": "ask",
			"psytogen.tool": "look",
		});
	});

	it("names the carried steps among an instance's stages and its entity by the first", async () => {
		const store = memoryStore();
		await run(
			Effect.gen(function* () {
				const [first] = segment({ from: ID, passed });
				yield* store.append([
					{ entityId: NEXT, facts: [first?.payload as NewFact], after: 0 },
				]);
				expect(yield* conditionsOf(store, [NEXT])).toMatchObject([
					{ stages: ["ask"], entity: { id: "Order:1" } },
				]);
			}),
		);
	});

	it("runs an eval from it, the inbox above its bounds, and refuses a point it carries", async () => {
		const { store } = clocked();
		const v1 = flow(
			"Snap.long",
			(_, { waitFor }) =>
				Effect.gen(function* () {
					yield* logged([], "a");
					const one = yield* waitFor("m");
					yield* logged([], "b");
					const two = yield* waitFor("m");
					yield* logged([], "c");
					return [one, two];
				}),
			{ version: "1", input: Schema.Struct({}), waits },
		);
		await run(
			Effect.gen(function* () {
				yield* pass(store, v1, ID);
				yield* send(store, v1, ID, "m", "one");
				yield* crossed(store, v1, ID);
				yield* pass(store, v1, NEXT);
				yield* crossed(store, v1, NEXT);
				const id = `${ID}#3`;
				yield* pass(store, v1, id);
				yield* send(store, v1, id, "m", "two");
				yield* pass(store, v1, id);
				const history = { id, facts: yield* store.load(id) };
				const at = (point: object) =>
					evaluate({
						case: "x",
						name: "long",
						history,
						flow: v1,
						point: { name: "p", ...point },
						change: "none",
						person: scriptedPerson({ m: "other" }),
						judge: modelJudge(
							scriptedModel([{ text: '{"score": 1, "reason": "ok"}' }]),
							"Score 1.",
						),
					} as never);
				expect(yield* at({})).toMatchObject({ differing: [] });
				expect(yield* at({ person: ["m"] })).toMatchObject({
					differing: [
						{ recorded: "wait_ended" },
						{ recorded: "flow_completed" },
					],
				});
				for (const after of ["a", "b"]) {
					const refused = yield* Effect.exit(at({ after }));
					expect(String(refused)).toContain(`cuts after ${after}, which ran`);
					expect(String(refused)).toContain(`a history of ${NEXT}`);
				}
			}),
		);
	});

	it("keeps what a segment opened with in an eval's first fact", () => {
		const [first] = segment({ from: ID, passed });
		const carried = {
			bounds: [["m", 3]],
			requests: ["request:Snap.long:1/access"],
		};
		const start = first as Fact;
		const made = Effect.runSync(
			changedStart(
				{ ...start, payload: { ...start.payload, ...carried } },
				flow("Snap.long", () => Effect.void, {
					version: "2",
					input: Schema.Struct({}),
				}),
				undefined,
			),
		);
		expect(made.payload).toMatchObject({
			version: "2",
			...carried,
			snapshot: { from: ID, passed },
		});
	});

	it("withdraws at an end from outside the request a carried step opened", async () => {
		const store = memoryStore();
		const request = requestAt(ID, "access");
		const call = { name: "look", input: {} };
		const opened = {
			type: "request_opened",
			opened: { call, for: "user:ada", may: ["user:bob"], why: "" },
		};
		const step = {
			kind: "step_completed" as const,
			at: 10,
			payload: { type: "step_completed", step: "ask", entities: [request] },
		};
		await run(
			Effect.gen(function* () {
				yield* store.append([
					{ entityId: request, facts: [opened], after: 0 },
					{
						entityId: NEXT,
						facts: [
							...segment({ from: ID, passed: [step] }, [
								"flow_held",
								{ reason: "failures", failures: 5, error: "x", inbox: 0 },
							]),
						].map(({ payload }) => payload as NewFact),
						after: 0,
					},
				]);
				yield* endFlow(store, NEXT, { by: "user:ada", reason: "wrong" });
				expect((yield* store.load(request)).at(-1)?.kind).toBe(
					"request_withdrawn",
				);
			}),
		);
	});
});
