import { Effect, Fiber, Schema, Stream } from "effect";
import { describe, expect, it } from "vitest";
import { sentBy } from "../test/fixtures/callers.ts";
import type { Caller } from "./door.js";
import {
	flow,
	replay,
	runFlow,
	signal,
	step,
	Waiting,
	waitFor,
} from "./flow.js";
import { memoryStore } from "./memory.js";
import type { Model, ModelAnswer } from "./model.js";
import { SCRIPTED_CHUNK, SCRIPTED_USAGE, scriptedModel } from "./model.js";
import type { FlowEvent, Followers, ProgressEvent } from "./progress.js";
import { follow, followers } from "./progress.js";
import type { Fact, Store } from "./store.js";
import { rewind } from "./store.js";
import { ask } from "./tool.js";

const run = <A, E>(effect: Effect.Effect<A, E, Caller>) =>
	Effect.runPromise(effect.pipe(sentBy()));
const failing = <A, E>(effect: Effect.Effect<A, E, Caller>) =>
	Effect.runPromise(Effect.flip(effect).pipe(sentBy()));

const kinds = (facts: ReadonlyArray<Fact>) => facts.map((fact) => fact.kind);

const TWELVE = "Hello, world";

const askFlow = (model: Model<unknown>) =>
	flow("streamed", () => ask("answer", model, { prompt: "p", tools: [] }), {
		version: "1",
		input: Schema.Undefined,
	});

const recorded = (): { register: Followers; seen: Array<ProgressEvent> } => {
	const inner = followers();
	const seen: Array<ProgressEvent> = [];
	return {
		seen,
		register: {
			...inner,
			publish: (event) =>
				Effect.suspend(() => {
					seen.push(event);
					return inner.publish(event);
				}),
		},
	};
};

const until = (check: () => boolean) =>
	Effect.gen(function* () {
		while (!check()) yield* Effect.sleep("1 millis");
	});

const following = (store: Store, id: string, register: Followers) =>
	Effect.gen(function* () {
		const fiber = yield* Effect.forkChild(
			Stream.runCollect(follow(store, id, register)),
		);
		yield* until(() => register.flows().includes(id));
		return fiber;
	});

describe("the followers register", () => {
	it("allocates nothing for a flow id with no follower, and holds no entry after its last follower leaves", async () => {
		const register = followers();
		await run(register.publish({ flow: "f:x", step: "s", text: "lost" }));
		expect(register.flows()).toEqual([]);
		const got = await run(
			Effect.gen(function* () {
				const fiber = yield* Effect.forkChild(
					Stream.runCollect(register.follow("f:x").pipe(Stream.take(1))),
				);
				yield* until(() => register.flows().includes("f:x"));
				const during = register.flows();
				yield* register.publish({ flow: "f:x", step: "s", text: "a" });
				yield* register.publish({ flow: "f:y", step: "s", text: "other" });
				const events = yield* Fiber.join(fiber);
				return { during, events };
			}),
		);
		expect(got.during).toEqual(["f:x"]);
		expect(got.events).toEqual([{ type: "progress", step: "s", text: "a" }]);
		expect(register.flows()).toEqual([]);
	});

	it("after a flow completes and its follower ends, the register holds no entry", async () => {
		const store = memoryStore();
		const { register } = recorded();
		const model = scriptedModel([{ text: TWELVE }]);
		await run(
			Effect.gen(function* () {
				const fiber = yield* following(store, "f:s-0", register);
				yield* runFlow(askFlow(model), {
					store,
					id: "f:s-0",
					input: undefined,
					worker: "w1",
					followers: register,
				});
				yield* Fiber.join(fiber);
			}),
		);
		expect(register.flows()).toEqual([]);
	});
});

