import { Effect, Exit, Schema } from "effect";
import { describe, expect, it } from "vitest";
import { sentBy } from "../test/fixtures/callers.ts";
import { cellOf as cellIn } from "../test/fixtures/cells.ts";
import { meteredFlow } from "../test/fixtures/flows/tools.ts";
import {
	conditionsOf,
	conditionsWith,
	family,
	flowFactOf,
	missingCountsOf,
	missingIn,
} from "./condition.js";
import type { Caller } from "./door.js";
import { stage } from "./door.js";
import type { Flow } from "./flow.js";
import {
	continueAs,
	endFlow,
	flow,
	guard,
	holderOf,
	pause,
	reportTo,
	runFlow,
	signal,
	started,
	step,
	wait,
	waitFor,
} from "./flow.js";
import { inboxOf, threadOf } from "./id.js";
import { memoryStore } from "./memory.js";
import { scriptedModel } from "./model.js";
import { flowStateOf } from "./progress.js";
import { flatRate, rates } from "./rate.js";
import { startFlow } from "./runner.js";
import type { Fact, NewFact, Store } from "./store.js";
import { rewind } from "./store.js";
import { ask, offer, priced } from "./tool.js";

const run = <A, E>(effect: Effect.Effect<A, E, Caller>) =>
	Effect.runPromise(effect.pipe(sentBy()));

const cellOf = async (store: Store, id: string) => {
	const {
		stages: _,
		entity: __,
		parent: ___,
		rolled: ____,
		...own
	} = await cellIn(store, id);
	return own;
};

const T0 = Date.UTC(2026, 9, 21, 12, 0, 0);

const ticking = () => {
	const clock = { t: T0 };
	const store = memoryStore({ clock: () => clock.t });
	const tick = Effect.sync(() => {
		clock.t += 1000;
	});
	return { store, clock, tick };
};

const iso = (ms: number) => new Date(ms).toISOString();

const at = (rows: ReadonlyArray<Fact>, seq: number) => {
	const fact = rows.find((f) => f.seq === seq);
	if (fact === undefined) throw new Error(`no fact at seq ${seq}`);
	return fact.recordedAt.toISOString();
};

const cut = <A, E>(effect: Effect.Effect<A, E>) =>
	run(Effect.exit(Effect.timeout(effect, "40 millis")));

const NO_COST = { credits: 0, calls: 0, unpriced: 0 };

const twoSteps = (tick: Effect.Effect<void>) =>
	flow(
		"Order.two",
		() =>
			Effect.gen(function* () {
				yield* step("A", Effect.as(tick, { result: "a" }));
				yield* step("B", Effect.as(tick, { result: "b" }));
				return "ab";
			}),
		{ version: "1", input: Schema.Struct({}) },
	);

