import { Effect, Exit, Schema } from "effect";
import { describe, expect, it } from "vitest";
import { sentBy } from "../test/fixtures/callers.ts";
import type { MeteredInput } from "../test/fixtures/flows/tools.ts";
import { meteredFlow } from "../test/fixtures/flows/tools.ts";
import { spentBy, spentOf, withoutInstants } from "../test/fixtures/spent.ts";
import type { Flow } from "./flow.js";
import { flow, replay, runFlow, Spent, signal, step } from "./flow.js";
import { agentAt, inboxOf } from "./id.js";
import { memoryStore } from "./memory.js";
import type { Model, Route, Usage } from "./model.js";
import { routed, scriptedModel } from "./model.js";
import { flatRate, priceOf, type Rates, rates, tidyCredits } from "./rate.js";
import { failureFacts } from "./runner.js";
import type { Fixed } from "./separators.js";
import type { Fact, Store } from "./store.js";
import { visible } from "./store.js";
import { ask, costOfSteps, offer, priced } from "./tool.js";
import { traceOf } from "./trace.js";

const run = <A, E>(effect: Effect.Effect<A, E>) => Effect.runPromise(effect);

const FLOW = "f:metered-1";

const USED: Usage = { model: "scripted", input: 10, output: 5 };

const said = (text: string, usage: Usage = USED) => ({ text, usage });

const RATES = rates({
	scripted: flatRate({ input: 1_000_000, output: 3_000_000 }),
});

const COST = {
	model: "scripted",
	reason: "the one model given",
	answered: "scripted",
	at: expect.any(String),
	input: 10,
	output: 5,
	credits: 25,
};

const BUDGET_NEXT =
	"the flow has spent 50 of its budget of 50 credits; next: end the flow, or run it under a larger budget";

const killing = (inner: Store, at: string, when: "before" | "after"): Store => {
	let armed = true;
	return {
		...inner,
		append: (writes) => {
			const hit =
				armed &&
				writes.some((write) =>
					write.facts.some(
						(fact) =>
							(fact.type === "step_completed" && fact.step === at) ||
							fact.type === at,
					),
				);
			if (!armed) return Effect.die(new Error("killed"));
			if (!hit) return inner.append(writes);
			armed = false;
			return when === "before"
				? Effect.die(new Error(`killed before ${at} lands`))
				: Effect.flatMap(inner.append(writes), () =>
						Effect.die(new Error(`killed after ${at} lands`)),
					);
		},
	};
};

interface Kill {
	readonly at: string;
	readonly when: "before" | "after";
}

const scenario = async <I>(
	definition: Flow<I, unknown, unknown>,
	model: { readonly calls: ReadonlyArray<unknown> },
	input: I,
	kill?: Kill,
) => {
	const store = memoryStore();
	const first = await Effect.runPromise(
		Effect.exit(
			runFlow(definition, {
				store: kill ? killing(store, kill.at, kill.when) : store,
				id: FLOW,
				input,
				worker: "w1",
			}),
		),
	);
	const result = Exit.isSuccess(first)
		? first.value
		: await run(runFlow(definition, { store, id: FLOW, input, worker: "w2" }));
	const rows = await run(store.load(FLOW));
	const calls = model.calls.length;
	const replayed = await run(replay(definition, { store, id: FLOW }));
	return {
		first,
		result,
		rows,
		calls,
		replayed,
		callsAfterReplay: model.calls.length,
	};
};

const steps = (rows: ReadonlyArray<Fact>) =>
	rows
		.filter((row) => row.kind === "step_completed")
		.map((row) =>
			"cost" in row.payload
				? { step: row.payload.step, cost: row.payload.cost }
				: { step: row.payload.step },
		);

const credited = (rows: ReadonlyArray<Fact>): number =>
	rows
		.filter((row) => row.kind === "step_completed")
		.reduce((sum, row) => {
			const cost = row.payload.cost as { credits?: unknown } | undefined;
			return typeof cost?.credits === "number" ? sum + cost.credits : sum;
		}, 0);

const failureOf = (exit: Exit.Exit<unknown, unknown>): string =>
	String(Exit.isFailure(exit) && exit.cause);

describe("the cost is a fact on the ask's choice step", () => {
	it("records the model, why, who answered and the tokens, and no credits with no rates in force", async () => {
		const model = scriptedModel([said("one")]);
		const definition = offer(
			flow("unpriced", () => ask("only", model, { prompt: "p", tools: [] }), {
				version: "1",
				input: Schema.Undefined,
			}),
			[],
		);
		const got = await scenario(definition, model, undefined);
		expect(steps(got.rows)).toEqual([
			{
				step: "only",
				cost: {
					model: "scripted",
					reason: "the one model given",
					answered: "scripted",
					at: expect.any(String),
					input: 10,
					output: 5,
				},
			},
		]);
		expect(got.result).toEqual({ type: "model_answered", text: "one" });
	});

	it("prices each called step from the rates, and the flow's spend is the sum of its steps' credits", async () => {
		const model = scriptedModel([said("one"), said("two"), said("three")]);
		const got = await scenario(meteredFlow({ model, rates: RATES }), model, {});
		expect(steps(got.rows)).toEqual([
			{ step: "first", cost: COST },
			{ step: "second", cost: COST },
			{ step: "third", cost: COST },
		]);
		expect(credited(got.rows)).toBe(75);
		expect(got.calls).toBe(3);
	});

	it("records no cost on an application's step, nor on a tool's run step", async () => {
		const model = scriptedModel([said("one")]);
		const definition = priced(
			offer(
				flow(
					"mixed",
					() =>
						Effect.gen(function* () {
							yield* step("own", Effect.succeed({ result: { done: true } }));
							return yield* ask("only", model, { prompt: "p", tools: [] });
						}),
					{ version: "1", input: Schema.Undefined },
				),
				[],
			),
			{ rates: RATES },
		);
		const got = await scenario(definition, model, undefined);
		expect(steps(got.rows)).toEqual([
			{ step: "own" },
			{ step: "only", cost: COST },
		]);
	});

	it("names the model that answered when a lone model with no id is given and no rates are in force", async () => {
		const bare: Model = {
			call: () => Effect.succeed({ text: "hi", usage: USED }),
		};
		const definition = offer(
			flow("bare", () => ask("only", bare, { prompt: "p", tools: [] }), {
				version: "1",
				input: Schema.Undefined,
			}),
			[],
		);
		const got = await scenario(definition, { calls: [] }, undefined);
		expect(steps(got.rows)).toEqual([
			{
				step: "only",
				cost: {
					model: "scripted",
					reason: "the one model given",
					answered: "scripted",
					at: expect.any(String),
					input: 10,
					output: 5,
				},
			},
		]);
	});
});

