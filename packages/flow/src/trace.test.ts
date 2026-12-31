import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { Effect, Schema } from "effect";
import { describe, expect, it } from "vitest";
import { sentBy } from "../test/fixtures/callers.ts";
import { meteredFlow, supportFlow } from "../test/fixtures/flows/tools.ts";
import { family } from "./condition.js";
import type { Caller } from "./door.js";
import { stage } from "./door.js";
import type { Flow } from "./flow.js";
import {
	endFlow,
	flow,
	guard,
	pause,
	reportTo,
	runFlow,
	signal,
	started,
	step,
	wait,
	waitFor,
} from "./flow.js";
import { inboxOf } from "./id.js";
import { memoryStore } from "./memory.js";
import { scriptedModel } from "./model.js";
import { flatRate, rates } from "./rate.js";
import type { Fact, Store } from "./store.js";
import { rewind } from "./store.js";
import { ask, offer, priced, tool } from "./tool.js";
import type { OtlpTraces, Span, Trace } from "./trace.js";
import {
	otlpProblems,
	toOtlp,
	trace,
	traceOf,
	traceProblems,
} from "./trace.js";

const run = <A, E>(effect: Effect.Effect<A, E, Caller>) =>
	Effect.runPromise(effect.pipe(sentBy()));

const endIn = async (store: Store, id: string) => {
	const [row] = await run(store.rows([id]));
	return row?.life.state === "ended" ? row.life.end.seq : undefined;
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

const field = (rows: ReadonlyArray<Fact>, seq: number, key: string) =>
	rows.find((f) => f.seq === seq)?.payload[key];

const cut = <A, E>(effect: Effect.Effect<A, E>) =>
	run(Effect.exit(Effect.timeout(effect, "40 millis")));

const sha = (text: string, n: number) =>
	createHash("sha256").update(text, "utf8").digest("hex").slice(0, n);
const traceIdOf = (id: string) => sha(id, 32);
const spanIdOf = (id: string, seq: number) => sha(`${id}:${seq}`, 16);

const RATES = rates({
	scripted: flatRate({ input: 1_000_000, output: 3_000_000 }),
});
const USAGE = { model: "scripted", input: 10, output: 5 };
const said = (text: string) => ({ text, usage: USAGE });
const PRICED = {
	"psytogen.model": "scripted",
	"psytogen.model.reason": "the one model given",
	"psytogen.model.answered": "scripted",
	"psytogen.tokens.input": 10,
	"psytogen.tokens.output": 5,
	"psytogen.credits": 25,
};

interface Journal {
	readonly id: string;
	readonly store: Store;
	readonly rows: ReadonlyArray<Fact>;
}

const recorded = async (store: Store, id: string): Promise<Journal> => ({
	id,
	store,
	rows: await run(store.load(id)),
});

const twoStepsAndAWait = async (): Promise<Journal> => {
	const { store, tick } = ticking();
	const id = "Order.two:1";
	const definition = flow(
		"Order.two",
		() =>
			Effect.gen(function* () {
				yield* step("A", Effect.as(tick, { result: "a" }));
				yield* step("B", Effect.as(tick, { result: "b" }));
				yield* tick;
				yield* wait("pause", "1 hour");
			}),
		{ version: "1", input: Schema.Struct({}) },
	);
	await cut(runFlow(definition, { store, id, input: {}, worker: "w0" }));
	return recorded(store, id);
};

const toolChoiceAndRun = async (): Promise<Journal> => {
	const { store, tick } = ticking();
	const id = "f:support-1";
	const lookup = tool({
		name: "lookup",
		description: "Look an order up",
		input: Schema.Struct({ orderId: Schema.String }),
		run: ({ orderId }) => Effect.as(tick, { order: orderId }),
	});
	const model = scriptedModel([
		{ tool: { name: "lookup", input: { orderId: "o1" } }, usage: USAGE },
	]);
	const definition = priced(supportFlow({ model, tools: [lookup] }), {
		rates: RATES,
	});
	await run(
		runFlow(definition, { store, id, input: { orderId: "o1" }, worker: "w0" }),
	);
	return recorded(store, id);
};

const budgetRefused = async (): Promise<Journal> => {
	const { store } = ticking();
	const id = "f:metered-1";
	const model = scriptedModel([said("one"), said("two"), said("three")]);
	await run(
		runFlow(meteredFlow({ model, rates: RATES, budget: 50 }), {
			store,
			id,
			input: {},
			worker: "w0",
		}),
	);
	return recorded(store, id);
};

const attemptsFailing = async (): Promise<Journal> => {
	const { store, tick } = ticking();
	const id = "Order.flaky:1";
	const definition = flow(
		"Order.flaky",
		() =>
			step("charge", Effect.andThen(tick, Effect.fail(new Error("Refused"))), {
				attempts: 3,
				final: true,
			}),
		{ version: "1", input: Schema.Struct({}) },
	);
	await run(
		Effect.exit(runFlow(definition, { store, id, input: {}, worker: "w0" })),
	);
	return recorded(store, id);
};

const killedInA = async (): Promise<Journal> => {
	const { store, tick } = ticking();
	const id = "Order.two:kill";
	const life = { killed: true };
	const definition = flow(
		"Order.two",
		() =>
			Effect.gen(function* () {
				yield* step(
					"A",
					Effect.gen(function* () {
						yield* tick;
						if (life.killed) {
							life.killed = false;
							yield* Effect.never;
						}
						return { result: "a" };
					}),
				);
				yield* step("B", Effect.as(tick, { result: "b" }));
				return "ab";
			}),
		{ version: "1", input: Schema.Struct({}) },
	);
	await cut(runFlow(definition, { store, id, input: {}, worker: "w0" }));
	await run(runFlow(definition, { store, id, input: {}, worker: "w1" }));
	return recorded(store, id);
};

const rewoundAndReRun = async (): Promise<Journal> => {
	const { store, tick } = ticking();
	const id = "Order.two:rewound";
	const definition = flow(
		"Order.two",
		() =>
			Effect.gen(function* () {
				yield* step("A", Effect.as(tick, { result: "a" }));
				yield* step("B", Effect.as(tick, { result: "b" }));
				return "ab";
			}),
		{ version: "1", input: Schema.Struct({}) },
	);
	await run(runFlow(definition, { store, id, input: {}, worker: "w0" }));
	await run(tick);
	await run(rewind(store, id, 3));
	await run(tick);
	await run(runFlow(definition, { store, id, input: {}, worker: "w1" }));
	return recorded(store, id);
};

const beforeN5 = async (): Promise<Journal> => {
	const { store, tick } = ticking();
	const id = "Order.legacy:1";
	const append = (fact: { type: string; [key: string]: unknown }) =>
		run(store.append([{ entityId: id, facts: [fact] }]));
	await append({
		type: "flow_started",
		flow: "Order.legacy",
		input: {},
		version: "1",
	});
	await run(tick);
	await append({
		type: "step_completed",
		step: "A",
		result: "a",
		worker: "w0",
		entities: [],
	});
	await run(tick);
	await append({
		type: "step_completed",
		step: "B",
		result: "b",
		worker: "w0",
		entities: [],
	});
	await append({ type: "flow_completed", result: "ab" });
	return recorded(store, id);
};

const guardRefused = async (): Promise<Journal> => {
	const { store, tick } = ticking();
	const id = "Order.guarded:1";
	const definition = flow(
		"Order.guarded",
		() =>
			Effect.gen(function* () {
				yield* guard("review", Effect.as(tick, pause("over the limit")));
				return "ok";
			}),
		{
			version: "1",
			input: Schema.Struct({}),
			waits: { review: { answer: "anyone", payload: Schema.Unknown } },
		},
	);
	await run(
		Effect.exit(runFlow(definition, { store, id, input: {}, worker: "w0" })),
	);
	await run(tick);
	await run(
		signal(store, definition, id, "review", {
			pass: false,
			reason: "declined",
		}),
	);
	await run(
		Effect.exit(runFlow(definition, { store, id, input: {}, worker: "w1" })),
	);
	return recorded(store, id);
};

const signalWaitOpen = async (): Promise<Journal> => {
	const { store, tick } = ticking();
	const id = "Order.approve:1";
	const definition = flow(
		"Order.approve",
		() =>
			Effect.gen(function* () {
				yield* step("prepare", Effect.as(tick, { result: "ready" }));
				return yield* waitFor<string>("approval");
			}),
		{
			version: "1",
			input: Schema.Struct({}),
			waits: { approval: { answer: "anyone", payload: Schema.Unknown } },
		},
	);
	await run(
		Effect.exit(runFlow(definition, { store, id, input: {}, worker: "w0" })),
	);
	await run(
		store.append([
			{
				entityId: inboxOf(id),
				facts: [{ type: "message_received", name: "elsewhere", payload: "x" }],
			},
		]),
	);
	return recorded(store, id);
};

const JOURNALS: ReadonlyArray<readonly [string, () => Promise<Journal>]> = [
	["two steps and an open timer wait", twoStepsAndAWait],
	["a priced tool choice and run", toolChoiceAndRun],
	["a budget refusing the third ask", budgetRefused],
	["three failed attempts", attemptsFailing],
	["a kill inside A", killedInA],
	["a rewind and a re-run", rewoundAndReRun],
	["an older journal, no step's start recorded", beforeN5],
	["a guard refused", guardRefused],
	["an open signal wait", signalWaitOpen],
];

const read = async (journal: Journal): Promise<Trace> => {
	const got = await run(trace(journal.store, journal.id));
	expect(got).toStrictEqual(
		traceOf(journal.id, journal.rows, await endIn(journal.store, journal.id)),
	);
	if (got === undefined) throw new Error(`no trace for ${journal.id}`);
	return got;
};

const child = (id: string, span: Omit<Span, "id" | "parent">): Span => ({
	id: spanIdOf(id, span.seq),
	parent: spanIdOf(id, 1),
	...span,
});

const flowSpan = (
	id: string,
	name: string,
	span: Omit<Span, "id" | "seq" | "name" | "kind" | "attributes">,
	worker?: string,
	version = "1",
): Span => ({
	id: spanIdOf(id, 1),
	seq: 1,
	name: `flow ${name}`,
	kind: "flow",
	...span,
	attributes: {
		"psytogen.flow": name,
		"psytogen.flow.id": id,
		"psytogen.flow.version": version,
		...(worker === undefined ? {} : { "psytogen.worker": worker }),
	},
});

describe("traceOf and trace: the span tree of each journal, compared whole", () => {
	it("two steps and an open timer wait: the flow span and the wait open, each step closed, every span a child of the flow's", async () => {
		const journal = await twoStepsAndAWait();
		const { id, rows } = journal;
		expect(rows.map((f) => f.kind)).toEqual([
			"flow_started",
			"step_started",
			"step_completed",
			"step_started",
			"step_completed",
			"wait_started",
		]);
		expect(await read(journal)).toStrictEqual({
			traceId: traceIdOf(id),
			flow: "Order.two",
			id,
			last: at(rows, 6),
			spans: [
				flowSpan(id, "Order.two", { start: at(rows, 1), events: [] }),
				child(id, {
					seq: 2,
					name: "step A",
					kind: "step",
					start: at(rows, 2),
					end: at(rows, 3),
					attributes: { "psytogen.step": "A", "psytogen.worker": "w0" },
					events: [],
				}),
				child(id, {
					seq: 4,
					name: "step B",
					kind: "step",
					start: at(rows, 4),
					end: at(rows, 5),
					attributes: { "psytogen.step": "B", "psytogen.worker": "w0" },
					events: [],
				}),
				child(id, {
					seq: 6,
					name: "wait pause",
					kind: "wait",
					start: at(rows, 6),
					attributes: {
						"psytogen.wait": "pause",
						"psytogen.wait.kind": "timer",
						"psytogen.wait.until": iso(T0 + 3000 + 3_600_000),
					},
					events: [],
				}),
			],
		});
	});

	it("a priced tool choice and run: three spans, the choice with its cost and answer, the run marked from the choice with the tool's name", async () => {
		const journal = await toolChoiceAndRun();
		const { id, rows } = journal;
		expect(rows.map((f) => [f.kind, f.payload.step ?? null])).toEqual([
			["flow_started", null],
			["step_started", "triage"],
			["step_completed", "triage"],
			["step_started", "triage/lookup"],
			["step_completed", "triage/lookup"],
			["flow_completed", null],
		]);
		expect(await read(journal)).toStrictEqual({
			traceId: traceIdOf(id),
			flow: "support",
			id,
			last: at(rows, 6),
			spans: [
				flowSpan(
					id,
					"support",
					{ start: at(rows, 1), end: at(rows, 6), events: [] },
					"w0",
				),
				child(id, {
					seq: 2,
					name: "step triage",
					kind: "step",
					start: at(rows, 2),
					end: at(rows, 3),
					attributes: {
						"psytogen.step": "triage",
						"psytogen.worker": "w0",
						"psytogen.answer": "tool_chosen",
						...PRICED,
					},
					events: [],
				}),
				child(id, {
					seq: 4,
					name: "step triage/lookup",
					kind: "step",
					start: at(rows, 4),
					end: at(rows, 5),
					attributes: {
						"psytogen.step": "triage/lookup",
						"psytogen.worker": "w0",
						"psytogen.ask": "triage",
						"psytogen.tool": "lookup",
						"psytogen.answer": "tool_called",
					},
					events: [],
				}),
			],
		});
		expect(at(rows, 5)).toBe(iso(T0 + 1000));
	});

	it("a budget refusing the third ask: the refusal is the third step's answer, with its reason and no cost", async () => {
		const journal = await budgetRefused();
		const { id, rows } = journal;
		const steps = (name: string, seq: number, extra: Span["attributes"]) =>
			child(id, {
				seq,
				name: `step ${name}`,
				kind: "step",
				start: at(rows, seq),
				end: at(rows, seq + 1),
				attributes: {
					"psytogen.step": name,
					"psytogen.worker": "w0",
					...extra,
				},
				events: [],
			});
		expect(await read(journal)).toStrictEqual({
			traceId: traceIdOf(id),
			flow: "metered",
			id,
			last: at(rows, 8),
			spans: [
				flowSpan(
					id,
					"metered",
					{ start: at(rows, 1), end: at(rows, 8), events: [] },
					"w0",
				),
				steps("first", 2, { "psytogen.answer": "model_answered", ...PRICED }),
				steps("second", 4, { "psytogen.answer": "model_answered", ...PRICED }),
				steps("third", 6, {
					"psytogen.answer": "ask_refused",
					"psytogen.answer.reason": "budget",
				}),
			],
		});
	});

	it("three failed attempts: three events on the step and its failure's, its status and the flow's from the failure", async () => {
		const journal = await attemptsFailing();
		const { id, rows } = journal;
		const attempted = (seq: number, attempt: number) => ({
			name: "step_attempted",
			seq,
			time: at(rows, seq),
			attributes: {
				"psytogen.attempt": attempt,
				"psytogen.error": "Error: Refused",
			},
		});
		expect(await read(journal)).toStrictEqual({
			traceId: traceIdOf(id),
			flow: "Order.flaky",
			id,
			last: at(rows, 7),
			spans: [
				flowSpan(
					id,
					"Order.flaky",
					{
						start: at(rows, 1),
						end: at(rows, 7),
						status: { error: String(field(rows, 7, "error")) },
						events: [],
					},
					"w0",
				),
				child(id, {
					seq: 2,
					name: "step charge",
					kind: "step",
					start: at(rows, 2),
					end: at(rows, 6),
					status: { error: "Error: Refused" },
					attributes: { "psytogen.step": "charge", "psytogen.worker": "w0" },
					events: [
						attempted(3, 1),
						attempted(4, 2),
						attempted(5, 3),
						{
							name: "step_failed",
							seq: 6,
							time: at(rows, 6),
							attributes: { "psytogen.error": "Error: Refused" },
						},
					],
				}),
			],
		});
		expect([3, 4, 5].map((seq) => at(rows, seq))).toEqual([
			iso(T0 + 1000),
			iso(T0 + 2000),
			iso(T0 + 3000),
		]);
	});

	it("a kill inside A: the first step_started opens its span, the second is an event naming the resumer, the worker the answering run's", async () => {
		const journal = await killedInA();
		const { id, rows } = journal;
		expect(
			rows.map((f) => [
				f.kind,
				f.payload.step ?? null,
				f.payload.worker ?? null,
			]),
		).toEqual([
			["flow_started", null, null],
			["step_started", "A", "w0"],
			["step_started", "A", "w1"],
			["step_completed", "A", "w1"],
			["step_started", "B", "w1"],
			["step_completed", "B", "w1"],
			["flow_completed", null, "w1"],
		]);
		expect(await read(journal)).toStrictEqual({
			traceId: traceIdOf(id),
			flow: "Order.two",
			id,
			last: at(rows, 7),
			spans: [
				flowSpan(
					id,
					"Order.two",
					{ start: at(rows, 1), end: at(rows, 7), events: [] },
					"w1",
				),
				child(id, {
					seq: 2,
					name: "step A",
					kind: "step",
					start: iso(T0 + 1),
					end: iso(T0 + 2000),
					attributes: { "psytogen.step": "A", "psytogen.worker": "w1" },
					events: [
						{
							name: "step_started",
							seq: 3,
							time: iso(T0 + 1000),
							attributes: { "psytogen.worker": "w1" },
						},
					],
				}),
				child(id, {
					seq: 5,
					name: "step B",
					kind: "step",
					start: at(rows, 5),
					end: at(rows, 6),
					attributes: { "psytogen.step": "B", "psytogen.worker": "w1" },
					events: [],
				}),
			],
		});
	});

	it("a rewind and a re-run: the rewind an event on the flow span, A from the first run, B from the re-run, the hidden B nowhere", async () => {
		const journal = await rewoundAndReRun();
		const { id, rows } = journal;
		expect(rows.map((f) => f.kind)).toEqual([
			"flow_started",
			"step_started",
			"step_completed",
			"step_started",
			"step_completed",
			"flow_completed",
			"rewound",
			"step_started",
			"step_completed",
			"flow_completed",
		]);
		expect(await read(journal)).toStrictEqual({
			traceId: traceIdOf(id),
			flow: "Order.two",
			id,
			last: at(rows, 10),
			spans: [
				flowSpan(
					id,
					"Order.two",
					{
						start: at(rows, 1),
						end: at(rows, 10),
						events: [
							{
								name: "rewound",
								seq: 7,
								time: at(rows, 7),
								attributes: { "psytogen.rewound.to": 3 },
							},
						],
					},
					"w1",
				),
				child(id, {
					seq: 2,
					name: "step A",
					kind: "step",
					start: at(rows, 2),
					end: at(rows, 3),
					attributes: { "psytogen.step": "A", "psytogen.worker": "w0" },
					events: [],
				}),
				child(id, {
					seq: 8,
					name: "step B",
					kind: "step",
					start: at(rows, 8),
					end: at(rows, 9),
					attributes: { "psytogen.step": "B", "psytogen.worker": "w1" },
					events: [],
				}),
			],
		});
	});

	it("an older journal: each step starts at the visible fact before its first own fact, inferred, its id its own first fact's", async () => {
		const journal = await beforeN5();
		const { id, rows } = journal;
		expect(await read(journal)).toStrictEqual({
			traceId: traceIdOf(id),
			flow: "Order.legacy",
			id,
			last: at(rows, 4),
			spans: [
				flowSpan(id, "Order.legacy", {
					start: at(rows, 1),
					end: at(rows, 4),
					events: [],
				}),
				child(id, {
					seq: 2,
					name: "step A",
					kind: "step",
					start: at(rows, 1),
					end: at(rows, 2),
					attributes: {
						"psytogen.step": "A",
						"psytogen.start": "inferred",
						"psytogen.worker": "w0",
					},
					events: [],
				}),
				child(id, {
					seq: 3,
					name: "step B",
					kind: "step",
					start: at(rows, 2),
					end: at(rows, 3),
					attributes: {
						"psytogen.step": "B",
						"psytogen.start": "inferred",
						"psytogen.worker": "w0",
					},
					events: [],
				}),
			],
		});
		expect([at(rows, 1), at(rows, 2)]).toEqual([iso(T0), iso(T0 + 1000)]);
	});

	it("a guard paused, then refused: the guard's step and its wait, the refusal an event on the failed flow span", async () => {
		const journal = await guardRefused();
		const { id, rows } = journal;
		expect(rows.map((f) => f.kind)).toEqual([
			"flow_started",
			"step_started",
			"step_completed",
			"wait_started",
			"wait_ended",
			"guard_refused",
			"flow_failed",
		]);
		expect(await read(journal)).toStrictEqual({
			traceId: traceIdOf(id),
			flow: "Order.guarded",
			id,
			last: at(rows, 7),
			spans: [
				flowSpan(
					id,
					"Order.guarded",
					{
						start: at(rows, 1),
						end: at(rows, 7),
						status: { error: String(field(rows, 7, "error")) },
						events: [
							{
								name: "guard_refused",
								seq: 6,
								time: at(rows, 6),
								attributes: {
									"psytogen.guard": "review",
									"psytogen.guard.reason": "declined",
								},
							},
						],
					},
					"w1",
				),
				child(id, {
					seq: 2,
					name: "step review",
					kind: "step",
					start: at(rows, 2),
					end: at(rows, 3),
					attributes: { "psytogen.step": "review", "psytogen.worker": "w0" },
					events: [],
				}),
				child(id, {
					seq: 4,
					name: "wait review",
					kind: "wait",
					start: at(rows, 4),
					end: at(rows, 5),
					attributes: {
						"psytogen.wait": "review",
						"psytogen.wait.kind": "guard",
						"psytogen.wait.reason": "over the limit",
						"psytogen.worker": "w1",
					},
					events: [],
				}),
			],
		});
	});

	it("an open signal wait: the wait's span open, of kind signal; the inbox is not read; an unknown id and an inbox give undefined", async () => {
		const journal = await signalWaitOpen();
		const { id, rows, store } = journal;
		expect(await read(journal)).toStrictEqual({
			traceId: traceIdOf(id),
			flow: "Order.approve",
			id,
			last: at(rows, 4),
			spans: [
				flowSpan(id, "Order.approve", { start: at(rows, 1), events: [] }),
				child(id, {
					seq: 2,
					name: "step prepare",
					kind: "step",
					start: at(rows, 2),
					end: at(rows, 3),
					attributes: { "psytogen.step": "prepare", "psytogen.worker": "w0" },
					events: [],
				}),
				child(id, {
					seq: 4,
					name: "wait approval",
					kind: "wait",
					start: at(rows, 4),
					attributes: {
						"psytogen.wait": "approval",
						"psytogen.wait.kind": "signal",
					},
					events: [],
				}),
			],
		});
		expect(await run(trace(store, "Order.approve:nope"))).toBeUndefined();
		expect((await run(store.load(`${id}/inbox`))).map((f) => f.kind)).toEqual([
			"message_received",
		]);
		expect(await run(trace(store, `${id}/inbox`))).toBeUndefined();
		expect(traceOf("x", [], undefined)).toBeUndefined();
	});
});

describe("a reading: every time a fact's, the ids derived, the same trace twice", () => {
	for (const [label, record] of JOURNALS) {
		it(`${label}: every span and event time, in the tree and in OTLP, is a row's recordedAt`, async () => {
			const journal = await record();
			const got = await read(journal);
			const times = new Set(
				journal.rows.map((f) => f.recordedAt.toISOString()),
			);
			const used = got.spans.flatMap((s) => [
				s.start,
				...(s.end === undefined ? [] : [s.end]),
				...s.events.map((e) => e.time),
			]);
			expect(used.filter((t) => !times.has(t))).toEqual([]);
			expect(times.has(got.last)).toBe(true);
			const nanos = new Set(
				journal.rows.map((f) =>
					String(BigInt(f.recordedAt.getTime()) * 1_000_000n),
				),
			);
			const spans = toOtlp(got).resourceSpans[0]?.scopeSpans[0]?.spans ?? [];
			expect(spans).toHaveLength(got.spans.length);
			const exported = spans.flatMap((s) => [
				s.startTimeUnixNano,
				s.endTimeUnixNano,
				...s.events.map((e) => e.timeUnixNano),
			]);
			expect(exported.filter((t) => !nanos.has(t))).toEqual([]);
		});
	}

	it("the ids of Order.two:1 are the pre-registered values", async () => {
		const got = await read(await twoStepsAndAWait());
		expect(got.traceId).toBe("0d7bdcfbbb7f461b8e150b38e05018f6");
		expect(got.spans.slice(0, 2).map((s) => s.id)).toEqual([
			"4e69842c254c0c59",
			"97b9d0512ec3372e",
		]);
		expect(got.spans.slice(1).map((s) => s.parent)).toEqual([
			"4e69842c254c0c59",
			"4e69842c254c0c59",
			"4e69842c254c0c59",
		]);
		expect("parent" in (got.spans[0] ?? {})).toBe(false);
	});

	it("two recordings of one journal, on two stores, give byte-equal OTLP and byte-equal trees", async () => {
		const [one, two] = [await twoStepsAndAWait(), await twoStepsAndAWait()];
		expect(one.store).not.toBe(two.store);
		const [a, b] = [await read(one), await read(two)];
		expect(JSON.stringify(toOtlp(a))).toBe(JSON.stringify(toOtlp(b)));
		expect(JSON.stringify(a)).toBe(JSON.stringify(b));
	});
});

describe("toOtlp: the OTLP/JSON form", () => {
	it("exported: service.name the flow, kind 1, decimal nanoseconds, an open span ending at the last fact and marked open", async () => {
		const journal = await twoStepsAndAWait();
		const { id, rows } = journal;
		const nano = (seq: number) =>
			String(BigInt(Date.parse(at(rows, seq))) * 1_000_000n);
		const traceId = "0d7bdcfbbb7f461b8e150b38e05018f6";
		const root = "4e69842c254c0c59";
		const expected: OtlpTraces = {
			resourceSpans: [
				{
					resource: {
						attributes: [
							{ key: "service.name", value: { stringValue: "Order.two" } },
						],
					},
					scopeSpans: [
						{
							scope: { name: "psytogen" },
							spans: [
								{
									traceId,
									spanId: root,
									name: "flow Order.two",
									kind: 1,
									startTimeUnixNano: nano(1),
									endTimeUnixNano: nano(6),
									attributes: [
										{
											key: "psytogen.flow",
											value: { stringValue: "Order.two" },
										},
										{ key: "psytogen.flow.id", value: { stringValue: id } },
										{
											key: "psytogen.flow.version",
											value: { stringValue: "1" },
										},
										{ key: "psytogen.open", value: { boolValue: true } },
									],
									events: [],
								},
								{
									traceId,
									spanId: "97b9d0512ec3372e",
									parentSpanId: root,
									name: "step A",
									kind: 1,
									startTimeUnixNano: nano(2),
									endTimeUnixNano: nano(3),
									attributes: [
										{ key: "psytogen.step", value: { stringValue: "A" } },
										{ key: "psytogen.worker", value: { stringValue: "w0" } },
									],
									events: [],
								},
								{
									traceId,
									spanId: spanIdOf(id, 4),
									parentSpanId: root,
									name: "step B",
									kind: 1,
									startTimeUnixNano: nano(4),
									endTimeUnixNano: nano(5),
									attributes: [
										{ key: "psytogen.step", value: { stringValue: "B" } },
										{ key: "psytogen.worker", value: { stringValue: "w0" } },
									],
									events: [],
								},
								{
									traceId,
									spanId: spanIdOf(id, 6),
									parentSpanId: root,
									name: "wait pause",
									kind: 1,
									startTimeUnixNano: nano(6),
									endTimeUnixNano: nano(6),
									attributes: [
										{ key: "psytogen.wait", value: { stringValue: "pause" } },
										{
											key: "psytogen.wait.kind",
											value: { stringValue: "timer" },
										},
										{
											key: "psytogen.wait.until",
											value: { stringValue: iso(T0 + 3000 + 3_600_000) },
										},
										{ key: "psytogen.open", value: { boolValue: true } },
									],
									events: [],
								},
							],
						},
					],
				},
			],
		};
		expect(toOtlp(await read(journal))).toStrictEqual(expected);
		expect(nano(1)).toBe(`${T0}000000`);
	});

	it("exported: credits a doubleValue, tokens and attempts intValue decimal strings, a failed span's status code 2 with its error", async () => {
		const tool = toOtlp(await read(await toolChoiceAndRun()));
		const triage = tool.resourceSpans[0]?.scopeSpans[0]?.spans[1];
		expect(
			triage?.attributes.filter(
				(a) =>
					a.key.startsWith("psytogen.tokens") || a.key === "psytogen.credits",
			),
		).toStrictEqual([
			{ key: "psytogen.tokens.input", value: { intValue: "10" } },
			{ key: "psytogen.tokens.output", value: { intValue: "5" } },
			{ key: "psytogen.credits", value: { doubleValue: 25 } },
		]);
		expect("status" in (triage ?? {})).toBe(false);
		const failing = await attemptsFailing();
		const failed = toOtlp(await read(failing));
		const [root, charge] = failed.resourceSpans[0]?.scopeSpans[0]?.spans ?? [];
		expect(root?.status).toStrictEqual({
			code: 2,
			message: String(field(failing.rows, 7, "error")),
		});
		expect(charge?.status).toStrictEqual({
			code: 2,
			message: "Error: Refused",
		});
		expect(charge?.events[0]).toStrictEqual({
			timeUnixNano: `${T0 + 1000}000000`,
			name: "step_attempted",
			attributes: [
				{ key: "psytogen.attempt", value: { intValue: "1" } },
				{ key: "psytogen.error", value: { stringValue: "Error: Refused" } },
			],
		});
	});

	for (const [label, record] of JOURNALS) {
		it(`${label}: its export passes otlpProblems and traceProblems`, async () => {
			const doc = toOtlp(await read(await record()));
			expect(otlpProblems(doc)).toEqual([]);
			expect(traceProblems(doc)).toEqual([]);
			expect(otlpProblems(JSON.parse(JSON.stringify(doc)))).toEqual([]);
		});
	}
});

describe("the checks against the proto repository's example and planted faults", () => {
	// From opentelemetry-proto, examples/trace.json: Copyright The OpenTelemetry Authors, Apache License 2.0.
	const example: unknown = JSON.parse(
		readFileSync(
			new URL("../test/fixtures/otlp-example.json", import.meta.url),
			"utf8",
		),
	);

	it("the example passes the encoding rules, and is refused as Psytogen's own export: its parent is outside the file and its ids upper case", () => {
		expect(otlpProblems(example)).toEqual([]);
		expect(traceProblems(example)).toEqual([
			"not exactly one span with no parent",
			"EEE19B7EC3C1B174: parent EEE19B7EC3C1B173 not in the file",
			"5B8EFFF798038103D269B633813FC60C: not lower case",
			"EEE19B7EC3C1B174: not lower case",
			"EEE19B7EC3C1B173: not lower case",
		]);
	});

	const planted = async (
		change: (spans: Array<Record<string, unknown>>) => void,
	): Promise<unknown> => {
		const doc = JSON.parse(
			JSON.stringify(toOtlp(await read(await toolChoiceAndRun()))),
		);
		change(doc.resourceSpans[0].scopeSpans[0].spans);
		return doc;
	};
	type Attribute = { key: string; value: Record<string, unknown> };

	for (const [label, change, problem] of [
		[
			"intValue as a number",
			(spans: Array<Record<string, unknown>>) => {
				const kv = ((spans[1]?.attributes ?? []) as Array<Attribute>).find(
					(a) => "intValue" in a.value,
				);
				if (kv !== undefined) kv.value.intValue = Number(kv.value.intValue);
			},
			"resourceSpans[0].scopeSpans[0].spans[1].attributes[6].value: intValue not a decimal string",
		],
		[
			"kind as a name",
			(spans: Array<Record<string, unknown>>) => {
				if (spans[0] !== undefined) spans[0].kind = "SPAN_KIND_INTERNAL";
			},
			"resourceSpans[0].scopeSpans[0].spans[0].kind: not an integer 0-5",
		],
		[
			"a start as a number",
			(spans: Array<Record<string, unknown>>) => {
				if (spans[0] !== undefined) {
					spans[0].startTimeUnixNano = Number(spans[0].startTimeUnixNano);
				}
			},
			"resourceSpans[0].scopeSpans[0].spans[0].startTimeUnixNano: not a decimal string",
		],
		[
			"a base64 spanId",
			(spans: Array<Record<string, unknown>>) => {
				if (spans[0] !== undefined) {
					spans[0].spanId = Buffer.from(
						String(spans[0].spanId),
						"hex",
					).toString("base64");
				}
			},
			"resourceSpans[0].scopeSpans[0].spans[0].spanId: not 16 hex digits",
		],
		[
			"a snake_case key",
			(spans: Array<Record<string, unknown>>) => {
				if (spans[0] !== undefined) {
					spans[0].start_time_unix_nano = spans[0].startTimeUnixNano;
				}
			},
			"resourceSpans[0].scopeSpans[0].spans[0]: unknown key start_time_unix_nano",
		],
	] as const) {
		it(`a planted fault, ${label}: otlpProblems names one problem`, async () => {
			expect(otlpProblems(await planted(change))).toEqual([problem]);
		});
	}

	it("a planted fault, a parent not in the file: traceProblems names it", async () => {
		const doc = await planted((spans) => {
			if (spans[1] !== undefined) spans[1].parentSpanId = "0123456789abcdef";
		});
		expect(otlpProblems(doc)).toEqual([]);
		expect(traceProblems(doc)).toEqual([
			`${spanIdOf("f:support-1", 2)}: parent 0123456789abcdef not in the file`,
		]);
	});

	it("what is not an export at all is a problem, never a throw", () => {
		expect(otlpProblems(null)).toEqual([": not an object"]);
		expect(traceProblems(null).length).toBeGreaterThan(0);
		expect(traceProblems({ resourceSpans: "x" }).length).toBeGreaterThan(0);
	});
});

describe("a failed run, a hold and a resume on the flow span", () => {
	it("run_failed, flow_held and flow_resumed are events on the flow span, with their error, reason, failures, signal, who resumed it where one is recorded, and worker; flow_started's version is psytogen.flow.version", async () => {
		const { store } = ticking();
		const id = "P.held:1";
		await run(
			store.append([
				{
					entityId: id,
					facts: [
						{ type: "flow_started", flow: "P.held", input: null, version: "2" },
						{ type: "run_failed", worker: "w1", error: "boom" },
						{
							type: "flow_held",
							reason: "definition",
							failures: 1,
							error: "boom",
							inbox: 0,
							worker: "w1",
						},
						{ type: "flow_resumed", signal: 1, by: "user:ada", worker: "w2" },
						{ type: "flow_resumed", signal: 2, worker: "w2" },
					],
				},
			]),
		);
		const facts = await run(store.load(id));
		const read = traceOf(id, facts, await endIn(store, id));
		const root = read?.spans[0];
		expect(root?.attributes["psytogen.flow.version"]).toBe("2");
		expect(
			root?.events.map((event) => [event.name, event.seq, event.attributes]),
		).toEqual([
			["run_failed", 2, { "psytogen.error": "boom", "psytogen.worker": "w1" }],
			[
				"flow_held",
				3,
				{
					"psytogen.held.reason": "definition",
					"psytogen.failures": 1,
					"psytogen.error": "boom",
					"psytogen.worker": "w1",
				},
			],
			[
				"flow_resumed",
				4,
				{
					"psytogen.signal": 1,
					"psytogen.resumed.by": "user:ada",
					"psytogen.worker": "w2",
				},
			],
			["flow_resumed", 5, { "psytogen.signal": 2, "psytogen.worker": "w2" }],
		]);
		expect(root?.end).toBeUndefined();
		const otlp = toOtlp(read as Trace);
		expect(otlpProblems(otlp)).toEqual([]);
		expect(traceProblems(otlp)).toEqual([]);
	});
});

describe("the flow span's end is its row's", () => {
	it("a held flow ended by hand after the walk read its journal and before its row is read: the trace draws the end its row names, and that end's error", async () => {
		const { store } = ticking();
		const id = "P.late:1";
		await run(
			store.append([
				{
					entityId: id,
					facts: [
						{ type: "flow_started", flow: "P.late", input: null, version: "1" },
						{ type: "run_failed", worker: "w1", error: "boom" },
						{
							type: "flow_held",
							reason: "definition",
							failures: 1,
							error: "boom",
							inbox: 0,
							worker: "w1",
						},
					],
				},
			]),
		);
		const late: Store = {
			...store,
			rows: (ids) =>
				Effect.andThen(
					Effect.orDie(endFlow(store, id, { by: "user:ops", reason: "late" })),
					store.rows(ids),
				),
		};
		const root = (await run(trace(late, id)))?.spans[0];
		const [row] = await run(store.rows([id]));
		expect([row?.state, root?.end === undefined, root?.status]).toEqual([
			"ended",
			false,
			{ error: "ended by user:ops: late" },
		]);
	});

	it("a step and a wait a held flow left open, the flow then ended by hand: each span ends at the end its row names, and while the flow is held each stays open", async () => {
		const { store, tick } = ticking();
		const id = "P.left:1";
		const held = {
			type: "flow_held",
			reason: "body",
			failures: 1,
			error: "boom",
			inbox: 0,
			worker: "w1",
		};
		for (const fact of [
			{ type: "flow_started", flow: "P.left", input: null, version: "1" },
			{ type: "wait_started", name: "pause", kind: "timer", worker: "w1" },
			{ type: "step_started", step: "a", worker: "w1" },
			{ type: "run_failed", worker: "w1", error: "boom" },
			held,
		]) {
			await run(store.append([{ entityId: id, facts: [fact] }]));
			await run(tick);
		}
		const ends = async () =>
			((await run(trace(store, id)))?.spans ?? []).map((span) => [
				span.name,
				span.end,
			]);
		expect(await ends()).toEqual([
			["flow P.left", undefined],
			["wait pause", undefined],
			["step a", undefined],
		]);
		await run(endFlow(store, id, { by: "user:ops", reason: "stuck" }));
		const end = iso(T0 + 5000);
		expect(await ends()).toEqual([
			["flow P.left", end],
			["wait pause", end],
			["step a", end],
		]);
	});
});

describe("the family's trace", () => {
	const P = "parent:p1";
	const C1 = `child:${P}:1`;
	const C2 = `child:${P}:2`;
	const L = `leaf:${C1}`;

	const familyRan = async () => {
		const { store, tick } = ticking();
		const model = scriptedModel(
			Array.from({ length: 5 }, (_, i) => said(`answer ${i + 1}`)),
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
			{ rates: RATES },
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
			{ rates: RATES },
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
			{ rates: RATES },
		);
		const go = async <I, A, E>(definition: Flow<I, A, E>, id: string) => {
			await run(tick);
			return run(
				Effect.exit(
					runFlow(definition, {
						store,
						id,
						input: undefined as never,
						worker: "w0",
					}),
				),
			);
		};
		await go(parent, P);
		await go(child, C1);
		await go(leaf, L);
		await go(child, C1);
		await go(child, C2);
		expect((await go(parent, P))._tag).toBe("Success");
		return store;
	};

	const stepSpan = (spans: ReadonlyArray<Span>, name: string): Span => {
		const found = spans.find(
			(span) =>
				span.kind === "step" && span.attributes["psytogen.step"] === name,
		);
		if (found === undefined) throw new Error(`no step span ${name}`);
		return found;
	};

	it("trace nests each child's spans under the step that started it: 19 spans, the parent's 8 first as traceOf gives them, each child's flow span under spawn-1, spawn-2 or spawn-leaf, one trace id, both checks []; an open child's spans end at the family's last fact", async () => {
		const store = await familyRan();
		const rows = async (id: string) => run(store.load(id));
		const root = traceOf(P, await rows(P), await endIn(store, P));
		if (root === undefined) throw new Error("no trace of the parent");
		expect(root.spans).toHaveLength(8);
		const nested = await run(trace(store, P));
		if (nested === undefined) throw new Error("no nested trace");
		expect(nested.spans).toHaveLength(19);
		expect(nested.spans.slice(0, 8)).toStrictEqual(root.spans);
		expect([nested.traceId, nested.flow, nested.id]).toEqual([
			root.traceId,
			root.flow,
			root.id,
		]);
		let at = 8;
		for (const [id, under] of [
			[C1, "spawn-1"],
			[L, "spawn-leaf"],
			[C2, "spawn-2"],
		] as const) {
			const own = traceOf(id, await rows(id), await endIn(store, id));
			if (own === undefined) throw new Error(`no trace of ${id}`);
			const [flowOwn, ...others] = own.spans;
			expect(nested.spans.slice(at, at + own.spans.length)).toStrictEqual([
				{ ...flowOwn, parent: stepSpan(nested.spans, under).id },
				...others,
			]);
			at += own.spans.length;
		}
		const otlp = toOtlp(nested);
		const spans = otlp.resourceSpans[0]?.scopeSpans[0]?.spans ?? [];
		expect(spans).toHaveLength(19);
		expect(new Set(spans.map((span) => span.traceId))).toEqual(
			new Set([traceIdOf(P)]),
		);
		expect(otlpProblems(otlp)).toEqual([]);
		expect(traceProblems(otlp)).toEqual([]);

		const { store: open, tick } = ticking();
		const kid = flow(
			"kid",
			() =>
				Effect.gen(function* () {
					yield* step("work", Effect.succeed({ result: "w" }));
					return yield* waitFor("go");
				}),
			{
				version: "1",
				input: Schema.Undefined,
				waits: { go: { answer: "anyone", payload: Schema.Unknown } },
			},
		);
		const mom = flow(
			"mom",
			() =>
				Effect.gen(function* () {
					yield* step(
						"spawn",
						Effect.gen(function* () {
							yield* started(kid, "kid:1", undefined);
							return { result: "kid:1" };
						}),
					);
					return yield* waitFor("kid-done");
				}),
			{
				version: "1",
				input: Schema.Undefined,
				waits: { "kid-done": { answer: "flow", payload: Schema.Unknown } },
			},
		);
		const options = { store: open, input: undefined, worker: "w0" };
		await run(Effect.exit(runFlow(mom, { ...options, id: "mom:1" })));
		await run(tick);
		await run(Effect.exit(runFlow(kid, { ...options, id: "kid:1" })));
		const family = await run(trace(open, "mom:1"));
		if (family === undefined) throw new Error("no trace of mom:1");
		const kidLast = traceOf(
			"kid:1",
			await run(open.load("kid:1")),
			await endIn(open, "kid:1"),
		)?.last;
		expect(family.last).toBe(kidLast);
		expect(Date.parse(family.last)).toBeGreaterThan(
			Date.parse(
				traceOf(
					"mom:1",
					await run(open.load("mom:1")),
					await endIn(open, "mom:1"),
				)?.last ?? "",
			),
		);
		expect(otlpProblems(toOtlp(family))).toEqual([]);
		expect(traceProblems(toOtlp(family))).toEqual([]);
	});

	it("order:o-1 and the inboxes, named by the family's steps, are nested nowhere: the nested trace's flow spans are exactly the four flows'; each of them alone has no trace", async () => {
		const store = await familyRan();
		expect((await run(family(store, P))).map((member) => member.id)).toEqual([
			P,
			C1,
			L,
			C2,
		]);
		const nested = await run(trace(store, P));
		expect(
			(nested?.spans ?? [])
				.filter((span) => span.kind === "flow")
				.map((span) => span.attributes["psytogen.flow.id"]),
		).toEqual([P, C1, L, C2]);
		const text = JSON.stringify(nested);
		for (const entity of ["order:o-1", inboxOf(P), inboxOf(C1)]) {
			expect(text.includes(entity), entity).toBe(false);
			expect(await run(trace(store, entity)), entity).toBeUndefined();
		}
	});
});

describe("the run steps of several calls", () => {
	it("each call of a tools_chosen not refused is the run step <ask>/<tool>#<k>, its span marked psytogen.ask and psytogen.tool from the choice; a refused call has no span", async () => {
		const lookup = tool({
			name: "lookup",
			description: "Look an order up",
			input: Schema.Struct({ orderId: Schema.String }),
			run: ({ orderId }) => Effect.succeed({ order: orderId }),
		});
		const store = memoryStore();
		const id = "f:support-18";
		await run(
			runFlow(
				supportFlow({
					model: scriptedModel([
						{
							tools: [
								{ name: "lookup", input: { orderId: "o1" }, id: "c1" },
								{ name: "refund", input: { orderId: "o1" }, id: "c2" },
								{ name: "lookup", input: { orderId: "o2" }, id: "c3" },
							],
						},
					]),
					tools: [lookup],
				}),
				{ store, id, input: { orderId: "o1" }, worker: "w0" },
			),
		);
		const got = traceOf(id, await run(store.load(id)), await endIn(store, id));
		const steps = got?.spans
			.filter((span) => span.kind === "step")
			.map((span) => ({
				step: span.attributes["psytogen.step"],
				answer: span.attributes["psytogen.answer"],
				ask: span.attributes["psytogen.ask"],
				tool: span.attributes["psytogen.tool"],
			}));
		expect(steps).toEqual([
			{
				step: "triage",
				answer: "tools_chosen",
				ask: undefined,
				tool: undefined,
			},
			{
				step: "triage/lookup#1",
				answer: "tool_called",
				ask: "triage",
				tool: "lookup",
			},
			{
				step: "triage/lookup#3",
				answer: "tool_called",
				ask: "triage",
				tool: "lookup",
			},
		]);
		expect(traceProblems(toOtlp(got as Trace))).toEqual([]);
	});
});

describe("the journal records what happened", () => {
	const traced = async (
		asks: ReadonlyArray<{
			readonly name: "one" | "two" | "three" | "bad" | "sane";
			readonly instructions?: string | undefined;
			readonly usage?: {
				readonly input: number;
				readonly output: number;
				readonly cached?: number;
			};
		}>,
	) => {
		const store = memoryStore();
		const id = "f:journal-t";
		const model = scriptedModel(
			asks.map((each) => ({
				text: each.name,
				usage: { model: "scripted", ...(each.usage ?? USAGE) },
			})),
		);
		await run(
			runFlow(
				priced(
					offer(
						flow(
							"journal",
							() =>
								Effect.gen(function* () {
									for (const each of asks) {
										yield* ask(each.name, model, {
											instructions: each.instructions,
											prompt: "p",
											tools: [],
										});
									}
								}),
							{ version: "1", input: Schema.Undefined },
						),
						[],
					),
					{
						rates: rates({
							scripted: flatRate({ input: 100, output: 200, cachedInput: 10 }),
						}),
					},
				),
				{ store, id, input: undefined, worker: "w0" },
			),
		);
		const got = traceOf(id, await run(store.load(id)), await endIn(store, id));
		if (got === undefined) throw new Error("no trace");
		return {
			got,
			span: (name: string) =>
				got.spans.find((each) => each.attributes["psytogen.step"] === name)
					?.attributes ?? {},
		};
	};

	it("a recorded instructions: null is psytogen.instructions.none on its span and no psytogen.instructions; a value is psytogen.instructions as before; an ask recording none carries neither", async () => {
		const { got, span } = await traced([
			{ name: "one", instructions: "a" },
			{ name: "two" },
			{ name: "three" },
		]);
		expect(span("one")["psytogen.instructions"]).toBe("a");
		expect(span("one")).not.toHaveProperty("psytogen.instructions.none");
		expect(span("two")["psytogen.instructions.none"]).toBe(true);
		expect(span("two")).not.toHaveProperty("psytogen.instructions");
		expect(span("three")).not.toHaveProperty("psytogen.instructions");
		expect(span("three")).not.toHaveProperty("psytogen.instructions.none");
		expect(traceProblems(toOtlp(got))).toEqual([]);
		expect(otlpProblems(toOtlp(got))).toEqual([]);
	});

	it("a clamped usage's counts as reported are psytogen.tokens.clamped, their JSON text, beside the clamped psytogen.tokens.input, output and cached; a sane usage carries none", async () => {
		const { got, span } = await traced([
			{ name: "bad", usage: { input: 10, cached: 50, output: 2 } },
			{ name: "sane", usage: { input: 10, output: 2 } },
		]);
		expect(span("bad")).toMatchObject({
			"psytogen.tokens.input": 10,
			"psytogen.tokens.output": 2,
			"psytogen.tokens.cached": 10,
			"psytogen.tokens.clamped": '{"input":10,"output":2,"cached":50}',
			"psytogen.credits": 0.0005,
		});
		expect(span("sane")).not.toHaveProperty("psytogen.tokens.clamped");
		expect(traceProblems(toOtlp(got))).toEqual([]);
		expect(otlpProblems(toOtlp(got))).toEqual([]);
	});
});

describe("an unknown token count", () => {
	const spanOf = async (input: number, output: number) => {
		const store = memoryStore();
		const id = "f:unknown-count";
		await run(
			runFlow(
				flow(
					"unknown",
					() =>
						step(
							"embed",
							Effect.succeed({
								result: "e",
								cost: {
									model: "m",
									reason: "the one model given",
									answered: "m",
									input,
									output,
								},
							}),
						),
					{ version: "1", input: Schema.Undefined },
				),
				{ store, id, input: undefined, worker: "w0" },
			),
		);
		const got = traceOf(id, await run(store.load(id)), await endIn(store, id));
		if (got === undefined) throw new Error("no trace");
		expect(traceProblems(toOtlp(got))).toEqual([]);
		expect(otlpProblems(toOtlp(got))).toEqual([]);
		return (
			got.spans.find((each) => each.attributes["psytogen.step"] === "embed")
				?.attributes ?? {}
		);
	};

	it("a count stored null (a NaN or an infinity) is psytogen.tokens.unknown: true and no token attribute for it, never 0", async () => {
		const nan = await spanOf(Number.NaN, 0);
		expect(nan["psytogen.tokens.unknown"]).toBe(true);
		expect(nan).not.toHaveProperty("psytogen.tokens.input");
		expect(nan["psytogen.tokens.output"]).toBe(0);
		const both = await spanOf(Number.NaN, Number.POSITIVE_INFINITY);
		expect(both["psytogen.tokens.unknown"]).toBe(true);
		expect(both).not.toHaveProperty("psytogen.tokens.input");
		expect(both).not.toHaveProperty("psytogen.tokens.output");
	});

	it("the models a call fell back from are psytogen.model.failed, their JSON text; a call the first answered carries none", async () => {
		const failed = [{ model: "primary", failure: "ModelUnavailable: 503" }];
		const store = memoryStore();
		const id = "f:fell-back";
		await run(
			runFlow(
				flow(
					"fell",
					() =>
						step(
							"ask",
							Effect.succeed({
								result: "r",
								cost: {
									model: "steady",
									reason: "the first model",
									answered: "s",
									input: 1,
									output: 1,
									failed,
								},
							}),
						),
					{ version: "1", input: Schema.Undefined },
				),
				{ store, id, input: undefined, worker: "w0" },
			),
		);
		const got = traceOf(id, await run(store.load(id)), await endIn(store, id));
		const span = got?.spans.find(
			(each) => each.attributes["psytogen.step"] === "ask",
		)?.attributes;
		expect(span?.["psytogen.model"]).toBe("steady");
		expect(span?.["psytogen.model.failed"]).toBe(JSON.stringify(failed));
		expect(await spanOf(10, 5)).not.toHaveProperty("psytogen.model.failed");
	});

	it("counts that are numbers are drawn as before, with no psytogen.tokens.unknown", async () => {
		const known = await spanOf(10, 5);
		expect(known["psytogen.tokens.input"]).toBe(10);
		expect(known["psytogen.tokens.output"]).toBe(5);
		expect(known).not.toHaveProperty("psytogen.tokens.unknown");
	});
});

describe("conflicts on the step's span", () => {
	it("each step_conflicted is an event step_conflicted on its step's span with psytogen.conflict.entity, psytogen.conflict.seq and psytogen.worker, before the resumer's step_started; an abandoned step's span carries psytogen.abandoned, psytogen.conflict.entity and psytogen.conflict.seq; both checks []", async () => {
		const { store, tick } = ticking();
		const id = "P.conflicts:1";
		const facts = [
			{ type: "flow_started", flow: "P.conflicts", input: null, version: "1" },
			{ type: "step_started", step: "write", worker: "w0" },
			{
				type: "step_conflicted",
				step: "write",
				entityId: "E",
				seq: 3,
				worker: "w0",
			},
			{ type: "step_started", step: "write", worker: "w1" },
			{
				type: "step_completed",
				step: "write",
				result: 1,
				worker: "w1",
				entities: ["E"],
			},
			{ type: "step_started", step: "bump", worker: "w1" },
			{
				type: "step_completed",
				step: "bump",
				result: null,
				worker: "w1",
				entities: [],
				abandoned: { entityId: "F", seq: 7 },
			},
		];
		for (const fact of facts) {
			await run(store.append([{ entityId: id, facts: [fact] }]));
			await run(tick);
		}
		const rows = await run(store.load(id));
		const read = traceOf(id, rows, await endIn(store, id));
		const span = (name: string) =>
			read?.spans.find((each) => each.attributes["psytogen.step"] === name);
		expect(
			span("write")?.events.map((event) => [
				event.name,
				event.seq,
				event.time,
				event.attributes,
			]),
		).toEqual([
			[
				"step_conflicted",
				3,
				at(rows, 3),
				{
					"psytogen.conflict.entity": "E",
					"psytogen.conflict.seq": 3,
					"psytogen.worker": "w0",
				},
			],
			["step_started", 4, at(rows, 4), { "psytogen.worker": "w1" }],
		]);
		expect(span("write")?.attributes).not.toHaveProperty("psytogen.abandoned");
		expect(span("bump")?.attributes).toMatchObject({
			"psytogen.step": "bump",
			"psytogen.abandoned": true,
			"psytogen.conflict.entity": "F",
			"psytogen.conflict.seq": 7,
		});
		expect(span("bump")?.end).toBe(at(rows, 7));
		const otlp = toOtlp(read as Trace);
		expect(otlpProblems(otlp)).toEqual([]);
		expect(traceProblems(otlp)).toEqual([]);
	});
});

describe("a misfit's cost on its step's span", () => {
	it("each answer_misfit is an event answer_misfit on its ask's span with its cost's attributes; the span's own are the answer's; both checks []", async () => {
		const usage = { model: "scripted", input: 1000, output: 1000 };
		const model = scriptedModel([
			{ text: '{"priority":"urgent"}', usage },
			{ text: '{"priority":"high"}', usage },
		]);
		const definition = priced(
			flow(
				"triage",
				() =>
					ask("triage", model, {
						prompt: "Triage the order.",
						shape: Schema.Struct({
							priority: Schema.Literals(["low", "high"]),
						}),
					}),
				{ version: "1", input: Schema.Undefined },
			),
			{ rates: { scripted: flatRate({ input: 1, output: 1 }) } },
		);
		const store = memoryStore();
		const id = "f:misfit";
		for (const _ of [1, 2]) {
			await Effect.runPromiseExit(
				runFlow(definition, { store, id, input: undefined, worker: "w0" }).pipe(
					sentBy(),
				),
			);
		}
		const got = traceOf(id, await run(store.load(id)), await endIn(store, id));
		const span = got?.spans.find(
			(each) => each.attributes["psytogen.step"] === "triage",
		);
		expect(span?.events.map((each) => [each.name, each.attributes])).toEqual([
			[
				"answer_misfit",
				{
					"psytogen.model": "scripted",
					"psytogen.model.reason": "the one model given",
					"psytogen.model.answered": "scripted",
					"psytogen.tokens.input": 1000,
					"psytogen.tokens.output": 1000,
					"psytogen.credits": 0.002,
				},
			],
			["step_started", { "psytogen.worker": "w0" }],
		]);
		expect(span?.attributes).toMatchObject({
			"psytogen.answer": "model_answered",
			"psytogen.credits": 0.002,
		});
		expect(traceProblems(toOtlp(got as Trace))).toEqual([]);
		expect(otlpProblems(toOtlp(got as Trace))).toEqual([]);
	});
});

describe("a step tried again by the body after its failure", () => {
	it("is open while it runs again and ends as it last ended, each failure an event", async () => {
		const store = memoryStore();
		let ran = 0;
		const definition = flow(
			"Probe",
			() =>
				Effect.retry(
					step(
						"asks",
						Effect.suspend(() => {
							ran += 1;
							if (ran === 1) return Effect.fail("busy");
							return ran === 2
								? Effect.die("killed")
								: Effect.succeed({ result: ran });
						}),
					),
					{ times: 1 },
				),
			{ version: "1", input: Schema.Null },
		);
		const id = "Probe:1";
		const go = runFlow(definition, { store, id, input: null, worker: "w" });
		const asks = async () =>
			traceOf(id, await run(store.load(id)), undefined)?.spans.find(
				({ kind }) => kind === "step",
			);
		await run(Effect.exit(go));
		const open = await asks();
		expect(open?.end).toBe(undefined);
		expect(open?.status).toBe(undefined);
		await run(go);
		const ended = await asks();
		expect(ended?.end).toBeDefined();
		expect(ended?.status).toBe(undefined);
		expect(ended?.events.map(({ name }) => name)).toEqual([
			"step_failed",
			"step_started",
			"step_started",
		]);
	});
});
