import { Cause, Data, Effect, Exit, Schema } from "effect";
import { describe, expect, it } from "vitest";
import { HOLD_AFTER } from "./constants.js";
import { type Flow, flow, replay, runFlow } from "./flow.js";
import { memoryStore } from "./memory.js";
import {
	boundedWords,
	fallback,
	type Model,
	ModelUnavailable,
	routed,
	scriptedModel,
} from "./model.js";
import { Progress, type ProgressEvent } from "./progress.js";
import { flatRate } from "./rate.js";
import { failureFacts } from "./runner.js";
import type { Fact, Store } from "./store.js";
import { ask, priced } from "./tool.js";

class BadRequest extends Data.TaggedError("ModelCallFailed")<{
	readonly reason: string;
}> {}

const ID = "f:reply-1";

const RATES = {
	primary: flatRate({ input: 1, output: 1 }),
	steady: flatRate({ input: 2, output: 4 }),
	last: flatRate({ input: 3, output: 3 }),
};

const usage = { model: "gemini-steady-001", input: 1000, output: 500 };

const failing = (
	error: unknown,
): Model<unknown> & { readonly calls: () => number } => {
	let calls = 0;
	return {
		id: "primary",
		calls: () => calls,
		call: () =>
			Effect.suspend(() => {
				calls += 1;
				return Effect.fail(error);
			}),
	};
};

const down = (reason = "AI_APICallError: Service Unavailable") =>
	new ModelUnavailable({ reason });

const replying = (
	model: Model<unknown>,
	options: { readonly shape?: Schema.Codec<unknown, unknown> } = {},
) =>
	priced(
		flow(
			"reply",
			() =>
				Effect.gen(function* () {
					const answer = yield* ask("reply", model, {
						prompt: "Say hello.",
						...(options.shape === undefined ? {} : { shape: options.shape }),
					});
					return answer.type === "model_answered" ? answer.text : answer;
				}),
			{ version: "1", input: Schema.Undefined },
		),
		{ rates: RATES },
	);

const runOnce = <A, E>(definition: Flow<undefined, A, E>, store: Store) =>
	Effect.runPromiseExit(
		runFlow(definition, { store, id: ID, input: undefined, worker: "w1" }),
	);

const completed = (facts: ReadonlyArray<Fact>) =>
	facts
		.filter((fact) => fact.kind === "step_completed")
		.filter((fact) => fact.payload.step === "reply")
		.map((fact) => ({ result: fact.payload.result, cost: fact.payload.cost }));