describe("conditionsOf: one cell per instance, its state its row's and its details from the visible facts up to the row's head", () => {
	it("completed: since flow_completed, the worker of the last step", async () => {
		const { store, tick } = ticking();
		const id = "Order.two:1";
		await run(runFlow(twoSteps(tick), { store, id, input: {}, worker: "w0" }));
		const rows = await run(store.load(id));
		expect(rows.map((f) => f.kind)).toEqual([
			"flow_started",
			"step_started",
			"step_completed",
			"step_started",
			"step_completed",
			"flow_completed",
		]);
		expect(flowStateOf(rows)).toStrictEqual({
			state: "completed",
			result: "ab",
		});
		expect(await cellOf(store, id)).toStrictEqual({
			flow: "Order.two",
			id,
			state: "completed",
			since: at(rows, 6),
			worker: "w0",
			cost: NO_COST,
		});
	});

	it("failed: since flow_failed, its error (the step given final: true)", async () => {
		const { store, tick } = ticking();
		const id = "Order.flaky:1";
		const definition = flow(
			"Order.flaky",
			() =>
				step(
					"charge",
					Effect.andThen(tick, Effect.fail(new Error("Refused"))),
					{
						attempts: 2,
						final: true,
					},
				),
			{ version: "1", input: Schema.Struct({}) },
		);
		const exit = await run(
			Effect.exit(runFlow(definition, { store, id, input: {}, worker: "w0" })),
		);
		expect(Exit.isFailure(exit)).toBe(true);
		const rows = await run(store.load(id));
		const failed = rows.find((f) => f.kind === "flow_failed");
		expect(failed?.payload.error).toEqual(expect.stringContaining("charge"));
		expect(flowStateOf(rows)).toStrictEqual({ state: "failed" });
		expect(await cellOf(store, id)).toStrictEqual({
			flow: "Order.flaky",
			id,
			state: "failed",
			since: failed?.recordedAt.toISOString(),
			worker: "w0",
			error: failed?.payload.error,
			cost: NO_COST,
		});
	});

	it("waiting on a timer: since wait_started, its name, kind timer and until", async () => {
		const { store, tick } = ticking();
		const id = "Order.fulfil:1";
		const definition = flow(
			"Order.fulfil",
			() =>
				Effect.gen(function* () {
					yield* step("prepare", Effect.as(tick, { result: "ready" }));
					yield* wait("pause", "1 hour");
				}),
			{ version: "1", input: Schema.Struct({}) },
		);
		await cut(runFlow(definition, { store, id, input: {}, worker: "w0" }));
		const rows = await run(store.load(id));
		const started = rows.find((f) => f.kind === "wait_started");
		expect(started?.payload).toEqual({
			type: "wait_started",
			name: "pause",
			until: T0 + 1000 + 3_600_000,
			worker: "w0",
		});
		expect(flowStateOf(rows)).toStrictEqual({
			state: "waiting",
			wait: { name: "pause", kind: "timer", seq: started?.seq },
		});
		expect(await cellOf(store, id)).toStrictEqual({
			flow: "Order.fulfil",
			id,
			state: "waiting",
			since: started?.recordedAt.toISOString(),
			worker: "w0",
			wait: { name: "pause", kind: "timer", until: iso(T0 + 3_601_000) },
			cost: NO_COST,
		});
	});

	it("completed after a resume on another worker: w0 cut inside a timer wait, w1 finishing it, reads w1", async () => {
		const { store, clock, tick } = ticking();
		const id = "Order.fulfil:2";
		const definition = flow(
			"Order.fulfil",
			() =>
				Effect.gen(function* () {
					yield* step("prepare", Effect.as(tick, { result: "ready" }));
					yield* wait("pause", "1 hour");
					return "fulfilled";
				}),
			{ version: "1", input: Schema.Struct({}) },
		);
		await cut(runFlow(definition, { store, id, input: {}, worker: "w0" }));
		clock.t += 3_600_000;
		expect(
			await run(runFlow(definition, { store, id, input: {}, worker: "w1" })),
		).toBe("fulfilled");
		const rows = await run(store.load(id));
		expect(await cellOf(store, id)).toStrictEqual({
			flow: "Order.fulfil",
			id,
			state: "completed",
			since: at(rows, 6),
			worker: "w1",
			cost: NO_COST,
		});
		expect(rows.map((f) => [f.kind, f.payload.worker ?? null])).toEqual([
			["flow_started", null],
			["step_started", "w0"],
			["step_completed", "w0"],
			["wait_started", "w0"],
			["wait_ended", "w1"],
			["flow_completed", "w1"],
		]);
	});

	it("completed, a journal recorded before the worker on flow_completed: reads the last step's worker", async () => {
		const store: Store = memoryStore({ clock: () => T0 });
		const id = "Order.two:older";
		await run(
			store.append([
				{
					entityId: id,
					after: 0,
					facts: [
						{
							type: "flow_started",
							flow: "Order.two",
							input: {},
							version: "1",
						},
						{ type: "step_started", step: "A", worker: "w0" },
						{
							type: "step_completed",
							step: "A",
							result: "a",
							worker: "w0",
							entities: [],
						},
						{ type: "flow_completed", result: "a" },
					],
				},
			]),
		);
		const rows = await run(store.load(id));
		expect(await cellOf(store, id)).toStrictEqual({
			flow: "Order.two",
			id,
			state: "completed",
			since: at(rows, 4),
			worker: "w0",
			cost: NO_COST,
		});
	});

	it("waiting for a signal: whom is the signal's name", async () => {
		const { store, tick } = ticking();
		const id = "Order.approve:1";
		const definition = flow(
			"Order.approve",
			() =>
				Effect.gen(function* () {
					yield* step("prepare", Effect.as(tick, { result: "ready" }));
					yield* tick;
					return yield* waitFor<string>("approval");
				}),
			{
				version: "1",
				input: Schema.Struct({}),
				waits: { approval: { answer: "anyone", payload: Schema.Unknown } },
			},
		);
		const exit = await run(
			Effect.exit(runFlow(definition, { store, id, input: {}, worker: "w0" })),
		);
		expect(Exit.isFailure(exit)).toBe(true);
		const rows = await run(store.load(id));
		expect(await cellOf(store, id)).toStrictEqual({
			flow: "Order.approve",
			id,
			state: "waiting",
			since: at(rows, 4),
			worker: "w0",
			wait: { name: "approval", kind: "signal" },
			cost: NO_COST,
		});
	});

	it("waiting on a guard: whom is the guard's reason; a person's state names the seq the pause opened at, whatever lands after it", async () => {
		const { store } = ticking();
		const id = "Order.review:1";
		const definition = flow(
			"Order.review",
			() => guard("review", Effect.succeed(pause("a person reads it first"))),
			{
				version: "1",
				input: Schema.Struct({}),
				waits: { review: { answer: "anyone", payload: Schema.Unknown } },
			},
		);
		await run(
			Effect.exit(runFlow(definition, { store, id, input: {}, worker: "w0" })),
		);
		const rows = await run(store.load(id));
		const started = rows.find((f) => f.kind === "wait_started");
		expect(flowStateOf(rows)).toStrictEqual({
			state: "waiting",
			wait: {
				name: "review",
				kind: "guard",
				reason: "a person reads it first",
				seq: started?.seq,
			},
		});
		const conflicted = {
			...(started as Fact),
			seq: 99,
			kind: "step_conflicted",
			payload: { type: "step_conflicted", step: "review" },
		};
		expect(flowStateOf([...rows, conflicted])).toStrictEqual(flowStateOf(rows));
		expect(await cellOf(store, id)).toStrictEqual({
			flow: "Order.review",
			id,
			state: "waiting",
			since: started?.recordedAt.toISOString(),
			worker: "w0",
			wait: {
				name: "review",
				kind: "guard",
				reason: "a person reads it first",
			},
			cost: NO_COST,
		});
	});

	it("running, from a kill journal holding two step_started: the step, the second worker, since its step_started", async () => {
		const { store, tick } = ticking();
		const id = "Order.approve:2";
		const definition = flow(
			"Order.approve",
			() =>
				step(
					"prepare",
					Effect.andThen(tick, Effect.never).pipe(Effect.as({ result: "x" })),
				),
			{ version: "1", input: Schema.Struct({}) },
		);
		await cut(runFlow(definition, { store, id, input: {}, worker: "w0" }));
		await cut(runFlow(definition, { store, id, input: {}, worker: "w1" }));
		const rows = await run(store.load(id));
		expect(
			rows.map((f) => [f.kind, f.payload.worker ?? null, f.recordedAt]),
		).toEqual([
			["flow_started", null, new Date(T0)],
			["step_started", "w0", new Date(T0 + 1)],
			["step_started", "w1", new Date(T0 + 1000)],
		]);
		expect(flowStateOf(rows)).toStrictEqual({ state: "running" });
		expect(await cellOf(store, id)).toStrictEqual({
			flow: "Order.approve",
			id,
			state: "running",
			since: iso(T0 + 1000),
			worker: "w1",
			step: "prepare",
			cost: NO_COST,
		});
	});

	it("retrying: the attempt now running, the last step_attempted's error, since the later of it and the step_started", async () => {
		const { store, clock, tick } = ticking();
		const id = "Order.flaky:2";
		const calls = { n: 0 };
		const definition = flow(
			"Order.flaky",
			() =>
				step(
					"charge",
					Effect.suspend(() => {
						calls.n += 1;
						return calls.n === 1
							? Effect.andThen(tick, Effect.fail(new Error("Refused")))
							: Effect.never;
					}),
					{ attempts: 3 },
				),
			{ version: "1", input: Schema.Struct({}) },
		);
		await cut(runFlow(definition, { store, id, input: {}, worker: "w0" }));
		const rows = await run(store.load(id));
		const tried = rows.find((f) => f.kind === "step_attempted");
		expect(tried?.payload).toMatchObject({ step: "charge", attempt: 1 });
		expect(flowStateOf(rows)).toStrictEqual({ state: "retrying" });
		expect(await cellOf(store, id)).toStrictEqual({
			flow: "Order.flaky",
			id,
			state: "retrying",
			since: iso(T0 + 1000),
			worker: "w0",
			step: "charge",
			attempt: 2,
			error: tried?.payload.error,
			cost: NO_COST,
		});
		clock.t += 1000;
		await cut(runFlow(definition, { store, id, input: {}, worker: "w1" }));
		expect(await cellOf(store, id)).toStrictEqual({
			flow: "Order.flaky",
			id,
			state: "retrying",
			since: iso(T0 + 2000),
			worker: "w1",
			step: "charge",
			attempt: 2,
			error: tried?.payload.error,
			cost: NO_COST,
		});
	});

	it("open: started by a fact and not yet taken up, since flow_started, no worker", async () => {
		const { store } = ticking();
		const id = "Order.fulfil:9";
		await run(
			startFlow(store, {
				flow: flow("Order.fulfil", () => Effect.void, {
					version: "1",
					input: Schema.Struct({ id: Schema.String }),
				}),
				id,
				input: { id: "9" },
			}),
		);
		const rows = await run(store.load(id));
		expect(flowStateOf(rows)).toStrictEqual({ state: "open" });
		expect(await cellOf(store, id)).toStrictEqual({
			flow: "Order.fulfil",
			id,
			state: "open",
			since: iso(T0),
			cost: NO_COST,
		});
	});

	it("a rewound flow is read from its visible facts: completed before, then open or running at the point it was taken back to", async () => {
		const { store, tick } = ticking();
		const id = "Order.two:2";
		await run(runFlow(twoSteps(tick), { store, id, input: {}, worker: "w0" }));
		expect((await cellOf(store, id)).state).toBe("completed");
		await run(rewind(store, id, 3));
		const back = await run(store.load(id));
		expect(back.map((f) => f.kind)).toContain("flow_completed");
		expect(await cellOf(store, id)).toStrictEqual({
			flow: "Order.two",
			id,
			state: "open",
			since: at(back, 3),
			worker: "w0",
			cost: NO_COST,
		});
		await run(rewind(store, id, 2));
		const further = await run(store.load(id));
		expect(await cellOf(store, id)).toStrictEqual({
			flow: "Order.two",
			id,
			state: "running",
			since: at(further, 2),
			worker: "w0",
			step: "A",
			cost: NO_COST,
		});
	});
});

