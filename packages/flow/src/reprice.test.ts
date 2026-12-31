import { Clock, Effect, Exit, Schema } from "effect";
import { describe, expect, it } from "vitest";
import { conditionsOf } from "./condition.js";
import { costed, flowSpent, stepSpent } from "./cost.js";
import { calledAt } from "./door.js";
import { evaluate, modelJudge, recordHistory, scriptedPerson } from "./eval.js";
import { continueAs, flow, runFlow, step, wait } from "./flow.js";
import { journalFact, lifecycleOf } from "./lifecycle.js";
import { memoryStore } from "./memory.js";
import { migrate, migration } from "./migration.js";
import {
	type Bound,
	fallback,
	type Model,
	ModelUnavailable,
	routed,
	scriptedModel,
} from "./model.js";
import { callCost, datedRate, flatRate, type Rate } from "./rate.js";
import { correctCosts } from "./reprice.js";
import { failureFacts } from "./runner.js";
import { type Store, visible } from "./store.js";
import { ask, costOfSteps, priced } from "./tool.js";
import { traceOf } from "./trace.js";

const BOUND: Bound = { adapter: "model.xai", model: "grok-4.3" };
const run = Effect.runPromise;
const at =
	(instant: string) =>
	<A, E, R>(effect: Effect.Effect<A, E, R>) =>
		Effect.flatMap(Clock.Clock, (live) =>
			Effect.provideService(
				effect,
				Clock.Clock,
				Object.assign(Object.create(live) as Clock.Clock, {
					currentTimeMillis: Effect.succeed(Date.parse(instant)),
					currentTimeMillisUnsafe: () => Date.parse(instant),
				}),
			),
		);
const usage = (input: number) => ({ model: "grok-4.3-0915", input, output: 0 });

const asks = (
	steps: ReadonlyArray<string>,
	model: Model,
	rate: Rate,
	budget?: number,
) =>
	priced(
		flow(
			"asks",
			() =>
				Effect.gen(function* () {
					const said: Array<string> = [];
					for (const [i] of steps.entries()) {
						const answer = yield* ask("a", model, { prompt: "p", key: i });
						said.push(answer.type);
					}
					return said;
				}),
			{ version: "1", input: Schema.Undefined },
		),
		{ rates: { grok: rate }, ...(budget === undefined ? {} : { budget }) },
	);

const bound = (inputs: ReadonlyArray<number>): Model => ({
	...scriptedModel(
		inputs.map((input) => ({ text: "hi", usage: usage(input) })),
		{ id: "grok" },
	),
	bound: BOUND,
});

describe("a rate is a function of a call's usage and its instant", () => {
	it("is given the instant of the call, which the cost records beside what was bound", async () => {
		const store = memoryStore();
		const dated = datedRate(flatRate({ input: 1, output: 0 }), {
			from: "2027-01-01T00:00:00Z",
			rate: flatRate({ input: 3, output: 0 }),
		});
		await run(
			runFlow(asks(["a"], bound([1_000_000]), dated), {
				store,
				id: "asks:1",
				input: undefined,
				worker: "w",
			}).pipe(at("2027-01-01T00:00:00Z")),
		);
		const [call] = costed(await run(store.load("asks:1")));
		expect(call?.cost).toMatchObject({
			model: "grok",
			answered: "grok-4.3-0915",
			at: "2027-01-01T00:00:00.000Z",
			bound: BOUND,
			credits: 3,
		});
	});

	it("a rate that throws, or answers no credits, asks no model; one failing at the real usage alone leaves the call recorded and unpriced", async () => {
		const model = bound([10]);
		const go = async (rate: Rate, id: string, given: Model) => {
			const store = memoryStore();
			const exit = await Effect.runPromiseExit(
				runFlow(asks(["a"], given, rate), {
					store,
					id,
					input: undefined,
					worker: "w",
				}),
			);
			return { exit, calls: costed(await run(store.load(id))) };
		};
		const thrown = await go(
			() => {
				throw new Error("no price");
			},
			"asks:1",
			model,
		);
		expect(Exit.isSuccess(thrown.exit) && thrown.exit.value).toEqual([
			"ask_refused",
		]);
		const late = await go(
			({ input }) => (input > 0 ? Number.NaN : 0),
			"asks:2",
			bound([10]),
		);
		expect(late.calls[0]?.cost).not.toHaveProperty("credits");
		expect(late.calls[0]?.cost).toHaveProperty("input", 10);
	});
});

