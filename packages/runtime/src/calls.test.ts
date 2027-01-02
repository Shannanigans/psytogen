import {
	ask,
	type Bound,
	callCost,
	type Fact,
	flatRate,
	flow,
	type Model,
	memoryStore,
	priced,
	runFlow,
	runService,
	type Store,
	StoreError,
	service,
	spend,
	step,
} from "@psytogen/flow";
import { Effect, Exit, Schema } from "effect";
import { afterEach, expect, test, vi } from "vitest";
import { recorded, useCallStore } from "./calls.js";

const BOUND: Bound = { adapter: "model.stub", model: "m-1" };
const RATE = flatRate({ input: 1, output: 0 });
const ADA = { source: "command", user: { id: "ada" } } as const;

const served = (answers: ReadonlyArray<string> = ["hi"]): Model => {
	let asked = 0;
	const call: Model["call"] = () =>
		recorded(
			Effect.sync(() => ({
				text: answers[Math.min(asked++, answers.length - 1)] as string,
				usage: { model: "m-1", input: 1_000_000, output: 0 },
			})),
			{ bound: BOUND, rate: RATE },
		);
	return {
		id: "quick",
		bound: BOUND,
		call,
		stream: (request) => call(request),
	};
};

const asking = (model: Model) =>
	Effect.orDie(
		model.call({ messages: [], tools: [] } as Parameters<Model["call"]>[0]),
	);

const watched = () => {
	const facts: Array<Fact> = [];
	const inner = memoryStore();
	const store: Store = {
		...inner,
		append: (writes, options) =>
			Effect.tap(inner.append(writes, options), (written) =>
				Effect.sync(() => facts.push(...written)),
			),
	};
	return {
		store,
		costs: () =>
			facts.flatMap(({ entityId, kind, payload }) =>
				payload.cost === undefined
					? []
					: [
							{
								of: entityId.replace(/^call:.*/, "call"),
								kind,
								service: payload.service,
								by: payload.by,
								credits: (payload.cost as { credits?: number }).credits,
							},
						],
			),
	};
};

afterEach(() => useCallStore(undefined));

test("a service run outside a flow records each model call it made, once, whoever asked by party id, whether it reports the cost, of two calls as one sum, of two of its three, says nothing of it, runs another service that asked or fails after; one that calls no model records nothing, and where nothing can be written its answer stands", async () => {
	const { store, costs } = watched();
	const run = (name: string, body: Effect.Effect<unknown, never, never>) =>
		Effect.runPromiseExit(
			runService(
				service({
					name,
					description: "Asks a model.",
					input: Schema.Struct({}),
					run: () => Effect.as(body, {}),
				}),
				{},
				ADA,
				store,
			),
		);
	const reporting = Effect.gen(function* () {
		const { usage } = yield* asking(served());
		yield* asking(served());
		yield* spend(
			callCost(
				{ ...usage, input: 2 * usage.input },
				{
					reason: "a search",
					at: new Date(),
					bound: BOUND,
					rates: { "m-1": RATE },
				},
			),
		);
	}) as Effect.Effect<unknown>;
	await run("reports", reporting);
	await run(
		"partly",
		Effect.gen(function* () {
			const { usage } = yield* asking(served());
			yield* asking(served());
			yield* asking(served());
			yield* spend({
				model: "m-1",
				answered: usage.model,
				reason: "two of three",
				input: 2 * usage.input,
				output: 0,
				credits: 2,
				at: new Date().toISOString(),
			});
		}) as Effect.Effect<unknown>,
	);
	await run("silent", asking(served()));
	const inner = service({
		name: "inner",
		description: "Asks a model.",
		input: Schema.Struct({}),
		run: () => Effect.as(asking(served()), {}),
	});
	await run("outer", Effect.orDie(runService(inner, {}, ADA, store)));
	const failed = await run(
		"fails",
		Effect.andThen(asking(served()), Effect.die("later")),
	);
	expect(Exit.isFailure(failed)).toBe(true);
	await run("idle", Effect.void);
	expect(costs()).toEqual(
		[
			["reports", 2],
			["partly", 1],
			["partly", 2],
			["silent", 1],
			["outer", 1],
			["fails", 1],
		].map(([service, credits]) => ({
			of: "call",
			kind: "model_called",
			service,
			by: "user:ada",
			credits,
		})),
	);
	const full = {
		...store,
		append: () => Effect.fail(new StoreError({ cause: "no room" })),
	};
	expect(
		await Effect.runPromise(
			runService(
				service({
					name: "asks",
					description: "Asks a model.",
					input: Schema.Struct({}),
					run: () => Effect.as(asking(served()), { said: "hi" }),
				}),
				{},
				ADA,
				full,
			),
		),
	).toEqual({ said: "hi" });
});

test("in a flow a call is recorded once by the step that made it: an ask's answer, an answer that fitted no output and the one after it, a step's own call it reports nothing of, one of a service a step runs itself, and, on a stream of its own, one that answers after its step ended", async () => {
	const { store, costs } = watched();
	useCallStore(store);
	const model = served(["hi"]);
	const fitting = served(["not json", '{"n":1}']);
	const ASKS = service({
		name: "asks",
		description: "Asks a model.",
		input: Schema.Struct({}),
		run: () => Effect.as(asking(model), {}),
	});
	const asks = priced(
		flow(
			"Probe.asks",
			() =>
				Effect.gen(function* () {
					yield* ask("plain", model, { prompt: "p" });
					yield* ask("fits", fitting, {
						prompt: "p",
						shape: Schema.Struct({ n: Schema.Number }),
					});
					yield* step("own", Effect.as(asking(model), { result: 1 }));
					yield* step(
						"leaves",
						Effect.as(
							Effect.forkDetach(Effect.delay(asking(model), "20 millis")),
							{ result: 1 },
						),
					);
					yield* step(
						"within",
						Effect.as(Effect.orDie(runService(ASKS, {}, ADA, store)), {
							result: 1,
						}),
					);
					return "done";
				}),
			{ version: "1", input: Schema.Struct({}) },
		),
		{ rates: { quick: RATE } },
	);
	const run = runFlow(asks, {
		store,
		id: "Probe.asks:1",
		input: {},
		worker: "w",
	});
	await Effect.runPromiseExit(run);
	await Effect.runPromise(run);
	await vi.waitFor(() => expect(costs()).toHaveLength(6));
	expect(costs().map(({ of, kind, credits }) => [of, kind, credits])).toEqual([
		["Probe.asks:1", "step_completed", 1],
		["Probe.asks:1", "answer_misfit", 1],
		["Probe.asks:1", "step_completed", 1],
		["Probe.asks:1", "answer_lost", 1],
		["Probe.asks:1", "answer_lost", 1],
		["call", "model_called", 1],
	]);
});