describe("conditionsOf: failing, a run_failed the latest visible fact", () => {
	const PLANTED = 'StoreError {"cause":"planted","_tag":"StoreError"}';
	type Payload = { type: string; [key: string]: unknown };
	const journal = async (id: string, payloads: ReadonlyArray<Payload>) => {
		const { store, tick } = ticking();
		for (const payload of payloads) {
			await run(store.append([{ entityId: id, facts: [payload] }]));
			await run(tick);
		}
		return { store, rows: await run(store.load(id)) };
	};
	const started: Payload = {
		type: "flow_started",
		flow: "Order.fulfil",
		version: "1",
	};
	const begun = (worker: string): Payload => ({
		type: "step_started",
		step: "create",
		worker,
	});
	const failedRun = (worker: string): Payload => ({
		type: "run_failed",
		worker,
		error: PLANTED,
	});

	it("three runs each failing in its step: failing, the open step, the last run_failed's worker and error, failures 3", async () => {
		const id = "Order.fulfil:a";
		const { store, rows } = await journal(id, [
			started,
			begun("w0"),
			failedRun("w0"),
			begun("w0"),
			failedRun("w0"),
			begun("w1"),
			failedRun("w1"),
		]);
		expect(flowStateOf(rows)).toStrictEqual({ state: "failing" });
		expect(await cellOf(store, id)).toStrictEqual({
			flow: "Order.fulfil",
			id,
			state: "failing",
			since: at(rows, 7),
			worker: "w1",
			step: "create",
			error: PLANTED,
			failures: 3,
			cost: NO_COST,
		});
	});

	it("the next try running: a step_started after the run_failed reads running", async () => {
		const id = "Order.fulfil:b";
		const { store, rows } = await journal(id, [
			started,
			begun("w0"),
			failedRun("w0"),
			begun("w0"),
			failedRun("w0"),
			begun("w0"),
			failedRun("w0"),
			begun("w0"),
		]);
		expect(await cellOf(store, id)).toStrictEqual({
			flow: "Order.fulfil",
			id,
			state: "running",
			since: at(rows, 8),
			worker: "w0",
			step: "create",
			cost: NO_COST,
		});
	});

	it("runs failing before the first step: failing, no step, failures 2", async () => {
		const id = "Order.fulfil:c";
		const { store, rows } = await journal(id, [
			started,
			failedRun("w0"),
			failedRun("w0"),
		]);
		expect(await cellOf(store, id)).toStrictEqual({
			flow: "Order.fulfil",
			id,
			state: "failing",
			since: at(rows, 3),
			worker: "w0",
			error: PLANTED,
			failures: 2,
			cost: NO_COST,
		});
	});

	it("a run failing at an open timer's end: failing, not waiting; failures counts only those since the flow last moved", async () => {
		const id = "Order.fulfil:d";
		const { store, rows } = await journal(id, [
			started,
			begun("w0"),
			failedRun("w0"),
			begun("w0"),
			{
				type: "step_completed",
				step: "create",
				result: 1,
				worker: "w0",
				entities: [],
			},
			{ type: "wait_started", name: "pause", until: T0 + 4000 },
			failedRun("w1"),
		]);
		expect(flowStateOf(rows)).toStrictEqual({
			state: "failing",
			wait: { name: "pause", kind: "timer", seq: 6 },
		});
		expect(await cellOf(store, id)).toStrictEqual({
			flow: "Order.fulfil",
			id,
			state: "failing",
			since: at(rows, 7),
			worker: "w1",
			error: PLANTED,
			failures: 1,
			cost: NO_COST,
		});
	});

	it("held after five failed runs: since flow_held, its error, failures and worker, the open step; after flow_resumed it reads on, running then failing with failures counted afresh", async () => {
		const id = "Order.fulfil:f";
		const tries = Array.from({ length: 5 }, () => [
			begun("w0"),
			failedRun("w0"),
		]).flat();
		const held: Payload = {
			type: "flow_held",
			reason: "failures",
			failures: 5,
			error: PLANTED,
			inbox: 0,
			worker: "w1",
		};
		const { store, rows } = await journal(id, [started, ...tries, held]);
		expect(flowStateOf(rows)).toStrictEqual({ state: "held" });
		expect(await cellOf(store, id)).toStrictEqual({
			flow: "Order.fulfil",
			id,
			state: "held",
			since: at(rows, 12),
			worker: "w1",
			step: "create",
			error: PLANTED,
			failures: 5,
			cost: NO_COST,
		});
		await run(
			store.append([
				{
					entityId: id,
					facts: [
						{ type: "flow_resumed", signal: 1, worker: "w0" },
						begun("w0"),
					],
				},
			]),
		);
		const resumed = await run(store.load(id));
		expect(await cellOf(store, id)).toStrictEqual({
			flow: "Order.fulfil",
			id,
			state: "running",
			since: at(resumed, 14),
			worker: "w0",
			step: "create",
			cost: NO_COST,
		});
		await run(store.append([{ entityId: id, facts: [failedRun("w0")] }]));
		const again = await run(store.load(id));
		expect(await cellOf(store, id)).toMatchObject({
			state: "failing",
			since: at(again, 15),
			failures: 1,
		});
	});

	it("held for a step's used-up attempts: since flow_held, its error and failures, at the step its hold names though none is left open (stepAt); after flow_resumed the step's attempts read afresh, running and then retrying attempt 2, never the attempts before the hold", async () => {
		const id = "Order.fulfil:g";
		const attempted = (attempt: number): Payload => ({
			type: "step_attempted",
			step: "create",
			attempt,
			error: `boom ${attempt}`,
		});
		const { store, rows } = await journal(id, [
			started,
			begun("w0"),
			attempted(1),
			attempted(2),
			{ type: "step_failed", step: "create", attempts: 2, error: "boom 2" },
			failedRun("w0"),
			{
				type: "flow_held",
				reason: "step",
				step: "create",
				failures: 1,
				error: PLANTED,
				inbox: 0,
				worker: "w0",
			},
		]);
		expect(await cellOf(store, id)).toStrictEqual({
			flow: "Order.fulfil",
			id,
			state: "held",
			since: at(rows, 7),
			worker: "w0",
			step: "create",
			error: PLANTED,
			failures: 1,
			cost: NO_COST,
		});
		await run(
			store.append([
				{
					entityId: id,
					facts: [
						{ type: "flow_resumed", signal: 1, worker: "w1" },
						begun("w1"),
					],
				},
			]),
		);
		const resumed = await run(store.load(id));
		expect(await cellOf(store, id)).toStrictEqual({
			flow: "Order.fulfil",
			id,
			state: "running",
			since: at(resumed, 9),
			worker: "w1",
			step: "create",
			cost: NO_COST,
		});
		await run(store.append([{ entityId: id, facts: [attempted(1)] }]));
		const retrying = await run(store.load(id));
		expect(await cellOf(store, id)).toStrictEqual({
			flow: "Order.fulfil",
			id,
			state: "retrying",
			since: at(retrying, 10),
			worker: "w1",
			step: "create",
			attempt: 2,
			error: "boom 1",
			cost: NO_COST,
		});
	});

	it("rewound below the run_failed: hidden, the flow reads running at the point it was taken back to", async () => {
		const id = "Order.fulfil:e";
		const { store } = await journal(id, [
			started,
			begun("w0"),
			failedRun("w0"),
		]);
		expect((await cellOf(store, id)).state).toBe("failing");
		await run(rewind(store, id, 2));
		const back = await run(store.load(id));
		expect(back.map((f) => f.kind)).toContain("run_failed");
		expect(await cellOf(store, id)).toStrictEqual({
			flow: "Order.fulfil",
			id,
			state: "running",
			since: at(back, 2),
			worker: "w0",
			step: "create",
			cost: NO_COST,
		});
	});
});

describe("conditionsOf: the cost so far is step_completed.cost.credits, never a result", () => {
	const RATES = rates({
		scripted: flatRate({ input: 1_000_000, output: 3_000_000 }),
	});
	const said = (text: string) => ({
		text,
		usage: { model: "scripted", input: 10, output: 5 },
	});

	it("sums the priced calls of a metered flow: 75 credits, 3 calls", async () => {
		const store = memoryStore();
		const model = scriptedModel([said("one"), said("two"), said("three")]);
		const id = "f:metered-1";
		await run(
			runFlow(meteredFlow({ model, rates: RATES }), {
				store,
				id,
				input: {},
				worker: "w0",
			}),
		);
		const cell = await cellOf(store, id);
		expect(cell.state).toBe("completed");
		expect(cell.cost).toStrictEqual({ credits: 75, calls: 3, unpriced: 0 });
	});

	it("ignores a result holding credits, and counts a call with no credits as unpriced", async () => {
		const store = memoryStore();
		const model = scriptedModel([said("one")]);
		const id = "f:mixed-1";
		const definition = offer(
			flow(
				"mixed",
				() =>
					Effect.gen(function* () {
						yield* step(
							"own",
							Effect.succeed({ result: { credits: 999, calls: 7 } }),
						);
						return yield* ask("only", model, { prompt: "p", tools: [] });
					}),
				{ version: "1", input: Schema.Undefined },
			),
			[],
		);
		await run(
			runFlow(definition, { store, id, input: undefined, worker: "w0" }),
		);
		const rows = await run(store.load(id));
		expect(
			rows
				.filter((f) => f.kind === "step_completed")
				.map((f) => [f.payload.step, "cost" in f.payload]),
		).toEqual([
			["own", false],
			["only", true],
		]);
		expect((await cellOf(store, id)).cost).toStrictEqual({
			credits: 0,
			calls: 1,
			unpriced: 1,
		});
	});

	it("sums priced and unpriced steps of a scripted journal, never another kind's cost, and a rewind hides the steps after its point", async () => {
		const store: Store = memoryStore({ clock: () => T0 });
		const id = "f:scripted-1";
		const cost = (credits?: number) => ({
			model: "scripted",
			reason: "the one model given",
			answered: "scripted",
			input: 10,
			output: 5,
			...(credits === undefined ? {} : { credits }),
		});
		await run(
			store.append([
				{
					entityId: id,
					after: 0,
					facts: [
						{ type: "flow_started", flow: "scripted", input: {}, version: "1" },
						{ type: "step_started", step: "a", worker: "w0" },
						{
							type: "step_completed",
							step: "a",
							result: { credits: 1000 },
							worker: "w0",
							entities: [],
							cost: cost(25),
						},
						{ type: "step_started", step: "b", worker: "w0" },
						{
							type: "step_completed",
							step: "b",
							result: null,
							worker: "w0",
							entities: [],
							cost: cost(),
						},
						{ type: "step_started", step: "c", worker: "w0" },
						{
							type: "step_completed",
							step: "c",
							result: { cost: { credits: 5 } },
							worker: "w0",
							entities: [],
							cost: cost(12.5),
						},
						{ type: "OrderPriced", cost: cost(5) },
					],
				},
			]),
		);
		expect((await cellOf(store, id)).cost).toStrictEqual({
			credits: 37.5,
			calls: 3,
			unpriced: 1,
		});
		await run(rewind(store, id, 5));
		expect((await cellOf(store, id)).cost).toStrictEqual({
			credits: 25,
			calls: 2,
			unpriced: 1,
		});
	});

	it("reads two costs of 0.0001 and 0.00006925 as 0.00016925 exactly", async () => {
		expect(0.0001 + 0.00006925 !== 0.00016925).toBe(true);
		const store: Store = memoryStore({ clock: () => T0 });
		const id = "f:tidy-1";
		const completed = (step: string, credits: number) => ({
			type: "step_completed",
			step,
			result: null,
			worker: "w0",
			entities: [],
			cost: {
				model: "scripted",
				reason: "the one model given",
				answered: "scripted",
				input: 10,
				output: 5,
				credits,
			},
		});
		await run(
			store.append([
				{
					entityId: id,
					after: 0,
					facts: [
						{ type: "flow_started", flow: "tidy", input: {}, version: "1" },
						{ type: "step_started", step: "a", worker: "w0" },
						completed("a", 0.0001),
						{ type: "step_started", step: "b", worker: "w0" },
						completed("b", 0.00006925),
					],
				},
			]),
		);
		expect((await cellOf(store, id)).cost.credits).toBe(0.00016925);
	});
});