describe("a recorded cost is corrected by a fact appended", () => {
	const WRONG = flatRate({ input: 1.25, output: 2.5 });

	it("the budget, the instance's total and its trace read the correction; the fact recorded stands", async () => {
		const store = memoryStore();
		const id = "asks:1";
		const model = bound([300_000, 1]);
		const correcting = priced(
			flow(
				"asks",
				() =>
					Effect.gen(function* () {
						yield* ask("a", model, { prompt: "p", key: 0 });
						yield* step(
							"between",
							Effect.gen(function* () {
								yield* Effect.orDie(
									correctCosts(store, id, new Map([[3, 0.75]]), {
										reason: "tiered",
									}),
								);
								return { result: null };
							}),
						);
						return (yield* ask("a", model, { prompt: "p", key: 1 })).type;
					}),
				{ version: "1", input: Schema.Undefined },
			),
			{ rates: { grok: WRONG }, budget: 0.7 },
		);
		expect(
			await run(
				runFlow(correcting, {
					store,
					id,
					input: undefined,
					worker: "w",
					interval: "1 millis",
				}),
			),
		).toBe("ask_refused");
		const facts = visible(await run(store.load(id)));
		expect(facts.map(({ seq, kind }) => [seq, kind])).toEqual([
			[1, "flow_started"],
			[2, "step_started"],
			[3, "step_completed"],
			[4, "step_started"],
			[5, "cost_corrected"],
			[6, "step_completed"],
			[7, "step_started"],
			[8, "step_completed"],
			[9, "flow_completed"],
		]);
		expect(facts[2]?.payload.cost).toMatchObject({ credits: 0.375 });
		expect(facts[4]?.payload).toEqual({
			type: "cost_corrected",
			of: 3,
			step: "a-0",
			credits: 0.75,
			reason: "tiered",
		});
		expect(costOfSteps(costed(facts)).credits).toBe(0.75);
		const [cell] = await run(conditionsOf(store, [id]));
		expect(cell?.cost).toMatchObject({ credits: 0.75, calls: 1 });
		const span = traceOf(id, facts, 9)?.spans.find(
			(each) => each.attributes["psytogen.step"] === "a-0",
		);
		expect(span?.attributes).toMatchObject({
			"psytogen.credits": 0.75,
			"psytogen.credits.recorded": 0.375,
		});
		expect(
			await run(
				correctCosts(store, id, new Map([[3, 0.75]]), { reason: "again" }),
			),
		).toBe(0);
	});

	it("an agent's instance corrected over its budget is refused its next ask as Spent, which a worker holds; one held stays held when corrected down, its spend read lower all the same", async () => {
		const clock = { at: 0 };
		const store = memoryStore({ clock: () => clock.at });
		const id = "agent:1b4e28ba-2fa1-41d2-883f-0016d3cca427";
		const agent = priced(
			flow(
				"asks",
				() =>
					Effect.gen(function* () {
						yield* ask("a", bound([300_000]), { prompt: "p", key: 0 });
						yield* wait("t", "1 minute");
						return yield* ask("a", bound([1]), { prompt: "p", key: 1 });
					}),
				{ version: "1", input: Schema.Undefined },
			),
			{ rates: { grok: WRONG }, budget: 0.7 },
		);
		const pass = () =>
			Effect.runPromise(
				Effect.flip(
					runFlow(agent, {
						store,
						id,
						input: undefined,
						worker: "w",
						interval: "1 millis",
					}),
				),
			);
		expect(await pass()).toHaveProperty("_tag", "Waiting");
		await run(
			correctCosts(store, id, new Map([[3, 0.75]]), { reason: "tiered" }),
		);
		clock.at += 61_000;
		const spent = await pass();
		expect(spent).toMatchObject({ _tag: "Spent", spent: 0.75, budget: 0.7 });
		const facts = failureFacts(await run(store.load(id)), spent, "w", 0);
		expect(facts.map(({ type }) => type)).toEqual(["run_failed", "flow_held"]);
		await run(store.append([{ entityId: id, facts }]));
		await run(
			correctCosts(store, id, new Map([[3, 0.1]]), { reason: "a credit note" }),
		);
		const after = (await run(store.load(id))).map(journalFact);
		expect(lifecycleOf(after).state).toBe("held");
		expect(flowSpent(after).spent).toBe(0.1);
	});

	it("a migrated instance's spend is handed on again, through every segment after", async () => {
		const id = "asks:1";
		const clock = { at: 0 };
		const store = memoryStore({ clock: () => clock.at });
		const at = (version: "1" | "2" | "3") =>
			priced(
				flow(
					"asks",
					() =>
						Effect.gen(function* () {
							yield* ask("a", bound([300_000]), { prompt: "p", key: 0 });
							yield* wait("t", "1 minute");
							return yield* ask("a", bound([1]), { prompt: "p", key: 1 });
						}),
					{
						version,
						input: Schema.Undefined,
						migrations:
							version === "1"
								? {}
								: { [String(Number(version) - 1)]: migration() },
					},
				),
				{ rates: { grok: WRONG }, budget: 0.7 },
			);
		await run(
			Effect.flip(
				runFlow(at("1"), {
					store,
					id,
					input: undefined,
					worker: "w",
					interval: "1 millis",
				}),
			),
		);
		await run(migrate(store, at("2"), id, { apply: true }));
		await run(migrate(store, at("3"), id, { apply: true }));
		const last = `${id}#3`;
		const spent = async () =>
			flowSpent((await run(store.load(last))).map(journalFact)).spent;
		expect(await spent()).toBe(0.375);
		expect(
			await run(
				correctCosts(store, id, new Map([[3, 0.75]]), { reason: "tiered" }),
			),
		).toBe(1);
		expect(await spent()).toBe(0.75);
		expect((await run(store.load(last))).at(-1)?.payload).toMatchObject({
			from: id,
			of: 3,
			step: "a-0",
			credits: 0.75,
			handed: { spent: 0.75, spentBy: [{ step: "a-0", spent: 0.75 }] },
		});
		clock.at += 61_000;
		expect(
			await run(
				runFlow(at("3"), {
					store,
					id: last,
					input: undefined,
					worker: "w",
					interval: "1 millis",
				}),
			),
		).toMatchObject({ type: "ask_refused", reason: "budget", spent: 0.75 });
	});
});