describe("a scripted model streaming through ask", () => {
	it("three chunks reach the follower in order, each naming the step, joined equal to the fact's result.text; the journal holds the four kinds of a step's run and no chunk", async () => {
		expect(SCRIPTED_CHUNK).toBe(4);
		const store = memoryStore();
		const { register, seen } = recorded();
		const model = scriptedModel([{ text: TWELVE }]);
		const events = await run(
			Effect.gen(function* () {
				const fiber = yield* following(store, "f:s-1", register);
				const result = yield* runFlow(askFlow(model), {
					store,
					id: "f:s-1",
					input: undefined,
					worker: "w1",
					followers: register,
				});
				expect(result).toEqual({ type: "model_answered", text: TWELVE });
				return yield* Fiber.join(fiber);
			}),
		);
		expect(seen).toEqual([
			{ flow: "f:s-1", step: "answer", text: "Hell" },
			{ flow: "f:s-1", step: "answer", text: "o, w" },
			{ flow: "f:s-1", step: "answer", text: "orld" },
		]);
		const progress = events.filter(
			(event): event is Extract<FlowEvent, { type: "progress" }> =>
				event.type === "progress",
		);
		expect(progress).toEqual([
			{ type: "progress", step: "answer", text: "Hell" },
			{ type: "progress", step: "answer", text: "o, w" },
			{ type: "progress", step: "answer", text: "orld" },
		]);
		const rows = await run(store.load("f:s-1"));
		expect(kinds(rows)).toEqual([
			"flow_started",
			"step_started",
			"step_completed",
			"flow_completed",
		]);
		const completed = rows.find((row) => row.kind === "step_completed");
		expect(completed?.payload.result).toEqual({
			type: "model_answered",
			text: progress.map((event) => event.text).join(""),
		});
		const facts = events.flatMap((event) =>
			event.type === "fact" ? [event.fact.seq] : [],
		);
		expect(facts).toEqual([1, 2, 3, 4]);
		expect(events.at(-1)).toMatchObject({
			type: "fact",
			fact: { kind: "flow_completed" },
		});
		expect(model.calls).toHaveLength(1);
	});

	it("a second run of the completed flow streams nothing and calls nothing", async () => {
		const store = memoryStore();
		const { register, seen } = recorded();
		const model = scriptedModel([{ text: TWELVE }]);
		const options = {
			store,
			id: "f:s-2",
			input: undefined,
			worker: "w1",
			followers: register,
		};
		await run(runFlow(askFlow(model), options));
		expect(seen).toHaveLength(3);
		seen.length = 0;
		const again = await run(runFlow(askFlow(model), options));
		expect(again).toEqual({ type: "model_answered", text: TWELVE });
		expect(seen).toEqual([]);
		expect(model.calls).toHaveLength(1);
	});

	it("a step found in the journal streams nothing: an ask recorded before a waitFor, resumed after its signal", async () => {
		const store = memoryStore();
		const { register, seen } = recorded();
		const model = scriptedModel([{ text: TWELVE }]);
		const definition = flow(
			"paused",
			() =>
				Effect.gen(function* () {
					const answer = yield* ask("answer", model, {
						prompt: "p",
						tools: [],
					});
					const go = yield* waitFor<string>("go");
					return { answer, go };
				}),
			{
				version: "1",
				input: Schema.Undefined,
				waits: { go: { answer: "anyone", payload: Schema.Unknown } },
			},
		);
		const options = {
			store,
			id: "f:s-3",
			input: undefined,
			worker: "w1",
			followers: register,
		};
		expect(await failing(runFlow(definition, options))).toBeInstanceOf(Waiting);
		expect(seen.map((event) => event.text)).toEqual(["Hell", "o, w", "orld"]);
		seen.length = 0;
		await run(signal(store, definition, "f:s-3", "go", "now"));
		expect(await run(runFlow(definition, options))).toEqual({
			answer: { type: "model_answered", text: TWELVE },
			go: "now",
		});
		expect(seen).toEqual([]);
		expect(model.calls).toHaveLength(1);
	});

	it("replay of the streamed journal: no divergence, no call", async () => {
		const store = memoryStore();
		const { register, seen } = recorded();
		const model = scriptedModel([{ text: TWELVE }]);
		await run(
			runFlow(askFlow(model), {
				store,
				id: "f:s-4",
				input: undefined,
				worker: "w1",
				followers: register,
			}),
		);
		seen.length = 0;
		const replayed = await run(replay(askFlow(model), { store, id: "f:s-4" }));
		expect(replayed).toEqual({ id: "f:s-4", divergence: undefined });
		expect(seen).toEqual([]);
		expect(model.calls).toHaveLength(1);
	});

	it("without followers, ask calls call even on a model with stream", async () => {
		const used: Array<string> = [];
		const answer: ModelAnswer = { text: TWELVE, usage: SCRIPTED_USAGE };
		const model: Model = {
			call: () =>
				Effect.sync(() => {
					used.push("call");
					return answer;
				}),
			stream: (_, emit) =>
				Effect.gen(function* () {
					used.push("stream");
					yield* emit(TWELVE);
					return answer;
				}),
		};
		const store = memoryStore();
		await run(
			runFlow(askFlow(model), {
				store,
				id: "f:s-5",
				input: undefined,
				worker: "w1",
			}),
		);
		expect(used).toEqual(["call"]);
		const { register } = recorded();
		await run(
			runFlow(askFlow(model), {
				store,
				id: "f:s-6",
				input: undefined,
				worker: "w1",
				followers: register,
			}),
		);
		expect(used).toEqual(["call", "stream"]);
	});

	it("a model failing after a chunk fails the step as call's failure would; the chunk stays sent", async () => {
		const model: Model<string> = {
			call: () => Effect.fail("cut"),
			stream: (_, emit) =>
				emit("par").pipe(Effect.andThen(Effect.fail("cut" as const))),
		};
		const store = memoryStore();
		const { register, seen } = recorded();
		const error = await failing(
			runFlow(askFlow(model), {
				store,
				id: "f:s-7",
				input: undefined,
				worker: "w1",
				followers: register,
			}),
		);
		expect(error).toBe("cut");
		expect(seen).toEqual([{ flow: "f:s-7", step: "answer", text: "par" }]);
		expect(kinds(await run(store.load("f:s-7")))).toEqual([
			"flow_started",
			"step_started",
			"answer_lost",
		]);
	});
});

describe("a follow ends when the flow has ended", () => {
	it("opened on a completed flow rewound below its end, it passes over the hidden end and ends at the end of the run that follows", async () => {
		const once = flow(
			"rewound",
			() => step("a", Effect.succeed({ result: 1 })),
			{
				version: "1",
				input: Schema.Undefined,
			},
		);
		const id = "f:r-1";
		const store = memoryStore();
		const options = { store, id, input: undefined, worker: "w1" };
		await run(runFlow(once, options));
		await run(rewind(store, id, 2));
		const followed = await run(
			Effect.gen(function* () {
				const fiber = yield* Effect.forkChild(
					Stream.runCollect(follow(store, id, followers())),
				);
				yield* Effect.sleep("20 millis");
				yield* runFlow(once, options);
				return yield* Fiber.join(fiber);
			}),
		);
		const seen = [...followed].flatMap((event) =>
			event.type === "fact" ? [event.fact.kind] : [],
		);
		expect(seen).toEqual([
			"flow_started",
			"step_started",
			"step_completed",
			"flow_completed",
			"rewound",
			"step_started",
			"step_completed",
			"flow_completed",
		]);
	});
});