describe("conditionsOf: from, read from flow_started", () => {
	it("started with from the cell holds it whole; without, no from key; a from with no page, none", async () => {
		const { store } = ticking();
		const from = { page: "/orders/:id", entity: "o1", tools: ["lookup"] };
		const withFrom = "Order.ship:1";
		await run(
			startFlow(store, {
				flow: flow("Order.ship", () => Effect.void, {
					version: "1",
					input: Schema.Struct({ id: Schema.String }),
				}),
				id: withFrom,
				input: { id: "1" },
				from,
			}),
		);
		const rows = await run(store.load(withFrom));
		expect(await cellOf(store, withFrom)).toStrictEqual({
			flow: "Order.ship",
			id: withFrom,
			from,
			state: "open",
			since: at(rows, 1),
			cost: NO_COST,
		});

		const without = "Order.ship:2";
		await run(
			startFlow(store, {
				flow: flow("Order.ship", () => Effect.void, {
					version: "1",
					input: Schema.Struct({ id: Schema.String }),
				}),
				id: without,
				input: { id: "2" },
			}),
		);
		const plain = await cellOf(store, without);
		expect("from" in plain).toBe(false);

		const pageless = "Order.ship:3";
		await run(
			store.append([
				{
					entityId: pageless,
					facts: [
						{
							type: "flow_started",
							flow: "Order.ship",
							from: { entity: "x" },
							version: "1",
						},
					],
				},
			]),
		);
		const none = await cellOf(store, pageless);
		expect("from" in none).toBe(false);
	});
});

describe("the family's cost: conditionsOf and family", () => {
	const P = "parent:p1";
	const C1 = `child:${P}:1`;
	const C2 = `child:${P}:2`;
	const L = `leaf:${C1}`;
	const SPIKE_RATES = rates({ scripted: flatRate({ input: 1, output: 2 }) });
	const usage = { model: "scripted", input: 400, output: 100 };

	const familyRan = async (store: Store) => {
		const model = scriptedModel(
			Array.from({ length: 5 }, (_, i) => ({ text: `answer ${i + 1}`, usage })),
		);
		const report = (
			named: string,
			parent: string,
			name: string,
			task: string,
		) =>
			Effect.as(
				reportTo(
					{
						name: named,
						waits: { [name]: { answer: "flow", payload: Schema.Unknown } },
					},
					parent,
					name,
					{ done: task },
				),
				{ result: parent },
			);
		const leaf = priced(
			offer(
				flow(
					"leaf",
					(input) =>
						Effect.gen(function* () {
							yield* ask("work", model, { prompt: "leaf", tools: [] });
							return yield* step(
								"report",
								report("child", input.parent, "leaf-done", input.task),
							);
						}),
					{
						version: "1",
						input: Schema.Struct({
							task: Schema.String,
							parent: Schema.String,
							deep: Schema.optional(Schema.Boolean),
						}),
					},
				),
				[],
			),
			{ rates: SPIKE_RATES },
		);
		const child = priced(
			offer(
				flow(
					"child",
					(input) =>
						Effect.gen(function* () {
							yield* ask("work", model, { prompt: "child", tools: [] });
							if (input.deep === true) {
								yield* step(
									"spawn",
									Effect.gen(function* () {
										yield* started(leaf, L, { task: "c", parent: C1 });
										return { result: L };
									}),
									{ key: "leaf" },
								);
								yield* waitFor("leaf-done");
							}
							return yield* step(
								"report",
								report("parent", input.parent, "child-done", input.task),
							);
						}),
					{
						version: "1",
						input: Schema.Struct({
							task: Schema.String,
							parent: Schema.String,
							deep: Schema.optional(Schema.Boolean),
						}),
						waits: { "leaf-done": { answer: "flow", payload: Schema.Unknown } },
					},
				),
				[],
			),
			{ rates: SPIKE_RATES },
		);
		const parent = priced(
			offer(
				flow(
					"parent",
					() =>
						Effect.gen(function* () {
							yield* ask("plan", model, { prompt: "plan", tools: [] });
							yield* step(
								"spawn",
								Effect.gen(function* () {
									yield* started(child, C1, {
										task: "a",
										parent: P,
										deep: true,
									});
									return { result: C1 };
								}),
								{ key: 1 },
							);
							yield* step(
								"spawn",
								Effect.gen(function* () {
									yield* started(child, C2, { task: "b", parent: P });
									return { result: C2 };
								}),
								{ key: 2 },
							);
							yield* step(
								"note",
								Effect.gen(function* () {
									yield* stage({
										entityId: "order:o-1",
										after: 0,
										facts: [{ type: "order_noted", by: "parent" }],
									});
									return { result: "noted" };
								}),
							);
							yield* waitFor("child-done");
							yield* waitFor("child-done");
							yield* ask("finish", model, { prompt: "finish", tools: [] });
							return "done";
						}),
					{
						version: "1",
						input: Schema.Undefined,
						waits: {
							"child-done": { answer: "flow", payload: Schema.Unknown },
						},
					},
				),
				[],
			),
			{ rates: SPIKE_RATES },
		);
		const go = <I, A, E>(definition: Flow<I, A, E>, id: string) =>
			run(
				Effect.exit(
					runFlow(definition, {
						store,
						id,
						input: undefined as never,
						worker: "w0",
					}),
				),
			);
		await go(parent, P);
		await go(child, C1);
		await go(leaf, L);
		await go(child, C1);
		await go(child, C2);
		const end = await go(parent, P);
		expect(Exit.isSuccess(end)).toBe(true);
		expect(model.calls.length).toBe(5);
	};

	const counting = (inner: Store) => {
		const reads: Array<string> = [];
		const store: Store = {
			...inner,
			load: (entityId, range) =>
				Effect.suspend(() => {
					reads.push(
						range === undefined
							? `whole ${entityId}`
							: `${JSON.stringify(range)} ${entityId}`,
					);
					return inner.load(entityId, range);
				}),
		};
		return { store, reads };
	};

	const plant = async (store: Store, id: string, entities: string[]) => {
		const after = await run(store.highest(id));
		const name = `planted-${after}`;
		await run(
			store.append([
				{
					entityId: id,
					after,
					facts: [
						{
							type: "step_completed",
							step: name,
							result: null,
							worker: "w0",
							entities,
						},
					],
				},
			]),
		);
		return name;
	};

	it("conditionsOf: each cell its own instance's, with rolled on an instance whose steps started flows (0.003 credits and 5 calls on the parent, its own 0.0012 and 2), none on the others; each its stages, and each child its parent, the member and step that started it; each listed journal read once up to its row's head, order:o-1 and the two inboxes by their first fact alone", async () => {
		const base = memoryStore();
		await familyRan(base);
		const own = async (id: string) => await cellOf(base, id);
		const { store, reads } = counting(base);
		const cells = await run(conditionsOf(store, [P, C1, C2, L]));
		expect(cells).toStrictEqual([
			{
				...(await own(P)),
				stages: ["plan", "spawn-1", "spawn-2", "note", "finish"],
				rolled: { credits: 0.003, calls: 5, unpriced: 0 },
			},
			{
				...(await own(C1)),
				stages: ["work", "spawn-leaf", "report"],
				parent: { id: P, step: "spawn-1" },
				rolled: { credits: 0.0012, calls: 2, unpriced: 0 },
			},
			{
				...(await own(C2)),
				stages: ["work", "report"],
				parent: { id: P, step: "spawn-2" },
			},
			{
				...(await own(L)),
				stages: ["work", "report"],
				parent: { id: C1, step: "spawn-leaf" },
			},
		]);
		expect(cells[0]?.cost).toStrictEqual({
			credits: 0.0012,
			calls: 2,
			unpriced: 0,
		});
		const listed = reads.filter((read) => !read.startsWith(`{"upTo":1} `));
		expect(listed.map((read) => read.split(" ")[1])).toEqual([P, C1, C2, L]);
		expect(listed.every((read) => read.startsWith(`{"upTo":`))).toBe(true);
		const ranged = reads.filter((read) => read.startsWith(`{"upTo":1} `));
		expect(new Set(ranged)).toEqual(
			new Set([
				`{"upTo":1} order:o-1`,
				`{"upTo":1} ${inboxOf(P)}`,
				`{"upTo":1} ${inboxOf(C1)}`,
			]),
		);
	});

	it("conditionsWith: its cells are conditionsOf's, and each cell's read list is its own id, then each member of its family in the walk's order; a domain entity and an inbox a step wrote are no part of it", async () => {
		const store = memoryStore();
		await familyRan(store);
		const ids = [P, C1, C2, L];
		const cells = await run(conditionsWith(store, ids));
		expect(cells.flows).toStrictEqual(await run(conditionsOf(store, ids)));
		expect(cells.read).toEqual([[P, C1, L, C2], [C1, L], [C2], [L]]);
	});

	it("family: a child named by two steps is one member, counted once; a cycle is walked once, four members; an entity never written, named by a step, is no member", async () => {
		const store = memoryStore();
		await familyRan(store);
		const members = async (id: string) =>
			(await run(family(store, id))).map((member) =>
				member.parent === undefined
					? member.id
					: `${member.id} <- ${member.parent.id} ${member.parent.step}`,
			);
		const whole = [
			P,
			`${C1} <- ${P} spawn-1`,
			`${L} <- ${C1} spawn-leaf`,
			`${C2} <- ${P} spawn-2`,
		];
		const rolledOf = async () =>
			(await run(conditionsOf(store, [P])))[0]?.rolled;
		expect(await members(P)).toEqual(whole);
		await plant(store, P, [C2]);
		expect(await members(P)).toEqual(whole);
		expect(await rolledOf()).toStrictEqual({
			credits: 0.003,
			calls: 5,
			unpriced: 0,
		});
		const cycle = await plant(store, C2, [P]);
		expect(await members(P)).toEqual(whole);
		expect(await members(C2)).toEqual([
			C2,
			`${P} <- ${C2} ${cycle}`,
			`${C1} <- ${P} spawn-1`,
			`${L} <- ${C1} spawn-leaf`,
		]);
		await plant(store, P, ["ghost:never-written"]);
		expect(await members(P)).toEqual(whole);
		expect(await rolledOf()).toStrictEqual({
			credits: 0.003,
			calls: 5,
			unpriced: 0,
		});
	});
});