const answering = (inputs: ReadonlyArray<number>): Model => ({
	...scriptedModel(
		inputs.map((input) => ({
			text: "hi",
			usage: { model: "g", input, output: 0 },
		})),
		{ id: "grok" },
	),
	bound: { adapter: "model.xai", model: "g" },
});
const Input = Schema.Struct({ n: Schema.Number });
const two = (rate: Rate, budget?: number, inputs = [10, 10]) => {
	const m = answering(inputs);
	return priced(
		flow(
			"asks",
			(_: { readonly n: number }) =>
				Effect.gen(function* () {
					yield* ask("a", m, { prompt: "p", key: 0 });
					return yield* ask("a", m, { prompt: "p", key: 1 });
				}),
			{ version: "1", input: Input },
		),
		{ rates: { grok: rate }, ...(budget === undefined ? {} : { budget }) },
	);
};
const late: Rate = ({ input }) => (input > 0 ? Number.NaN : 0);

it("a call its budget counts without a price refuses the next ask, held for an agent; corrected, it goes on; with no budget nothing is refused", async () => {
	const store = memoryStore();
	const go = (id: string, budget?: number) =>
		run(
			runFlow(two(late, budget), { store, id, input: { n: 0 }, worker: "w" }),
		);
	expect(await go("asks:1", 5)).toMatchObject({
		type: "ask_refused",
		reason: "unpriced",
		model: "g",
	});
	expect(await go("asks:2")).toMatchObject({ type: "model_answered" });
	const id = "agent:1b4e28ba-2fa1-41d2-883f-0016d3cca427";
	const failed = await run(
		Effect.flip(
			runFlow(two(late, 5), { store, id, input: { n: 0 }, worker: "w" }),
		),
	);
	expect(failed).toMatchObject({ _tag: "Spent", unpriced: "g" });
	await run(correctCosts(store, id, new Map([[3, 0.5]]), { reason: "mended" }));
	expect(flowSpent((await run(store.load(id))).map(journalFact))).toEqual({
		spent: 0.5,
	});
	expect(
		await run(
			runFlow(two(late, 5), { store, id, input: { n: 0 }, worker: "w" }),
		),
	).toMatchObject({ type: "model_answered" });
});

