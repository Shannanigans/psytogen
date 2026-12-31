import { Cause, Effect, Exit, Schema } from "effect";
import { describe, expect, it } from "vitest";
import { missingCountsOf } from "./condition.js";
import { type Flow, flow, replay, runFlow, step } from "./flow.js";
import { lifecycleOf } from "./lifecycle.js";
import { memoryStore } from "./memory.js";
import {
	fallback,
	type Model,
	ModelUnavailable,
	routed,
	scriptedModel,
	UsageSoFar,
} from "./model.js";
import type { Followers } from "./progress.js";
import { flatRate } from "./rate.js";
import { failureFacts } from "./runner.js";
import { inStep, service, spend } from "./service.js";
import { StaleWrite, type Store, StoreError } from "./store.js";
import { ask, priced } from "./tool.js";

const ID = "f:lost-1";
const USAGE = { model: "scripted", input: 1000, output: 1000 };
const RATES = {
	scripted: flatRate({ input: 1, output: 1 }),
	steady: flatRate({ input: 1, output: 1 }),
};
const COST = {
	model: "scripted",
	reason: "the one model given",
	answered: "scripted",
	at: expect.any(String),
	input: 1000,
	output: 1000,
	credits: 0.002,
};
const PRICED = { ...COST, at: "2026-12-01T00:00:00.000Z" };
const LOST = { type: "answer_lost", step: "a", cost: COST };

const asking = (model: Model<unknown>, budget?: number) =>
	priced(
		flow("asking", () => ask("a", model, { prompt: "hello" }), {
			version: "1",
			input: Schema.Undefined,
		}),
		{ rates: RATES, ...(budget === undefined ? {} : { budget }) },
	);

const answering = (times = 1) =>
	scriptedModel(
		Array.from({ length: times }, () => ({ text: "hi", usage: USAGE })),
	);

const followers = { publish: () => Effect.void } as unknown as Followers;

const run = <A, E>(
	definition: Flow<undefined, A, E>,
	store: Store,
	worker = "w1",
) =>
	Effect.runPromiseExit(
		runFlow(definition, {
			store,
			id: ID,
			input: undefined,
			worker,
			followers,
		}),
	);

const failureOf = (exit: Exit.Exit<unknown, unknown>): unknown =>
	Exit.isFailure(exit) ? Cause.squash(exit.cause) : undefined;

const costs = async (store: Store) =>
	(await Effect.runPromise(store.load(ID)))
		.filter((fact) => "cost" in fact.payload)
		.map((fact) => fact.payload);

const committing = (
	store: Store,
	answer: (append: ReturnType<Store["append"]>) => ReturnType<Store["append"]>,
): Store => {
	let met = false;
	return {
		...store,
		append: (writes, options) => {
			const commits = writes.some(({ facts }) =>
				facts.some((fact) => fact.type === "step_completed"),
			);
			if (!commits || met) return store.append(writes, options);
			met = true;
			return answer(store.append(writes, options));
		},
	};
};

const DOWN = Effect.fail(new StoreError({ cause: new Error("down") }));