describe("a thread's cost: conditionsOf and family across segments", () => {
	it("a thread of three segments, each step with a cost, rolls up from its first: 0.003 credits and 5 calls, its own 0.0012 and 2; the second's 0.0018 and 3; the last none; family's ids the first, #2 and #3, each started by the close of the one before, the thread entity no member", async () => {
		const store = memoryStore();
		const first = "Order.chat:o-1";
		const cost = {
			model: "scripted",
			reason: "the scripted model",
			answered: "scripted",
			input: 400,
			output: 100,
			credits: 0.0006,
		};
		const chat = flow(
			"Order.chat",
			(input) =>
				Effect.gen(function* () {
					const message = yield* waitFor<string>("msg");
					const said = yield* step(
						"reply",
						Effect.succeed({ result: `${input.segment}:${message}`, cost }),
					);
					if (input.segment >= 3) return said;
					return yield* step(
						"close",
						Effect.map(
							continueAs({ segment: input.segment + 1 }),
							(answer) => ({
								...answer,
								cost,
							}),
						),
					);
				}),
			{
				version: "1",
				input: Schema.Struct({ segment: Schema.Number }),
				waits: { msg: { answer: "anyone", payload: Schema.Unknown } },
			},
		);
		await run(
			Effect.exit(
				runFlow(chat, {
					store,
					id: first,
					input: { segment: 1 },
					worker: "w0",
				}),
			),
		);
		for (const message of ["one", "two", "three"]) {
			const holder = await run(holderOf(store, first));
			await run(signal(store, chat, holder, "msg", message));
			await run(
				runFlow(chat, {
					store,
					id: holder,
					input: { segment: 1 },
					worker: "w0",
				}),
			);
		}
		const ids = [first, `${first}#2`, `${first}#3`];
		const cells = await run(conditionsOf(store, ids));
		expect(
			cells.map((cell) => ({
				id: cell.id,
				state: cell.state,
				cost: cell.cost,
				rolled: cell.rolled,
			})),
		).toStrictEqual([
			{
				id: first,
				state: "closed",
				cost: { credits: 0.0012, calls: 2, unpriced: 0 },
				rolled: { credits: 0.003, calls: 5, unpriced: 0 },
			},
			{
				id: `${first}#2`,
				state: "closed",
				cost: { credits: 0.0012, calls: 2, unpriced: 0 },
				rolled: { credits: 0.0018, calls: 3, unpriced: 0 },
			},
			{
				id: `${first}#3`,
				state: "completed",
				cost: { credits: 0.0006, calls: 1, unpriced: 0 },
				rolled: undefined,
			},
		]);
		expect("rolled" in (cells[2] ?? {})).toBe(false);
		expect(
			(await run(family(store, first))).map((member) =>
				member.parent === undefined
					? member.id
					: `${member.id} <- ${member.parent.id} ${member.parent.step}`,
			),
		).toEqual([
			first,
			`${first}#2 <- ${first} close`,
			`${first}#3 <- ${first}#2 close`,
		]);
		expect(await run(store.load(threadOf(first)))).toEqual([]);
	});
});

describe("the clamped steps on the cell", () => {
	it("cost.clamped counts the steps whose cost.clamped is an object, absent at 0; rolled.clamped sums the family's, absent when none of it clamped", async () => {
		const store: Store = memoryStore({ clock: () => T0 });
		const cost = (credits: number, clamped?: unknown) => ({
			model: "scripted",
			reason: "the one model given",
			answered: "scripted",
			input: 10,
			output: 2,
			credits,
			...(clamped === undefined ? {} : { clamped }),
		});
		const completed = (
			step: string,
			stepCost: unknown,
			entities: ReadonlyArray<string> = [],
		) => ({
			type: "step_completed",
			step,
			result: null,
			worker: "w0",
			entities,
			cost: stepCost,
		});
		const journal = (
			id: string,
			facts: ReadonlyArray<Record<string, unknown>>,
		) =>
			run(
				store.append([
					{
						entityId: id,
						after: 0,
						facts: [
							{
								type: "flow_started",
								flow: "clamped",
								input: {},
								version: "1",
							},
							...(facts as never),
						],
					},
				]),
			);
		await journal("f:parent", [
			completed("a", cost(0.0005, { input: 10, output: 2, cached: 50 }), [
				"f:child",
			]),
			completed("b", cost(0.0004)),
		]);
		await journal("f:child", [
			completed("c", cost(0.0004, { input: null, output: 2 })),
			completed("d", cost(0.001, { input: 10, output: -500 })),
		]);
		await journal("f:plain", [completed("e", cost(0.0004))]);
		await journal("f:plain-parent", [
			completed("f", cost(0.0004), ["f:plain"]),
		]);
		const cell = (id: string) => cellOf(store, id);
		expect((await cell("f:parent")).cost).toStrictEqual({
			credits: 0.0009,
			calls: 2,
			unpriced: 0,
			clamped: 1,
		});
		expect((await cell("f:child")).cost).toStrictEqual({
			credits: 0.0014,
			calls: 2,
			unpriced: 0,
			clamped: 2,
		});
		expect((await cell("f:plain")).cost).toStrictEqual({
			credits: 0.0004,
			calls: 1,
			unpriced: 0,
		});
		const [parent, plainParent] = await run(
			conditionsOf(store, ["f:parent", "f:plain-parent"]),
		);
		expect(parent?.rolled).toStrictEqual({
			credits: 0.0023,
			calls: 4,
			unpriced: 0,
			clamped: 3,
		});
		expect(plainParent?.rolled).toStrictEqual({
			credits: 0.0008,
			calls: 2,
			unpriced: 0,
		});
	});
});