describe("a model's fallback", () => {
	it("a call the first model fails unavailable is answered by the next, priced by its own rate, the failed one recorded beside it; a replay and a second run ask nothing", async () => {
		const primary = failing(down());
		const steady = scriptedModel([{ text: "hello", usage }], { id: "steady" });
		const model = routed({
			models: { primary: fallback(primary, "steady"), steady },
		});
		const store = memoryStore();
		const exit = await runOnce(replying(model), store);
		expect(Exit.isSuccess(exit) ? exit.value : Cause.pretty(exit.cause)).toBe(
			"hello",
		);
		const facts = await Effect.runPromise(store.load(ID));
		expect(completed(facts)).toStrictEqual([
			{
				result: { type: "model_answered", text: "hello" },
				cost: {
					model: "steady",
					reason: "the first model",
					answered: "gemini-steady-001",
					at: expect.any(String),
					input: 1000,
					output: 500,
					credits: 0.004,
					failed: [
						{
							model: "primary",
							failure: "AI_APICallError: Service Unavailable",
						},
					],
				},
			},
		]);
		const replayed = await Effect.runPromise(
			replay(replying(model), { store, id: ID }),
		);
		expect(replayed.divergence).toBeUndefined();
		await runOnce(replying(model), store);
		expect([primary.calls(), steady.calls.length]).toEqual([1, 1]);
	});

	it("the first answering records no failed, its cost as before", async () => {
		const primary = scriptedModel([{ text: "hi", usage }], { id: "primary" });
		const steady = scriptedModel([], { id: "steady" });
		const model = routed({
			models: { primary: fallback(primary, "steady"), steady },
		});
		const store = memoryStore();
		await runOnce(replying(model), store);
		expect(completed(await Effect.runPromise(store.load(ID)))).toStrictEqual([
			{
				result: { type: "model_answered", text: "hi" },
				cost: {
					model: "primary",
					reason: "the first model",
					answered: "gemini-steady-001",
					at: expect.any(String),
					input: 1000,
					output: 500,
					credits: 0.0015,
				},
			},
		]);
	});

	it("a failure that is not unavailability, and a misfit of a stated shape, fall back to nothing", async () => {
		const refused = failing(new BadRequest({ reason: "400 Bad Request" }));
		const steady = scriptedModel([], { id: "steady" });
		const bad = await runOnce(
			replying(
				routed({ models: { primary: fallback(refused, "steady"), steady } }),
			),
			memoryStore(),
		);
		expect(Exit.isFailure(bad) && Cause.squash(bad.cause)).toBeInstanceOf(
			BadRequest,
		);
		const misfit = scriptedModel([{ text: "not json" }], { id: "primary" });
		const shaped = await runOnce(
			replying(
				routed({ models: { primary: fallback(misfit, "steady"), steady } }),
				{ shape: Schema.Struct({ greeting: Schema.String }) },
			),
			memoryStore(),
		);
		expect(
			Exit.isFailure(shaped) &&
				(Cause.squash(shaped.cause) as { readonly _tag?: string })._tag,
		).toBe("AnswerMisfit");
		expect(steady.calls).toHaveLength(0);
	});

	it("every model unavailable fails the step naming each and its words in order, each cut at 200 characters and one its adapter cut kept as it was, and records nothing; each run puts the call to every model again, and the fifth holds the flow", async () => {
		const primary = failing(down(boundedWords("y".repeat(5000))));
		const last = failing(down("x".repeat(201)));
		const model = routed({
			models: { primary: fallback(primary, "last"), last },
		});
		const store = memoryStore();
		for (let ran = 0; ran < HOLD_AFTER; ran++) {
			const exit = await runOnce(replying(model), store);
			const failure = Exit.isFailure(exit)
				? Cause.squash(exit.cause)
				: undefined;
			expect(failure).toStrictEqual(
				down(
					`each model is unavailable: primary: ${"y".repeat(200)}… (5000 characters); last: ${"x".repeat(200)}… (201 characters)`,
				),
			);
			const after = await Effect.runPromise(store.load(ID));
			await Effect.runPromise(
				store.append([
					{ entityId: ID, facts: failureFacts(after, failure, "w0", 0) },
				]),
			);
		}
		const facts = await Effect.runPromise(store.load(ID));
		expect(completed(facts)).toEqual([]);
		expect([primary.calls(), last.calls()]).toEqual([HOLD_AFTER, HOLD_AFTER]);
		expect(facts.at(-1)?.payload).toMatchObject({
			type: "flow_held",
			reason: "failures",
		});
	});

	it("a model the call may fall back to that the rates do not price is refused before any call", async () => {
		const primary = failing(down());
		const extra = scriptedModel([], { id: "extra" });
		const store = memoryStore();
		const exit = await runOnce(
			replying(
				routed({ models: { primary: fallback(primary, "extra"), extra } }),
			),
			store,
		);
		expect(Exit.isSuccess(exit) ? exit.value : exit).toMatchObject({
			type: "ask_refused",
			reason: "unpriced",
			model: "extra",
		});
		expect(primary.calls()).toBe(0);
	});

	const streaming = (
		pieces: ReadonlyArray<string>,
		error: ModelUnavailable,
	): Model<unknown> => ({
		id: "primary",
		call: () => Effect.fail(error),
		stream: (_request, emit) =>
			Effect.forEach(pieces, emit).pipe(Effect.andThen(Effect.fail(error))),
	});

	const followed = async (model: Model<unknown>) => {
		const seen: Array<ProgressEvent> = [];
		const exit = await Effect.runPromiseExit(
			runFlow(replying(model), {
				store: memoryStore(),
				id: ID,
				input: undefined,
				worker: "w1",
			}).pipe(
				Effect.provideService(Progress, (event) =>
					Effect.sync(() => {
						seen.push(event);
					}),
				),
			),
		);
		return { exit, seen };
	};

	it("streamed to a sink, a model unavailable before its first piece falls back, the next model's pieces each told under the ask's step", async () => {
		const steady = scriptedModel([{ text: "hello there", usage }], {
			id: "steady",
		});
		const { exit, seen } = await followed(
			routed({
				models: {
					primary: fallback(streaming([], down()), "steady"),
					steady,
				},
			}),
		);
		expect(Exit.isSuccess(exit)).toBe(true);
		expect(seen.map((each) => each.text).join("")).toBe("hello there");
		expect(new Set(seen.map((each) => each.step))).toEqual(new Set(["reply"]));
	});

	it("a model that streamed a piece and then is unavailable does not fall back: the step fails with its failure, the piece told stays told", async () => {
		const steady = scriptedModel([], { id: "steady" });
		const { exit, seen } = await followed(
			routed({
				models: {
					primary: fallback(streaming(["Hello fr"], down("cut off")), "steady"),
					steady,
				},
			}),
		);
		expect(Exit.isFailure(exit) && Cause.squash(exit.cause)).toStrictEqual(
			down("cut off"),
		);
		expect(seen.map((each) => each.text)).toEqual(["Hello fr"]);
		expect(steady.calls).toHaveLength(0);
	});

	it("a routed model's call outside an ask falls back alike", async () => {
		const primary = failing(down());
		const steady = scriptedModel([{ text: "hello" }], { id: "steady" });
		const answer = await Effect.runPromise(
			routed({
				models: { primary: fallback(primary, "steady"), steady },
			}).call({ messages: [{ role: "user", text: "hi" }], tools: [] }),
		);
		expect(answer).toMatchObject({ text: "hello" });
	});

	it("a fallback is refused where it is stated: no name, a name twice, a model falling back already, one the routed model does not hold, itself, or one falling back itself; a lone model's dies at its ask; a model's getters are kept", async () => {
		const one = scriptedModel([], { id: "one" });
		let source = "development";
		const chained = fallback(
			{
				get id() {
					return source;
				},
				call: one.call,
			},
			"two",
		);
		source = "google";
		expect([chained.id, chained.fallback]).toStrictEqual(["google", ["two"]]);
		expect(() => fallback(chained, "three")).toThrow(
			"fallback: the model already falls back to two; next: name every model it falls back to in one fallback",
		);
		expect(() => fallback(one)).toThrow(
			"fallback: it names no model; next: name the models that answer, in order, when this one is unavailable",
		);
		expect(() => fallback(one, "two", "two")).toThrow(
			"fallback: it names two twice; next: name each model once",
		);
		expect(() =>
			routed({ models: { one: fallback(one, "three"), two: one } }),
		).toThrow(
			"routed: one falls back to three, which is not among its models (one, two); next: name one of them",
		);
		expect(() => routed({ models: { one: fallback(one, "one") } })).toThrow(
			"routed: one falls back to one, itself; next: name another of its models",
		);
		expect(() =>
			routed({
				models: {
					one: fallback(one, "two"),
					two: fallback(one, "three"),
					three: one,
				},
			}),
		).toThrow(
			"routed: one falls back to two, which falls back itself; next: name every model one falls back to in its own fallback",
		);
		const lone = await Effect.runPromiseExit(
			runFlow(replying(fallback(one, "two")), {
				store: memoryStore(),
				id: ID,
				input: undefined,
				worker: "w1",
			}),
		);
		expect(Exit.isFailure(lone) && Cause.pretty(lone.cause)).toContain(
			"ask reply: its model falls back to two, names only a routed model's models hold; next: route it with those models",
		);
	});
});