describe("a budget refuses once the spend has reached it, across a kill", () => {
	const points: ReadonlyArray<{
		readonly label: string;
		readonly kill: Kill | undefined;
		readonly calls: number;
	}> = [
		{ label: "no kill", kill: undefined, calls: 2 },
		{
			label: "kill after first lands",
			kill: { at: "first", when: "after" },
			calls: 2,
		},
		{
			label: "kill before second lands (the call made twice, counted once)",
			kill: { at: "second", when: "before" },
			calls: 3,
		},
		{
			label: "kill after second lands",
			kill: { at: "second", when: "after" },
			calls: 2,
		},
	];
	for (const point of points) {
		it(`${point.label}: ${point.calls} calls, third refused at 50 of 50, replayed with no call`, async () => {
			const model = scriptedModel([
				said("one"),
				said("two"),
				said("three"),
				said("four"),
			]);
			const got = await scenario(
				meteredFlow({ model, rates: RATES, budget: 50 }),
				model,
				{},
				point.kill,
			);
			expect(Exit.isSuccess(got.first)).toBe(point.kill === undefined);
			expect(got.calls).toBe(point.calls);
			const refused = {
				type: "ask_refused",
				reason: "budget",
				spent: 50,
				budget: 50,
				next: BUDGET_NEXT,
			};
			expect(steps(got.rows)).toEqual([
				{ step: "first", cost: COST },
				{ step: "second", cost: COST },
				{ step: "third" },
			]);
			const third = got.rows.find(
				(row) => row.kind === "step_completed" && row.payload.step === "third",
			);
			expect(third?.payload.result).toEqual(refused);
			expect(got.rows.at(-1)?.kind).toBe("flow_completed");
			expect((got.result as ReadonlyArray<unknown>)[2]).toEqual(refused);
			expect(got.replayed.divergence).toBeUndefined();
			expect(got.callsAfterReplay).toBe(got.calls);
		});
	}

	it("a budget of 0 refuses the first ask, with no call", async () => {
		const model = scriptedModel([said("one")]);
		const got = await scenario(
			meteredFlow({ model, rates: RATES, budget: 0 }),
			model,
			{},
		);
		expect(got.calls).toBe(0);
		expect((got.result as ReadonlyArray<unknown>)[0]).toEqual({
			type: "ask_refused",
			reason: "budget",
			spent: 0,
			budget: 0,
			next: "the flow has spent 0 of its budget of 0 credits; next: end the flow, or run it under a larger budget",
		});
	});

	it("sums only the steps' costs, never an application step's result (a result holding credits is not spend)", async () => {
		const model = scriptedModel([said("one")]);
		const definition = priced(
			offer(
				flow(
					"own-credits",
					() =>
						Effect.gen(function* () {
							yield* step("own", Effect.succeed({ result: { credits: 999 } }));
							return yield* ask("only", model, { prompt: "p", tools: [] });
						}),
					{ version: "1", input: Schema.Undefined },
				),
				[],
			),
			{ rates: RATES, budget: 50 },
		);
		const got = await scenario(definition, model, undefined);
		expect(got.calls).toBe(1);
		expect(got.result).toEqual({ type: "model_answered", text: "one" });
	});

	it("an ask given a budget of its own is priced against it alone: the flow's budget not asked, refused with no call once what it was given reaches its most; stepSpent sums what its step spent beside what it was given", async () => {
		const model = scriptedModel([said("one")]);
		const definition = priced(
			offer(
				flow(
					"own-budget",
					() =>
						Effect.gen(function* () {
							const first = yield* ask("first", model, {
								prompt: "p",
								budget: { spent: 10, most: 50 },
							});
							const spent = yield* spentBy("first", 10);
							const second = yield* ask("second", model, {
								prompt: "p",
								budget: { spent, most: 35 },
							});
							return { first, spent, second };
						}),
					{ version: "1", input: Schema.Undefined },
				),
				[],
			),
			{ rates: RATES, budget: 0 },
		);
		const got = await scenario(definition, model, undefined);
		expect(got.calls).toBe(1);
		expect(got.result).toEqual({
			first: { type: "model_answered", text: "one" },
			spent: 35,
			second: {
				type: "ask_refused",
				reason: "budget",
				spent: 35,
				budget: 35,
				next: "the ask's own budget of 35 credits has spent 35; next: end the flow, or give the ask a larger budget",
			},
		});
		expect(steps(got.rows)).toEqual([
			{ step: "first", cost: COST },
			{ step: "second" },
		]);
		expect(got.replayed.divergence).toBeUndefined();
		expect(got.callsAfterReplay).toBe(1);
	});

	it("an ask's own budget outside a budget's rule, or in a flow not priced, dies before any step with no call, naming it", async () => {
		const model = scriptedModel([said("one")]);
		const asked = (budget: { spent: number; most: number | undefined }) =>
			flow("own-budget", () => ask("first", model, { prompt: "p", budget }), {
				version: "1",
				input: Schema.Struct({}),
			});
		const died = async (definition: Flow<object, unknown, unknown>) => {
			const store = memoryStore();
			const exit = await Effect.runPromise(
				Effect.exit(
					runFlow(definition, { store, id: FLOW, input: {}, worker: "w1" }),
				),
			);
			expect(await run(store.load(FLOW))).toHaveLength(1);
			return failureOf(exit);
		};
		const pricedAsk = (budget: { spent: number; most: number | undefined }) =>
			priced(offer(asked(budget), []), { rates: RATES });
		for (const most of [-1, Number.NaN, Number.POSITIVE_INFINITY]) {
			expect(await died(pricedAsk({ spent: 0, most }))).toContain(
				`ask first: its budget's most must be a finite number of credits of at least 0, or undefined for none, not ${String(most)}; next: give a most of 0 or more`,
			);
		}
		for (const spent of [-1, Number.NaN]) {
			expect(await died(pricedAsk({ spent, most: 1 }))).toContain(
				`ask first: its budget's spent must be a finite number of credits of at least 0, not ${String(spent)}; next: give what earlier segments spent, or 0`,
			);
		}
		expect(await died(asked({ spent: 0, most: 1 }))).toContain(
			"ask first: it is given a budget of its own in a flow not priced, which counts nothing it spends; next: price the flow, or give the ask no budget",
		);
		expect(model.calls).toEqual([]);
	});
});