describe("conflicts on the cell", () => {
	type Payload = { type: string; [key: string]: unknown };
	const journal = async (id: string, payloads: ReadonlyArray<Payload>) => {
		const { store, tick } = ticking();
		for (const payload of payloads) {
			await run(store.append([{ entityId: id, facts: [payload] }]));
			await run(tick);
		}
		return { store, rows: await run(store.load(id)) };
	};
	const started: Payload = {
		type: "flow_started",
		flow: "Order.fulfil",
		version: "1",
	};
	const begun = (worker: string): Payload => ({
		type: "step_started",
		step: "create",
		worker,
	});
	const conflicted = (worker: string): Payload => ({
		type: "step_conflicted",
		step: "create",
		entityId: "boom",
		seq: 1,
		worker,
	});

	it("conflicts counts the visible step_conflicted facts and the step_completed facts with an abandoned object, absent at 0; a step_conflicted latest reads running, the open step's, since its step_started", async () => {
		const id = "Order.fulfil:c1";
		const { store, rows } = await journal(id, [
			started,
			begun("w0"),
			conflicted("w0"),
		]);
		expect(await cellOf(store, id)).toStrictEqual({
			flow: "Order.fulfil",
			id,
			state: "running",
			since: at(rows, 2),
			worker: "w0",
			step: "create",
			cost: NO_COST,
			conflicts: 1,
		});
		await run(
			store.append([
				{
					entityId: id,
					facts: [
						begun("w1"),
						conflicted("w1"),
						begun("w1"),
						{
							type: "step_completed",
							step: "create",
							result: null,
							worker: "w1",
							entities: [],
							abandoned: { entityId: "boom", seq: 2 },
						},
					],
				},
			]),
		);
		const after = await run(store.load(id));
		expect(await cellOf(store, id)).toStrictEqual({
			flow: "Order.fulfil",
			id,
			state: "open",
			since: at(after, 7),
			worker: "w1",
			cost: NO_COST,
			conflicts: 3,
		});
		const plain = await journal("Order.fulfil:c0", [started, begun("w0")]);
		expect("conflicts" in (await cellOf(plain.store, "Order.fulfil:c0"))).toBe(
			false,
		);
	});

	it("lifecycleOf's failures pass over step_conflicted: a step conflicting at every run, a run_failed from its tenth conflict, reads failing with failures 1 at the tenth and 4 at the thirteenth, and held with failures 5 at the fourteenth, its conflicts 14", async () => {
		const id = "Order.fulfil:c2";
		const runs: Array<Payload> = [started];
		const cells: Array<Record<string, unknown>> = [];
		const { store, tick } = ticking();
		const append = async (payloads: ReadonlyArray<Payload>) => {
			await run(store.append([{ entityId: id, facts: payloads }]));
			await run(tick);
		};
		await append(runs);
		for (let n = 1; n <= 14; n++) {
			const failed: ReadonlyArray<Payload> =
				n < 10
					? []
					: [
							{
								type: "run_failed",
								worker: "w0",
								error: `StaleWrite ×${n} on step create: boom at seq 1`,
							},
							...(n === 14
								? [
										{
											type: "flow_held",
											reason: "failures",
											failures: 5,
											error: "StaleWrite ×14 on step create: boom at seq 1",
											inbox: 0,
											worker: "w0",
										},
									]
								: []),
						];
			await append([begun("w0"), conflicted("w0"), ...failed]);
			const cell = await cellOf(store, id);
			cells.push({
				n,
				state: cell.state,
				failures: cell.failures,
				conflicts: cell.conflicts,
			});
		}
		expect(cells.slice(8)).toEqual([
			{ n: 9, state: "running", failures: undefined, conflicts: 9 },
			{ n: 10, state: "failing", failures: 1, conflicts: 10 },
			{ n: 11, state: "failing", failures: 2, conflicts: 11 },
			{ n: 12, state: "failing", failures: 3, conflicts: 12 },
			{ n: 13, state: "failing", failures: 4, conflicts: 13 },
			{ n: 14, state: "held", failures: 5, conflicts: 14 },
		]);
	});
});