it("a spend handed on through continueAs follows a correction, through two segments, over what an older input handed on", async () => {
	const store = memoryStore();
	const chain = priced(
		flow(
			"asks",
			({ n }: { readonly n: number }) =>
				Effect.gen(function* () {
					yield* ask("sum", answering([1_000_000]), {
						prompt: "p",
						budget: { spent: n === 0 ? 7 : 0, most: 100 },
					});
					if (n === 2) return "end";
					return yield* step(
						"close",
						continueAs({ n: n + 1 }, { handing: { sum: n === 0 ? 7 : 0 } }),
					);
				}),
			{ version: "1", input: Input },
		),
		{ rates: { grok: flatRate({ input: 1, output: 0 }) } },
	);
	const ids = ["asks:1", "asks:1#2", "asks:1#3"];
	for (const [n, id] of ids.entries()) {
		await run(runFlow(chain, { store, id, input: { n }, worker: "w" }));
	}
	const spent = async (id: string) =>
		stepSpent((await run(store.load(id))).map(journalFact), "sum").spent;
	expect([await spent("asks:1#2"), await spent("asks:1#3")]).toEqual([9, 10]);
	await run(
		correctCosts(store, "asks:1", new Map([[3, 4]]), { reason: "tier" }),
	);
	expect([await spent("asks:1#2"), await spent("asks:1#3")]).toEqual([12, 13]);
	await run(
		correctCosts(store, "asks:1", new Map([[3, 2]]), {
			reason: "again",
			byHand: true,
		}),
	);
	expect([await spent("asks:1#2"), await spent("asks:1#3")]).toEqual([10, 11]);
	expect((await run(store.load("asks:1#3"))).at(-1)?.payload).toEqual({
		type: "cost_corrected",
		of: 3,
		step: "sum",
		credits: 2,
		reason: "again",
		byHand: true,
		from: "asks:1",
		handed: { spent: 0, spentBy: [{ step: "sum", spent: 10 }] },
	});
});

it("an eval prices a run again at the recorded instant, so a dated rate moves nothing on a later day and a changed price is told", async () => {
	const at = Date.parse("2020-01-01T00:00:00Z");
	const store = memoryStore({ clock: () => at });
	const dated = datedRate(flatRate({ input: 1, output: 0 }), {
		from: "2020-06-01T00:00:00Z",
		rate: flatRate({ input: 9, output: 0 }),
	});
	await run(
		runFlow(two(flatRate({ input: 1, output: 0 })), {
			store,
			id: "asks:1",
			input: { n: 0 },
			worker: "w",
		}),
	);
	const history = await run(recordHistory(store, "asks:1"));
	const recorded = {
		...history,
		facts: history.facts.map((f) => {
			const cost = f.payload.cost as object | undefined;
			return cost === undefined
				? f
				: {
						...f,
						payload: {
							...f.payload,
							cost: { ...cost, at: "2020-01-01T00:00:00.000Z" },
						},
					};
		}),
	};
	const evaluated = (rate: Rate, of = recorded) =>
		run(
			evaluate({
				name: "e",
				history: of,
				case: "c",
				point: { name: "after-start" },
				change: "none",
				flow: two(rate),
				pass: { differing: 0 },
				person: scriptedPerson({}),
				judge: modelJudge(
					scriptedModel([{ text: '{"score":1,"reason":"r"}' }]),
					"r",
				),
			} as never) as unknown as Effect.Effect<{
				differing: ReadonlyArray<unknown>;
			}>,
		);
	expect((await evaluated(dated)).differing).toEqual([]);
	expect(
		(await evaluated(flatRate({ input: 2, output: 0 }))).differing,
	).toEqual([
		expect.objectContaining({ seq: 3, replayed: "step_completed" }),
		expect.objectContaining({ seq: 5, replayed: "step_completed" }),
	]);
	const old = {
		...history,
		facts: history.facts.map((f) => {
			const {
				at: _,
				bound: __,
				...cost
			} = (f.payload.cost ?? {}) as Record<string, unknown>;
			return f.payload.cost === undefined
				? f
				: { ...f, payload: { ...f.payload, cost } };
		}),
	};
	expect((await evaluated(dated, old as never)).differing).toEqual([]);
	await run(
		correctCosts(
			store,
			"asks:1",
			new Map([
				[3, 0.00002],
				[5, 0.00002],
			]),
			{ reason: "wrong" },
		),
	);
	const corrected = await run(recordHistory(store, "asks:1"));
	expect(costed(corrected.facts as never)[0]?.cost.credits).toBe(0.00002);
	expect(
		(await evaluated(flatRate({ input: 2, output: 0 }), corrected as never))
			.differing,
	).toEqual([]);
});