describe("an agent at its party id is held when its budget is spent, never refused", () => {
	const waits = { retry: { answer: "anyone" as const } };
	const heldBy = async (store: Store, id: string, error: unknown) => {
		const shown = visible(await run(store.load(id)));
		const inbox = await run(store.highest(inboxOf(id)));
		await run(
			store.append([
				{ entityId: id, facts: failureFacts(shown, error, "w0", inbox) },
			]),
		);
	};
	const kindsOf = async (store: Store, id: string) =>
		(await run(store.load(id))).map((fact) => fact.kind);

	const spending = (model: Model<never>) =>
		priced(
			offer(
				flow(
					"H.spend",
					() =>
						Effect.gen(function* () {
							const answers = [];
							for (const name of ["first", "second", "third"] as const) {
								answers.push(yield* ask(name, model, { prompt: "p" }));
							}
							return answers.map((each) =>
								each.type === "model_answered" ? each.text : each.type,
							);
						}),
					{ version: "1", input: Schema.Struct({}), waits },
				),
				[],
			),
			{ rates: RATES, budget: 50 },
		);

	it("a conversation and a flow at any other id are refused for the budget as before, ask_refused recorded as the third ask's answer and no hold; an agent's step child or fork is no agent", async () => {
		expect(agentAt("agent:spender~1")).toBeUndefined();
		expect(agentAt("agent:spender#2")).toBe("agent:spender");
		for (const id of ["H.spend:1", "f:talk"]) {
			const store = memoryStore();
			const model = scriptedModel([said("one"), said("two")]);
			expect(
				await run(
					runFlow(spending(model), { store, id, input: {}, worker: "w0" }),
				),
			).toEqual(["one", "two", "ask_refused"]);
			expect(model.calls).toHaveLength(2);
		}
	});

	it("past the flow's budget it fails Spent from inside its step, nothing recorded for it, and the worker holds it budget naming the step; held, a run waits for retry; a retry begins the spend again, so the model is called before any hold again, and the flow completes; replayed held and resumed with no divergence", async () => {
		const store = memoryStore();
		const id = "agent:spender";
		const model = scriptedModel([said("one"), said("two"), said("three")]);
		const definition = spending(model);
		const options = (worker: string) => ({ store, id, input: {}, worker });
		const spent = await run(Effect.flip(runFlow(definition, options("w0"))));
		expect(spent).toEqual(new Spent({ step: "third", spent: 50, budget: 50 }));
		expect(model.calls).toHaveLength(2);
		await heldBy(store, id, spent);
		const words =
			"ask third: 50 credits spent of a budget of 50, the flow's or the ask's own, so the model was not called; next: give the flow or the ask a larger budget, or, where a worker held the flow, signal retry to begin its spend again";
		const failed = (await run(store.load(id))).slice(-2);
		expect(failed.map((fact) => fact.payload)).toMatchObject([
			{ type: "run_failed", error: words },
			{ type: "flow_held", reason: "budget", step: "third", error: words },
		]);
		expect(
			traceOf(id, await run(store.load(id)), undefined)
				?.spans[0]?.events.filter(
					(event) => "psytogen.error" in event.attributes,
				)
				.map((event) => event.attributes["psytogen.error"]),
		).toEqual([words, words]);
		expect(await run(replay(definition, { store, id }))).toEqual({
			id,
			divergence: undefined,
		});
		const before = memoryStore();
		const recorded = spending(scriptedModel([said("one"), said("two")]));
		await run(
			Effect.flip(runFlow(recorded, { ...options("w0"), store: before })),
		);
		const raw = 'Spent {"step":"third","spent":50,"budget":50,"_tag":"Spent"}';
		const hold = { reason: "budget", step: "third", failures: 1, inbox: 0 };
		await run(
			before.append([
				{
					entityId: id,
					facts: [
						{ type: "run_failed", worker: "w0", error: raw },
						{ type: "flow_held", ...hold, error: raw, worker: "w0" },
					],
				},
			]),
		);
		expect(await run(replay(definition, { store: before, id }))).toEqual({
			id,
			divergence: undefined,
		});
		expect(
			await run(Effect.flip(runFlow(definition, options("w1")))),
		).toMatchObject({ _tag: "Waiting", name: "retry" });
		await run(signal(store, definition, id, "retry", null).pipe(sentBy()));
		expect(await run(runFlow(definition, options("w1")))).toEqual([
			"one",
			"two",
			"three",
		]);
		expect(model.calls).toHaveLength(3);
		expect(await kindsOf(store, id)).toEqual([
			"flow_started",
			"step_started",
			"step_completed",
			"step_started",
			"step_completed",
			"step_started",
			"run_failed",
			"flow_held",
			"flow_resumed",
			"step_started",
			"step_completed",
			"flow_completed",
		]);
		expect(await run(replay(definition, { store, id }))).toEqual({
			id,
			divergence: undefined,
		});
	});

	it("past its own budget it holds alike; a retry gives that ask nothing spent, so what is handed on is its step's spend alone (25, not 55); another ask's own budget is not begun again, held and begun again in its turn, the first's spend still its own alone", async () => {
		const store = memoryStore();
		const id = "agent:owner";
		const model = scriptedModel([said("one"), said("two")]);
		const definition = priced(
			offer(
				flow(
					"H.own",
					() =>
						Effect.gen(function* () {
							yield* ask("first", model, {
								prompt: "p",
								budget: { spent: 30, most: 25 },
							});
							const spent = yield* spentBy("first", 30);
							const second = yield* ask("second", model, {
								prompt: "p",
								budget: { spent, most: 25 },
							});
							return [second.type, yield* spentBy("first", 30)];
						}),
					{ version: "1", input: Schema.Struct({}), waits },
				),
				[],
			),
			{ rates: RATES, budget: 0 },
		);
		const options = { store, id, input: {}, worker: "w0" };
		const spent = await run(Effect.flip(runFlow(definition, options)));
		expect(spent).toEqual(new Spent({ step: "first", spent: 30, budget: 25 }));
		await heldBy(store, id, spent);
		await run(signal(store, definition, id, "retry", null).pipe(sentBy()));
		const again = await run(Effect.flip(runFlow(definition, options)));
		expect(again).toEqual(new Spent({ step: "second", spent: 25, budget: 25 }));
		expect(model.calls).toHaveLength(1);
		await heldBy(store, id, again);
		expect((await run(store.load(id))).at(-1)?.payload).toMatchObject({
			type: "flow_held",
			reason: "budget",
			step: "second",
		});
		await run(signal(store, definition, id, "retry", null).pipe(sentBy()));
		expect(await run(runFlow(definition, options))).toEqual([
			"model_answered",
			25,
		]);
		expect(await run(replay(definition, { store, id }))).toEqual({
			id,
			divergence: undefined,
		});
	});
});