describe("what exists on each cell: conditionsOf's entity, stages and parent", () => {
	const counting = (inner: Store) => {
		const reads: Array<string> = [];
		const store: Store = {
			...inner,
			load: (entityId, range) =>
				Effect.suspend(() => {
					reads.push(
						range === undefined
							? `whole ${entityId}`
							: `${JSON.stringify(range)} ${entityId}`,
					);
					return inner.load(entityId, range);
				}),
		};
		return { store, reads };
	};

	const record = (store: Store, id: string, payload: NewFact) =>
		run(store.append([{ entityId: id, facts: [payload] }]));

	const go = <I, A, E>(
		store: Store,
		definition: Flow<I, A, E>,
		id: string,
		input: I,
	) =>
		run(Effect.exit(runFlow(definition, { store, id, input, worker: "w0" })));

	interface Conversation {
		readonly agent: string;
		readonly delegate?: string;
		readonly parent?: string;
	}

	it("an agent type's parent and child and a plain flow: each conversation's entity the agent its configure read, read whole once however many name it, its last fact's kind, seq and by; the parent's stages in order and no parent; the child's entity its own first step's, a retired agent's AgentRetired by admin-2, its parent the step delegate-1; the plain flow's stages create alone", async () => {
		const { store: base, tick } = ticking();
		await record(base, "Agent:sup", {
			type: "AgentConfigured",
			id: "sup",
			by: "admin-1",
		});
		await run(tick);
		await record(base, "Agent:billing", {
			type: "AgentConfigured",
			id: "billing",
			by: "admin-1",
		});
		await run(tick);
		const P = "Order.triage:c-1";
		const K = `${P}~1`;
		const Q = "Order.fulfil:o-1";
		const C2 = "Order.triage:c-2";
		const triage: Flow<Conversation, unknown, unknown> = flow(
			"Order.triage",
			(input) =>
				Effect.gen(function* () {
					yield* step(
						"configure",
						Effect.succeed({
							result: input.agent,
							reads: [`Agent:${input.agent}`],
						}),
					);
					if (input.parent !== undefined) {
						yield* step("task", Effect.succeed({ result: "refunded" }), {
							key: 1,
						});
						return yield* step("report", Effect.succeed({ result: "told" }));
					}
					yield* step("turn", Effect.succeed({ result: "delegate" }), {
						key: "1-1",
					});
					const delegate = input.delegate;
					if (delegate !== undefined) {
						yield* step(
							"delegate",
							Effect.gen(function* () {
								yield* started(triage, K, { agent: delegate, parent: P });
								return {
									result: K,
									reads: [`Agent:${input.delegate}`],
								};
							}),
							{ key: 1 },
						);
					}
					return yield* waitFor("message");
				}),
			{
				version: "1",
				input: Schema.Struct({
					agent: Schema.String,
					delegate: Schema.optional(Schema.String),
					parent: Schema.optional(Schema.String),
				}),
				waits: { message: { answer: "flow", payload: Schema.Unknown } },
			},
		);
		const fulfil = flow(
			"Order.fulfil",
			() =>
				Effect.gen(function* () {
					return yield* step(
						"create",
						Effect.gen(function* () {
							yield* stage({
								entityId: "o-1",
								after: 0,
								facts: [{ type: "OrderCreated" }],
							});
							return { result: "o-1" };
						}),
					);
				}),
			{ version: "1", input: Schema.Undefined },
		);
		await go(base, triage, P, { agent: "sup", delegate: "billing" });
		await go(base, fulfil, Q, undefined);
		await go(base, triage, K, { agent: "billing", parent: P });
		await go(base, triage, C2, { agent: "sup" });
		await run(tick);
		await record(base, "Agent:billing", {
			type: "AgentRetired",
			by: "admin-2",
		});
		const own = async (id: string) => await cellOf(base, id);
		const sup = await run(base.load("Agent:sup"));
		const billing = await run(base.load("Agent:billing"));
		const { store, reads } = counting(base);
		const cells = await run(conditionsOf(store, [P, K, Q, C2]));
		const supDrawn = {
			id: "Agent:sup",
			facts: 1,
			last: {
				seq: 1,
				kind: "AgentConfigured",
				at: at(sup, 1),
				by: "admin-1",
			},
		};
		expect(cells).toStrictEqual([
			{
				...(await own(P)),
				entity: supDrawn,
				stages: ["configure", "turn-1-1", "delegate-1"],
				rolled: NO_COST,
			},
			{
				...(await own(K)),
				entity: {
					id: "Agent:billing",
					facts: 2,
					last: {
						seq: 2,
						kind: "AgentRetired",
						at: at(billing, 2),
						by: "admin-2",
					},
				},
				stages: ["configure", "task-1", "report"],
				parent: { id: P, step: "delegate-1" },
			},
			{ ...(await own(Q)), stages: ["create"] },
			{
				...(await own(C2)),
				entity: supDrawn,
				stages: ["configure", "turn-1-1"],
			},
		]);
		expect(cells[0]?.state).toBe("waiting");
		expect(cells[1]?.state).toBe("completed");
		expect(at(billing, 2)).not.toBe(at(billing, 1));
		expect(
			reads
				.filter((read) => !read.startsWith(`{"upTo":1} `))
				.map((read) =>
					read.startsWith(`{"upTo":`) ? `head ${read.split(" ")[1]}` : read,
				),
		).toEqual([
			`head ${P}`,
			`head ${K}`,
			`head ${Q}`,
			`head ${C2}`,
			"whole Agent:sup",
			"whole Agent:billing",
		]);
	});

	it("conditionsWith: a cell's read list ends with the entity its first step read, once, after its family; an entity a step only wrote is no part of it", async () => {
		const store = memoryStore();
		await record(store, "Agent:sup", {
			type: "AgentConfigured",
			id: "sup",
			by: "admin-1",
		});
		const P = "Order.triage:c-1";
		const K = `${P}~1`;
		const triage: Flow<Conversation, unknown, unknown> = flow(
			"Order.triage",
			(input) =>
				Effect.gen(function* () {
					yield* step(
						"configure",
						Effect.gen(function* () {
							yield* stage({
								entityId: `Note:${input.agent}`,
								facts: [{ type: "Noted" }],
							});
							return {
								result: input.agent,
								reads: [`Agent:${input.agent}`],
							};
						}),
					);
					if (input.parent === undefined)
						yield* step(
							"delegate",
							Effect.gen(function* () {
								yield* started(triage, K, { agent: "sup", parent: P });
								return { result: K };
							}),
							{ key: 1 },
						);
					return "done";
				}),
			{
				version: "1",
				input: Schema.Struct({
					agent: Schema.String,
					delegate: Schema.optional(Schema.String),
					parent: Schema.optional(Schema.String),
				}),
			},
		);
		await go(store, triage, P, { agent: "sup" });
		await go(store, triage, K, { agent: "sup", parent: P });
		const cells = await run(conditionsWith(store, [P, K]));
		expect(cells.flows).toStrictEqual(await run(conditionsOf(store, [P, K])));
		expect(cells.read).toEqual([
			[P, K, "Agent:sup"],
			[K, "Agent:sup"],
		]);
	});

	it("a closing segment: the next segment, whose first step reads nothing, has no entity and names the close that started it as its parent; the first segment's entity its own first step's", async () => {
		const store = memoryStore();
		await record(store, "Agent:sup", {
			type: "AgentConfigured",
			id: "sup",
			by: "admin-1",
		});
		const first = "Order.triage:c-1";
		const chat = flow(
			"Order.triage",
			(input) =>
				Effect.gen(function* () {
					yield* step(
						"configure",
						Effect.succeed(
							input.segment === 1
								? { result: "sup", reads: ["Agent:sup"] }
								: { result: "handed on" },
						),
					);
					if (input.segment >= 2) return "ended";
					return yield* step("close", continueAs({ segment: 2 }));
				}),
			{ version: "1", input: Schema.Struct({ segment: Schema.Number }) },
		);
		await go(store, chat, first, { segment: 1 });
		await go(store, chat, `${first}#2`, { segment: 1 });
		const [one, two] = await run(conditionsOf(store, [first, `${first}#2`]));
		expect(one?.entity?.id).toBe("Agent:sup");
		expect(one?.stages).toEqual(["configure", "close"]);
		expect(one !== undefined && "parent" in one).toBe(false);
		expect(two?.state).toBe("completed");
		expect(two !== undefined && "entity" in two).toBe(false);
		expect(two?.stages).toEqual(["configure"]);
		expect(two?.parent).toStrictEqual({ id: first, step: "close" });
	});

	it("the edges: two entities read, the first; a reads holding no string first, its first string; a later step's reads never the entity; an entity that is a flow, its own journal's last fact with no by; one never written, no facts and no last; a by that is no string, none; a rewound entity, its visible facts; a step_completed whose step is no string passed over in the stages; no completed step, none of the three keys; a circle of two, each the other's parent", async () => {
		const base = memoryStore();
		await record(base, "Agent:a", { type: "AgentConfigured", by: "admin-1" });
		await record(base, "Agent:b", { type: "AgentConfigured", by: "admin-1" });
		await record(base, "Agent:n", { type: "AgentConfigured", by: 42 });
		await record(base, "Agent:e", { type: "AgentConfigured", by: "" });
		await record(base, "Agent:r", { type: "AgentConfigured", by: "admin-1" });
		await record(base, "Agent:r", { type: "AgentRetired", by: "admin-2" });
		await run(rewind(base, "Agent:r", 1));
		const journal = (
			id: string,
			steps: ReadonlyArray<Record<string, unknown>>,
		) =>
			run(
				base.append([
					{
						entityId: id,
						after: 0,
						facts: [
							{ type: "flow_started", flow: "X.edge", input: {}, version: "1" },
							...steps.map((each) => ({
								type: "step_completed",
								result: null,
								worker: "w0",
								entities: [],
								...each,
							})),
						],
					},
				]),
			);
		await journal("X.edge:two", [{ step: "s", reads: ["Agent:a", "Agent:b"] }]);
		await journal("X.edge:odd", [{ step: "s", reads: [7, null, "Agent:b"] }]);
		await journal("X.edge:blank", [{ step: "s", reads: ["", "Agent:e"] }]);
		await journal("X.edge:late", [
			{ step: "s" },
			{ step: "t", reads: ["Agent:a"] },
		]);
		await journal("X.edge:flow", [{ step: "s", reads: ["X.edge:two"] }]);
		await journal("X.edge:ghost", [{ step: "s", reads: ["Agent:ghost"] }]);
		await journal("X.edge:numbered", [{ step: "s", reads: ["Agent:n"] }]);
		await journal("X.edge:rewound", [{ step: "s", reads: ["Agent:r"] }]);
		await journal("X.edge:unnamed", [{}, { step: 3 }, { step: "s" }]);
		await journal("X.edge:bare", []);
		await journal("X.edge:p", [{ step: "s", entities: ["X.edge:q"] }]);
		await journal("X.edge:q", [{ step: "t", entities: ["X.edge:p"] }]);
		const ids = [
			"X.edge:two",
			"X.edge:odd",
			"X.edge:blank",
			"X.edge:late",
			"X.edge:flow",
			"X.edge:ghost",
			"X.edge:numbered",
			"X.edge:rewound",
			"X.edge:unnamed",
			"X.edge:bare",
			"X.edge:p",
			"X.edge:q",
		];
		const { store, reads } = counting(base);
		const cells = new Map(
			(await run(conditionsOf(store, ids))).map((cell) => [cell.id, cell]),
		);
		const cell = (id: string) => {
			const found = cells.get(id);
			if (found === undefined) throw new Error(`no cell ${id}`);
			return found;
		};
		const keys = (id: string) =>
			["entity", "stages", "parent"].filter((key) => key in cell(id));
		expect(cell("X.edge:two").entity?.id).toBe("Agent:a");
		expect(cell("X.edge:odd").entity?.id).toBe("Agent:b");
		expect(cell("X.edge:blank").entity).toStrictEqual({
			id: "Agent:e",
			facts: 1,
			last: {
				seq: 1,
				kind: "AgentConfigured",
				at: at(await run(base.load("Agent:e")), 1),
			},
		});
		expect(keys("X.edge:late")).toEqual(["stages"]);
		expect(cell("X.edge:late").stages).toEqual(["s", "t"]);
		const two = await run(base.load("X.edge:two"));
		expect(cell("X.edge:flow").entity).toStrictEqual({
			id: "X.edge:two",
			facts: 2,
			last: { seq: 2, kind: "step_completed", at: at(two, 2) },
		});
		expect(cell("X.edge:ghost").entity).toStrictEqual({
			id: "Agent:ghost",
			facts: 0,
		});
		expect(cell("X.edge:numbered").entity?.last).toStrictEqual({
			seq: 1,
			kind: "AgentConfigured",
			at: at(await run(base.load("Agent:n")), 1),
		});
		expect(cell("X.edge:rewound").entity).toStrictEqual({
			id: "Agent:r",
			facts: 1,
			last: {
				seq: 1,
				kind: "AgentConfigured",
				at: at(await run(base.load("Agent:r")), 1),
				by: "admin-1",
			},
		});
		expect(cell("X.edge:unnamed").stages).toEqual(["s"]);
		expect(keys("X.edge:unnamed")).toEqual(["stages"]);
		expect(keys("X.edge:bare")).toEqual([]);
		expect(cell("X.edge:p").parent).toStrictEqual({
			id: "X.edge:q",
			step: "t",
		});
		expect(cell("X.edge:q").parent).toStrictEqual({
			id: "X.edge:p",
			step: "s",
		});
		expect(reads.filter((read) => read.endsWith(" X.edge:two"))).toHaveLength(
			1,
		);
	});
});

