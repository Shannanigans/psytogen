import { Cause, Effect, Exit, Schema } from "effect";
import { describe, expect, it } from "vitest";
import { sentBy } from "../test/fixtures/callers.ts";
import { spentBy, spentOf } from "../test/fixtures/spent.ts";
import { HOLD_AFTER } from "./constants.js";
import { type Flow, flow, replay, runFlow, signal, step } from "./flow.js";
import { memoryStore } from "./memory.js";
import type { ModelReply } from "./model.js";
import { scriptedModel } from "./model.js";
import { flatRate } from "./rate.js";
import { failureFacts } from "./runner.js";
import type { Fact, Store } from "./store.js";
import { ask, askUntil, offer, priced, tool } from "./tool.js";

const Triage = Schema.Struct({
	priority: Schema.Literals(["low", "high"]),
	reason: Schema.String,
});

const FIT = '{"priority":"high","reason":"the order is late"}';
const VALUE = { priority: "high", reason: "the order is late" };
const ID = "f:triage-1";

const RATES = { scripted: flatRate({ input: 1, output: 1 }) };

const triage = (
	model: ReturnType<typeof scriptedModel>,
	shape: Schema.Codec<unknown, unknown, never, never> = Triage,
	after: Effect.Effect<unknown, string> = Effect.void,
	most?: number,
) =>
	flow(
		"triage",
		() =>
			Effect.gen(function* () {
				const answer = yield* ask("triage", model, {
					prompt: "Triage the order.",
					shape,
					...(most === undefined ? {} : { budget: { spent: 0, most } }),
				});
				yield* step("after", after.pipe(Effect.as({ result: null })));
				return answer.type === "model_answered" ? answer.value : null;
			}),
		{ version: "1", input: Schema.Undefined },
	);

const runOnce = <A, E>(
	definition: Flow<undefined, A, E>,
	store: Store,
	id: string = ID,
) =>
	Effect.runPromiseExit(
		runFlow(definition, { store, id, input: undefined, worker: "w1" }),
	);

const misfits = (usage: { model: string; input: number; output: number }) =>
	scriptedModel(
		Array.from({ length: HOLD_AFTER + 1 }, () => ({
			text: '{"priority":"urgent","reason":"the order is late"}',
			usage,
		})),
	);

const asWorker = async <A, E>(
	definition: Flow<undefined, A, E>,
	store: Store,
	id: string,
) => {
	for (let ran = 0; ran <= HOLD_AFTER; ran++) {
		const before = await Effect.runPromise(store.load(id));
		if (before.at(-1)?.kind === "flow_held") break;
		const exit = await runOnce(definition, store, id);
		if (Exit.isSuccess(exit)) break;
		const after = await Effect.runPromise(store.load(id));
		const failed = failureFacts(after, failureOf(exit), "w0", 0);
		await Effect.runPromise(store.append([{ entityId: id, facts: failed }]));
	}
	return Effect.runPromise(store.load(id));
};

const failureOf = (exit: Exit.Exit<unknown, unknown>): unknown =>
	Exit.isFailure(exit) ? Cause.squash(exit.cause) : undefined;

const answers = (facts: ReadonlyArray<Fact>) =>
	facts
		.filter((fact) => fact.kind === "step_completed")
		.filter((fact) => fact.payload.step === "triage")
		.map((fact) => ({
			result: fact.payload.result,
			cost: fact.payload.cost,
		}));