it("a call corrected between its close being made ready and landing is handed on at the corrected figure", async () => {
	const inner = memoryStore();
	const id = "asks:1";
	let armed = true;
	const store: Store = {
		...inner,
		append: (writes, options) =>
			armed && writes.some(({ facts }) => facts.some(({ handed }) => handed))
				? Effect.gen(function* () {
						armed = false;
						yield* Effect.orDie(
							correctCosts(inner, id, new Map([[3, 4]]), { reason: "tier" }),
						);
						return yield* inner.append(writes, options);
					})
				: inner.append(writes, options),
	};
	const closes = priced(
		flow(
			"asks",
			() =>
				Effect.gen(function* () {
					yield* ask("sum", answering([1_000_000]), { prompt: "p" });
					return yield* step("close", continueAs({}, { handing: { sum: 0 } }));
				}),
			{ version: "1", input: Schema.Struct({}) },
		),
		{ rates: { grok: flatRate({ input: 1, output: 0 }) } },
	);
	await run(runFlow(closes, { store, id, input: {}, worker: "w" }));
	expect(armed).toBe(false);
	expect((await run(inner.load("asks:1#2")))[0]?.payload.handed).toEqual({
		spent: 0,
		spentBy: [{ step: "sum", spent: 4 }],
	});
});

it("a figure given by hand is priced over by no bulk correction, and by one that names the call", async () => {
	const store = memoryStore();
	const id = "asks:1";
	await run(
		runFlow(two(flatRate({ input: 1, output: 0 })), {
			store,
			id,
			input: { n: 0 },
			worker: "w",
		}),
	);
	const figure = async () => {
		const [call] = costed(await run(store.load(id)));
		return [call?.cost.credits, call?.corrected?.payload.byHand];
	};
	const correct = (
		credits: number,
		options: Partial<Parameters<typeof correctCosts>[3]> = {},
	) =>
		run(
			correctCosts(store, id, new Map([[3, credits]]), {
				reason: "r",
				...options,
			}),
		);
	expect(await correct(0.00001)).toBe(0);
	expect(await correct(0.00001, { byHand: true })).toBe(1);
	expect(await correct(0.00001, { byHand: true })).toBe(0);
	expect(await correct(7)).toBe(0);
	expect(await figure()).toEqual([0.00001, true]);
	expect(await correct(7, { over: true })).toBe(1);
	expect(await figure()).toEqual([7, undefined]);
	expect(await correct(8)).toBe(1);
	expect(await figure()).toEqual([8, undefined]);
});

it("an ask, its fallback, an embedding and an eval's judge are each priced at the one instant the clock gives", async () => {
	const NOW = "2027-01-01T00:00:00.000Z";
	const asked: Array<readonly [string, string]> = [];
	const telling =
		(name: string): Rate =>
		({ input }, instant) => {
			if (input > 0) asked.push([name, instant.toISOString()]);
			return 0;
		};
	const table = {
		first: telling("first"),
		second: telling("second"),
		embedder: telling("embedder"),
		judge: telling("judge"),
	};
	const model = routed({
		models: {
			first: fallback(
				{
					call: () => Effect.fail(new ModelUnavailable({ reason: "down" })),
				},
				"second",
			),
			second: scriptedModel([{ text: "hi", usage: usage(1) }]),
		},
	});
	const embeds = priced(
		flow(
			"asks",
			() =>
				Effect.gen(function* () {
					yield* ask("a", model, { prompt: "p" });
					yield* step(
						"embed",
						Effect.map(calledAt, (instant) => ({
							result: null,
							cost: callCost(
								{ model: "embedder", input: 1, output: 0 },
								{ reason: "r", at: instant, rates: table },
							),
						})),
					);
				}),
			{ version: "1", input: Schema.Undefined },
		),
		{ rates: table },
	);
	const store = memoryStore();
	await run(
		runFlow(embeds, {
			store,
			id: "asks:1",
			input: undefined,
			worker: "w",
		}).pipe(at(NOW)),
	);
	const calls = costed(await run(store.load("asks:1")));
	expect(calls.map(({ step, cost }) => [step, cost.model, cost.at])).toEqual([
		["a", "second", NOW],
		["embed", "embedder", NOW],
	]);
	const history = await run(recordHistory(store, "asks:1"));
	await run(
		evaluate({
			name: "e",
			history,
			case: "c",
			point: { name: "whole", after: "embed" },
			change: "none",
			flow: embeds,
			pass: { differing: 0 },
			person: scriptedPerson({}),
			judge: modelJudge(
				scriptedModel([
					{
						text: '{"score":1,"reason":"r"}',
						usage: { model: "judge", input: 1, output: 0 },
					},
				]),
				"r",
			),
		} as never).pipe(at("2027-02-01T00:00:00.000Z")) as never,
	);
	expect(asked.filter(([name]) => name !== "judge")).toEqual(
		expect.arrayContaining([
			["second", NOW],
			["embedder", NOW],
		]),
	);
	expect(asked.filter(([name]) => name === "judge")).toEqual([
		["judge", "2027-02-01T00:00:00.000Z"],
	]);
	expect(
		asked.filter(([name, instant]) => name !== "judge" && instant !== NOW),
	).toEqual([]);
});