describe("the calls recorded with a missing count", () => {
	it("missingIn names a clamped count that is null, NaN or an infinity, input before output; a count clamped for another reason, a cost with no clamped, and no cost name none", () => {
		expect(missingIn({ clamped: { input: null, output: 5 } })).toEqual([
			"input",
		]);
		expect(missingIn({ clamped: { input: Number.NaN, output: 5 } })).toEqual([
			"input",
		]);
		expect(missingIn({ clamped: { input: 5, output: null } })).toEqual([
			"output",
		]);
		expect(missingIn({ clamped: { input: null, output: null } })).toEqual([
			"input",
			"output",
		]);
		expect(
			missingIn({
				clamped: { input: Number.POSITIVE_INFINITY, output: Number.NaN },
			}),
		).toEqual(["input", "output"]);
		expect(missingIn({ clamped: { input: -5, output: 2 } })).toEqual([]);
		expect(
			missingIn({ clamped: { input: 10, output: 2, cached: 50 } }),
		).toEqual([]);
		expect(missingIn({ model: "m", input: 1, output: 2 })).toEqual([]);
		expect(missingIn({ clamped: null })).toEqual([]);
		expect(missingIn(undefined)).toEqual([]);
		expect(missingIn(null)).toEqual([]);
	});

	it("on the memory store, three asks, one usage with no input, one negative, one sane: missingCountsOf reads one entry, the first ask's, its step, seq, model, answered, missing and answer", async () => {
		const model = scriptedModel(
			[
				{ text: "a", usage: { model: "m-2", input: Number.NaN, output: 5 } },
				{ text: "b", usage: { model: "m-2", input: -5, output: 2 } },
				{ text: "c", usage: { model: "m-2", input: 3, output: 2 } },
			],
			{ id: "m" },
		);
		const store = memoryStore();
		await run(
			runFlow(
				offer(
					flow(
						"A.three",
						() =>
							Effect.gen(function* () {
								for (const name of ["first", "second", "third"] as const) {
									yield* ask(name, model, { prompt: name, tools: [] });
								}
							}),
						{ version: "1", input: Schema.Struct({}) },
					),
					[],
				),
				{ store, id: "A.three:1", input: {}, worker: "w1" },
			),
		);
		const facts = await run(store.load("A.three:1"));
		const first = facts.find(
			(fact) => fact.kind === "step_completed" && fact.payload.step === "first",
		);
		expect(missingCountsOf(facts)).toStrictEqual([
			{
				flow: "A.three:1",
				step: "first",
				seq: first?.seq,
				model: "m",
				answered: "m-2",
				missing: ["input"],
				answer: "model_answered",
			},
		]);
		expect(first?.seq).toBe(3);
		expect(missingCountsOf([])).toEqual([]);
	});

	it("an entry names no answer for a step whose result holds no type, an embedding's, and reads the raw facts, a rewound step's among them", () => {
		const completed = (seq: number, result: unknown) => ({
			entityId: "A.embed:1",
			seq,
			kind: "step_completed",
			payload: {
				type: "step_completed",
				step: `embed-${seq}`,
				result,
				cost: {
					model: "e",
					reason: "the query",
					answered: "e",
					input: 0,
					output: 0,
					clamped: { input: null, output: 0 },
				},
			},
		});
		expect(
			missingCountsOf([
				completed(2, { embedded: 2 }),
				{
					entityId: "A.embed:1",
					seq: 3,
					kind: "rewound",
					payload: { type: "rewound", to: 1 },
				},
				completed(4, null),
			]),
		).toStrictEqual([
			{
				flow: "A.embed:1",
				step: "embed-2",
				seq: 2,
				model: "e",
				answered: "e",
				missing: ["input"],
			},
			{
				flow: "A.embed:1",
				step: "embed-4",
				seq: 4,
				model: "e",
				answered: "e",
				missing: ["input"],
			},
		]);
	});
});

describe("conditionsOf: a held flow ended from outside", () => {
	it("a held flow, then ended by endFlow, reads ended since the end, its error the end's, the worker its last step's as for any failed flow", async () => {
		const { store, tick } = ticking();
		const id = "Order.ended:1";
		const definition = flow(
			"Order.ended",
			() =>
				Effect.gen(function* () {
					yield* step("prepare", Effect.as(tick, { result: "ready" }));
					yield* waitFor("go");
				}),
			{
				version: "1",
				input: Schema.Struct({}),
				waits: { go: { answer: "anyone", payload: Schema.Unknown } },
			},
		);
		await run(
			Effect.exit(runFlow(definition, { store, id, input: {}, worker: "w0" })),
		);
		await run(
			store.append([
				{
					entityId: id,
					facts: [
						{ type: "run_failed", worker: "w1", error: "DefinitionDiffers" },
						{
							type: "flow_held",
							reason: "definition",
							failures: 1,
							error: "DefinitionDiffers",
							inbox: 0,
							worker: "w1",
						},
					],
				},
			]),
		);
		expect(await cellOf(store, id)).toMatchObject({ state: "held" });
		const ended = await run(
			endFlow(store, id, { by: "user:ops", reason: "wrong order" }),
		);
		expect(await cellOf(store, id)).toStrictEqual({
			flow: "Order.ended",
			id,
			state: "ended",
			since: ended.recordedAt.toISOString(),
			worker: "w0",
			error: "ended by user:ops: wrong order",
			cost: NO_COST,
		});
	});
});

describe("conditionsOf: the state is the row's", () => {
	it("read through a store whose journal load is one fact behind its row, a completed instance's cell is completed; an id no flow was started at has no cell", async () => {
		const { store, tick } = ticking();
		const id = "Order.two:behind";
		await run(runFlow(twoSteps(tick), { store, id, input: {}, worker: "w0" }));
		const behind: Store = {
			...store,
			load: (entityId, range) =>
				Effect.map(store.load(entityId, range), (facts) => facts.slice(0, -1)),
		};
		const cells = await run(
			conditionsOf(behind, [id, "Order.two:never-started"]),
		);
		expect(cells.map((cell) => [cell.id, cell.state])).toStrictEqual([
			[id, "completed"],
		]);
	});
});

describe("flowFactOf: a fact as a reader outside the engine reads it", () => {
	it("each kind a follower is shown, its fields checked: a start's cut, a step's result as recorded, its words and the one call it records", () => {
		const CASES: ReadonlyArray<
			readonly [string, Record<string, unknown>, unknown]
		> = [
			[
				"flow_started",
				{ flow: "Order.chat", by: "user:ada", input: {}, cut: ["find", 3] },
				{
					kind: "flow_started",
					flow: "Order.chat",
					by: "user:ada",
					cut: ["find"],
				},
			],
			[
				"flow_started",
				{ flow: "Order.chat", by: 7 },
				{ kind: "flow_started", flow: "Order.chat" },
			],
			["flow_started", { by: "user:ada" }, undefined],
			[
				"step_started",
				{ step: "create", worker: "w0" },
				{ kind: "step_started", step: "create" },
			],
			[
				"step_failed",
				{ step: "ship", error: "boom" },
				{ kind: "step_failed", step: "ship" },
			],
			["step_started", { step: 3 }, undefined],
			[
				"step_completed",
				{ step: "create", result: { said: { text: "Made." } } },
				{
					kind: "step_completed",
					step: "create",
					result: { said: { text: "Made." } },
					said: "Made.",
				},
			],
			[
				"step_completed",
				{ step: "page", result: "/o/1" },
				{ kind: "step_completed", step: "page", result: "/o/1" },
			],
			[
				"step_completed",
				{
					step: "turn-1",
					result: { type: "model_answered", text: "It ships." },
				},
				{
					kind: "step_completed",
					step: "turn-1",
					result: { type: "model_answered", text: "It ships." },
					said: "It ships.",
				},
			],
			[
				"step_completed",
				{ step: "turn-1", result: { type: "model_answered", text: "" } },
				{
					kind: "step_completed",
					step: "turn-1",
					result: { type: "model_answered", text: "" },
				},
			],
			[
				"step_completed",
				{
					step: "turn-2",
					result: {
						type: "tool_called",
						name: "navigate",
						input: {},
						output: { path: "/o/1" },
						said: { text: "Look." },
					},
				},
				{
					kind: "step_completed",
					step: "turn-2",
					result: {
						type: "tool_called",
						name: "navigate",
						input: {},
						output: { path: "/o/1" },
						said: { text: "Look." },
					},
					said: "Look.",
					call: { name: "navigate", ran: true, output: { path: "/o/1" } },
				},
			],
			[
				"step_completed",
				{
					step: "turn-3",
					result: {
						type: "tool_refused",
						name: "refund",
						reason: "no",
						next: "ask",
					},
				},
				{
					kind: "step_completed",
					step: "turn-3",
					result: {
						type: "tool_refused",
						name: "refund",
						reason: "no",
						next: "ask",
					},
					call: { name: "refund", ran: false },
				},
			],
			[
				"wait_ended",
				{ name: "message", signal: 1, by: "ada", payload: { text: "Where?" } },
				{ kind: "wait_ended", name: "message", payload: { text: "Where?" } },
			],
			[
				"step_completed",
				{ step: "a", refused: { reason: "no", next: "ask" } },
				{ kind: "step_completed", step: "a", refused: true },
			],
			[
				"step_completed",
				{ step: "a", result: { type: "ask_refused", reason: "budget" } },
				{
					kind: "step_completed",
					step: "a",
					refused: true,
					result: { type: "ask_refused", reason: "budget" },
				},
			],
			["wait_ended", { name: "pause" }, { kind: "wait_ended", name: "pause" }],
			["run_failed", { worker: "w0", error: "boom" }, undefined],
		];
		expect(
			CASES.map(([kind, payload]) =>
				flowFactOf({ kind, payload: { type: kind, ...payload } }),
			),
		).toStrictEqual(CASES.map(([, , read]) => read));
	});
});