describe("an unpriced choice is refused before the call, and what dies", () => {
	it("a lone model whose id the rates do not hold is refused with no call", async () => {
		const model = scriptedModel([said("one")], { id: "elsewhere" });
		const got = await scenario(meteredFlow({ model, rates: RATES }), model, {});
		expect(got.calls).toBe(0);
		expect((got.result as ReadonlyArray<unknown>)[0]).toEqual({
			type: "ask_refused",
			reason: "unpriced",
			model: "elsewhere",
			next: "add elsewhere to the flow's rates, or route to a priced model",
		});
		expect(steps(got.rows)).toEqual([
			{ step: "first" },
			{ step: "second" },
			{ step: "third" },
		]);
	});

	it("a routed choice the rates do not hold is refused with no call", async () => {
		const strong = scriptedModel([said("one")], { id: "strong" });
		const model = routed({ models: { strong } });
		const got = await scenario(
			meteredFlow({ model, rates: RATES }),
			strong,
			{},
		);
		expect(got.calls).toBe(0);
		expect((got.result as ReadonlyArray<unknown>)[0]).toEqual({
			type: "ask_refused",
			reason: "unpriced",
			model: "strong",
			next: "add strong to the flow's rates, or route to a priced model",
		});
	});

	it("a chosen id absent from the models dies, with no call", async () => {
		const cheap = scriptedModel([said("one")], { id: "cheap" });
		const model = routed({
			models: { cheap },
			rule: () => ({ model: "missing", reason: "a wrong rule" }),
		});
		const exit = await Effect.runPromise(
			Effect.exit(
				runFlow(meteredFlow({ model, rates: RATES }), {
					store: memoryStore(),
					id: FLOW,
					input: {},
					worker: "w1",
				}),
			),
		);
		expect(failureOf(exit)).toContain(
			"ask first: the rule chose missing, which is not among its models (cheap); next: choose one of them",
		);
		expect(cheap.calls).toEqual([]);
	});

	it("a lone model with no id dies under rates, with no call", async () => {
		let calls = 0;
		const bare: Model = {
			call: () =>
				Effect.sync(() => {
					calls += 1;
					return { text: "hi", usage: USED };
				}),
		};
		const exit = await Effect.runPromise(
			Effect.exit(
				runFlow(meteredFlow({ model: bare, rates: RATES }), {
					store: memoryStore(),
					id: FLOW,
					input: {},
					worker: "w1",
				}),
			),
		);
		expect(failureOf(exit)).toContain(
			"ask first: its model names no id, so it cannot be priced; next: give the model an id, or route it",
		);
		expect(calls).toBe(0);
	});
});