describe("a billed call whose answer its step did not record", () => {
	it("a commit the store refuses leaves the call's cost, the retry's beside it, and a replay writes nothing", async () => {
		const held = memoryStore();
		const store = committing(held, () => DOWN);
		const model = answering(2);
		const first = await run(asking(model), store);
		expect(String((failureOf(first) as StoreError).cause)).toContain(
			"output tokens) is recorded",
		);
		expect(await costs(held)).toEqual([LOST]);
		expect(Exit.isSuccess(await run(asking(model), store))).toBe(true);
		const facts = await Effect.runPromise(held.load(ID));
		expect(await costs(held)).toMatchObject([
			LOST,
			{ type: "step_completed", cost: COST },
		]);
		const replayed = await Effect.runPromise(
			replay(asking(model), { store: held, id: ID }),
		);
		expect(replayed.divergence).toBeUndefined();
		expect(await Effect.runPromise(held.load(ID))).toEqual(facts);
	});

	it("a commit that landed though the store failed is counted once", async () => {
		const held = memoryStore();
		const store = committing(held, (append) => Effect.andThen(append, DOWN));
		expect(Exit.isFailure(await run(asking(answering()), store))).toBe(true);
		expect(await costs(held)).toMatchObject([{ type: "step_completed" }]);
	});

	it("a holder fenced out records its own call after what the other recorded, and past the flow's end", async () => {
		const store = memoryStore();
		const scripted = answering();
		const overtaken: Model = {
			id: "scripted",
			call: (request) =>
				Effect.promise(() => run(asking(answering()), store, "w2")).pipe(
					Effect.andThen(scripted.call(request)),
				),
		};
		const exit = await run(asking(overtaken), store);
		expect(failureOf(exit)).toBeInstanceOf(StaleWrite);
		expect(await costs(store)).toMatchObject([
			{ type: "step_completed", worker: "w2", cost: COST },
			LOST,
		]);
		const kinds = (await Effect.runPromise(store.load(ID))).map((f) => f.kind);
		expect(kinds.slice(-2)).toEqual(["flow_completed", "answer_lost"]);
	});

	it("a lost cost landing under a running step does not refuse its commit", async () => {
		const store = memoryStore();
		const scripted = answering();
		const beside: Model = {
			id: "scripted",
			call: (request) =>
				Effect.orDie(
					store.append([{ entityId: ID, facts: [{ ...LOST, cost: PRICED }] }]),
				).pipe(Effect.andThen(scripted.call(request))),
		};
		expect(Exit.isSuccess(await run(asking(beside), store))).toBe(true);
		expect(await costs(store)).toMatchObject([LOST, { cost: COST }]);
	});

	it("a holder fenced out whose answer misfits leaves answer_lost, the one kind that fences out nobody", async () => {
		const store = memoryStore();
		const scripted = answering();
		const overtaken: Model = {
			id: "scripted",
			call: (request) =>
				Effect.orDie(
					store.append([
						{
							entityId: ID,
							facts: [{ type: "step_started", step: "a", worker: "w2" }],
						},
					]),
				).pipe(Effect.andThen(scripted.call(request))),
		};
		const shaped = flow(
			"asking",
			() =>
				ask("a", overtaken, {
					prompt: "hello",
					shape: Schema.Struct({ n: Schema.Number }),
				}),
			{ version: "1", input: Schema.Undefined },
		);
		expect(Exit.isFailure(await run(shaped, store))).toBe(true);
		expect(await costs(store)).toMatchObject([{ type: "answer_lost" }]);
	});

	it("moves no flow: one failing stays failing, and its fifth failed run holds it", () => {
		const at = (type: string, seq: number) => ({
			entityId: ID,
			seq,
			kind: type,
			payload: { type, step: "a", cost: COST },
			recordedAt: new Date(seq),
			version: 1,
		});
		const failed = Array.from({ length: 4 }, (_, k) => [
			at("step_started", 3 * k + 2),
			at("run_failed", 3 * k + 3),
			at("answer_lost", 3 * k + 4),
		]).flat();
		const journal = [at("flow_started", 1), ...failed];
		expect(lifecycleOf(journal)).toMatchObject({
			state: "failing",
			failures: 4,
		});
		expect(
			failureFacts(journal, new Error("cut"), "w1", 0).map(({ type }) => type),
		).toEqual(["run_failed", "flow_held"]);
	});

	it("a service that spent and then refused leaves the cost, its step failed or answering all the same", async () => {
		const spent = service({
			name: "spent",
			description: "Spends, then refuses.",
			input: Schema.Struct({}),
			run: () =>
				Effect.andThen(
					spend(PRICED),
					Effect.fail({ reason: "no", next: "stop" }),
				),
		});
		const refusing = flow("refusing", () => step("a", inStep(spent, {})), {
			version: "1",
			input: Schema.Undefined,
		});
		const caught = flow(
			"caught",
			() =>
				step(
					"a",
					Effect.catch(inStep(spent, {}), () =>
						Effect.succeed({ result: "none" }),
					),
				),
			{ version: "1", input: Schema.Undefined },
		);
		const store = memoryStore();
		expect(Exit.isFailure(await run(refusing, store))).toBe(true);
		expect(await costs(store)).toEqual([LOST]);
		const other = memoryStore();
		expect(Exit.isSuccess(await run(caught, other))).toBe(true);
		expect(await costs(other)).toEqual([LOST]);
	});

	const used = (usage: typeof USAGE) =>
		Effect.map(UsageSoFar, (tell) => tell(usage));

	const streaming = <E>(
		end: Effect.Effect<never, E>,
		usage?: typeof USAGE,
	): Model<E> => ({
		id: "scripted",
		call: () => Effect.die("unused"),
		stream: (_, emit) =>
			Effect.andThen(
				usage === undefined
					? emit("par")
					: used({ ...usage, output: 1 }).pipe(
							Effect.andThen(used(usage)),
							Effect.andThen(emit("par")),
						),
				end,
			),
	});

	const breaking = (usage?: typeof USAGE) =>
		streaming(Effect.fail(new Error("cut")), usage);

	it("a broken stream records the counts reported, and with none says none was, inventing no number", async () => {
		const known = memoryStore();
		await run(asking(breaking(USAGE)), known);
		expect(await costs(known)).toEqual([LOST]);
		const unknown = memoryStore();
		await run(asking(breaking()), unknown);
		expect(await costs(unknown)).toEqual([
			{
				...LOST,
				cost: {
					...COST,
					input: 0,
					output: 0,
					credits: 0,
					clamped: { input: null, output: null },
				},
			},
		]);
		expect(
			missingCountsOf(await Effect.runPromise(unknown.load(ID))),
		).toMatchObject([{ step: "a", missing: ["input", "output"] }]);
	});

	it("a stream its step's timeout cut records the last counts reported, and with none says none was", async () => {
		const cut = async (usage?: typeof USAGE) => {
			const definition = priced(
				flow(
					"cut",
					() =>
						ask("a", streaming(Effect.never, usage), {
							prompt: "hello",
							timeout: "10 millis",
						}),
					{ version: "1", input: Schema.Undefined },
				),
				{ rates: RATES },
			);
			const store = memoryStore();
			expect(Exit.isFailure(await run(definition, store))).toBe(true);
			return costs(store);
		};
		expect(await cut(USAGE)).toEqual([LOST]);
		expect(await cut()).toMatchObject([
			{ type: "answer_lost", cost: { clamped: { input: null } } },
		]);
	});

	it("failing in a loop stops at the budget", async () => {
		const store = memoryStore();
		const definition = asking(breaking(USAGE), 0.004);
		await run(definition, store);
		await run(definition, store);
		const third = await run(definition, store);
		expect(Exit.isSuccess(third) && third.value).toMatchObject({
			type: "ask_refused",
			reason: "budget",
			spent: 0.004,
		});
	});

	it("a billed failure its fallback answered is recorded beside the answer", async () => {
		const store = memoryStore();
		const first: Model<ModelUnavailable> = {
			id: "scripted",
			call: () =>
				Effect.andThen(
					used(USAGE),
					Effect.fail(new ModelUnavailable({ reason: "busy" })),
				),
		};
		const steady = scriptedModel([{ text: "hi", usage: USAGE }], {
			id: "steady",
		});
		const model = routed({
			models: { scripted: fallback(first, "steady"), steady },
			rule: () => ({ model: "scripted", reason: "the one model given" }),
		});
		expect(Exit.isSuccess(await run(asking(model), store))).toBe(true);
		expect(await costs(store)).toMatchObject([
			LOST,
			{ type: "step_completed", cost: { model: "steady" } },
		]);
	});
});