describe("an ask states the shape of its answer", () => {
	it("the request carries the shape's JSON Schema, the step records the text, the ask answers the decoded value, and a replay asks nothing", async () => {
		const model = scriptedModel([{ text: FIT }]);
		const store = memoryStore();
		const exit = await runOnce(triage(model), store);
		expect(Exit.isSuccess(exit) && exit.value).toEqual(VALUE);
		expect(model.calls[0]?.shape).toEqual({
			type: "object",
			properties: {
				priority: { type: "string", enum: ["low", "high"] },
				reason: { type: "string" },
			},
			required: ["priority", "reason"],
			additionalProperties: true,
		});
		expect(answers(await Effect.runPromise(store.load(ID)))).toEqual([
			{
				result: { type: "model_answered", text: FIT },
				cost: {
					model: "scripted",
					reason: "the one model given",
					answered: "scripted",
					at: expect.any(String),
					input: 0,
					output: 0,
				},
			},
		]);
		const replayed = await Effect.runPromise(
			replay(triage(model), { store, id: ID }),
		);
		expect(replayed.divergence).toBeUndefined();
		expect(model.calls).toHaveLength(1);
	});

	it.each([
		[
			'{"priority":"urgent","reason":"the order is late"}',
			'priority: Expected "low" | "high", given "urgent"',
		],
		[
			"High: the order is late.",
			'it is not JSON, given "High: the order is late."',
		],
		[
			`{"priority":"${"u".repeat(500)}","reason":[1,2,3]}`,
			`priority: Expected "low" | "high", given "${"u".repeat(39)}… (502 characters); reason: Expected string, given [1,2,3]`,
		],
		[
			`Sure. ${"x".repeat(500)}`,
			`it is not JSON, given "Sure. ${"x".repeat(33)}… (508 characters)`,
		],
	])(
		"an answer its shape does not read, %s, fails the ask in words naming what was given, bounded, records no answer, and the next run asks again",
		async (unfit, words) => {
			const usage = { model: "scripted", input: 3, output: 2 };
			const model = scriptedModel([{ text: unfit, usage }, { text: FIT }]);
			const store = memoryStore();
			const failure = failureOf(await runOnce(triage(model), store));
			expect((failure as { readonly _tag?: unknown })?._tag).toBe(
				"AnswerMisfit",
			);
			expect(String((failure as Error).message)).toBe(
				`ask triage: the answer of scripted does not read by its shape: ${words}; the call used 3 input and 2 output tokens; next: the flow's next run asks again; if the model keeps missing it, say the shape in the instructions or loosen it`,
			);
			expect(answers(await Effect.runPromise(store.load(ID)))).toEqual([]);
			const again = await runOnce(triage(model), store);
			expect(Exit.isSuccess(again) && again.value).toEqual(VALUE);
			expect(model.calls).toHaveLength(2);
		},
	);

	it("a recorded answer a changed shape no longer reads fails the next run in words, and nothing asks again", async () => {
		const model = scriptedModel([{ text: FIT }]);
		const store = memoryStore();
		const first = await runOnce(
			triage(model, Triage, Effect.fail("not yet")),
			store,
		);
		expect(failureOf(first)).toBe("not yet");
		const narrowed = Schema.Struct({
			priority: Schema.Literals(["low"]),
			reason: Schema.String,
		});
		const failure = failureOf(await runOnce(triage(model, narrowed), store));
		expect((failure as { readonly _tag?: unknown })?._tag).toBe("AnswerUnread");
		expect(String((failure as Error).message)).toBe(
			'ask triage: its recorded answer does not read by its shape: priority: Expected "low", given "high"; next: give the ask a shape that reads it and signal retry, or end the flow',
		);
		expect(model.calls).toHaveLength(1);
	});

	it("a shape that describes no object dies before the model is asked", async () => {
		const model = scriptedModel([{ text: '"high"' }]);
		const failure = failureOf(
			await runOnce(triage(model, Schema.String), memoryStore()),
		);
		expect(String((failure as Error).message)).toBe(
			'ask triage: its shape must describe an object, not "string"; next: give it a Schema.Struct',
		);
		expect(model.calls).toHaveLength(0);
	});

	it("askUntil states the shape on every turn: a turn of calls carries no value, the text its value", async () => {
		const lookup = tool({
			name: "lookup",
			description: "Looks up an order by its id.",
			input: Schema.Struct({ orderId: Schema.String }),
			run: () => Effect.succeed({ status: "late" }),
		});
		const script: ReadonlyArray<ModelReply> = [
			{ tool: { name: "lookup", input: { orderId: "o-1" } } },
			{ text: FIT },
		];
		const model = scriptedModel(script);
		const definition = offer(
			flow(
				"triage",
				() =>
					askUntil("turn", model, {
						prompt: "Triage order o-1.",
						tools: [lookup],
						turns: 3,
						shape: Triage,
					}),
				{ version: "1", input: Schema.Undefined },
			),
			[lookup],
		);
		const exit = await runOnce(definition, memoryStore());
		const turns = Exit.isSuccess(exit) ? exit.value : undefined;
		expect(turns?.ended).toBe("until");
		expect(turns?.answers.map((each) => each.type)).toEqual([
			"tool_called",
			"model_answered",
		]);
		expect("value" in (turns?.answers[0] ?? {})).toBe(false);
		const last = turns?.answers[1];
		expect(last?.type === "model_answered" && last.value).toEqual(VALUE);
		expect(model.calls.map((each) => each.shape?.type)).toEqual([
			"object",
			"object",
		]);
	});

	it("a misfit's call is recorded as answer_misfit with the cost an answer would record, so the next run's ask is refused for the flow's budget, or an agent's held budget, or the ask's own budget refused, before any call", async () => {
		const usage = { model: "scripted", input: 1000, output: 1000 };
		const misfitCost = {
			model: "scripted",
			reason: "the one model given",
			answered: "scripted",
			at: expect.any(String),
			input: 1000,
			output: 1000,
			credits: 0.002,
		};
		const cases = [
			[ID, priced(triage(misfits(usage)), { rates: RATES, budget: 0.001 })],
			[
				"agent:triager",
				priced(triage(misfits(usage)), { rates: RATES, budget: 0.001 }),
			],
			[
				ID,
				priced(triage(misfits(usage), Triage, Effect.void, 0.001), {
					rates: RATES,
				}),
			],
		] as const;
		const ends = [];
		for (const [id, definition] of cases) {
			const store = memoryStore();
			const facts = await asWorker(definition, store, id);
			expect(
				facts
					.filter((fact) => fact.kind === "answer_misfit")
					.map((fact) => fact.payload),
			).toEqual([{ type: "answer_misfit", step: "triage", cost: misfitCost }]);
			expect(
				facts.find((fact) => fact.kind === "run_failed")?.payload.error,
			).toBe(
				`ask triage: the answer of scripted does not read by its shape: priority: Expected "low" | "high", given "urgent"; the call used 1000 input and 1000 output tokens; next: the flow's next run asks again; if the model keeps missing it, say the shape in the instructions or loosen it`,
			);
			expect(spentOf(facts)).toBe(0.002);
			ends.push([
				answers(facts).map(({ result }) => result),
				facts.at(-1)?.kind,
			]);
		}
		expect(ends).toEqual([
			[
				[
					{
						type: "ask_refused",
						reason: "budget",
						spent: 0.002,
						budget: 0.001,
						next: "the flow has spent 0.002 of its budget of 0.001 credits; next: end the flow, or run it under a larger budget",
					},
				],
				"flow_completed",
			],
			[[], "flow_held"],
			[
				[
					{
						type: "ask_refused",
						reason: "budget",
						spent: 0.002,
						budget: 0.001,
						next: "the ask's own budget of 0.001 credits has spent 0.002; next: end the flow, or give the ask a larger budget",
					},
				],
				"flow_completed",
			],
		]);
	});

	it("with no budget the fifth misfit still holds the flow failures, each of the five calls recorded once, and a replay asks nothing and writes nothing", async () => {
		const model = misfits({ model: "scripted", input: 1000, output: 1000 });
		const definition = priced(triage(model), { rates: RATES });
		const store = memoryStore();
		const facts = await asWorker(definition, store, ID);
		expect(model.calls).toHaveLength(HOLD_AFTER);
		expect(facts.filter((fact) => fact.kind === "answer_misfit")).toHaveLength(
			HOLD_AFTER,
		);
		expect(spentOf(facts)).toBe(0.01);
		expect(facts.at(-1)?.payload).toMatchObject({
			type: "flow_held",
			reason: "failures",
			failures: HOLD_AFTER,
		});
		const replayed = await Effect.runPromise(
			replay(definition, { store, id: ID }),
		);
		expect(replayed.divergence).toBeUndefined();
		expect(model.calls).toHaveLength(HOLD_AFTER);
		expect(await Effect.runPromise(store.load(ID))).toHaveLength(facts.length);
	});

	it("a body that catches the misfit goes on, its call's cost recorded all the same", async () => {
		const model = misfits({ model: "scripted", input: 1000, output: 1000 });
		const caught = flow(
			"triage",
			() =>
				ask("triage", model, {
					prompt: "Triage the order.",
					shape: Triage,
				}).pipe(
					Effect.map((answer) => answer.type),
					Effect.catchTag("AnswerMisfit", () => Effect.succeed("missed")),
				),
			{ version: "1", input: Schema.Undefined },
		);
		const store = memoryStore();
		const exit = await runOnce(priced(caught, { rates: RATES }), store);
		expect(Exit.isSuccess(exit) && exit.value).toBe("missed");
		const facts = await Effect.runPromise(store.load(ID));
		expect(facts.map((fact) => fact.kind)).toEqual([
			"flow_started",
			"step_started",
			"answer_misfit",
			"step_failed",
			"flow_completed",
		]);
		expect(spentOf(facts)).toBe(0.002);
	});

	it("an agent held for its ask's own budget by a misfit is resumed with that ask's spend begun again: the call is made, and what is handed on is what the ask counted, the answer's cost alone", async () => {
		const usage = { model: "scripted", input: 1000, output: 1000 };
		const model = scriptedModel([
			{ text: '{"priority":"urgent","reason":"the order is late"}', usage },
			{ text: FIT, usage },
		]);
		const definition = priced(
			flow(
				"triage",
				() =>
					Effect.gen(function* () {
						yield* ask("triage", model, {
							prompt: "Triage the order.",
							shape: Triage,
							budget: { spent: 0, most: 0.002 },
						});
						return yield* spentBy("triage", 0);
					}),
				{
					version: "1",
					input: Schema.Undefined,
					waits: { retry: { answer: "anyone" } },
				},
			),
			{ rates: RATES },
		);
		const store = memoryStore();
		const id = "agent:triager";
		const held = await asWorker(definition, store, id);
		expect(held.at(-1)?.payload).toMatchObject({
			type: "flow_held",
			reason: "budget",
			step: "triage",
		});
		await Effect.runPromise(
			signal(store, definition, id, "retry", null).pipe(sentBy()),
		);
		const exit = await runOnce(definition, store, id);
		expect(Exit.isSuccess(exit) && exit.value).toBe(0.002);
		expect(model.calls).toHaveLength(2);
		expect(spentOf(await Effect.runPromise(store.load(id)))).toBe(0.004);
	});
});