describe("priced and rates, at definition", () => {
	it("a second priced is refused, naming the flow", () => {
		const once = priced(
			offer(
				flow("twice", () => Effect.succeed(1), {
					version: "1",
					input: Schema.Null,
				}),
				[],
			),
			{
				rates: RATES,
			},
		);
		expect(() => priced(once, { rates: RATES })).toThrow(
			"priced twice: the flow is already priced; next: give its rates and budget to its one priced",
		);
	});

	it("an offer over a priced flow is refused, naming the order", () => {
		const once = priced(
			flow("late", () => Effect.succeed(1), {
				version: "1",
				input: Schema.Null,
			}),
			{ rates: RATES },
		);
		expect(() => offer(once, [])).toThrow(
			"offer late: the flow is already priced, and a flow is offered before it is priced, one order for every flow; next: offer it first, then price it: priced(offer(flow, tools), { rates, budget })",
		);
	});

	it("keeps the offered tools and states the rates and the budget", () => {
		const offered = offer(
			flow("kept", () => Effect.succeed(1), {
				version: "1",
				input: Schema.Null,
			}),
			[],
		);
		const definition = priced(offered, { rates: RATES, budget: 50 });
		expect(definition.tools).toBe(offered.tools);
		expect(definition.rates).toBe(RATES);
		expect(definition.budget).toBe(50);
		expect(definition.name).toBe("kept");
	});

	it("refuses a budget that is negative or not a finite number", () => {
		const offered = () =>
			offer(
				flow("bad", () => Effect.succeed(1), {
					version: "1",
					input: Schema.Null,
				}),
				[],
			);
		for (const budget of [-1, Number.NaN, Number.POSITIVE_INFINITY]) {
			expect(() => priced(offered(), { rates: RATES, budget })).toThrow(
				`priced bad: its budget must be a finite number of credits of at least 0, not ${String(budget)}; next: give a budget of 0 or more`,
			);
		}
	});

	it("flatRate refuses a side that is negative or not finite", () => {
		expect(() => flatRate({ input: -1, output: 0 })).toThrow(
			"flatRate: its input must be a finite number of credits per 1M tokens of at least 0, not -1; next: copy the rate from the provider's page",
		);
		expect(() => flatRate({ input: 0, output: Number.NaN })).toThrow(
			"flatRate: its output must be a finite number of credits per 1M tokens of at least 0, not NaN; next: copy the rate from the provider's page",
		);
	});

	it("credits are per 1M tokens: (input × rate.input + output × rate.output) / 1 000 000", async () => {
		const model = scriptedModel([
			said("one", { model: "scripted", input: 81, output: 1 }),
		]);
		const definition = priced(
			offer(
				flow("real", () => ask("only", model, { prompt: "p", tools: [] }), {
					version: "1",
					input: Schema.Undefined,
				}),
				[],
			),
			{ rates: rates({ scripted: flatRate({ input: 0.25, output: 1.5 }) }) },
		);
		const got = await scenario(definition, model, undefined);
		expect(steps(got.rows)[0]?.cost).toMatchObject({ credits: 0.00002175 });
	});
});

describe("routing: a rule the application states chooses the model, recorded on the step", () => {
	const ROUTE_RATES = rates({
		cheap: flatRate({ input: 1_000_000, output: 3_000_000 }),
		strong: flatRate({ input: 2_000_000, output: 6_000_000 }),
	});
	const byPlan: Route = ({ hint }) =>
		hint.plan === "pro"
			? { model: "strong", reason: "plan pro: the strong model" }
			: { model: "cheap", reason: "plan free: the cheap model" };
	const plans: MeteredInput = {
		plans: { first: "free", second: "pro", third: "free" },
	};

	it("chooses by the hint inside the step, records the choice and its reason, and the spend is one number", async () => {
		const cheap = scriptedModel(
			[
				said("c1", { model: "cheap-answered", input: 10, output: 5 }),
				said("c2", { model: "cheap-answered", input: 10, output: 5 }),
			],
			{ id: "cheap" },
		);
		const strong = scriptedModel(
			[said("s1", { model: "strong-answered", input: 10, output: 5 })],
			{ id: "strong" },
		);
		const model = routed({ models: { cheap, strong }, rule: byPlan });
		const got = await scenario(
			meteredFlow({ model, rates: ROUTE_RATES }),
			{
				get calls() {
					return [...cheap.calls, ...strong.calls];
				},
			},
			plans,
		);
		expect(steps(got.rows)).toEqual([
			{
				step: "first",
				cost: {
					model: "cheap",
					reason: "plan free: the cheap model",
					answered: "cheap-answered",
					at: expect.any(String),
					input: 10,
					output: 5,
					credits: 25,
				},
			},
			{
				step: "second",
				cost: {
					model: "strong",
					reason: "plan pro: the strong model",
					answered: "strong-answered",
					at: expect.any(String),
					input: 10,
					output: 5,
					credits: 50,
				},
			},
			{
				step: "third",
				cost: {
					model: "cheap",
					reason: "plan free: the cheap model",
					answered: "cheap-answered",
					at: expect.any(String),
					input: 10,
					output: 5,
					credits: 25,
				},
			},
		]);
		expect(credited(got.rows)).toBe(100);
		expect(cheap.calls).toHaveLength(2);
		expect(strong.calls).toHaveLength(1);
		expect(got.replayed.divergence).toBeUndefined();
	});

	it("the rule runs once per recorded choice, never again on resume or replay", async () => {
		let ruled = 0;
		const counting: Route = (request) => {
			ruled += 1;
			return byPlan(request);
		};
		const cheap = scriptedModel([said("c1"), said("c2")], { id: "cheap" });
		const strong = scriptedModel([said("s1")], { id: "strong" });
		const model = routed({ models: { cheap, strong }, rule: counting });
		const got = await scenario(
			meteredFlow({ model, rates: ROUTE_RATES }),
			{ calls: [] },
			plans,
			{ at: "first", when: "after" },
		);
		expect(Exit.isFailure(got.first)).toBe(true);
		expect(ruled).toBe(3);
		expect(got.replayed.divergence).toBeUndefined();
		expect(ruled).toBe(3);
	});

	it("the rule sees the ask's name, messages, listing and hint; the model sees only the messages and the tools", async () => {
		const seen: Array<unknown> = [];
		const cheap = scriptedModel([said("c1"), said("c2"), said("c3")], {
			id: "cheap",
		});
		const model = routed({
			models: { cheap },
			rule: (request) => {
				seen.push(request);
				return { model: "cheap", reason: "the only one" };
			},
		});
		await scenario(meteredFlow({ model, rates: ROUTE_RATES }), cheap, plans);
		expect(seen[0]).toEqual({
			ask: "first",
			messages: [{ role: "user", text: "the first question" }],
			tools: [
				{
					name: "describe",
					description:
						"Gives one offered tool's full description and input schema, by its name.",
				},
			],
			hint: { plan: "free" },
		});
		for (const request of cheap.calls) {
			expect(Object.keys(request).sort()).toEqual(["messages", "tools"]);
		}
	});

	it("with no rule chooses the first model, for the reason that it is the first", async () => {
		const cheap = scriptedModel([said("c1")], { id: "cheap" });
		const strong = scriptedModel([], { id: "strong" });
		const model = routed({ models: { cheap, strong } });
		expect(
			model.choose({
				ask: "a",
				messages: [{ role: "user", text: "p" }],
				tools: [],
				hint: {},
			}),
		).toEqual({ model: "cheap", reason: "the first model" });
		const definition = offer(
			flow(
				"first-model",
				() => ask("only", model, { prompt: "p", tools: [] }),
				{ version: "1", input: Schema.Undefined },
			),
			[],
		);
		const got = await scenario(definition, cheap, undefined);
		expect(steps(got.rows)[0]?.cost).toEqual({
			model: "cheap",
			reason: "the first model",
			answered: "scripted",
			at: expect.any(String),
			input: 10,
			output: 5,
		});
	});

	it("a routed model is a Model: its call chooses with no hint and delegates", async () => {
		const cheap = scriptedModel([said("c1")], { id: "cheap" });
		const model = routed({ models: { cheap } });
		const answered = await run(
			model.call({ messages: [{ role: "user", text: "p" }], tools: [] }),
		);
		expect(answered).toEqual(said("c1"));
		expect(cheap.calls).toEqual([
			{ messages: [{ role: "user", text: "p" }], tools: [] },
		]);
	});

	it("dies on no models", () => {
		expect(() => routed({ models: {} })).toThrow(
			"routed: it is given no models; next: give it at least one",
		);
	});

	it("the scripted model's id is scripted unless one is given", () => {
		expect(scriptedModel([]).id).toBe("scripted");
		expect(scriptedModel([], { id: "cheap" }).id).toBe("cheap");
	});
});

describe("credits read exact", () => {
	it("a priced ask whose product is exact stays so", async () => {
		const model = scriptedModel([
			said("one", { model: "scripted", input: 81, output: 1 }),
		]);
		const definition = priced(
			offer(
				flow("exact", () => ask("only", model, { prompt: "p", tools: [] }), {
					version: "1",
					input: Schema.Undefined,
				}),
				[],
			),
			{ rates: rates({ scripted: flatRate({ input: 0.25, output: 1.5 }) }) },
		);
		const got = await scenario(definition, model, undefined);
		const cost = steps(got.rows)[0]?.cost as { credits?: number } | undefined;
		expect(cost?.credits).toBe(0.00002175);
	});

	it("tidyCredits reads 0.1 + 0.2 as 0.3 and 0.00016925000000000002 as 0.00016925", () => {
		expect(0.1 + 0.2).not.toBe(0.3);
		expect(tidyCredits(0.1 + 0.2)).toBe(0.3);
		expect(tidyCredits(0.00016925000000000002)).toBe(0.00016925);
		expect(tidyCredits(25)).toBe(25);
	});
});

describe("the cost and the record", () => {
	const READ: Usage = {
		model: "scripted",
		input: 1000,
		output: 20,
		cached: 800,
	};

	const CACHED_RATES = rates({
		scripted: flatRate({
			input: 1_000_000,
			output: 3_000_000,
			cachedInput: 100_000,
		}),
	});

	const askedOnce = async (usage: Usage, table: Rates) => {
		const model = scriptedModel([said("ok", usage)]);
		const definition = priced(
			offer(
				flow("cached", () => ask("only", model, { prompt: "p", tools: [] }), {
					version: "1",
					input: Schema.Undefined,
				}),
				[],
			),
			{ rates: table },
		);
		const got = await scenario(definition, model, undefined);
		const span = traceOf(FLOW, got.rows, undefined)?.spans.find(
			(each) => each.attributes["psytogen.step"] === "only",
		);
		return { ...got, span };
	};

	it("credits at the cached rate: a cache read recorded as cost.cached and priced at cachedInput, at input under a table stating none, no cached key with no read; the span's psytogen.tokens.cached; rates refusing a cachedInput that is no rate", async () => {
		const read = await askedOnce(READ, CACHED_RATES);
		expect(steps(read.rows)[0]?.cost).toEqual({
			model: "scripted",
			reason: "the one model given",
			answered: "scripted",
			at: expect.any(String),
			input: 1000,
			output: 20,
			cached: 800,
			credits: 340,
		});
		expect(read.span?.attributes["psytogen.tokens.cached"]).toBe(800);
		expect(read.span?.attributes["psytogen.credits"]).toBe(340);
		expect(read.replayed.divergence).toBeUndefined();
		const unstated = await askedOnce(READ, RATES);
		expect(steps(unstated.rows)[0]?.cost).toMatchObject({
			cached: 800,
			credits: 1060,
		});
		const none = await askedOnce(USED, CACHED_RATES);
		const cost = steps(none.rows)[0]?.cost;
		expect(cost).toEqual(COST);
		expect(Object.keys(cost ?? {})).toEqual(Object.keys(COST));
		expect(none.span?.attributes).not.toHaveProperty("psytogen.tokens.cached");
		expect(() =>
			rates({ m: flatRate({ input: 1, output: 1, cachedInput: -1 }) }),
		).toThrow(
			"flatRate: its cachedInput must be a finite number of credits per 1M tokens of at least 0, not -1; next: copy the rate from the provider's page",
		);
	});

	it("instructions recorded only when they differ from the last recorded: once for two asks given the same, null for one given none after a value, which reads as none, so the value given again is recorded again; never for one refused; again on a change and a change back, the empty string as given; the spans' psytogen.instructions on those steps alone, the null's psytogen.instructions.none; replayed with no call", async () => {
		const model = scriptedModel([
			said("1"),
			said("2"),
			said("3"),
			said("4"),
			said("5"),
			said("6"),
			said("7"),
		]);
		const unpriced = scriptedModel([], { id: "unpriced" });
		const definition = priced(
			offer(
				flow(
					"instructed",
					() =>
						Effect.gen(function* () {
							const told = <const N>(name: Fixed<N>, instructions?: string) =>
								ask(name, model, { instructions, prompt: "p", tools: [] });
							yield* told("one", "Be brief.");
							yield* told("two", "Be brief.");
							yield* told("three");
							yield* told("four", "Be brief.");
							yield* ask("refused", unpriced, {
								instructions: "Be curt.",
								prompt: "p",
								tools: [],
							});
							yield* told("five", "Be kind.");
							yield* told("six", "Be brief.");
							yield* told("seven", "");
						}),
					{ version: "1", input: Schema.Undefined },
				),
				[],
			),
			{ rates: RATES },
		);
		const got = await scenario(definition, model, undefined);
		const completed = got.rows.filter((row) => row.kind === "step_completed");
		expect(
			completed.map((row) => [row.payload.step, row.payload.instructions]),
		).toEqual([
			["one", "Be brief."],
			["two", undefined],
			["three", null],
			["four", "Be brief."],
			["refused", undefined],
			["five", "Be kind."],
			["six", "Be brief."],
			["seven", ""],
		]);
		const [one, two] = completed;
		expect(Object.keys(one?.payload ?? {})).toEqual([
			"type",
			"step",
			"result",
			"worker",
			"entities",
			"cost",
			"instructions",
		]);
		expect(Object.keys(two?.payload ?? {})).toEqual([
			"type",
			"step",
			"result",
			"worker",
			"entities",
			"cost",
		]);
		const spans = traceOf(FLOW, got.rows, undefined)?.spans ?? [];
		expect(
			spans
				.filter((span) => "psytogen.instructions" in span.attributes)
				.map((span) => [
					span.attributes["psytogen.step"],
					span.attributes["psytogen.instructions"],
				]),
		).toEqual([
			["one", "Be brief."],
			["four", "Be brief."],
			["five", "Be kind."],
			["six", "Be brief."],
			["seven", ""],
		]);
		expect(
			spans
				.filter((span) => "psytogen.instructions.none" in span.attributes)
				.map((span) => span.attributes["psytogen.step"]),
		).toEqual(["three"]);
		expect(got.calls).toBe(7);
		expect(got.callsAfterReplay).toBe(7);
		expect(got.replayed.divergence).toBeUndefined();
	});
});

describe("the journal records what happened", () => {
	it("an ask given no instructions after one given some records instructions: null, which reads as none: asks given a, none, none, a record a, null, nothing, a, ask by ask, the null after cost; the model is sent none for either; replayed with no call", async () => {
		const model = scriptedModel([said("1"), said("2"), said("3"), said("4")]);
		const told = [
			["one", "a"],
			["two", undefined],
			["three", undefined],
			["four", "a"],
		] as const;
		const definition = offer(
			flow(
				"absent",
				() =>
					Effect.gen(function* () {
						for (const [name, instructions] of told) {
							yield* ask(name, model, { instructions, prompt: "p", tools: [] });
						}
					}),
				{ version: "1", input: Schema.Undefined },
			),
			[],
		);
		const got = await scenario(definition, model, undefined);
		const completed = got.rows.filter((row) => row.kind === "step_completed");
		expect(
			completed.map((row) => [
				row.payload.step,
				"instructions" in row.payload,
				row.payload.instructions,
			]),
		).toEqual([
			["one", true, "a"],
			["two", true, null],
			["three", false, undefined],
			["four", true, "a"],
		]);
		expect(withoutInstants(JSON.stringify(completed[1]?.payload))).toBe(
			'{"type":"step_completed","step":"two","result":{"type":"model_answered","text":"2"},"worker":"w1","entities":[],"cost":{"model":"scripted","reason":"the one model given","answered":"scripted","input":10,"output":5},"instructions":null}',
		);
		expect(model.calls.map((call) => call.instructions)).toEqual([
			"a",
			undefined,
			undefined,
			"a",
		]);
		expect(got.calls).toBe(4);
		expect(got.callsAfterReplay).toBe(4);
		expect(got.replayed.divergence).toBeUndefined();
	});

	it("a usage outside the contract is clamped before it is priced: cached 50 over input 10, input -1000, output -500, input NaN and cached -5 each record the clamped counts and, last, cost.clamped, the counts as reported; credits from the clamp, never negative, the budget refusing the next ask on them; priceOf of a raw usage is that of its clamp; a sane usage records its counts as given and no clamped", async () => {
		const RATE = flatRate({ input: 100, output: 200, cachedInput: 10 });
		const TABLE = rates({ scripted: RATE });
		const BUDGET = 0.00001;
		const AT = new Date(0);
		const cases = [
			{
				usage: { input: 10, cached: 50, output: 2 },
				counts: { input: 10, output: 2, cached: 10 },
				credits: 0.0005,
				reported: { input: 10, output: 2, cached: 50 },
			},
			{
				usage: { input: -1000, output: 2 },
				counts: { input: 0, output: 2 },
				credits: 0.0004,
				reported: { input: -1000, output: 2 },
			},
			{
				usage: { input: 10, output: -500 },
				counts: { input: 10, output: 0 },
				credits: 0.001,
				reported: { input: 10, output: -500 },
			},
			{
				usage: { input: Number.NaN, output: 2 },
				counts: { input: 0, output: 2 },
				credits: 0.0004,
				reported: { input: null, output: 2 },
			},
			{
				usage: { input: 10, output: 2, cached: -5 },
				counts: { input: 10, output: 2, cached: 0 },
				credits: 0.0014,
				reported: { input: 10, output: 2, cached: -5 },
			},
		];
		for (const each of cases) {
			const label = JSON.stringify(each.reported);
			const model = scriptedModel([
				said("spent", { model: "scripted", ...each.usage }),
				said("never"),
			]);
			const definition = priced(
				offer(
					flow(
						"clamped",
						() =>
							Effect.gen(function* () {
								const first = yield* ask("first", model, {
									prompt: "p",
									tools: [],
								});
								const second = yield* ask("second", model, {
									prompt: "q",
									tools: [],
								});
								return { first, second };
							}),
						{ version: "1", input: Schema.Undefined },
					),
					[],
				),
				{ rates: TABLE, budget: BUDGET },
			);
			const got = await scenario(definition, model, undefined);
			const [first, second] = steps(got.rows);
			const cost = {
				model: "scripted",
				reason: "the one model given",
				answered: "scripted",
				at: expect.any(String),
				...each.counts,
				credits: each.credits,
				clamped: each.reported,
			};
			expect(first?.cost, label).toEqual(cost);
			expect(Object.keys(first?.cost ?? {}), label).toEqual(Object.keys(cost));
			expect(second, label).toEqual({ step: "second" });
			expect((got.result as { second: unknown }).second, label).toEqual({
				type: "ask_refused",
				reason: "budget",
				spent: each.credits,
				budget: BUDGET,
				next: `the flow has spent ${each.credits} of its budget of ${BUDGET} credits; next: end the flow, or run it under a larger budget`,
			});
			expect(got.calls, label).toBe(1);
			expect(got.replayed.divergence, label).toBeUndefined();
			expect(priceOf(each.usage, RATE, AT), label).toBe(each.credits);
			expect(priceOf(each.usage, RATE, AT), label).toBe(
				priceOf(each.counts, RATE, AT),
			);
		}
		for (const [usage, table, text] of [
			[
				USED,
				RATES,
				'{"model":"scripted","reason":"the one model given","answered":"scripted","input":10,"output":5,"credits":25}',
			],
			[
				{ model: "scripted", input: 1000, output: 20, cached: 800 },
				rates({
					scripted: flatRate({
						input: 1_000_000,
						output: 3_000_000,
						cachedInput: 100_000,
					}),
				}),
				'{"model":"scripted","reason":"the one model given","answered":"scripted","input":1000,"output":20,"cached":800,"credits":340}',
			],
		] as const) {
			const model = scriptedModel([said("ok", usage)]);
			const got = await scenario(
				priced(
					offer(
						flow("sane", () => ask("only", model, { prompt: "p", tools: [] }), {
							version: "1",
							input: Schema.Undefined,
						}),
						[],
					),
					{ rates: table },
				),
				model,
				undefined,
			);
			expect(withoutInstants(JSON.stringify(steps(got.rows)[0]?.cost))).toBe(
				text,
			);
		}
	});
});

describe("what steps cost, summed and by model", () => {
	const cost = (
		model: string,
		input: unknown,
		output: unknown,
		credits?: number,
	) => ({
		cost: {
			model,
			reason: "r",
			answered: model,
			input,
			output,
			...(credits === undefined ? {} : { credits }),
		},
	});

	it("sums each step's cost, a step with no cost no call, a cost with no credits unpriced, a count that is no finite number adding none, and by each model in byte order", () => {
		const steps = [
			cost("b", 10, 5, 0.0001),
			{ cost: undefined },
			cost("a", 7, 3, 0.00006925),
			{ cost: "spent" },
			cost("b", null, 2),
			{ cost: null },
			cost("a", 1, 1, 0.1),
			cost("B", 4, 0, 0.2),
			cost("c", "9", Number.POSITIVE_INFINITY),
		];
		expect(costOfSteps(steps)).toStrictEqual({
			calls: 6,
			unpriced: 2,
			credits: 0.30016925,
			input: 22,
			output: 11,
			models: [
				{
					model: "B",
					calls: 1,
					unpriced: 0,
					credits: 0.2,
					input: 4,
					output: 0,
				},
				{
					model: "a",
					calls: 2,
					unpriced: 0,
					credits: 0.10006925,
					input: 8,
					output: 4,
				},
				{
					model: "b",
					calls: 2,
					unpriced: 1,
					credits: 0.0001,
					input: 10,
					output: 7,
				},
				{ model: "c", calls: 1, unpriced: 1, credits: 0, input: 0, output: 0 },
			],
		});
	});

	it("a fact of another kind holding a cost spends nothing", () => {
		expect(
			spentOf([
				{ seq: 1, kind: "OrderPriced", payload: { cost: { credits: 5 } } },
				{ seq: 2, kind: "step_completed", payload: { cost: { credits: 1 } } },
			]),
		).toBe(1);
	});

	it("steps with no cost cost nothing, by no model", () => {
		expect(costOfSteps([{ cost: undefined }, { cost: null }])).toStrictEqual({
			calls: 0,
			unpriced: 0,
			credits: 0,
			input: 0,
			output: 0,
			models: [],
		});
	});
});
