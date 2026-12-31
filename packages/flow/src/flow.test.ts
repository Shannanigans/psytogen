import { readFileSync } from "node:fs";
import {
	Cause,
	Data,
	Deferred,
	Duration,
	Effect,
	Exit,
	Fiber,
	Schema,
} from "effect";
import { TestClock } from "effect/testing";
import { describe, expect, it } from "vitest";
import { sentBy } from "../test/fixtures/callers.ts";
import { startWrite } from "../test/fixtures/children.ts";
import { ticketFlow } from "../test/fixtures/flows/ticket.ts";
import { failureHanded } from "./caught.js";
import { HOLD_AFTER, NO_STEP_TIMEOUT, STEP_TIMEOUT } from "./constants.js";
import type { Caller, Writes } from "./door.js";
import { FlowContext, stage } from "./door.js";
import type { Flow, FlowOptions, Recorded, StepAnswer } from "./flow.js";
import {
	Conflicted,
	continueAs,
	DefinitionDiffers,
	endFlow,
	FlowEnded,
	FlowFailed,
	find,
	flow,
	guard,
	holderOf,
	NotAdmitted,
	NotEnded,
	named,
	pass,
	pause,
	positionOf,
	RepeatedStep,
	replay,
	runFlow,
	StepFailed,
	StepTimedOut,
	signal,
	started,
	step,
	TakenId,
	UnfixedName,
	VersionDiffers,
	Waiting,
	wait,
	waitFor,
} from "./flow.js";
import { BadFlowId, flowIdProblem, inboxOf, threadOf } from "./id.js";
import {
	type JournalFact,
	journalFact,
	lifecycleOf,
	resumedBounds,
} from "./lifecycle.js";
import { memoryStore } from "./memory.js";
import { migration } from "./migration.js";
import { scriptedModel } from "./model.js";
import { failureFacts, failureWrite, runnable, startFlow } from "./runner.js";
import type { Fixed } from "./separators.js";
import type { FlowEnd, InstanceState } from "./states.js";
import type { Fact, NewFact, Store, Write } from "./store.js";
import {
	rewind,
	StaleWrite,
	stepEntities,
	stepReads,
	visible,
} from "./store.js";
import { ask, askUntil, runGranted } from "./tool.js";

const run = <A, E>(effect: Effect.Effect<A, E, Caller>) =>
	Effect.runPromise(effect.pipe(sentBy()));

const answering =
	(log: Array<string>, step: string, answer: string) =>
	(ticketId: string): Effect.Effect<StepAnswer<string>, never, Writes> =>
		Effect.gen(function* () {
			log.push(`call ${step}`);
			yield* stage({
				entityId: ticketId,
				facts: [{ type: `answer_${step}_recorded`, answer }],
			});
			return { result: answer };
		});

const ticket = { ticketId: "ticket-1" };
const id = "f:ticket-1";

describe("flow, step and wait on memoryStore", () => {
	it("runs each step once and records its answer, its domain facts and its worker", async () => {
		const store = memoryStore();
		const log: Array<string> = [];
		const definition = ticketFlow({
			answerA: answering(log, "A", "a"),
			answerB: answering(log, "B", "b"),
			wait: 5,
		});
		const out = await run(
			runFlow(definition, { store, id, input: ticket, worker: "w0" }),
		);
		expect(out).toBe("a+b");
		expect(log).toEqual(["call A", "call B"]);
		const journal = await run(store.load(id));
		expect(journal.map((f) => f.kind)).toEqual([
			"flow_started",
			"step_started",
			"step_completed",
			"wait_started",
			"wait_ended",
			"step_started",
			"step_completed",
			"flow_completed",
		]);
		expect(journal[0]?.payload).toEqual({
			type: "flow_started",
			flow: "ticket",
			input: ticket,
			version: "1",
		});
		expect(journal[2]?.payload).toEqual({
			type: "step_completed",
			step: "A",
			result: "a",
			worker: "w0",
			entities: ["ticket-1"],
			from: { "ticket-1": 1 },
		});
		expect(journal[7]?.payload).toEqual({
			type: "flow_completed",
			result: "a+b",
			worker: "w0",
		});
		const domain = await run(store.load("ticket-1"));
		expect(domain.map((f) => f.payload)).toEqual([
			{ type: "answer_A_recorded", answer: "a" },
			{ type: "answer_B_recorded", answer: "b" },
		]);
	});

	it("step_completed names the distinct entities its step recorded on, in order, and none when it records nothing", async () => {
		const store = memoryStore();
		const definition = flow(
			"entities",
			() =>
				Effect.gen(function* () {
					yield* step(
						"many",
						Effect.gen(function* () {
							yield* stage({ entityId: "ticket-2", facts: [{ type: "x" }] });
							yield* stage({ entityId: "audit-1", facts: [{ type: "y" }] });
							yield* stage({ entityId: "ticket-2", facts: [{ type: "z" }] });
							return { result: 1 };
						}),
					);
					yield* step("none", Effect.succeed({ result: 2 }));
				}),
			{ version: "1", input: Schema.Struct({}) },
		);
		await run(
			runFlow(definition, { store, id: "f:e", input: {}, worker: "w0" }),
		);
		const steps = (await run(store.load("f:e"))).filter(
			(f) => f.kind === "step_completed",
		);
		expect(steps.map((f) => f.payload.entities)).toEqual([
			["ticket-2", "audit-1"],
			[],
		]);
	});

	it("step_completed.from holds the first seq the step's append landed on each entity it wrote, fenced or not, and no from when it wrote nothing", async () => {
		const store = memoryStore();
		await run(
			store.append([
				{ entityId: "b-1", facts: [{ type: "p" }, { type: "q" }] },
			]),
		);
		const definition = flow(
			"from",
			() =>
				Effect.gen(function* () {
					yield* step(
						"write",
						Effect.gen(function* () {
							yield* stage({
								entityId: "a-1",
								facts: [{ type: "x" }],
								after: 0,
							});
							yield* stage({
								entityId: "b-1",
								facts: [{ type: "y" }, { type: "z" }],
							});
							return { result: 1 };
						}),
					);
					yield* step("none", Effect.succeed({ result: 2 }));
				}),
			{ version: "1", input: Schema.Struct({}) },
		);
		await run(
			runFlow(definition, { store, id: "f:from", input: {}, worker: "w0" }),
		);
		const steps = (await run(store.load("f:from"))).filter(
			(f) => f.kind === "step_completed",
		);
		expect(steps.map((f) => f.payload.from)).toEqual([
			{ "a-1": 1, "b-1": 3 },
			undefined,
		]);
		expect(Object.hasOwn(steps[1]?.payload ?? {}, "from")).toBe(false);
	});

	it("a step answered from its fact returns the recorded answer and does not run its effect", async () => {
		const store = memoryStore();
		await run(
			store.append([
				{
					entityId: id,
					facts: [
						{
							type: "flow_started",
							flow: "ticket",
							input: ticket,
							version: "1",
						},
						{
							type: "step_completed",
							step: "A",
							result: "stored-a",
							worker: "w-old",
						},
					],
				},
			]),
		);
		const log: Array<string> = [];
		const definition = ticketFlow({
			answerA: answering(log, "A", "fresh-a"),
			answerB: answering(log, "B", "b"),
			wait: 5,
		});
		const out = await run(
			runFlow(definition, { store, id, input: ticket, worker: "w1" }),
		);
		expect(out).toBe("stored-a+b");
		expect(log).toEqual(["call B"]);
		const domain = await run(store.load("ticket-1"));
		expect(domain.map((f) => f.kind)).toEqual(["answer_B_recorded"]);
	});

	it("a completed flow re-run returns its recorded result and runs nothing", async () => {
		const store = memoryStore();
		const log: Array<string> = [];
		const definition = ticketFlow({
			answerA: answering(log, "A", "a"),
			answerB: answering(log, "B", "b"),
			wait: 5,
		});
		const options = { store, id, input: ticket, worker: "w0" };
		await run(runFlow(definition, options));
		const before = await run(store.load(id));
		expect(await run(runFlow(definition, options))).toBe("a+b");
		expect(log).toEqual(["call A", "call B"]);
		expect(await run(store.load(id))).toEqual(before);
	});

	it("a wait is recorded once: interrupted partway, the resumed run keeps its deadline and wakes no earlier", async () => {
		const store = memoryStore();
		const log: Array<string> = [];
		const definition = ticketFlow({
			answerA: answering(log, "A", "a"),
			answerB: answering(log, "B", "b"),
			wait: 300,
		});
		const options = { store, id, input: ticket, worker: "w0" };
		const first = await run(
			Effect.exit(Effect.timeout(runFlow(definition, options), "60 millis")),
		);
		expect(first._tag).toBe("Failure");
		const partway = await run(store.load(id));
		expect(partway.map((f) => f.kind)).toEqual([
			"flow_started",
			"step_started",
			"step_completed",
			"wait_started",
		]);
		const until = partway[3]?.payload.until;
		expect(typeof until).toBe("number");
		expect(await run(runFlow(definition, options))).toBe("a+b");
		const woke = Date.now();
		expect(woke).toBeGreaterThanOrEqual(until as number);
		const journal = await run(store.load(id));
		const started = journal.filter((f) => f.kind === "wait_started");
		expect(started.map((f) => f.payload)).toEqual([
			{ type: "wait_started", name: "wait", until, worker: "w0" },
		]);
		expect(journal.filter((f) => f.kind === "wait_ended")).toHaveLength(1);
		expect(log).toEqual(["call A", "call B"]);
	});

	it("the fence: a holder whose read went stale while it was inside a step writes nothing", async () => {
		const store = memoryStore();
		const log: Array<string> = [];
		let entered: () => void = () => {};
		const inside = new Promise<void>((resolve) => {
			entered = resolve;
		});
		let release: () => void = () => {};
		const gate = new Promise<void>((resolve) => {
			release = resolve;
		});
		const stuck = ticketFlow({
			answerA: (ticketId) =>
				Effect.gen(function* () {
					yield* Effect.promise(async () => {
						entered();
						await gate;
					});
					yield* stage({ entityId: ticketId, facts: [{ type: "late" }] });
					return { result: "late-a" };
				}),
			answerB: answering(log, "B", "late-b"),
			wait: 5,
		});
		const holder = run(
			Effect.flip(runFlow(stuck, { store, id, input: ticket, worker: "w0" })),
		);
		await inside;
		const other = ticketFlow({
			answerA: answering(log, "A", "a"),
			answerB: answering(log, "B", "b"),
			wait: 5,
		});
		expect(
			await run(runFlow(other, { store, id, input: ticket, worker: "w1" })),
		).toBe("a+b");
		const done = await run(store.load(id));
		release();
		const error = await holder;
		expect(error).toBeInstanceOf(StaleWrite);
		expect(await run(store.load(id))).toEqual(done);
		const domain = await run(store.load("ticket-1"));
		expect(domain.map((f) => f.kind)).toEqual([
			"answer_A_recorded",
			"answer_B_recorded",
		]);
		expect(done.filter((f) => f.kind === "step_completed")).toHaveLength(2);
		expect(
			done
				.filter((f) => f.kind === "step_completed")
				.map((f) => f.payload.worker),
		).toEqual(["w1", "w1"]);
	});

	it("a step's Recorded write with after behind the entity's highest seq fails StaleWrite, and nothing past step_started is written", async () => {
		const store = memoryStore();
		await run(
			store.append([
				{
					entityId: "ticket-9",
					facts: [{ type: "opened" }, { type: "moved" }],
				},
			]),
		);
		const write: Recorded = {
			entityId: "ticket-9",
			facts: [{ type: "late" }],
			after: 1,
		};
		const definition = flow(
			"fenced",
			() =>
				step(
					"A",
					Effect.gen(function* () {
						yield* stage(write);
						return { result: 1 };
					}),
				),
			{ version: "1", input: Schema.Struct({}) },
		);
		const error = await run(
			Effect.flip(
				runFlow(definition, {
					store,
					id: "f:fenced",
					input: {},
					worker: "w0",
				}),
			),
		);
		expect(error).toBeInstanceOf(StaleWrite);
		expect(error).toMatchObject({ entityId: "ticket-9", seq: 2 });
		expect((await run(store.load("ticket-9"))).map((f) => f.kind)).toEqual([
			"opened",
			"moved",
		]);
		expect((await run(store.load("f:fenced"))).map((f) => f.kind)).toEqual([
			"flow_started",
			"step_started",
		]);
	});
});

describe("a step's record carries the module's versions", () => {
	it("each fact of a step's record is recorded at the version its write's versions give its kind, never in its payload; the journal's own facts at 1; a replay writes nothing", async () => {
		const store = memoryStore();
		const write: Recorded = {
			entityId: "ticket-1",
			facts: [{ type: "opened" }, { type: "noted" }],
			versions: { opened: 3, noted: 1 },
		};
		const definition = flow(
			"versioned",
			() =>
				step(
					"A",
					Effect.gen(function* () {
						yield* stage(write);
						return { result: 1 };
					}),
				),
			{ version: "1", input: Schema.Struct({}) },
		);
		const options = { store, id: "f:versioned", input: {}, worker: "w0" };
		await run(runFlow(definition, options));
		const domain = await run(store.load("ticket-1"));
		expect(domain.map((fact) => [fact.kind, fact.version])).toEqual([
			["opened", 3],
			["noted", 1],
		]);
		expect(domain.every((fact) => !("version" in fact.payload))).toBe(true);
		const journal = await run(store.load("f:versioned"));
		expect(journal.every((fact) => fact.version === 1)).toBe(true);
		const before = journal.length;
		await run(runFlow(definition, options));
		expect(await run(store.load("ticket-1"))).toHaveLength(2);
		expect(await run(store.load("f:versioned"))).toHaveLength(before);
	});
});

describe("step_started on memoryStore", () => {
	const kinds = (facts: ReadonlyArray<Fact>) => facts.map((f) => f.kind);
	const started = (facts: ReadonlyArray<Fact>) =>
		facts.filter((f) => f.kind === "step_started").map((f) => f.payload);

	it("a step's step_started { step, worker } lands before its effect runs: the effect sees it as the journal's last fact", async () => {
		const store = memoryStore();
		const seen: Array<ReadonlyArray<unknown>> = [];
		const definition = flow(
			"seen",
			() =>
				step(
					"A",
					Effect.map(store.load("f:seen"), (facts) => {
						seen.push(facts.map((f) => f.payload));
						return { result: "a" };
					}),
				),
			{ version: "1", input: Schema.Struct({}) },
		);
		await run(
			runFlow(definition, { store, id: "f:seen", input: {}, worker: "w0" }),
		);
		expect(seen).toEqual([
			[
				{ type: "flow_started", flow: "seen", input: {}, version: "1" },
				{ type: "step_started", step: "A", worker: "w0" },
			],
		]);
		expect(kinds(await run(store.load("f:seen")))).toEqual([
			"flow_started",
			"step_started",
			"step_completed",
			"flow_completed",
		]);
	});

	it("a run interrupted inside a step's effect and resumed under another worker holds two step_started of the step, naming each worker, and one step_completed; the replay finds no divergence", async () => {
		const store = memoryStore();
		const calls = { n: 0 };
		const definition = flow(
			"resumed",
			() =>
				Effect.gen(function* () {
					const a = yield* step(
						"A",
						Effect.suspend(() => {
							calls.n += 1;
							return Effect.sleep(calls.n === 1 ? "1 hour" : 0).pipe(
								Effect.as({ result: "a" }),
							);
						}),
					);
					const b = yield* step("B", Effect.succeed({ result: "b" }));
					return `${a}+${b}`;
				}),
			{ version: "1", input: Schema.Struct({}) },
		);
		const id = "f:resumed";
		const first = await run(
			Effect.exit(
				Effect.timeout(
					runFlow(definition, { store, id, input: {}, worker: "w0" }),
					"30 millis",
				),
			),
		);
		expect(first._tag).toBe("Failure");
		const partway = await run(store.load(id));
		expect(kinds(partway)).toEqual(["flow_started", "step_started"]);
		expect(
			await run(runFlow(definition, { store, id, input: {}, worker: "w1" })),
		).toBe("a+b");
		const journal = await run(store.load(id));
		expect(kinds(journal)).toEqual([
			"flow_started",
			"step_started",
			"step_started",
			"step_completed",
			"step_started",
			"step_completed",
			"flow_completed",
		]);
		expect(started(journal)).toEqual([
			{ type: "step_started", step: "A", worker: "w0" },
			{ type: "step_started", step: "A", worker: "w1" },
			{ type: "step_started", step: "B", worker: "w1" },
		]);
		const completed = journal.filter(
			(f) => f.kind === "step_completed" && f.payload.step === "A",
		);
		expect(completed.map((f) => f.payload.worker)).toEqual(["w1"]);
		expect(calls.n).toBe(2);
		expect(await run(replay(definition, { store, id }))).toEqual({
			id,
			divergence: undefined,
		});
		expect(await run(store.load(id))).toEqual(journal);
	});

	it("a step answered from the journal writes no step_started: resumed after A, one step_started per step; a second run of the completed flow writes nothing", async () => {
		const store = memoryStore();
		const log: Array<string> = [];
		const definition = ticketFlow({
			answerA: answering(log, "A", "a"),
			answerB: answering(log, "B", "b"),
			wait: 300,
		});
		const first = await run(
			Effect.exit(
				Effect.timeout(
					runFlow(definition, { store, id, input: ticket, worker: "w0" }),
					"60 millis",
				),
			),
		);
		expect(first._tag).toBe("Failure");
		expect(kinds(await run(store.load(id)))).toEqual([
			"flow_started",
			"step_started",
			"step_completed",
			"wait_started",
		]);
		const options = { store, id, input: ticket, worker: "w1" };
		expect(await run(runFlow(definition, options))).toBe("a+b");
		const journal = await run(store.load(id));
		expect(kinds(journal)).toEqual([
			"flow_started",
			"step_started",
			"step_completed",
			"wait_started",
			"wait_ended",
			"step_started",
			"step_completed",
			"flow_completed",
		]);
		expect(started(journal)).toEqual([
			{ type: "step_started", step: "A", worker: "w0" },
			{ type: "step_started", step: "B", worker: "w1" },
		]);
		expect(await run(runFlow(definition, options))).toBe("a+b");
		expect(await run(store.load(id))).toEqual(journal);
		expect(log).toEqual(["call A", "call B"]);
	});

	it("a step with attempts: 3 failing twice holds one step_started and two step_attempted, then its step_completed", async () => {
		const store = memoryStore();
		const calls = { n: 0 };
		const flaky: Effect.Effect<StepAnswer<string>, string> = Effect.suspend(
			() => {
				calls.n += 1;
				return calls.n <= 2
					? Effect.fail(`boom ${calls.n}`)
					: Effect.succeed({ result: "ok" });
			},
		);
		const definition = flow(
			"retried",
			() => step("flaky", flaky, { attempts: 3 }),
			{ version: "1", input: Schema.Struct({}) },
		);
		const id = "f:retried";
		expect(
			await run(runFlow(definition, { store, id, input: {}, worker: "w0" })),
		).toBe("ok");
		const journal = await run(store.load(id));
		expect(kinds(journal)).toEqual([
			"flow_started",
			"step_started",
			"step_attempted",
			"step_attempted",
			"step_completed",
			"flow_completed",
		]);
		expect(started(journal)).toEqual([
			{ type: "step_started", step: "flaky", worker: "w0" },
		]);
		expect(calls.n).toBe(3);
		expect(await run(replay(definition, { store, id }))).toEqual({
			id,
			divergence: undefined,
		});
	});
});

describe("old data is safe", () => {
	const versions = (one: string, two: string) => {
		const waits = {
			go: { answer: "anyone" as const, payload: Schema.Unknown },
		};
		const v1 = flow(
			"P.versioned",
			() =>
				Effect.gen(function* () {
					const a = yield* step("A", Effect.succeed({ result: "a-v1" }));
					yield* waitFor("go");
					const b = yield* step("B", Effect.succeed({ result: "b-v1" }));
					return [a, b];
				}),
			{ waits, version: one, input: Schema.Null },
		);
		const v2 = flow(
			"P.versioned",
			() =>
				Effect.gen(function* () {
					const a = yield* step("A", Effect.succeed({ result: "a-v2" }));
					const z = yield* step("Z", Effect.succeed({ result: "z" }));
					yield* waitFor("go");
					const b = yield* step("B", Effect.succeed({ result: "b-v2" }));
					return [a, z, b];
				}),
			{
				waits,
				version: two,
				input: Schema.Null,
				migrations: { [one]: migration() },
			},
		);
		return { v1, v2 };
	};
	const vid = "P.versioned:1";
	const runOf = (
		definition: ReturnType<typeof versions>["v1"],
		store: ReturnType<typeof memoryStore>,
	) =>
		run(
			Effect.result(
				runFlow(definition, {
					store,
					id: vid,
					input: null as never,
					worker: "w",
				}),
			),
		);

	it("a version-1 run resumed under version 2 that states a migration from 1 fails VersionDiffers naming both and the ways out, writes nothing and opens no next segment; under version 1 it completes", async () => {
		const store = memoryStore();
		const { v1, v2 } = versions("1", "2");
		await runOf(v1, store);
		await run(signal(store, v1, vid, "go", null));
		const before = await run(store.load(vid));
		expect(before[0]?.payload).toEqual({
			type: "flow_started",
			flow: "P.versioned",
			input: null,
			version: "1",
		});
		const resumed = await runOf(v2, store);
		expect(resumed._tag).toBe("Failure");
		const failure = resumed._tag === "Failure" ? resumed.failure : undefined;
		expect(failure).toBeInstanceOf(VersionDiffers);
		expect(failure).toMatchObject({ recorded: "1", running: "2" });
		expect((failure as VersionDiffers).message).toBe(
			'P.versioned:1 was started at version "1" of P.versioned, and this is version "2"; next: state migrations["1"] on version "2" and carry it on from the step it stands at (psytogen migrate <flow id> --apply, migrate in code), run version "1" to finish it, or end it (psytogen end <flow id> --reason <text>, endFlow in code)',
		);
		expect(await run(store.load(vid))).toEqual(before);
		expect(await run(store.load(`${vid}#2`))).toEqual([]);
		expect(await runOf(v1, store)).toMatchObject({
			_tag: "Success",
			success: ["a-v1", "b-v1"],
		});
	});

	it("a definition declaring no version cannot be made: flow, called so through a cast, throws naming it, so no run resumes a journal by a definition declaring none", () => {
		const body = () => Effect.succeed(1);
		const untyped = flow as unknown as (
			name: string,
			body: () => Effect.Effect<number>,
			options?: unknown,
		) => unknown;
		const sentence =
			'flow P.versioned: it states no version; next: give it a string such as "1"';
		expect(() => untyped("P.versioned", body)).toThrow(sentence);
		expect(() => untyped("P.versioned", body, { waits: {} })).toThrow(sentence);
	});

	it("flow refuses a version that is not a non-empty string, naming the flow", () => {
		expect(() =>
			flow("P.bad", () => Effect.succeed(1), {
				version: "",
				input: Schema.Null,
			}),
		).toThrow('flow P.bad: the version "" is not a non-empty string');
		expect(() =>
			flow("P.bad", () => Effect.succeed(1), {
				version: 2 as never,
				input: Schema.Null,
			}),
		).toThrow("flow P.bad: the version 2 is not a non-empty string");
	});

	it("a start is made by startOf alone, for its id, and never changed once made: one a step's record builds by hand, writes at another id than the one it was made for, writes twice, or writes other than as the first fact of a write new, dies before its append, with a version or without; a definition stating none, made without flow, starts nowhere; a journal seeded with none dies at its run, writing nothing", async () => {
		const store = memoryStore();
		const { v1 } = versions("1", "2");
		const said = (exit: Exit.Exit<unknown, unknown>) =>
			Exit.isFailure(exit) ? (Cause.squash(exit.cause) as Error).message : exit;
		const spawning = (start: { readonly version?: string }) =>
			flow(
				"P.parent",
				() =>
					step(
						"spawn",
						Effect.gen(function* () {
							yield* stage({
								entityId: vid,
								fence: "new" as const,
								facts: [
									{
										type: "flow_started",
										flow: "P.versioned",
										input: null,
										...start,
									},
								],
							});
							return { result: vid };
						}),
					),
				{ version: "1", input: Schema.Undefined },
			);
		for (const [n, start] of [{}, { version: "1" }].entries()) {
			const spawned = await run(
				Effect.exit(
					runFlow(spawning(start), {
						store,
						id: `P.parent:${n}`,
						input: undefined,
						worker: "w",
					}),
				),
			);
			expect(said(spawned)).toBe(
				`step "spawn" of P.parent records a flow_started on ${vid} built by hand; next: start it with started(definition, id, input)`,
			);
		}
		const raw = { ...v1, version: undefined } as unknown as typeof v1;
		const unversioned = await run(
			Effect.exit(
				runFlow(raw, { store, id: vid, input: null as never, worker: "w" }),
			),
		);
		expect(said(unversioned)).toBe(
			`runFlow ${vid}: it states no version; next: give it the flow's version, such as "1"`,
		);
		expect(() => startWrite(raw, vid, null as never)).toThrow(
			`started ${vid}: it states no version; next: give it the flow's version, such as "1"`,
		);
		const [made] = startWrite(v1, vid, null as never).facts;
		expect(() => {
			delete (made as { version?: unknown }).version;
		}).toThrow(TypeError);
		const at = (
			entityId: string,
			fence: "new" | "any",
			facts: ReadonlyArray<NewFact>,
		): Recorded => ({ entityId, fence, facts: [...facts] });
		for (const [n, [record, wrong]] of (
			[
				[
					(start) => [at(`${vid}#2`, "new", [start])],
					`on ${vid}#2 a flow_started made for ${vid}`,
				],
				[
					(start) => [at(vid, "new", [start]), at(`${vid}#2`, "new", [start])],
					`on ${vid}#2 a flow_started made for ${vid}`,
				],
				[
					(start) => [at(vid, "new", [start, start])],
					`on ${vid} one flow_started twice`,
				],
				[
					(start) => [at(vid, "new", [start]), at(vid, "new", [start])],
					`on ${vid} one flow_started twice`,
				],
				[
					(start) => [at(vid, "any", [start])],
					`on ${vid} a flow_started that does not open its journal`,
				],
				[
					(start) => [at(vid, "new", [{ type: "noted" }, start])],
					`on ${vid} a flow_started that does not open its journal`,
				],
			] as const satisfies ReadonlyArray<
				readonly [(start: NewFact) => ReadonlyArray<Recorded>, string]
			>
		).entries()) {
			const [start] = startWrite(v1, vid, null as never).facts;
			if (start === undefined) throw new Error("started made no start");
			const moving = flow(
				"P.mover",
				() =>
					step(
						"move",
						Effect.gen(function* () {
							for (const write of record(start)) yield* stage(write);
							return { result: null };
						}),
					),
				{ version: "1", input: Schema.Undefined },
			);
			const moved = await run(
				Effect.exit(
					runFlow(moving, {
						store,
						id: `P.mover:${n}`,
						input: undefined,
						worker: "w",
					}),
				),
			);
			expect(said(moved)).toBe(
				`step "move" of P.mover records ${wrong}; next: write each start and signal once, at the id it was made for, as started(definition, id, input) and stageSignal make them`,
			);
		}
		expect(await run(store.load(`${vid}#2`))).toEqual([]);
		expect(await run(store.load(vid))).toEqual([]);
		const byHand = {
			type: "flow_started",
			flow: "P.versioned",
			input: null,
		};
		for (const [facts, problem] of [
			[byHand, "it states no version"],
			[{ ...byHand, version: "" }, 'the version "" is not a non-empty string'],
		] as const) {
			const refused = await run(
				Effect.exit(
					store.append([{ entityId: vid, facts: [facts], after: 0 }]),
				),
			);
			expect(said(refused)).toBe(
				`the flow_started on "${vid}" is none a start writes: ${problem}; next: start a flow with startFlow or started`,
			);
			expect(await run(store.load(vid))).toEqual([]);
		}
	});

	it("a name that is not letters alone, given past the compiler, is refused before it is read or written, whatever the body catches, and is not told", async () => {
		const person = "Ada Lovelace" as "ada";
		const ran = Effect.succeed({ result: 1 });
		const model = scriptedModel([]);
		const asked = { prompt: "", tools: [], turns: 1 };
		const bodies = {
			step: step(person, ran),
			timer: wait(person, "1 hour"),
			guard: guard(person, Effect.succeed(pass)),
			ask: ask(person, model, { prompt: "" }),
			loop: askUntil(person, model, asked),
			run: runGranted(person, "request:x", { tools: [] }),
			keyed: step("erase-1" as "erase", ran, { key: 1 }),
			none: step(undefined as unknown as "erase", ran),
		};
		for (const [id, body] of Object.entries(bodies)) {
			const store = memoryStore();
			const definition = flow(
				"P.named",
				() =>
					Effect.gen(function* () {
						yield* Effect.exit(body as Effect.Effect<unknown, never, never>);
						return yield* step("after", ran);
					}),
				{ version: "1", input: Schema.Null, waits: {} },
			);
			const at = { store, id: `P.named:${id}`, input: null, worker: "w" };
			const exit = await run(Effect.exit(runFlow(definition, at)));
			const failed = Exit.isFailure(exit)
				? Cause.squash(exit.cause)
				: undefined;
			expect(failed, id).toBeInstanceOf(UnfixedName);
			expect(String(failed)).not.toMatch(/Lovelace|erase-1/);
			const journal = await run(store.load(at.id));
			expect(journal.map(({ kind }) => kind)).toEqual(["flow_started"]);
			expect(failureFacts(journal, failed, "w", 0).at(-1)).toMatchObject({
				type: "flow_held",
				reason: "body",
				error: (failed as UnfixedName).message,
			});
		}
	});

	it("step x called twice in one pass fails the run RepeatedStep naming x and records nothing for it; the effect ran once; the journal replays with no divergence, and so does one recorded before, ending flow_failed with its message, which is FlowFailed live", async () => {
		const store = memoryStore();
		let ran = 0;
		const twice = flow(
			"P.twice",
			() =>
				Effect.gen(function* () {
					const one = yield* step(
						"x",
						Effect.sync(() => ({ result: ++ran })),
					);
					const two = yield* step(
						"x",
						Effect.sync(() => ({ result: ++ran })),
					);
					return [one, two];
				}),
			{ version: "1", input: Schema.Null },
		);
		const failed = await run(
			Effect.flip(
				runFlow(twice, { store, id: "P.twice:1", input: null, worker: "w" }),
			),
		);
		const message =
			'step "x" is called twice in one pass of P.twice, and the two would share one answer (a guard\'s check is the step of its name); next: give each step a name of its own, or a key';
		expect(failed).toBeInstanceOf(RepeatedStep);
		expect(failed).toMatchObject({ flow: "P.twice", step: "x", message });
		expect(ran).toBe(1);
		const journal = await run(store.load("P.twice:1"));
		expect(journal.map((fact) => fact.kind)).toEqual([
			"flow_started",
			"step_started",
			"step_completed",
		]);
		expect(failureFacts(journal, failed, "w", 0).at(-1)).toMatchObject({
			type: "flow_held",
			reason: "body",
			error: message,
		});
		expect(await run(replay(twice, { store, id: "P.twice:1" }))).toEqual({
			id: "P.twice:1",
			divergence: undefined,
		});
		await run(
			store.append([
				{
					entityId: "P.twice:1",
					facts: [{ type: "flow_failed", error: message, worker: "w" }],
				},
			]),
		);
		expect(await run(replay(twice, { store, id: "P.twice:1" }))).toEqual({
			id: "P.twice:1",
			divergence: undefined,
		});
		expect(
			await run(
				Effect.flip(
					runFlow(twice, { store, id: "P.twice:1", input: null, worker: "w" }),
				),
			),
		).toMatchObject({ _tag: "FlowFailed", error: message });
		expect(ran).toBe(1);
	});

	it("two steps of one name run at once: the second fails RepeatedStep", async () => {
		const store = memoryStore();
		const both = flow(
			"P.both",
			() =>
				Effect.all(
					[
						step("x", Effect.succeed({ result: 1 })),
						step("x", Effect.succeed({ result: 2 })),
					],
					{ concurrency: "unbounded" },
				),
			{ version: "1", input: Schema.Null },
		);
		expect(
			await run(
				Effect.flip(
					runFlow(both, { store, id: "P.both:1", input: null, worker: "w" }),
				),
			),
		).toMatchObject({
			_tag: "RepeatedStep",
			message: expect.stringContaining('step "x" is called twice'),
		});
	});

	it("a step whose effect failed may be called again in the pass: the retry runs it", async () => {
		class Flaky extends Data.TaggedError("Flaky")<{ readonly n: number }> {}
		const store = memoryStore();
		let ran = 0;
		const retried = flow(
			"P.retried",
			() =>
				step(
					"x",
					Effect.suspend(() =>
						++ran === 1
							? Effect.fail(new Flaky({ n: ran }))
							: Effect.succeed({ result: ran }),
					),
				).pipe(Effect.retry({ times: 1 })),
			{ version: "1", input: Schema.Null },
		);
		expect(
			await run(
				runFlow(retried, {
					store,
					id: "P.retried:1",
					input: null,
					worker: "w",
				}),
			),
		).toBe(2);
		expect(new RepeatedStep({ flow: "F", step: "s" }).message).toContain(
			'step "s"',
		);
	});
});

describe("a step's failure the body caught", () => {
	const at = { id: "Probe:1", input: null, worker: "w" };
	const probe = <A, E>(body: () => Effect.Effect<A, E, FlowContext>) =>
		flow("Probe", body, { version: "1", input: Schema.Null });
	const told = (store: Store) =>
		run(store.load(at.id)).then((facts) =>
			facts.map(({ kind, payload }) =>
				[kind, payload.step].filter(Boolean).join(" "),
			),
		);
	class NotFound extends Data.TaggedError("NotFound")<{
		readonly item: string;
		readonly cause?: unknown;
	}> {}

	it("is recorded once the body goes on, and is handed it the same live, resumed and replayed", async () => {
		const store = memoryStore();
		let ran = 0;
		let cut = true;
		const read: Array<unknown> = [];
		const definition = probe(() =>
			Effect.gen(function* () {
				const item = yield* step(
					"find",
					Effect.suspend(() => {
						ran += 1;
						return Effect.fail(
							new NotFound({ item: "tea", cause: new Error("no row") }),
						);
					}),
				).pipe(
					Effect.catchTag("NotFound", (error) => {
						read.push([error, error instanceof NotFound, String(error)]);
						return Effect.succeed(error.item);
					}),
				);
				return yield* step(
					"order",
					Effect.suspend(() =>
						cut ? Effect.die("cut") : Effect.succeed({ result: item }),
					),
					{ key: String(item) },
				);
			}),
		);
		await run(Effect.exit(runFlow(definition, { ...at, store })));
		expect(await told(store)).toEqual([
			"flow_started",
			"step_started find",
			"step_failed find",
			"step_started order-tea",
		]);
		cut = false;
		expect(await run(runFlow(definition, { ...at, store }))).toBe("tea");
		expect(ran).toBe(1);
		expect(await run(replay(definition, { ...at, store }))).toEqual({
			id: at.id,
			divergence: undefined,
		});
		expect(read).toHaveLength(3);
		expect(read[1]).toEqual(read[0]);
		expect(read[2]).toEqual(read[0]);
		expect(read[0]).toEqual([
			expect.objectContaining({ item: "tea", _tag: "NotFound" }),
			false,
			"NotFound",
		]);
	});

	it("comes before what its handler runs at once, beside a step still running", async () => {
		const two = { concurrency: 2 };
		const store = memoryStore();
		const quick = <const N>(name: Fixed<N>) =>
			step(name, Effect.succeed({ result: 1 }));
		const definition = probe(() =>
			Effect.gen(function* () {
				yield* Effect.all(
					[
						step("fails", Effect.fail("no")).pipe(
							Effect.catch(() => Effect.all([quick("x"), quick("y")], two)),
						),
						step("beside", Effect.as(Effect.sleep(5), { result: 1 })),
					],
					two,
				);
				return yield* quick("next");
			}),
		);
		await run(runFlow(definition, { ...at, store }));
		expect((await run(replay(definition, { ...at, store }))).divergence).toBe(
			undefined,
		);
	});

	it("tried again by the body under its name is each failure, then the answer", async () => {
		const store = memoryStore();
		let ran = 0;
		let calls = 0;
		const definition = probe(() => {
			calls = 0;
			return Effect.gen(function* () {
				yield* Effect.retry(
					Effect.suspend(() => {
						calls += 1;
						return step(
							"asks",
							Effect.suspend(() =>
								++ran < 3 ? Effect.fail("no") : Effect.succeed({ result: 1 }),
							),
						);
					}),
					{ times: 5 },
				);
				return yield* step("after", Effect.succeed({ result: calls }), {
					key: calls,
				});
			});
		});
		expect(await run(runFlow(definition, { ...at, store }))).toBe(3);
		expect((await run(replay(definition, { ...at, store }))).divergence).toBe(
			undefined,
		);
	});
});

describe("a step's failure recorded though nobody caught it", () => {
	const at = { id: "Probe:1", input: null, worker: "w" };
	const make = (body: () => Effect.Effect<unknown, unknown, FlowContext>) =>
		flow("Probe", body, { version: "1", input: Schema.Null });
	const busyOnce = () => {
		let ran = 0;
		return step(
			"asks",
			Effect.suspend(() =>
				++ran === 1
					? Effect.fail({ _tag: "Busy" })
					: Effect.succeed({ result: ran }),
			),
		);
	};
	const beside = <A, E>(failing: Effect.Effect<A, E, FlowContext>) =>
		Effect.gen(function* () {
			const [one] = yield* Effect.all(
				[
					Effect.result(failing),
					step("beside", Effect.as(Effect.sleep(3), { result: 0 })),
				],
				{ concurrency: 2 },
			);
			return one;
		});

	it.each([
		["as it is", (error: unknown) => Effect.fail(error)],
		["as a defect", (error: unknown) => Effect.die(error)],
		["as a cause", (cause: unknown) => Effect.fail(new Error("no", { cause }))],
		["in a list", (error: unknown) => Effect.fail(["other", error])],
	])(
		"runs the step again where the body ended of it %s, with no worker",
		async (_, end) => {
			const store = memoryStore();
			const asks = busyOnce();
			const definition = make(() =>
				Effect.flatMap(beside(asks), (one) =>
					one._tag === "Failure"
						? end(one.failure)
						: Effect.succeed(one.success),
				),
			);
			const go = runFlow(definition, { ...at, store });
			expect(Exit.isFailure(await run(Effect.exit(go)))).toBe(true);
			const facts = await run(store.load(at.id));
			expect(facts.map(({ kind }) => kind)).toContain("step_failed");
			expect(facts.at(-1)).toMatchObject({
				kind: "run_failed",
				payload: { step: "asks", worker: "w" },
			});
			expect(await run(go)).toBe(2);
			expect((await run(replay(definition, { ...at, store }))).divergence).toBe(
				undefined,
			);
		},
	);

	it("is the failure its run ended of alone, one the body went on from before it kept", async () => {
		const store = memoryStore();
		let ran = 0;
		const asks = step(
			"asks",
			Effect.suspend(
				(): Effect.Effect<StepAnswer<number>, string | StaleWrite> =>
					++ran === 1
						? Effect.fail("busy")
						: ran === 2
							? Effect.fail(
									new StaleWrite({ entityId: "Other:1", seq: 2, step: "asks" }),
								)
							: Effect.succeed({ result: ran }),
			),
		);
		const definition = make(() =>
			Effect.catch(asks, () =>
				Effect.andThen(step("rests", Effect.succeed({ result: 0 })), asks),
			),
		);
		const go = runFlow(definition, { ...at, store });
		const exit = await run(Effect.exit(go));
		if (!Exit.isFailure(exit)) throw new Error("the first run ended");
		await run(
			store.append([
				{
					entityId: at.id,
					facts: failureFacts(
						await run(store.load(at.id)),
						Cause.squash(exit.cause),
						"w",
						0,
					),
				},
			]),
		);
		expect((await run(store.load(at.id))).at(-1)).toMatchObject({
			kind: "step_conflicted",
			payload: { step: "asks" },
		});
		expect(await run(go)).toBe(3);
		expect((await run(replay(definition, { ...at, store }))).divergence).toBe(
			undefined,
		);
	});

	it("moves no flow, so one that writes on after it at every run is held at the fifth", async () => {
		const store = memoryStore();
		const definition = make(() =>
			Effect.tapError(step("asks", Effect.fail("busy")), () =>
				Effect.ignore(step("undo", Effect.fail("not now"))),
			),
		);
		for (let n = 0; n < HOLD_AFTER; n++) {
			await run(Effect.exit(runFlow(definition, { ...at, store })));
		}
		const facts = await run(store.load(at.id));
		expect(facts.filter(({ kind }) => kind === "step_failed")).toHaveLength(
			HOLD_AFTER,
		);
		expect(lifecycleOf(facts)).toMatchObject({
			state: "failing",
			failures: HOLD_AFTER,
		});
	});

	it("is never the wait a step within a step ends its run by", async () => {
		const store = memoryStore();
		const outer = step(
			"outer",
			Effect.as(step("inner", Effect.fail("busy"), { attempts: 2 }), {
				result: 1,
			}),
		);
		const definition = make(() =>
			Effect.flatMap(beside(outer), Effect.fromResult),
		);
		const exit = await run(
			Effect.exit(runFlow(definition, { ...at, store, interval: "10 millis" })),
		);
		expect(Exit.isFailure(exit) && Cause.squash(exit.cause)).toBeInstanceOf(
			Waiting,
		);
		const facts = await run(store.load(at.id));
		expect(facts.at(-1)?.payload.step).toBe("beside");
		expect(facts.map(({ kind }) => kind)).not.toContain("step_failed");
	});

	it("hands its keys in one order, whatever order a store keeps them in", () => {
		const handed = (kept: unknown) => JSON.stringify(failureHanded(kept));
		expect(handed({ _tag: "No", to: [{ b: 1, a: 2 }] })).toBe(
			handed({ to: [{ a: 2, b: 1 }], _tag: "No" }),
		);
	});
});

describe("steps run at once replay", () => {
	const two = { concurrency: 2 };
	const probe = <A, E>(
		body: () => Effect.Effect<A, E, FlowContext>,
		may?: FlowOptions<null>["may"],
	) => flow("Probe", body, { version: "1", input: Schema.Null, may });
	const failing = (options: { readonly final?: true }) =>
		step("fails", Effect.fail("no"), { attempts: 1, ...options });
	const at = { id: "Probe:1", input: null, worker: "w" };
	const never = step("slow", Effect.never);

	it("one refused, or failed for good, while another listed before it runs", async () => {
		let asked = 0;
		const closed = Effect.suspend(() =>
			++asked === 2
				? Effect.fail({ reason: "closed", next: "ask later" })
				: Effect.void,
		);
		for (const definition of [
			probe(() => Effect.all([never, failing({ final: true })], two)),
			probe(
				() => Effect.all([never, step("asks", Effect.never)], two),
				() => closed,
			),
		]) {
			const store = memoryStore();
			expect(
				await run(Effect.flip(runFlow(definition, { ...at, store }))),
			).toMatchObject({ _tag: "FlowFailed" });
			expect(await run(replay(definition, { ...at, store }))).toEqual({
				id: at.id,
				divergence: undefined,
			});
		}
	});

	it("all answering, the last listed first; a step no run asked for is still the divergence", async () => {
		const store = memoryStore();
		const first = Deferred.makeUnsafe<void>();
		const listed = [
			step("a", Deferred.await(first).pipe(Effect.as({ result: "a" }))),
			step("b", Effect.succeed({ result: "b" })).pipe(
				Effect.tap(Deferred.succeed(first, undefined)),
			),
		];
		const both = probe(() => Effect.all(listed, two));
		expect(await run(runFlow(both, { ...at, store }))).toEqual(["a", "b"]);
		expect((await run(replay(both, { ...at, store }))).divergence).toBe(
			undefined,
		);
		const c = step("c", Effect.never);
		for (const [more, held] of [
			[[c, ...listed], "step b"],
			[[...listed, c], "no further step"],
		] as const) {
			const added = probe(() => Effect.all(more, { concurrency: 3 }));
			expect((await run(replay(added, { ...at, store }))).divergence).toBe(
				`step c: the journal holds ${held} here`,
			);
		}
	});

	it("one begun ahead of a sibling whose start waited to be written", async () => {
		const memory = memoryStore();
		const store: typeof memory = {
			...memory,
			append: (writes, options) =>
				Effect.andThen(Effect.yieldNow, memory.append(writes, options)),
		};
		const definition = probe(() =>
			Effect.all(
				(["a", "b", "c"] as const).map((name) =>
					step(name, Effect.succeed({ result: name })),
				),
				two,
			),
		);
		await run(runFlow(definition, { ...at, store }));
		const started = (await run(store.load(at.id)))
			.filter(({ kind }) => kind === "step_started")
			.map(({ payload }) => payload.step);
		expect(started).toEqual(["a", "c", "b"]);
		expect((await run(replay(definition, { ...at, store }))).divergence).toBe(
			undefined,
		);
	});

	it("one waiting for a branch that sleeps, however long it sleeps", async () => {
		const store = memoryStore();
		const first = Deferred.makeUnsafe<void>();
		const definition = probe(() =>
			Effect.all(
				[
					step("a", Deferred.await(first).pipe(Effect.as({ result: "a" }))),
					Effect.sleep("40 millis").pipe(
						Effect.andThen(step("b", Effect.succeed({ result: "b" }))),
						Effect.tap(Deferred.succeed(first, undefined)),
					),
				],
				two,
			),
		);
		await run(runFlow(definition, { ...at, store }));
		expect((await run(replay(definition, { ...at, store }))).divergence).toBe(
			undefined,
		);
	});

	it("a step put before the one that failed, and a sibling the body would now interrupt, are the divergence", async () => {
		const alone = memoryStore();
		const final = failing({ final: true });
		await run(
			Effect.exit(
				runFlow(
					probe(() => final),
					{ ...at, store: alone },
				),
			),
		);
		const put = probe(() =>
			Effect.all([step("put", Effect.never), final], two),
		);
		expect((await run(replay(put, { ...at, store: alone }))).divergence).toBe(
			"step put: the journal holds the failure of step fails here",
		);

		const store = memoryStore();
		const failed = Deferred.makeUnsafe<void>();
		const slow = step(
			"slow",
			Deferred.await(failed).pipe(Effect.as({ result: null })),
		);
		const next = step("next", Effect.succeed({ result: null }));
		const caught = <A, E>(effect: Effect.Effect<A, E, FlowContext>) =>
			effect.pipe(
				Effect.catchIf(
					(error) => error instanceof StepFailed,
					() => Deferred.succeed(failed, undefined),
				),
			);
		const apart = probe(() =>
			Effect.andThen(Effect.all([slow, caught(failing({}))], two), next),
		);
		await run(runFlow(apart, { ...at, store }));
		const together = probe(() =>
			Effect.andThen(caught(Effect.all([slow, failing({})], two)), next),
		);
		expect((await run(replay(together, { ...at, store }))).divergence).toBe(
			"step next: the journal holds step slow here",
		);
	});

	it("one the body interrupted, which a later run ended before it read the failure", async () => {
		const store = memoryStore();
		let ran = 0;
		const definition = probe(() =>
			Effect.all(
				[
					step(
						"slow",
						Effect.suspend(() =>
							++ran === 1 ? Effect.never : Effect.succeed({ result: null }),
						),
					),
					failing({}),
				],
				two,
			).pipe(
				Effect.catchTag("StepFailed", () => Effect.void),
				Effect.andThen(step("next", Effect.succeed({ result: "done" }))),
			),
		);
		expect(
			await run(Effect.exit(runFlow(definition, { ...at, store }))),
		).toMatchObject({ _tag: "Failure" });
		expect(await run(runFlow(definition, { ...at, store }))).toBe("done");
		expect((await run(replay(definition, { ...at, store }))).divergence).toBe(
			undefined,
		);
	});
});

describe("the engine finds without searching", () => {
	const failing = <A, E>(effect: Effect.Effect<A, E, Caller>) =>
		run(Effect.flip(effect));

	const scanFind = (
		facts: ReadonlyArray<JournalFact>,
		kind: string,
		key?: string,
		value?: unknown,
	): JournalFact | undefined =>
		facts.find(
			(fact) =>
				fact.kind === kind &&
				(key === undefined || fact.payload[key] === value),
		);
	const scanNamed = (
		facts: ReadonlyArray<JournalFact>,
		kind: string,
		name: string,
	): Array<JournalFact> =>
		facts.filter((fact) => fact.kind === kind && fact.payload.name === name);

	const stranger: JournalFact = {
		seq: 1,
		kind: "flow_started",
		payload: { type: "flow_started", version: "1" },
		at: 0,
	};

	const differences = (
		label: string,
		facts: ReadonlyArray<JournalFact>,
		of: ReadonlyArray<JournalFact>,
		tally: { compared: number },
	): Array<string> => {
		const out: Array<string> = [];
		const at = (fact: JournalFact | undefined) =>
			fact === undefined ? "none" : `seq ${fact.seq} ${fact.kind}`;
		const kinds = [...new Set(of.map((fact) => fact.kind)), "absent"];
		const values = (key: string): Array<unknown> => {
			const seen = new Set<unknown>(["absent"]);
			for (const fact of of) {
				const value = fact.payload[key];
				if (value === undefined) continue;
				seen.add(value);
				if (typeof value === "number") seen.add(String(value));
				if (typeof value === "string" && /^\d+$/.test(value)) {
					seen.add(Number(value));
				}
			}
			return [...seen];
		};
		const keyed = ["step", "name", "signal"].map(
			(key) => [key, values(key)] as const,
		);
		for (const kind of kinds) {
			tally.compared += 1;
			if (find(facts, kind) !== scanFind(facts, kind)) {
				out.push(
					`${label} (${facts.length}): find ${kind}: ${at(find(facts, kind))}, the scan ${at(scanFind(facts, kind))}`,
				);
			}
			for (const [key, asked] of keyed) {
				for (const value of asked) {
					tally.compared += 1;
					const indexed = find(facts, kind, key, value);
					const scanned = scanFind(facts, kind, key, value);
					if (indexed !== scanned) {
						out.push(
							`${label} (${facts.length}): find ${kind} ${key} ${JSON.stringify(value)}: ${at(indexed)}, the scan ${at(scanned)}`,
						);
					}
				}
			}
		}
		for (const kind of ["wait_started", "wait_ended"] as const) {
			for (const name of values("name")) {
				if (typeof name !== "string") continue;
				tally.compared += 1;
				const indexed = named(facts, kind, name);
				const scanned = scanNamed(facts, kind, name);
				if (
					indexed.length !== scanned.length ||
					indexed.some((fact, i) => fact !== scanned[i])
				) {
					out.push(
						`${label} (${facts.length}): named ${kind} ${name}: ${indexed.map(at).join(", ")}, the scan ${scanned.map(at).join(", ")}`,
					);
				}
			}
		}
		for (const fact of [...of, stranger]) {
			tally.compared += 1;
			if (positionOf(facts, fact) !== facts.indexOf(fact)) {
				out.push(
					`${label} (${facts.length}): the position of ${at(fact)}: ${positionOf(facts, fact)}, the scan ${facts.indexOf(fact)}`,
				);
			}
		}
		return out;
	};

	const pushed = (
		label: string,
		journal: ReadonlyArray<JournalFact>,
		tally: { compared: number },
	): Array<string> => {
		const facts: Array<JournalFact> = [];
		const out: Array<string> = [];
		for (const fact of journal) {
			facts.push(fact);
			out.push(...differences(label, facts, journal, tally));
		}
		return out;
	};

	it("find, named and positionOf answer what the scans answer after every push, on the journals the engine records, the refund history, facts whose step or name is a number, and an array spliced under its index", async () => {
		const anyone = { answer: "anyone", payload: Schema.Unknown } as const;
		const raw = async (store: Store, id: string) =>
			(await run(store.load(id))).map(journalFact);
		const shown = async (store: Store, id: string) =>
			visible(await run(store.load(id))).map(journalFact);

		const chat = flow(
			"I.chat",
			() =>
				Effect.gen(function* () {
					for (let turn = 1; turn <= 50; turn += 1) {
						const said = yield* waitFor<string>("msg");
						yield* step("reply", Effect.succeed({ result: said }), {
							key: turn,
						});
					}
					return "bye";
				}),
			{ version: "1", input: Schema.Null, waits: { msg: anyone } },
		);
		const chatStore = memoryStore();
		const chatRun = {
			store: chatStore,
			id: "I.chat:1",
			input: null,
			worker: "w0",
		};
		await failing(runFlow(chat, chatRun));
		for (let turn = 1; turn <= 50; turn += 1) {
			await run(signal(chatStore, chat, chatRun.id, "msg", `turn ${turn}`));
			await run(Effect.exit(runFlow(chat, chatRun)));
		}
		const conversation = await shown(chatStore, chatRun.id);

		const guarded = flow(
			"I.guard",
			() =>
				Effect.gen(function* () {
					yield* guard("check", Effect.succeed(pause("look")));
					yield* guard("check", Effect.succeed(pause("again")));
					return "through";
				}),
			{ version: "1", input: Schema.Null, waits: { check: anyone } },
		);
		const guardStore = memoryStore();
		const guardRun = {
			store: guardStore,
			id: "I.guard:1",
			input: null,
			worker: "w0",
		};
		await failing(runFlow(guarded, guardRun));
		await run(
			signal(guardStore, guarded, guardRun.id, "check", { pass: true }),
		);
		await failing(runFlow(guarded, guardRun));
		await run(
			signal(guardStore, guarded, guardRun.id, "check", {
				pass: false,
				reason: "no",
			}),
		);
		await failing(runFlow(guarded, guardRun));
		const guardJournal = await shown(guardStore, guardRun.id);

		class Broken extends Data.TaggedError("Broken")<{ readonly n: number }> {}
		const flaky = flow(
			"I.flaky",
			() => step("flaky", Effect.fail(new Broken({ n: 1 })), { attempts: 2 }),
			{ version: "1", input: Schema.Null },
		);
		const flakyStore = memoryStore();
		await failing(
			runFlow(flaky, {
				store: flakyStore,
				id: "I.flaky:1",
				input: null,
				worker: "w0",
			}),
		);
		const flakyJournal = await shown(flakyStore, "I.flaky:1");

		const three = flow(
			"I.three",
			() =>
				Effect.gen(function* () {
					const said: Array<string> = [];
					for (let turn = 1; turn <= 3; turn += 1) {
						said.push(yield* waitFor<string>("msg"));
					}
					return said;
				}),
			{ version: "1", input: Schema.Null, waits: { msg: anyone } },
		);
		const threeStore = memoryStore();
		const threeRun = {
			store: threeStore,
			id: "I.three:1",
			input: null,
			worker: "w0",
		};
		await run(
			startFlow(threeStore, {
				flow: three,
				id: threeRun.id,
				input: null,
			}),
		);
		for (const said of ["one", "two", "three"]) {
			await run(signal(threeStore, three, threeRun.id, "msg", said));
		}
		await run(runFlow(three, threeRun));
		await run(rewind(threeStore, threeRun.id, 3));
		await run(signal(threeStore, three, threeRun.id, "msg", "four"));
		expect(await run(runFlow(three, threeRun))).toEqual([
			"one",
			"two",
			"three",
		]);
		const rewoundRaw = await raw(threeStore, threeRun.id);
		const rewoundShown = await shown(threeStore, threeRun.id);

		const history = JSON.parse(
			readFileSync(
				new URL(
					"../test/evals/refund/cases/recorded.history.json",
					import.meta.url,
				),
				"utf8",
			),
		) as {
			readonly id: string;
			readonly facts: ReadonlyArray<{
				readonly entityId: string;
				readonly seq: number;
				readonly kind: string;
				readonly payload: JournalFact["payload"];
				readonly recordedAt: string;
			}>;
		};
		const refund = history.facts
			.filter((fact) => fact.entityId === history.id)
			.map(
				(fact): JournalFact => ({
					seq: fact.seq,
					kind: fact.kind,
					payload: fact.payload,
					at: Date.parse(fact.recordedAt),
				}),
			);

		const hand = (
			seq: number,
			payload: JournalFact["payload"],
		): JournalFact => ({ seq, kind: payload.type, payload, at: seq });
		const byHand = [
			hand(1, { type: "flow_started", flow: "I.hand", version: "1" }),
			hand(2, { type: "step_completed", step: 1, result: "a number" }),
			hand(3, { type: "step_completed", step: "1", result: "a string" }),
			hand(4, { type: "wait_started", name: 7, kind: "signal" }),
			hand(5, { type: "wait_ended", name: 7, signal: 1 }),
			hand(6, { type: "wait_ended", name: "7", signal: 2 }),
			hand(7, { type: "guard_refused", name: 7, reason: "seven" }),
			hand(8, { type: "step_failed", step: null }),
			hand(9, { type: "step_completed", result: "no step" }),
		];
		byHand.push(byHand[2] as JournalFact);

		expect(conversation.at(-1)?.kind).toBe("flow_completed");
		expect(
			conversation.filter((fact) => fact.kind === "wait_ended"),
		).toHaveLength(50);
		expect(guardJournal.map((fact) => fact.kind).slice(-2)).toEqual([
			"guard_refused",
			"flow_failed",
		]);
		expect(flakyJournal.map((fact) => fact.kind)).toContain("step_failed");
		expect(rewoundRaw.map((fact) => fact.kind)).toContain("rewound");
		expect(refund).toHaveLength(8);

		const tally = { compared: 0 };
		const found = [
			...pushed("the conversation", conversation, tally),
			...pushed("the guard", guardJournal, tally),
			...pushed("the attempts", flakyJournal, tally),
			...pushed("the rewound journal, raw", rewoundRaw, tally),
			...pushed("the rewound journal, visible", rewoundShown, tally),
			...pushed("the refund history", refund, tally),
			...pushed("by hand", byHand, tally),
		];
		const cut = [...conversation];
		found.push(...differences("spliced", cut, conversation, tally));
		cut.splice(2, 1);
		found.push(
			...differences("spliced, one removed", cut, conversation, tally),
		);
		cut.splice(4, 1);
		cut.push(stranger);
		found.push(
			...differences(
				"spliced, one removed and one pushed",
				cut,
				[...conversation, stranger],
				tally,
			),
		);
		expect(found).toEqual([]);
		expect(tally.compared).toBeGreaterThan(100_000);
	});

	type Read =
		| { readonly load: string; readonly range: unknown; readonly rows: number }
		| {
				readonly highest: string;
				readonly kind?: string;
				readonly answer: number;
		  }
		| { readonly instance: string; readonly state: string | undefined }
		| { readonly current: string; readonly answer: string | undefined }
		| {
				readonly named: string;
				readonly reads: ReadonlyArray<readonly [string, number]>;
				readonly rows: number;
		  }
		| { readonly keyed: string; readonly key: string; readonly found: boolean };

	const counting = (
		inner: Store,
	): { readonly reads: Array<Read>; readonly store: Store } => {
		const reads: Array<Read> = [];
		return {
			reads,
			store: {
				...inner,
				load: (entityId, range) =>
					Effect.tap(inner.load(entityId, range), (facts) =>
						Effect.sync(() => {
							reads.push({
								load: entityId,
								range: range ?? null,
								rows: facts.length,
							});
						}),
					),
				highest: (entityId) =>
					Effect.tap(inner.highest(entityId), (answer) =>
						Effect.sync(() => {
							reads.push({ highest: entityId, answer });
						}),
					),
				highestOfKind: (entityId, kind) =>
					Effect.tap(inner.highestOfKind(entityId, kind), (answer) =>
						Effect.sync(() => {
							reads.push({ highest: entityId, kind, answer });
						}),
					),
				current: (first) =>
					Effect.tap(inner.current(first), (answer) =>
						Effect.sync(() => {
							reads.push({ current: first, answer });
						}),
					),
				instance: (id) =>
					Effect.tap(inner.instance(id), (row) =>
						Effect.sync(() => {
							reads.push({ instance: id, state: row?.state });
						}),
					),
				named: (entityId, named, limit) =>
					Effect.tap(inner.named(entityId, named, limit), (facts) =>
						Effect.sync(() => {
							reads.push({
								named: entityId,
								reads: named,
								rows: facts.length,
							});
						}),
					),
				keyed: (entityId, key) =>
					Effect.tap(inner.keyed(entityId, key), (fact) =>
						Effect.sync(() => {
							reads.push({ keyed: entityId, key, found: fact !== undefined });
						}),
					),
			},
		};
	};

	const dropping = (inner: Store): Store => ({
		...inner,
		load: (entityId) => inner.load(entityId),
	});

	it("signal to a starter wait reads its thread's current segment, the flow's row, the inbox's highest, then the row again, one read each; through a store that drops the range it lands at the same seq; runFlow refuses an id already holding facts BadFlowId, writing nothing", async () => {
		const long = flow(
			"C.long",
			() =>
				Effect.gen(function* () {
					for (let turn = 1; turn <= 51; turn += 1) yield* waitFor("msg");
					return "done";
				}),
			{
				version: "1",
				input: Schema.Null,
				waits: { msg: { answer: "starter", payload: Schema.Unknown } },
			},
		);
		const id = "C.long:1";
		const options = (store: Store) => ({
			store,
			id,
			input: null,
			worker: "w0",
			by: "user:ada" as const,
		});
		const seeded = async (store: Store) => {
			for (let turn = 1; turn <= 50; turn += 1) {
				await failing(runFlow(long, options(store)));
				await run(signal(store, long, id, "msg", { turn }).pipe(sentBy("ada")));
			}
		};

		const inner = memoryStore();
		await seeded(inner);
		expect(await run(inner.load(id))).toHaveLength(100);
		expect(await run(inner.load(inboxOf(id)))).toHaveLength(50);
		const { reads, store } = counting(inner);
		const sent = await run(
			signal(store, long, id, "msg", { turn: 51 }).pipe(sentBy("ada")),
		);
		expect(reads).toEqual([
			{ current: id, answer: id },
			{ instance: id, state: "waiting" },
			{ highest: inboxOf(id), answer: 50 },
			{ instance: id, state: "waiting" },
		]);
		expect(sent).toMatchObject({ entityId: inboxOf(id), seq: 51 });

		const other = memoryStore();
		await seeded(other);
		const through = await run(
			signal(dropping(other), long, id, "msg", { turn: 51 }).pipe(
				sentBy("ada"),
			),
		);
		expect(through).toMatchObject({ entityId: inboxOf(id), seq: sent.seq });
		expect(
			await failing(
				signal(dropping(other), long, id, "msg", "x").pipe(sentBy("bob")),
			),
		).toBeInstanceOf(NotAdmitted);
		expect(await run(runFlow(long, options(other)))).toBe("done");
		expect(
			await failing(
				signal(dropping(other), long, id, "msg", "late").pipe(sentBy("ada")),
			),
		).toBeInstanceOf(FlowEnded);
		expect(await run(other.load(inboxOf(id)))).toHaveLength(51);

		const second = memoryStore();
		const ticket = "C.long:2";
		await run(
			second.append([{ entityId: ticket, facts: [{ type: "TicketCreated" }] }]),
		);
		expect(
			await failing(runFlow(long, { ...options(second), id: ticket })),
		).toBeInstanceOf(BadFlowId);
		expect(
			(await run(second.load(ticket))).map(
				(fact) => `${fact.seq} ${fact.kind}`,
			),
		).toEqual(["1 TicketCreated"]);
		expect(await run(second.instance(ticket))).toBeUndefined();
	});

	it("an open wait reads its name above its bound alone: resumed for its 51st with the 51st signal there, one read of msg above 50 answering 1 fact", async () => {
		const loop = flow(
			"C.loop",
			() =>
				Effect.gen(function* () {
					let last: unknown;
					for (let turn = 1; turn <= 51; turn += 1)
						last = yield* waitFor("msg");
					return last;
				}),
			{
				version: "1",
				input: Schema.Null,
				waits: { msg: { answer: "anyone", payload: Schema.Unknown } },
			},
		);
		const id = "C.loop:1";
		const seeded = async (store: Store) => {
			const options = { store, id, input: null, worker: "w0" };
			await failing(runFlow(loop, options));
			for (let turn = 1; turn <= 50; turn += 1) {
				await run(signal(store, loop, id, "msg", `turn ${turn}`));
				await failing(runFlow(loop, options));
			}
			await run(signal(store, loop, id, "msg", "turn 51"));
		};
		const inner = memoryStore();
		await seeded(inner);
		const { reads, store } = counting(inner);
		expect(
			await run(runFlow(loop, { store, id, input: null, worker: "w1" })),
		).toBe("turn 51");
		expect(
			reads.filter(
				(read) =>
					("load" in read
						? read.load
						: "highest" in read
							? read.highest
							: "named" in read
								? read.named
								: "keyed" in read
									? read.keyed
									: "current" in read
										? read.current
										: read.instance) === inboxOf(id),
			),
		).toEqual([{ named: inboxOf(id), reads: [["msg", 50]], rows: 1 }]);
		const journal = await run(inner.load(id));
		expect(
			journal.filter((fact) => fact.kind === "wait_ended").at(-1)?.payload,
		).toMatchObject({
			name: "msg",
			signal: 51,
			payload: "turn 51",
		});
	});

	it("a signal to a closed segment lands on its thread's inbox after one read of the thread's current segment, that one's row (whether it was started), the inbox's highest and, keyed, the key's one read, and the row again; a flow that completed with an empty inbox refuses completed after the same reads", async () => {
		const short = flow(
			"C.short",
			() =>
				Effect.gen(function* () {
					yield* waitFor("msg");
					return yield* step("close", continueAs({}));
				}),
			{
				version: "1",
				input: Schema.Struct({}),
				waits: { msg: { answer: "anyone", payload: Schema.Unknown } },
			},
		);
		const id = "C.short:1";
		const inner = memoryStore();
		const options = { store: inner, id, input: {}, worker: "w0" };
		await failing(runFlow(short, options));
		await run(signal(inner, short, id, "msg", "m1"));
		expect(await run(runFlow(short, options))).toBe(`${id}#2`);
		const journal = await run(inner.load(id));
		expect(journal.at(-1)?.kind).toBe("flow_closed");
		const inbox = await run(inner.load(inboxOf(id)));
		expect(inbox.map((fact) => fact.kind)).toEqual(["message_received"]);
		const { reads, store } = counting(inner);
		for (const key of [undefined, "k-late"]) {
			await run(signal(store, short, id, "msg", "late", { key }));
		}
		const current: Read = { current: id, answer: `${id}#2` };
		const row: Read = { instance: `${id}#2`, state: "open" };
		expect(reads).toEqual([
			current,
			row,
			{ highest: inboxOf(id), answer: 1 },
			row,
			current,
			row,
			{ highest: inboxOf(id), answer: 2 },
			{ keyed: inboxOf(id), key: "k-late", found: false },
			row,
		]);
		expect(await run(inner.load(id))).toEqual(journal);
		expect(await run(inner.load(inboxOf(id)))).toHaveLength(3);

		const plain = flow("C.plain", () => Effect.succeed("done"), {
			version: "1",
			input: Schema.Null,
			waits: { msg: { answer: "anyone", payload: Schema.Unknown } },
		});
		const other = memoryStore();
		const plainId = "C.plain:1";
		expect(
			await run(
				runFlow(plain, {
					store: other,
					id: plainId,
					input: null,
					worker: "w0",
				}),
			),
		).toBe("done");
		const counted = counting(other);
		const ended = await failing(
			signal(counted.store, plain, plainId, "msg", "x"),
		);
		expect(ended).toBeInstanceOf(FlowEnded);
		expect(ended).toMatchObject({
			id: plainId,
			flow: "C.plain",
			end: "completed",
		});
		const asked: Read = { current: plainId, answer: plainId };
		expect(counted.reads).toEqual([
			asked,
			{ instance: plainId, state: "completed" },
			{ highest: inboxOf(plainId), answer: 0 },
			{ instance: plainId, state: "completed" },
			asked,
		]);
		expect(await run(other.load(inboxOf(plainId)))).toEqual([]);
	});
});

describe("the thread's holder", () => {
	it("threadOf is <id>/thread; holderOf answers the id before any handoff; a handoff step's record, the next flow's started and thread_held fenced at the thread's highest, is one append of three writes, its entities the next flow and the thread; holderOf then answers the next, the last thread_held winning; a flow that passed nothing on holds its own thread", async () => {
		expect(threadOf("a:1")).toBe("a:1/thread");
		const base = memoryStore();
		const appends: Array<Array<string>> = [];
		const store: Store = {
			...base,
			append: (writes, options) => {
				appends.push(
					writes.map(
						(write) =>
							`${write.entityId}@${write.after ?? "-"}:${write.facts.map((fact) => fact.type).join("+")}`,
					),
				);
				return base.append(writes, options);
			},
		};
		expect(await run(holderOf(store, "a:1"))).toBe("a:1");
		const handoff = <I, A, E>(
			first: string,
			next: string,
			definition: Flow<I, A, E>,
			input: I,
		) =>
			step(
				"handoff",
				Effect.gen(function* () {
					const context = yield* FlowContext;
					const thread = threadOf(first);
					yield* started(definition, next, input);
					yield* stage({
						entityId: thread,
						after: yield* context.store.highest(thread),
						facts: [{ type: "thread_held", flow: next }],
					});
					return { result: next };
				}),
			);
		const C = flow("C", () => waitFor("billing"), {
			version: "1",
			input: Schema.Undefined,
			waits: { billing: { answer: "anyone", payload: Schema.Unknown } },
		});
		const B = flow("B", (input) => handoff(input.first, "c:1", C, undefined), {
			version: "1",
			input: Schema.Struct({ first: Schema.String }),
		});
		const A = flow(
			"A",
			() =>
				Effect.gen(function* () {
					const { id } = yield* FlowContext;
					return yield* handoff(id, "b:1", B, { first: id });
				}),
			{ version: "1", input: Schema.Undefined },
		);
		await run(runFlow(A, { store, id: "a:1", input: undefined, worker: "w0" }));
		expect(appends).toEqual([
			["a:1@0:flow_started"],
			["a:1@1:step_started"],
			[
				"b:1@0:flow_started",
				"a:1/thread@0:thread_held",
				"a:1@2:step_completed",
			],
			["a:1@3:flow_completed"],
		]);
		const completed = (await run(base.load("a:1"))).find(
			(fact) => fact.kind === "step_completed",
		);
		expect(completed?.payload.entities).toEqual(["b:1", "a:1/thread"]);
		expect(await run(holderOf(store, "a:1"))).toBe("b:1");
		await run(
			runFlow(B, {
				store,
				id: "b:1",
				input: undefined as never,
				worker: "w0",
			}),
		);
		expect(
			(await run(base.load(threadOf("a:1")))).map((fact) => fact.payload),
		).toEqual([
			{ type: "thread_held", flow: "b:1" },
			{ type: "thread_held", flow: "c:1" },
		]);
		expect(await run(holderOf(store, "a:1"))).toBe("c:1");
		expect(await run(holderOf(store, "b:1"))).toBe("b:1");
	});

	it("a thread handed to a flow that then closes is followed to its last holder: A's step records B's started beside thread_held { flow: B } on A/thread fenced at its highest; B's segments 1 and 2 each take one message, sent to holderOf(A), and close, writing nothing on B/thread, and segment 3 waits; holderOf(A) is B before B runs, B#2 after B's close and B#3 after B#2's, holderOf(B) and holderOf(B#2) alike, each answering the thread's open segment; A/thread holds [B], B/thread nothing", async () => {
		const store = memoryStore();
		const A = "H.a:1";
		const B = "H.b:1";
		const chat = flow(
			"H.b",
			(input) =>
				Effect.gen(function* () {
					const message = yield* waitFor<string>("msg");
					if (input.segment >= 3) return message;
					return yield* step(
						"close",
						continueAs({ segment: input.segment + 1 }),
					);
				}),
			{
				version: "1",
				input: Schema.Struct({ segment: Schema.Number }),
				waits: { msg: { answer: "anyone", payload: Schema.Unknown } },
			},
		);
		const handing = flow(
			"H.a",
			() =>
				step(
					"handoff",
					Effect.gen(function* () {
						const context = yield* FlowContext;
						const thread = threadOf(context.id);
						yield* started(chat, B, { segment: 1 });
						yield* stage({
							entityId: thread,
							after: yield* context.store.highest(thread),
							facts: [{ type: "thread_held", flow: B }],
						});
						return { result: B };
					}),
				),
			{ version: "1", input: Schema.Undefined },
		);
		const holders = async (...ids: ReadonlyArray<string>) => {
			const answers: Array<string> = [];
			for (const id of ids) answers.push(await run(holderOf(store, id)));
			return answers;
		};
		const runHolder = (holder: string) =>
			run(
				Effect.result(
					runFlow(chat, {
						store,
						id: holder,
						input: { segment: 1 },
						worker: "w0",
					}),
				),
			);
		const turn = async (message: string) => {
			const holder = await run(holderOf(store, A));
			await run(signal(store, chat, holder, "msg", message));
			return runHolder(holder);
		};
		expect(
			await run(
				runFlow(handing, { store, id: A, input: undefined, worker: "w0" }),
			),
		).toBe(B);
		expect(await holders(A)).toEqual([B]);
		expect(await turn("one")).toMatchObject({
			_tag: "Success",
			success: `${B}#2`,
		});
		expect(await holders(A, B, `${B}#2`)).toEqual([
			`${B}#2`,
			`${B}#2`,
			`${B}#2`,
		]);
		expect(await turn("two")).toMatchObject({
			_tag: "Success",
			success: `${B}#3`,
		});
		expect(await holders(A, B, `${B}#2`)).toEqual([
			`${B}#3`,
			`${B}#3`,
			`${B}#3`,
		]);
		expect(await runHolder(`${B}#3`)).toMatchObject({
			_tag: "Failure",
			failure: { _tag: "Waiting", name: "msg" },
		});
		const held = async (first: string) =>
			(await run(store.load(threadOf(first)))).map((fact) => fact.payload.flow);
		expect(await held(A)).toEqual([B]);
		expect(await held(B)).toEqual([]);
	});

	it("holderOf on threads written by hand, one load of <current>/thread per flow read: a plain id with no thread one load; a handoff then a close followed through both threads, then a second close, a segment followed through its first id's thread; a flow handing on by its own thread, and by the first id's; a circle, through the start or not, dies naming the ids in the order read; a thread naming its own flow ends there; a thread_held whose flow is not a string passed over; a thread_held naming a segment answers that segment (the stated limit)", async () => {
		const counting = () => {
			const base = memoryStore();
			const loads: Array<string> = [];
			const store: Store = {
				...base,
				load: (entityId, range) =>
					Effect.suspend(() => {
						loads.push(entityId);
						return base.load(entityId, range);
					}),
			};
			const hold = (first: string, ...flows: ReadonlyArray<unknown>) =>
				run(
					base.append([
						{
							entityId: threadOf(first),
							facts: flows.map((held) => ({ type: "thread_held", flow: held })),
						},
					]),
				);
			const ask = async (id: string) => {
				loads.length = 0;
				const exit = await run(Effect.exit(holderOf(store, id)));
				return Exit.isSuccess(exit)
					? { answer: exit.value, loads: [...loads] }
					: {
							died: Cause.hasDies(exit.cause),
							message: (Cause.squash(exit.cause) as Error).message,
							loads: [...loads],
						};
			};
			return { hold, ask };
		};
		const plain = counting();
		expect(await plain.ask("x:1")).toEqual({
			answer: "x:1",
			loads: ["x:1/thread"],
		});

		const closed = counting();
		await closed.hold("A", "B");
		await closed.hold("B", "B#2");
		expect(await closed.ask("A")).toEqual({
			answer: "B#2",
			loads: ["A/thread", "B/thread", "B#2/thread"],
		});
		await closed.hold("B", "B#3");
		expect(await closed.ask("A")).toEqual({
			answer: "B#3",
			loads: ["A/thread", "B/thread", "B#3/thread"],
		});
		expect(await closed.ask("B#2")).toEqual({
			answer: "B#3",
			loads: ["B/thread", "B#3/thread"],
		});

		const own = counting();
		await own.hold("A", "B");
		await own.hold("B", "C");
		expect(await own.ask("A")).toEqual({
			answer: "C",
			loads: ["A/thread", "B/thread", "C/thread"],
		});

		const convention = counting();
		await convention.hold("A", "B", "C");
		expect(await convention.ask("A")).toEqual({
			answer: "C",
			loads: ["A/thread", "C/thread"],
		});

		const circle = counting();
		await circle.hold("A", "B");
		await circle.hold("B", "A");
		expect(await circle.ask("A")).toEqual({
			died: true,
			message: "holderOf: A's thread leads in a circle: A → B → A",
			loads: ["A/thread", "B/thread"],
		});

		const inner = counting();
		await inner.hold("A", "B");
		await inner.hold("B", "C");
		await inner.hold("C", "B");
		expect(await inner.ask("A")).toEqual({
			died: true,
			message: "holderOf: A's thread leads in a circle: A → B → C → B",
			loads: ["A/thread", "B/thread", "C/thread"],
		});

		const itself = counting();
		await itself.hold("A", "A");
		expect(await itself.ask("A")).toEqual({
			answer: "A",
			loads: ["A/thread"],
		});

		const mixed = counting();
		await mixed.hold("A", "B", 42);
		expect(await mixed.ask("A")).toEqual({
			answer: "B",
			loads: ["A/thread", "B/thread"],
		});

		const unread = counting();
		await unread.hold("A", 42);
		expect(await unread.ask("A")).toEqual({
			answer: "A",
			loads: ["A/thread"],
		});

		const segment = counting();
		await segment.hold("A", "B#2");
		await segment.hold("B", "B#2", "B#3");
		expect(await segment.ask("A")).toEqual({
			answer: "B#2",
			loads: ["A/thread", "B#2/thread"],
		});
	});
});

describe("a step records what it read", () => {
	it("a step's answer naming reads records them on its step_completed as reads, after entities, the distinct names in the order given; a step reading an entity it also wrote names it in both; stepReads gives them, stepEntities never", async () => {
		const store = memoryStore();
		await run(
			store.append([
				{
					entityId: "Agent:a-1",
					facts: [{ type: "agent_configured", persona: "Ada", model: "fast" }],
				},
			]),
		);
		const definition = flow(
			"reader",
			() =>
				Effect.gen(function* () {
					yield* step(
						"config",
						Effect.gen(function* () {
							const { store } = yield* FlowContext;
							const held = visible(
								yield* Effect.orDie(store.load("Agent:a-1")),
							);
							return { result: held.length, reads: ["Agent:a-1", "Agent:a-1"] };
						}),
					);
					yield* step(
						"note",
						Effect.gen(function* () {
							yield* stage({
								entityId: "ticket-1",
								facts: [{ type: "noted" }],
							});
							return {
								result: "noted",
								reads: ["ticket-1", "Agent:a-1"],
							};
						}),
					);
				}),
			{ version: "1", input: Schema.Struct({}) },
		);
		await run(
			runFlow(definition, {
				store,
				id: "f:reader",
				input: {},
				worker: "w0",
			}),
		);
		const journal = await run(store.load("f:reader"));
		const steps = journal.filter((f) => f.kind === "step_completed");
		expect(steps.map((f) => f.payload)).toEqual([
			{
				type: "step_completed",
				step: "config",
				result: 1,
				worker: "w0",
				entities: [],
				reads: ["Agent:a-1"],
			},
			{
				type: "step_completed",
				step: "note",
				result: "noted",
				worker: "w0",
				entities: ["ticket-1"],
				reads: ["ticket-1", "Agent:a-1"],
				from: { "ticket-1": 1 },
			},
		]);
		expect(steps.map((f) => Object.keys(f.payload))).toEqual([
			["type", "step", "result", "worker", "entities", "reads"],
			["type", "step", "result", "worker", "entities", "reads", "from"],
		]);
		expect(stepReads(journal)).toEqual(["Agent:a-1", "ticket-1"]);
		expect(stepEntities(journal)).toEqual(["ticket-1"]);
		expect((await run(store.load("Agent:a-1"))).map((f) => f.seq)).toEqual([1]);
	});

	it("a step whose answer names no reads, or reads: [], writes the bytes it wrote before: no reads key", async () => {
		const store = memoryStore();
		const definition = flow(
			"plain",
			() =>
				Effect.gen(function* () {
					yield* step(
						"a",
						Effect.gen(function* () {
							yield* stage({ entityId: "t-1", facts: [{ type: "x" }] });
							return { result: 1 };
						}),
					);
					yield* step("b", Effect.succeed({ result: 2, reads: [] }));
					yield* step("c", Effect.succeed({ result: 3, reads: undefined }));
				}),
			{ version: "1", input: Schema.Struct({}) },
		);
		await run(
			runFlow(definition, { store, id: "f:plain", input: {}, worker: "w0" }),
		);
		const steps = (await run(store.load("f:plain"))).filter(
			(f) => f.kind === "step_completed",
		);
		expect(steps.map((f) => JSON.stringify(f.payload))).toEqual([
			'{"type":"step_completed","step":"a","result":1,"worker":"w0","entities":["t-1"],"from":{"t-1":1}}',
			'{"type":"step_completed","step":"b","result":2,"worker":"w0","entities":[]}',
			'{"type":"step_completed","step":"c","result":3,"worker":"w0","entities":[]}',
		]);
	});
});

describe("a long conversation closes into segments", () => {
	const logging = (base: Store) => {
		const appends: Array<Array<string>> = [];
		const store: Store = {
			...base,
			append: (writes, options) => {
				appends.push(
					writes.map(
						(write) =>
							`${write.entityId}@${write.after ?? "-"}:${write.facts.map((fact) => fact.type).join("+")}`,
					),
				);
				return base.append(writes, options);
			},
		};
		return { store, appends };
	};

	const Segment = Schema.Struct({
		segment: Schema.Number,
		summary: Schema.optional(Schema.String),
	});

	const STARTED: FlowOptions<typeof Segment.Type> = {
		input: Segment,
		waits: { msg: { answer: "starter", payload: Schema.Unknown } },
		version: "1",
	};

	const chat = (
		last: number,
		options: Partial<FlowOptions<typeof Segment.Type>> = {},
	) =>
		flow(
			"Order.chat",
			(input) =>
				Effect.gen(function* () {
					const message = yield* waitFor<string>("msg");
					const said = yield* step(
						"reply",
						Effect.succeed({ result: `${input.segment}:${message}` }),
					);
					if (input.segment >= last) return { said };
					return yield* step(
						"close",
						continueAs({ segment: input.segment + 1, summary: said }),
					);
				}),
			{ ...STARTED, ...options },
		);

	const passed = (flow: string, thread: string, holder: string) =>
		`${flow} no longer holds the thread ${thread}: ${holder} does; next: call continueAs once, as the body's last step`;

	it("continueAs in the closing step records, in that step's one append, the next segment's flow_started as the closing one's own (its flow, then version, from, by and cut as recorded, the input given) written new, with the bounds its segment took, beside the step_completed whose result is the next id and whose entities are the next alone, nothing written on the thread or the inbox, and after it the segment's end, flow_closed { to: <next> }; runFlow answers the next id; a segment recording none of from, by and cut copies none, and one recording a listing copies it", async () => {
		const { store, appends } = logging(memoryStore());
		const first = "Order.chat:o-1";
		const next = `${first}#2`;
		const definition = chat(2);
		const from = { page: "/chat/:id", entity: "o-1", tools: ["lookup"] };
		const opened = await run(
			Effect.result(
				runFlow(definition, {
					store,
					id: first,
					input: { segment: 1 },
					worker: "w0",
					by: "user:u1",
					from,
					cut: ["lookup"],
				}),
			),
		);
		expect(opened).toMatchObject({
			_tag: "Failure",
			failure: { _tag: "Waiting" },
		});
		await run(
			signal(store, definition, first, "msg", "hello").pipe(sentBy("u1")),
		);
		appends.length = 0;
		const out = await run(
			runFlow(definition, {
				store,
				id: first,
				input: { segment: 1 },
				worker: "w0",
			}),
		);
		expect(out).toBe(next);
		const thread = threadOf(first);
		expect(
			appends.filter((append) =>
				append.some((write) => write.startsWith(`${next}@`)),
			),
		).toEqual([
			[
				`${next}@0:flow_started`,
				`${first}@6:step_completed`,
				`${first}@7:flow_closed`,
			],
		]);
		expect(
			(await run(store.load(inboxOf(first)))).map((fact) => [
				fact.seq,
				fact.payload,
			]),
		).toEqual([
			[
				1,
				{
					type: "message_received",
					name: "msg",
					payload: "hello",
					from: "user:u1",
				},
			],
		]);
		const segment = await run(store.load(next));
		expect(segment.map((fact) => JSON.stringify(fact.payload))).toEqual([
			'{"type":"flow_started","flow":"Order.chat","input":{"segment":2,"summary":"1:hello"},"version":"1","from":{"page":"/chat/:id","entity":"o-1","tools":["lookup"]},"by":"user:u1","cut":["lookup"],"bounds":[["msg",1]]}',
		]);
		expect(await run(store.load(thread))).toEqual([]);
		const journal = await run(store.load(first));
		expect(
			journal
				.filter((fact) => fact.seq > 5)
				.map((fact) => JSON.stringify(fact.payload)),
		).toEqual([
			'{"type":"step_started","step":"close","worker":"w0"}',
			`{"type":"step_completed","step":"close","result":"${next}","worker":"w0","entities":["${next}"],"from":{"${next}":1}}`,
			`{"type":"flow_closed","to":"${next}","worker":"w0"}`,
		]);

		const anyone = chat(2, {
			version: "1",
			waits: { msg: { answer: "anyone", payload: Schema.Unknown } },
		});
		for (const [bare, listed] of [
			["Order.chat:o-9", {}],
			["Order.chat:o-8", { listing: "full" }],
		] as const) {
			await run(
				store.append([
					{
						entityId: bare,
						facts: [
							{
								type: "flow_started",
								flow: "Order.chat",
								input: { segment: 1 },
								version: "1",
								...listed,
							},
						],
						after: 0,
					},
				]),
			);
			await run(signal(store, anyone, bare, "msg", "hi"));
			await run(
				runFlow(anyone, {
					store,
					id: bare,
					input: { segment: 1 },
					worker: "w0",
				}),
			);
			expect(
				(await run(store.load(`${bare}#2`))).map((fact) =>
					JSON.stringify(fact.payload),
				),
			).toEqual([
				`{"type":"flow_started","flow":"Order.chat","input":{"segment":2,"summary":"1:hi"},"version":"1",${JSON.stringify(listed).slice(1, -1)}${Object.keys(listed).length === 0 ? "" : ","}"bounds":[["msg",1]]}`,
			]);
		}
	});

	it("the next id is <first>#2 from a plain id and <first>#<n+1> from <first>#<n>: a chain of three, each close's append writing nothing on the thread, holderOf answering the open segment for the first id and for a segment, and a plain id with no thread itself; a step after the close in one pass dies naming the close, nothing written after the segment's end, one next segment; a new flow at a plain id ending #5 fails BadFlowId, writing nothing; a flow whose thread was handed on fails ThreadPassed at its close, nothing of the close written", async () => {
		const { store, appends } = logging(memoryStore());
		const first = "Order.chat:o-2";
		const thread = threadOf(first);
		const definition = chat(3);
		await run(
			Effect.result(
				runFlow(definition, {
					store,
					id: first,
					input: { segment: 1 },
					worker: "w0",
					by: "user:u1",
				}),
			),
		);
		const routed: Array<string> = [];
		const ends: Array<unknown> = [];
		for (const message of ["one", "two", "three"]) {
			const holder = await run(holderOf(store, first));
			routed.push(holder);
			await run(
				signal(store, definition, holder, "msg", message).pipe(sentBy("u1")),
			);
			ends.push(
				await run(
					runFlow(definition, {
						store,
						id: holder,
						input: { segment: 1 },
						worker: "w0",
					}),
				),
			);
		}
		expect(routed).toEqual([first, `${first}#2`, `${first}#3`]);
		expect(ends).toEqual([`${first}#2`, `${first}#3`, { said: "3:three" }]);
		expect(
			appends.filter((append) =>
				append.some((write) => write.endsWith(":flow_closed")),
			),
		).toEqual([
			[
				`${first}#2@0:flow_started`,
				`${first}@6:step_completed`,
				`${first}@7:flow_closed`,
			],
			[
				`${first}#3@0:flow_started`,
				`${first}#2@6:step_completed`,
				`${first}#2@7:flow_closed`,
			],
		]);
		expect(await run(store.load(thread))).toEqual([]);
		for (const [id, input] of [
			[`${first}#2`, { segment: 2, summary: "1:one" }],
			[`${first}#3`, { segment: 3, summary: "2:two" }],
		] as const) {
			const [started] = await run(store.load(id));
			expect(started?.payload, id).toMatchObject({ input, by: "user:u1" });
		}
		expect(await run(holderOf(store, first))).toBe(`${first}#3`);
		expect(await run(holderOf(store, `${first}#2`))).toBe(`${first}#3`);
		expect(await run(holderOf(store, "Order.chat:nobody"))).toBe(
			"Order.chat:nobody",
		);

		const twice = flow(
			"Twice",
			() =>
				Effect.gen(function* () {
					yield* step("close", continueAs({ n: 2 }), { key: "a" });
					return yield* step("close", continueAs({ n: 3 }), { key: "b" });
				}),
			{
				version: "1",
				input: Schema.Union([
					Schema.Undefined,
					Schema.Struct({ n: Schema.Number }),
				]),
			},
		);
		const died = await run(
			Effect.exit(
				runFlow(twice, { store, id: "t", input: undefined, worker: "w0" }),
			),
		);
		expect(
			Exit.isFailure(died) ? (Cause.squash(died.cause) as Error).message : died,
		).toBe(
			't closed into t#2, so nothing more is written; next: close in the body\'s last step, yield* step("close", continueAs(input))',
		);
		const journal = await run(store.load("t"));
		expect(
			journal.map((fact) =>
				typeof fact.payload.step === "string"
					? `${fact.kind}(${fact.payload.step})`
					: fact.kind,
			),
		).toEqual([
			"flow_started",
			"step_started(close-a)",
			"step_completed(close-a)",
			"flow_closed",
		]);
		expect((await run(store.load("t#2"))).map((fact) => fact.kind)).toEqual([
			"flow_started",
		]);

		const plain = flow("Support.chat", () => step("close", continueAs({})), {
			version: "1",
			input: Schema.Undefined,
		});
		const id5 = "Support.chat:ticket#5";
		expect(
			await run(
				Effect.result(
					runFlow(plain, { store, id: id5, input: undefined, worker: "w0" }),
				),
			),
		).toMatchObject({
			_tag: "Failure",
			failure: {
				_tag: "BadFlowId",
				id: id5,
				reason: "it ends #5, a segment of a longer conversation",
			},
		});
		expect(await run(store.load(id5))).toEqual([]);

		const ticket = "Support.chat:ticket";
		await run(
			store.append([
				{
					entityId: threadOf(ticket),
					facts: [{ type: "thread_held", flow: "Support.chat:other" }],
				},
			]),
		);
		expect(
			await run(
				Effect.result(
					runFlow(plain, { store, id: ticket, input: undefined, worker: "w0" }),
				),
			),
		).toMatchObject({
			_tag: "Failure",
			failure: {
				_tag: "FlowFailed",
				error: passed(ticket, threadOf(ticket), "Support.chat:other"),
			},
		});
		expect(await run(store.load(`${ticket}#2`))).toEqual([]);
	});
});

describe("a close stages on its step's unit of work", () => {
	it("a step that maps continueAs's answer, and a step that runs it and answers something else, each still close: the next segment's flow_started and flow_closed land in the step's append, runFlow answering the next id; in a body outside a step it does not compile (flow.typetest.ts)", async () => {
		const store = memoryStore();
		for (const [id, closing] of [
			[
				"Order.chat:o-5",
				Effect.map(continueAs({ summary: "s" }), () => ({ result: "mapped" })),
			],
			[
				"Order.chat:o-6",
				Effect.gen(function* () {
					yield* continueAs({ summary: "s" });
					return { result: "other" };
				}),
			],
		] as const) {
			const mapped = flow("Order.chat", () => step("close", closing), {
				version: "1",
				input: Schema.Union([
					Schema.Undefined,
					Schema.Struct({ summary: Schema.String }),
				]),
			});
			expect(
				await run(
					runFlow(mapped, { store, id, input: undefined, worker: "w0" }),
				),
			).toBe(`${id}#2`);
			const journal = await run(store.load(id));
			expect(journal.map((fact) => fact.kind)).toEqual([
				"flow_started",
				"step_started",
				"step_completed",
				"flow_closed",
			]);
			expect(journal.at(-1)?.payload).toEqual({
				type: "flow_closed",
				to: `${id}#2`,
				worker: "w0",
			});
			expect(
				(await run(store.load(`${id}#2`))).map((fact) => fact.payload),
			).toEqual([
				{
					type: "flow_started",
					flow: "Order.chat",
					input: { summary: "s" },
					version: "1",
				},
			]);
			expect(await run(holderOf(store, id))).toBe(`${id}#2`);
		}
	});
});

describe("a step's write names its strategy", () => {
	const outcome = async <A, E>(effect: Effect.Effect<A, E>) => {
		const exit = await run(Effect.exit(effect));
		return Exit.isFailure(exit) ? Cause.squash(exit.cause) : exit.value;
	};
	const kinds = async (store: Store, id: string) =>
		(await run(store.load(id))).map((fact) => fact.kind);

	it("a close onto a next id that already holds facts fails TakenId, a defect naming the flow, the step and the entity, its message saying what to do; nothing of the close is written: the next id holds its own fact alone, no thread_held, no marker, the journal nothing past step_started", async () => {
		const store = memoryStore();
		const first = "S.close:t2";
		const next = `${first}#2`;
		await run(
			store.append([{ entityId: next, facts: [{ type: "squatter" }] }]),
		);
		const closing = flow(
			"S.close",
			() => step("close", continueAs({ segment: 2 })),
			{
				version: "1",
				input: Schema.Union([
					Schema.Undefined,
					Schema.Struct({ segment: Schema.Number }),
				]),
			},
		);
		const defect = await outcome(
			runFlow(closing, { store, id: first, input: undefined, worker: "w0" }),
		);
		expect(defect).toBeInstanceOf(TakenId);
		expect(defect).toMatchObject({
			_tag: "TakenId",
			flow: "S.close",
			step: "close",
			entityId: next,
		});
		expect((defect as Error).message).toBe(
			`step "close" of S.close writes ${next} as new, and another entity holds it; next: start it at an id no entity holds`,
		);
		expect(await kinds(store, next)).toEqual(["squatter"]);
		expect(await run(store.load(threadOf(first)))).toEqual([]);
		expect(await run(store.load(inboxOf(first)))).toEqual([]);
		expect(await kinds(store, first)).toEqual(["flow_started", "step_started"]);
	});

	it("a fresh write a fact landed on since the step read it fails the step StaleWrite naming the entity, the seq and the step, fence given or read from after; the journal holds nothing past step_started and the entity nothing of the step", async () => {
		const store = memoryStore();
		const entity = "S.e:4";
		await run(
			store.append([
				{ entityId: entity, facts: [{ type: "opened" }, { type: "moved" }] },
			]),
		);
		const writes: ReadonlyArray<Recorded> = [
			{ entityId: entity, facts: [{ type: "late" }], after: 1 },
			{ entityId: entity, fence: "fresh", facts: [{ type: "late" }], after: 1 },
		];
		for (const [i, write] of writes.entries()) {
			const id = `S.fresh:${i}`;
			const definition = flow(
				"S.fresh",
				() =>
					step(
						"write",
						Effect.gen(function* () {
							yield* stage(write);
							return { result: 1 };
						}),
					),
				{ version: "1", input: Schema.Undefined },
			);
			const error = await outcome(
				runFlow(definition, { store, id, input: undefined, worker: "w0" }),
			);
			expect(error, String(i)).toBeInstanceOf(StaleWrite);
			expect(error, String(i)).toMatchObject({
				_tag: "StaleWrite",
				entityId: entity,
				seq: 2,
				step: "write",
			});
			expect(await kinds(store, id)).toEqual(["flow_started", "step_started"]);
		}
		expect(await kinds(store, entity)).toEqual(["opened", "moved"]);
	});

	it('step(name, effect, { onConflict: "abandon" }) whose fresh write is stale completes the step with none of its record written, an any write among them, its step_completed.abandoned { entityId, seq } after entities and no from, and answers Conflicted, on which the body branches; a resume and a replay answer the same Conflicted, the effect run once', async () => {
		const store = memoryStore();
		const id = "S.abandon:5";
		const entity = "S.e:5";
		const side = "S.side:5";
		await run(
			store.append([{ entityId: entity, facts: [{ type: "opened" }] }]),
		);
		let ran = 0;
		const definition = flow(
			"S.abandon",
			() =>
				Effect.gen(function* () {
					const got = yield* step(
						"bump",
						Effect.gen(function* () {
							ran += 1;
							for (const write of [
								{ entityId: entity, facts: [{ type: "bumped" }], after: 0 },
								{ entityId: side, fence: "any", facts: [{ type: "noted" }] },
							] satisfies ReadonlyArray<Recorded>)
								yield* stage(write);
							return { result: "bumped", whose: "user:ada" };
						}),
						{ onConflict: "abandon" },
					);
					const live = got instanceof Conflicted;
					yield* waitFor("go");
					return got instanceof Conflicted
						? { abandoned: got.entityId, seq: got.seq, live }
						: { bumped: got };
				}),
			{
				version: "1",
				input: Schema.Undefined,
				waits: { go: { answer: "anyone", payload: Schema.Unknown } },
			},
		);
		const options = { store, id, input: undefined, worker: "w0" };
		expect(await outcome(runFlow(definition, options))).toMatchObject({
			_tag: "Waiting",
			name: "go",
		});
		expect(ran).toBe(1);
		const completed = (await run(store.load(id))).find(
			(fact) => fact.kind === "step_completed",
		);
		expect(JSON.stringify(completed?.payload)).toBe(
			'{"type":"step_completed","step":"bump","result":null,"worker":"w0","entities":[],"abandoned":{"entityId":"S.e:5","seq":1}}',
		);
		expect(await kinds(store, entity)).toEqual(["opened"]);
		expect(await run(store.load(side))).toEqual([]);
		await run(signal(store, definition, id, "go", null));
		expect(await run(runFlow(definition, options))).toEqual({
			abandoned: entity,
			seq: 1,
			live: true,
		});
		expect(ran).toBe(1);
		expect(await run(replay(definition, { store, id }))).toEqual({
			id,
			divergence: undefined,
		});
		expect(ran).toBe(1);
	});

	const conversation = (during: { send?: Effect.Effect<void> | undefined }) =>
		flow(
			"S.chat",
			(input) =>
				Effect.gen(function* () {
					if (input.segment === 2) {
						const got: Array<unknown> = [];
						for (let turn = 0; turn < 3; turn++)
							got.push(yield* waitFor("msg"));
						return { got };
					}
					yield* waitFor("msg");
					return yield* step(
						"close",
						Effect.gen(function* () {
							const answer = yield* continueAs({ segment: 2 });
							const send = during.send;
							during.send = undefined;
							if (send !== undefined) yield* send;
							return answer;
						}),
					);
				}),
			{
				version: "1",
				input: Schema.Struct({ segment: Schema.optional(Schema.Number) }),
				waits: { msg: { answer: "anyone", payload: Schema.Unknown } },
			},
		);

	it("a close leaves its untaken signals on the thread's inbox: two sent before the close and one landing while the closing step runs fail nothing; the next segment starts from the bounds the closing one took and its waits take the three in order; a keyed retry of one, sent through the holder, is answered its seq, recorded once", async () => {
		const store = memoryStore();
		const id = "S.chat:t6";
		const next = `${id}#2`;
		const during: { send?: Effect.Effect<void> | undefined } = {};
		const chat = conversation(during);
		const options = (on: string) => ({
			store,
			id: on,
			input: {},
			worker: "w0",
		});
		expect(await outcome(runFlow(chat, options(id)))).toMatchObject({
			_tag: "Waiting",
		});
		await run(signal(store, chat, id, "msg", "m1"));
		await run(
			signal(store, chat, id, "msg", "u1", { key: "k-u1" }).pipe(sentBy("ada")),
		);
		await run(signal(store, chat, id, "msg", "u2"));
		during.send = Effect.asVoid(
			Effect.orDie(signal(store, chat, id, "msg", "m3").pipe(sentBy())),
		);
		expect(await run(runFlow(chat, options(id)))).toBe(next);
		expect(inboxOf(next)).toBe(inboxOf(id));
		expect(
			(await run(store.load(inboxOf(id)))).map((fact) => [
				fact.seq,
				fact.payload,
			]),
		).toEqual([
			[1, { type: "message_received", name: "msg", payload: "m1" }],
			[
				2,
				{
					type: "message_received",
					name: "msg",
					payload: "u1",
					from: "user:ada",
					key: "k-u1",
				},
			],
			[3, { type: "message_received", name: "msg", payload: "u2" }],
			[4, { type: "message_received", name: "msg", payload: "m3" }],
		]);
		const [started] = await run(store.load(next));
		expect(started?.payload.bounds).toEqual([["msg", 1]]);
		const close = (await run(store.load(id))).find(
			(fact) => fact.kind === "step_completed" && fact.payload.step === "close",
		);
		expect(close?.payload.entities).toEqual([next]);
		const holder = await run(holderOf(store, id));
		expect(holder).toBe(next);
		expect(
			await run(
				signal(store, chat, holder, "msg", "u1", { key: "k-u1" }).pipe(
					sentBy("ada"),
				),
			),
		).toMatchObject({ entityId: inboxOf(id), seq: 2 });
		expect(await run(store.load(inboxOf(next)))).toHaveLength(4);
		expect(await run(runFlow(chat, options(next)))).toEqual({
			got: ["u1", "u2", "m3"],
		});
	});

	it("a record naming the flow's own id, or one entity in two writes not all any, dies before the step's append, the defect naming the step and the entity, nothing written past step_started; two any writes on one entity land in order; a fresh write with no after, and a new or an any one given after, die the same", async () => {
		const store = memoryStore();
		const dies = async (
			id: string,
			record: ReadonlyArray<Recorded>,
			message: string,
		) => {
			const definition = flow(
				"S.dies",
				() =>
					step(
						"s",
						Effect.gen(function* () {
							for (const write of record) yield* stage(write);
							return { result: 1 };
						}),
					),
				{ version: "1", input: Schema.Undefined },
			);
			const defect = await outcome(
				runFlow(definition, { store, id, input: undefined, worker: "w0" }),
			);
			expect(defect, id).toBeInstanceOf(Error);
			expect(defect, id).not.toBeInstanceOf(StaleWrite);
			expect((defect as Error).message, id).toBe(message);
			expect(await kinds(store, id), id).toEqual([
				"flow_started",
				"step_started",
			]);
		};
		await dies(
			"S.dies:own",
			[{ entityId: "S.dies:own", facts: [{ type: "x" }], after: 2 }],
			"step \"s\" of S.dies records on S.dies:own, the flow's own journal, which only the step's step_completed writes; next: record its facts on an entity of their own",
		);
		await dies(
			"S.dies:own-any",
			[{ entityId: "S.dies:own-any", facts: [{ type: "x" }] }],
			"step \"s\" of S.dies records on S.dies:own-any, the flow's own journal, which only the step's step_completed writes; next: record its facts on an entity of their own",
		);
		await dies(
			"S.dies:twice",
			[
				{ entityId: "S.e:7", facts: [{ type: "a" }], after: 0 },
				{ entityId: "S.e:7", facts: [{ type: "b" }] },
			],
			'step "s" of S.dies writes S.e:7 in 2 writes, not all any, so they would conflict with each other at every run; next: give the entity one write, or write each any',
		);
		await dies(
			"S.dies:fresh",
			[{ entityId: "S.e:7", fence: "fresh", facts: [{ type: "a" }] }],
			'step "s" of S.dies writes S.e:7 fresh with no after; next: give after, the highest seq the step read of it',
		);
		await dies(
			"S.dies:new",
			[{ entityId: "S.e:7", fence: "new", facts: [{ type: "a" }], after: 0 }],
			'step "s" of S.dies writes S.e:7 new and gives after 0; next: drop after, a new write lands at seq 1',
		);
		await dies(
			"S.dies:any",
			[{ entityId: "S.e:7", fence: "any", facts: [{ type: "a" }], after: 3 }],
			'step "s" of S.dies writes S.e:7 any and gives after 3; next: drop after, or write it fresh',
		);
		expect(await run(store.load("S.e:7"))).toEqual([]);
		const both = flow(
			"S.any",
			() =>
				step(
					"s",
					Effect.gen(function* () {
						for (const write of [
							{ entityId: "S.e:7", facts: [{ type: "a" }] },
							{ entityId: "S.e:7", fence: "any", facts: [{ type: "b" }] },
						] satisfies ReadonlyArray<Recorded>)
							yield* stage(write);
						return { result: 1 };
					}),
				),
			{ version: "1", input: Schema.Undefined },
		);
		expect(
			await run(
				runFlow(both, { store, id: "S.any:1", input: undefined, worker: "w0" }),
			),
		).toBe(1);
		expect(
			(await run(store.load("S.e:7"))).map(
				(fact) => `${fact.seq}:${fact.kind}`,
			),
		).toEqual(["1:a", "2:b"]);
	});
});

class Looped extends Data.TaggedError("Looped")<{ self?: unknown }> {}

describe("a step's timeout", () => {
	const kindsOf = async (store: Store, id: string) =>
		(await run(store.load(id))).map((fact) => fact.kind);

	it("a step given timeout 50 millis over an effect that never returns dies StepTimedOut { flow, step, after: 50 }, worded as specified; its step_started recorded and nothing after it", async () => {
		const store = memoryStore();
		const hung = flow(
			"T.hung",
			() => step("hang", Effect.never, { timeout: "50 millis" }),
			{ version: "1", input: Schema.Struct({}) },
		);
		const exit = await Effect.runPromiseExit(
			runFlow(hung, { store, id: "T.hung:1", input: {}, worker: "w1" }),
		);
		const error = Exit.isFailure(exit) ? Cause.squash(exit.cause) : undefined;
		expect(error).toBeInstanceOf(StepTimedOut);
		expect(error).toMatchObject({ flow: "T.hung", step: "hang", after: 50 });
		expect((error as StepTimedOut).message).toBe(
			'step "hang" of T.hung did not answer within 50 ms; next: give it a longer timeout, or make its effect answer sooner',
		);
		expect(await kindsOf(store, "T.hung:1")).toEqual([
			"flow_started",
			"step_started",
		]);
	});

	it("an uninterruptible effect of one second under timeout 50 millis: the run fails at the deadline, never waiting for the effect's interruption", async () => {
		const store = memoryStore();
		const stubborn = flow(
			"T.stubborn",
			() =>
				step(
					"hang",
					Effect.uninterruptible(Effect.sleep("1 second")).pipe(
						Effect.as({ result: "late" }),
					),
					{ timeout: "50 millis" },
				),
			{ version: "1", input: Schema.Struct({}) },
		);
		const begun = Date.now();
		const exit = await Effect.runPromiseExit(
			runFlow(stubborn, { store, id: "T.stubborn:1", input: {}, worker: "w1" }),
		);
		expect(Date.now() - begun).toBeLessThan(500);
		expect(
			Exit.isFailure(exit) ? Cause.squash(exit.cause) : undefined,
		).toBeInstanceOf(StepTimedOut);
	});

	it("a timeout that is no positive duration dies before the effect runs, naming it, and records no step_started", async () => {
		for (const timeout of [0, "-1 seconds", "soon"] as const) {
			const store = memoryStore();
			let ran = 0;
			const wrong = flow(
				"T.wrong",
				() =>
					step(
						"go",
						Effect.sync(() => {
							ran += 1;
							return { result: 1 };
						}),
						{ timeout: timeout as never },
					),
				{ version: "1", input: Schema.Struct({}) },
			);
			const exit = await Effect.runPromiseExit(
				runFlow(wrong, { store, id: "T.wrong:1", input: {}, worker: "w1" }),
			);
			const error = Exit.isFailure(exit) ? Cause.squash(exit.cause) : undefined;
			expect(String((error as Error).message)).toBe(
				`step go: timeout must be a positive duration, not ${String(timeout)}`,
			);
			expect(ran).toBe(0);
			expect(await kindsOf(store, "T.wrong:1")).toEqual(["flow_started"]);
		}
	});

	it("a timeout alone answers as a step with no options does: an effect answering in time records its result, which a replay reads with no timer run; its typed failure fails the run as given, no step_attempted", async () => {
		const store = memoryStore();
		const timed = flow(
			"T.timed",
			() =>
				step("go", Effect.succeed({ result: { done: true } }), {
					timeout: "1 second",
				}),
			{ version: "1", input: Schema.Struct({}) },
		);
		expect(
			await run(
				runFlow(timed, { store, id: "T.timed:1", input: {}, worker: "w1" }),
			),
		).toEqual({ done: true });
		expect(await run(replay(timed, { store, id: "T.timed:1" }))).toEqual({
			id: "T.timed:1",
			divergence: undefined,
		});
		const refused = flow(
			"T.refused",
			() =>
				step("go", Effect.fail(new Error("refused")), { timeout: "1 second" }),
			{ version: "1", input: Schema.Struct({}) },
		);
		const exit = await Effect.runPromiseExit(
			runFlow(refused, { store, id: "T.refused:1", input: {}, worker: "w1" }),
		);
		expect(Exit.isFailure(exit) && Cause.squash(exit.cause)).toEqual(
			new Error("refused"),
		);
		expect(await kindsOf(store, "T.refused:1")).toEqual([
			"flow_started",
			"step_started",
		]);
	});

	it("under attempts the timeout bounds each attempt and is a failed run, not an attempt: a typed failure in time records step_attempted, the next attempt timing out dies StepTimedOut with no step_attempted or step_failed for it", async () => {
		const store = memoryStore();
		let tries = 0;
		const flaky = flow(
			"T.flaky",
			() =>
				step(
					"go",
					Effect.suspend(() => {
						tries += 1;
						return tries === 1
							? Effect.fail(new Error("first"))
							: Effect.never.pipe(Effect.as({ result: 1 }));
					}),
					{ attempts: 3, timeout: "50 millis" },
				),
			{ version: "1", input: Schema.Struct({}) },
		);
		const exit = await Effect.runPromiseExit(
			runFlow(flaky, { store, id: "T.flaky:1", input: {}, worker: "w1" }),
		);
		expect(
			Exit.isFailure(exit) ? Cause.squash(exit.cause) : undefined,
		).toBeInstanceOf(StepTimedOut);
		expect(tries).toBe(2);
		expect(await kindsOf(store, "T.flaky:1")).toEqual([
			"flow_started",
			"step_started",
			"step_attempted",
		]);
	});

	it("under attempts a typed failure with a circular field is an attempt, worded by describeTagged: step_attempted and step_failed record its tag and inspect of its fields, and the step fails StepFailed (final: true, so the flow ends)", async () => {
		const store = memoryStore();
		const looped = new Looped({});
		(looped as { self?: unknown }).self = looped;
		const failing = flow(
			"T.looped",
			() => step("go", Effect.fail(looped), { attempts: 2, final: true }),
			{ version: "1", input: Schema.Struct({}) },
		);
		const exit = await Effect.runPromiseExit(
			runFlow(failing, { store, id: "T.looped:1", input: {}, worker: "w1" }),
		);
		const journal = await run(store.load("T.looped:1"));
		const attempted = journal.filter((fact) => fact.kind === "step_attempted");
		expect(attempted).toHaveLength(2);
		for (const fact of attempted) {
			expect(String(fact.payload.error)).toMatch(/^Looped \{ .*\}$/);
		}
		expect(journal.some((fact) => fact.kind === "step_failed")).toBe(true);
		expect(journal.at(-1)?.kind).toBe("flow_failed");
		expect(Exit.isFailure(exit)).toBe(true);
	});
});

describe("every step's default deadline", () => {
	const hanging = (begun: { n: number }) =>
		Effect.suspend(() => {
			begun.n += 1;
			return Effect.never;
		});

	const defectOf = (exit: Exit.Exit<unknown, unknown> | undefined) =>
		exit !== undefined && Exit.isFailure(exit)
			? Cause.squash(exit.cause)
			: undefined;

	const underTestClock = <I, A, E>(
		definition: Flow<I, A, E>,
		begun: { readonly n: number },
		moves: ReadonlyArray<Duration.Input>,
		options: { readonly stepTimeout?: Duration.Input } = {},
	) =>
		Effect.runPromise(
			Effect.gen(function* () {
				const fiber = yield* Effect.forkChild(
					runFlow(definition, {
						store: memoryStore(),
						id: `${definition.name}:1`,
						input: {} as I,
						worker: "w1",
						...options,
					}),
				);
				for (let i = 0; i < 1000 && begun.n === 0; i += 1) {
					yield* Effect.yieldNow;
				}
				for (let i = 0; i < 10; i += 1) yield* Effect.yieldNow;
				const polled: Array<Exit.Exit<unknown, unknown> | undefined> = [];
				for (const move of moves) {
					yield* TestClock.adjust(move);
					for (let i = 0; i < 10; i += 1) yield* Effect.yieldNow;
					polled.push(fiber.pollUnsafe());
				}
				yield* Fiber.interrupt(fiber);
				return polled;
			}).pipe(Effect.provide(TestClock.layer())),
		);

	it("a step stating no timeout over an effect that never returns is running at 599 seconds on the test clock and has died StepTimedOut { flow, step, after: 600000 } once it has moved ten minutes: STEP_TIMEOUT is ten minutes", async () => {
		const begun = { n: 0 };
		const hung = flow("S.hung", () => step("hang", hanging(begun)), {
			version: "1",
			input: Schema.Struct({}),
		});
		const [early, late] = await underTestClock(hung, begun, [
			"599 seconds",
			"1 second",
		]);
		expect(early).toBeUndefined();
		expect(defectOf(late)).toBeInstanceOf(StepTimedOut);
		expect(defectOf(late)).toMatchObject({
			flow: "S.hung",
			step: "hang",
			after: 600_000,
		});
		expect(begun.n).toBe(1);
		expect(Duration.toMillis(STEP_TIMEOUT)).toBe(600_000);
	});

	it("a step's own timeout wins over its run's: under a run's stepTimeout of 50 millis a step stating none dies StepTimedOut after 50, and a step of 200 milliseconds given timeout 1 second, NO_STEP_TIMEOUT or \"Infinity\" completes", async () => {
		const store = memoryStore();
		const hung = flow("S.short", () => step("hang", Effect.never), {
			version: "1",
			input: Schema.Struct({}),
		});
		const exit = await Effect.runPromiseExit(
			runFlow(hung, {
				store,
				id: "S.short:1",
				input: {},
				worker: "w1",
				stepTimeout: "50 millis",
			}),
		);
		const error = Exit.isFailure(exit) ? Cause.squash(exit.cause) : undefined;
		expect(error).toBeInstanceOf(StepTimedOut);
		expect(error).toMatchObject({ flow: "S.short", step: "hang", after: 50 });
		const timeouts = ["1 second", NO_STEP_TIMEOUT, "Infinity"] as const;
		for (const [k, timeout] of timeouts.entries()) {
			const slow = flow(
				"S.own",
				() =>
					step(
						"slow",
						Effect.sleep("200 millis").pipe(Effect.as({ result: "done" })),
						{ timeout },
					),
				{ version: "1", input: Schema.Struct({}) },
			);
			expect(
				await run(
					runFlow(slow, {
						store,
						id: `S.own:${k}`,
						input: {},
						worker: "w1",
						stepTimeout: "50 millis",
					}),
				),
				String(k),
			).toBe("done");
		}
	});

	it('a run given stepTimeout NO_STEP_TIMEOUT, or "Infinity", bounds no step stating none: one over an effect that never returns is running once the test clock has moved eleven minutes, while a step given timeout 50 millis dies at 50 ms', async () => {
		for (const stepTimeout of [NO_STEP_TIMEOUT, "Infinity"] as const) {
			const begun = { n: 0 };
			const hung = flow("S.removed", () => step("hang", hanging(begun)), {
				version: "1",
				input: Schema.Struct({}),
			});
			const [polled] = await underTestClock(hung, begun, ["11 minutes"], {
				stepTimeout,
			});
			expect(polled).toBeUndefined();
			expect(begun.n).toBe(1);
			const own = { n: 0 };
			const timed = flow(
				"S.timed",
				() => step("hang", hanging(own), { timeout: "50 millis" }),
				{ version: "1", input: Schema.Struct({}) },
			);
			const [early, late] = await underTestClock(
				timed,
				own,
				["49 millis", "1 millis"],
				{ stepTimeout },
			);
			expect(early).toBeUndefined();
			expect(defectOf(late)).toMatchObject({ step: "hang", after: 50 });
		}
	});

	it("a run given a stepTimeout that is no positive duration dies naming it before it reads or writes anything", async () => {
		for (const stepTimeout of [0, "-1 seconds", "soon"] as const) {
			const memory = memoryStore();
			let reads = 0;
			const store: Store = {
				...memory,
				load: (id) => {
					reads += 1;
					return memory.load(id);
				},
			};
			let ran = 0;
			const wrong = flow(
				"S.wrong",
				() =>
					step(
						"go",
						Effect.sync(() => {
							ran += 1;
							return { result: 1 };
						}),
					),
				{ version: "1", input: Schema.Struct({}) },
			);
			const exit = await Effect.runPromiseExit(
				runFlow(wrong, {
					store,
					id: "S.wrong:1",
					input: {},
					worker: "w1",
					stepTimeout: stepTimeout as never,
				}),
			);
			const error = Exit.isFailure(exit) ? Cause.squash(exit.cause) : undefined;
			expect(String((error as Error | undefined)?.message)).toBe(
				`runFlow S.wrong:1: stepTimeout ${String(stepTimeout)} is not a positive duration; next: give one such as "30 minutes", or NO_STEP_TIMEOUT for none`,
			);
			expect([reads, ran]).toEqual([0, 0]);
			expect(await run(memory.load("S.wrong:1"))).toEqual([]);
		}
	});

	it("a wait is no step: a run given stepTimeout 100 millis and no interval completes a timer of one second, which sleeps in the run", async () => {
		const store = memoryStore();
		const pausing = flow(
			"S.timer",
			() => wait("pause", "1 second").pipe(Effect.as("timer done")),
			{ version: "1", input: Schema.Struct({}) },
		);
		const begun = Date.now();
		expect(
			await run(
				runFlow(pausing, {
					store,
					id: "S.timer:1",
					input: {},
					worker: "w1",
					stepTimeout: "100 millis",
				}),
			),
		).toBe("timer done");
		expect(Date.now() - begun).toBeGreaterThanOrEqual(900);
	});

	it("a step answered from its journal runs no timer: a run given stepTimeout 1 millis resumes a journal whose step answered and takes the signal, the step's effect run once, and the journal replays with no divergence", async () => {
		const store = memoryStore();
		let runs = 0;
		const resumed = flow(
			"S.resumed",
			() =>
				Effect.gen(function* () {
					yield* step(
						"a",
						Effect.suspend(() => {
							runs += 1;
							return runs === 1
								? Effect.succeed({ result: "first" })
								: Effect.never;
						}),
					);
					return yield* waitFor("go");
				}),
			{
				version: "1",
				input: Schema.Struct({}),
				waits: { go: { answer: "anyone", payload: Schema.Unknown } },
			},
		);
		const id = "S.resumed:1";
		const first = await Effect.runPromiseExit(
			runFlow(resumed, { store, id, input: {}, worker: "w1" }),
		);
		expect(
			Exit.isFailure(first) ? Cause.squash(first.cause) : undefined,
		).toBeInstanceOf(Waiting);
		await run(signal(store, resumed, id, "go", { ok: true }));
		expect(
			await run(
				runFlow(resumed, {
					store,
					id,
					input: {},
					worker: "w1",
					stepTimeout: "1 millis",
				}),
			),
		).toEqual({ ok: true });
		expect(runs).toBe(1);
		expect(await run(replay(resumed, { store, id }))).toEqual({
			id,
			divergence: undefined,
		});
	});

	it("a run interrupted from outside while a step runs waits for the step's effect to stop: its finalizer has run when the interrupt returns, the step bounded by its run's deadline or by a timeout of its own", async () => {
		for (const own of [false, true]) {
			let released = false;
			const holding = Effect.sleep("10 seconds").pipe(
				Effect.as({ result: "late" }),
				Effect.ensuring(
					Effect.sleep("100 millis").pipe(
						Effect.andThen(
							Effect.sync(() => {
								released = true;
							}),
						),
					),
				),
			);
			const held = flow(
				"S.held",
				() =>
					own
						? step("hold", holding, { timeout: "1 hour" })
						: step("hold", holding),
				{ version: "1", input: Schema.Struct({}) },
			);
			const releasedThen = await Effect.runPromise(
				Effect.gen(function* () {
					const fiber = yield* Effect.forkChild(
						runFlow(held, {
							store: memoryStore(),
							id: "S.held:1",
							input: {},
							worker: "w1",
						}),
					);
					yield* Effect.sleep("50 millis");
					yield* Fiber.interrupt(fiber);
					return released;
				}),
			);
			expect(releasedThen, `own timeout: ${own}`).toBe(true);
		}
	});
});

describe("a flow's mistakes hold it", () => {
	const anyone = { answer: "anyone" as const, payload: Schema.Unknown };
	const waits = { go: anyone, retry: { answer: "anyone" as const } };
	const kindsOf = async (store: Store, id: string) =>
		(await run(store.load(id))).map((fact) => fact.kind);
	const heldBy = async (store: Store, id: string, error: unknown) => {
		const shown = visible(await run(store.load(id)));
		const inbox = await run(store.highest(inboxOf(id)));
		await run(
			store.append([
				{ entityId: id, facts: failureFacts(shown, error, "w0", inbox) },
			]),
		);
	};

	it("a step given attempts: 3 failing three times holds the flow, reason step, no flow_failed; held, a run waits for retry; after one, its effect now answering, the step has its attempts afresh and the flow completes; the journal replays with no divergence, held and resumed; the same step given final: true ends flow_failed, as before", async () => {
		const store = memoryStore();
		const id = "H.charge:1";
		const state = { failing: true, calls: 0 };
		const charge = Effect.suspend(() => {
			state.calls += 1;
			return state.failing
				? Effect.fail(`boom ${state.calls}`)
				: Effect.succeed({ result: "ok" });
		});
		const charged = (final?: true) =>
			flow("H.charge", () => step("charge", charge, { attempts: 3, final }), {
				version: "1",
				input: Schema.Null,
				waits,
			});
		const options = (worker: string) => ({
			store,
			id,
			input: null,
			worker,
		});
		const held = await run(Effect.flip(runFlow(charged(), options("w0"))));
		expect(held).toBeInstanceOf(StepFailed);
		await heldBy(store, id, held);
		expect((await run(store.load(id))).at(-1)?.payload).toMatchObject({
			type: "flow_held",
			reason: "step",
			step: "charge",
			failures: 1,
		});
		expect(await run(replay(charged(), { store, id }))).toEqual({
			id,
			divergence: undefined,
		});
		expect(
			await run(Effect.flip(runFlow(charged(), options("w1")))),
		).toMatchObject({ _tag: "Waiting", name: "retry" });
		state.failing = false;
		await run(signal(store, charged(), id, "retry", null));
		expect(await run(runFlow(charged(), options("w1")))).toBe("ok");
		expect(state.calls).toBe(4);
		expect(await kindsOf(store, id)).toEqual([
			"flow_started",
			"step_started",
			"step_attempted",
			"step_attempted",
			"step_attempted",
			"step_failed",
			"run_failed",
			"flow_held",
			"flow_resumed",
			"step_started",
			"step_completed",
			"flow_completed",
		]);
		expect(await run(replay(charged(), { store, id }))).toEqual({
			id,
			divergence: undefined,
		});
		expect(await run(replay(charged(true), { store, id }))).toEqual({
			id,
			divergence: undefined,
		});

		const ended = memoryStore();
		state.failing = true;
		expect(
			await run(
				Effect.flip(runFlow(charged(true), { ...options("w0"), store: ended })),
			),
		).toMatchObject({
			_tag: "FlowFailed",
			error: expect.stringMatching(/^step "charge" failed after 3 attempts: /),
		});
		expect((await kindsOf(ended, id)).slice(-2)).toEqual([
			"step_failed",
			"flow_failed",
		]);
	});

	it("a resumed step that fails its attempts again is held again, its second step_failed the one that answers; a third run with no retry waits", async () => {
		const store = memoryStore();
		const id = "H.again:1";
		let calls = 0;
		const failing = flow(
			"H.again",
			() =>
				step(
					"charge",
					Effect.suspend(() => Effect.fail(`boom ${++calls}`)),
					{ attempts: 2 },
				),
			{ version: "1", input: Schema.Null, waits },
		);
		const go = () =>
			run(
				Effect.flip(runFlow(failing, { store, id, input: null, worker: "w0" })),
			);
		await heldBy(store, id, await go());
		await run(signal(store, failing, id, "retry", null));
		const again = await go();
		expect(again).toMatchObject({
			_tag: "StepFailed",
			step: "charge",
			attempts: 2,
			error: "boom 4",
		});
		await heldBy(store, id, again);
		expect(calls).toBe(4);
		expect(await go()).toMatchObject({ _tag: "Waiting", name: "retry" });
		expect(calls).toBe(4);
		expect(
			(await run(store.load(id)))
				.filter((fact) => fact.kind === "step_failed")
				.map((fact) => fact.payload.error),
		).toEqual(["boom 2", "boom 4"]);
		expect(await run(replay(failing, { store, id }))).toEqual({
			id,
			divergence: undefined,
		});
	});

	it("no other step's recorded failure is affected: a step whose StepFailed the body caught still answers it after a resume of another step's hold, its effect not run again", async () => {
		const store = memoryStore();
		const id = "H.two:1";
		const calls = { a: 0, b: 0 };
		const two = flow(
			"H.two",
			() =>
				Effect.gen(function* () {
					const a = yield* step(
						"a",
						Effect.suspend(() => Effect.fail(`a ${++calls.a}`)),
						{ attempts: 1 },
					).pipe(Effect.catchTag("StepFailed", () => Effect.succeed("caught")));
					const b = yield* step(
						"b",
						Effect.suspend(() =>
							++calls.b === 1
								? Effect.fail("b down")
								: Effect.succeed({ result: "b" }),
						),
						{ attempts: 1 },
					);
					return [a, b];
				}),
			{ version: "1", input: Schema.Null, waits },
		);
		const options = { store, id, input: null, worker: "w0" };
		const held = await run(Effect.flip(runFlow(two, options)));
		expect(held).toMatchObject({ _tag: "StepFailed", step: "b" });
		await heldBy(store, id, held);
		await run(signal(store, two, id, "retry", null));
		expect(await run(runFlow(two, options))).toEqual(["caught", "b"]);
		expect(calls).toEqual({ a: 1, b: 2 });
		expect(await run(replay(two, { store, id }))).toEqual({
			id,
			divergence: undefined,
		});
	});

	it("a body that catches StepFailed from a step without final completes, live and on a resume, and no hold is recorded; it replays with no divergence", async () => {
		const store = memoryStore();
		const id = "H.caught:1";
		let calls = 0;
		const caught = flow(
			"H.caught",
			() =>
				Effect.gen(function* () {
					const charged = yield* step(
						"charge",
						Effect.suspend(() => Effect.fail(`boom ${++calls}`)),
						{ attempts: 2 },
					).pipe(
						Effect.catchTag("StepFailed", (failed) =>
							Effect.succeed(`refused: ${failed.error}`),
						),
					);
					const went = yield* waitFor<string>("go");
					return [charged, went];
				}),
			{ version: "1", input: Schema.Null, waits },
		);
		const options = { store, id, input: null, worker: "w0" };
		expect(await run(Effect.flip(runFlow(caught, options)))).toMatchObject({
			_tag: "Waiting",
			name: "go",
		});
		await run(signal(store, caught, id, "go", "on"));
		expect(await run(runFlow(caught, options))).toEqual([
			"refused: boom 2",
			"on",
		]);
		expect(calls).toBe(2);
		const kinds = await kindsOf(store, id);
		expect(kinds).not.toContain("flow_held");
		expect(kinds).not.toContain("flow_failed");
		expect(kinds).not.toContain("run_failed");
		expect(await run(replay(caught, { store, id }))).toEqual({
			id,
			divergence: undefined,
		});
	});

	it("final is true or absent, and only beside attempts: another value dies, as does final with onConflict and no attempts, or with a timeout alone", async () => {
		const answer = Effect.succeed({ result: 1 });
		for (const [options, message] of [
			[{ attempts: 1, final: "yes" }, "step s: final must be true, not yes"],
			[{ attempts: 1, final: false }, "step s: final must be true, not false"],
			[
				{ onConflict: "abandon", final: true },
				"step s: final is given without attempts; next: give attempts, the number of times the effect is tried",
			],
			[
				{ timeout: "1 second", final: true },
				"step s: final is given without attempts; next: give attempts, the number of times the effect is tried",
			],
		] as const) {
			const exit = await Effect.runPromiseExit(
				runFlow(
					flow("H.final", () => step("s", answer, options as never), {
						version: "1",
						input: Schema.Null,
					}),
					{ store: memoryStore(), id: "H.final:1", input: null, worker: "w0" },
				),
			);
			expect(
				Exit.isFailure(exit) ? Cause.squash(exit.cause) : undefined,
			).toEqual(new Error(message));
		}
		expect(
			await run(
				runFlow(
					flow(
						"H.final",
						() =>
							step("s", answer, {
								onConflict: "abandon",
								attempts: 1,
								final: true,
							}),
						{ version: "1", input: Schema.Null },
					),
					{ store: memoryStore(), id: "H.final:2", input: null, worker: "w0" },
				),
			),
		).toBe(1);
	});

	it("resumedBounds: per step, the seq of the latest flow_resumed whose hold names it with reason step; a hold of another reason, or of another step, moves no step's bound", () => {
		const fact = (
			seq: number,
			payload: JournalFact["payload"],
		): JournalFact => ({
			seq,
			kind: String(payload.type),
			payload,
			at: seq,
		});
		const facts = [
			fact(1, { type: "flow_started", flow: "H", version: "1" }),
			fact(2, { type: "flow_held", reason: "step", step: "s" }),
			fact(3, { type: "flow_resumed", signal: 1 }),
			fact(4, { type: "flow_held", reason: "failures" }),
			fact(5, { type: "flow_resumed", signal: 2 }),
			fact(6, { type: "flow_held", reason: "step", step: "t" }),
			fact(7, { type: "flow_resumed", signal: 3 }),
			fact(8, { type: "flow_held", reason: "step", step: "s" }),
			fact(9, { type: "flow_resumed", signal: 4 }),
			fact(10, { type: "flow_held", reason: "body" }),
		];
		expect(Object.fromEntries(resumedBounds(facts))).toEqual({ s: 9, t: 7 });
		facts.push(fact(11, { type: "flow_resumed", signal: 5 }));
		expect(Object.fromEntries(resumedBounds(facts))).toEqual({ s: 9, t: 7 });
	});
});

describe("a flow's id is checked where a flow starts", () => {
	const failure = <A, E>(effect: Effect.Effect<A, E>) =>
		Effect.runPromise(Effect.flip(effect));
	const REFUSED = [
		["", "it is empty"],
		["a\u0000b", "it holds U+0000, which the store cannot hold"],
		["a\ud800b", "it holds U+D800, which the store cannot hold"],
		["a/inbox", "it ends /inbox, a flow's inbox"],
		["a/thread", "it ends /thread, a flow's thread"],
		["a#2", "it ends #2, a segment of a longer conversation"],
	] as const;

	it("flowIdProblem names the empty id, an inbox's, a thread's and a segment's, and passes the rest (a fork's ~ among them); startFlow at each refused id fails BadFlowId { id, reason }, its message naming both, the store holding no fact; runFlow at one fails the same, writing nothing; started throws it, which inside a step is a failed run; a conversation that closes into <first>#2 still does, and that segment resumes", async () => {
		for (const [id, reason] of REFUSED)
			expect(flowIdProblem(id), id).toBe(reason);
		for (const id of [
			"a",
			"a~b",
			"a#1",
			"a#02",
			"a#",
			"#2",
			"a/inboxes",
			"a😀",
		]) {
			expect(flowIdProblem(id), id).toBeUndefined();
		}
		const definition = flow("X.y", () => waitFor("go"), {
			version: "1",
			input: Schema.Null,
			waits: { go: { answer: "anyone", payload: Schema.Unknown } },
		});
		const store = memoryStore();
		for (const [id, reason] of REFUSED) {
			const refused = await failure(
				startFlow(store, { flow: definition, id, input: null }),
			);
			expect(refused, id).toBeInstanceOf(BadFlowId);
			expect(refused, id).toMatchObject({ _tag: "BadFlowId", id, reason });
			expect(refused.message, id).toBe(
				`the id ${JSON.stringify(id)} cannot be a flow's: ${reason}; next: start the flow at an id of another form`,
			);
			expect(
				await failure(
					runFlow(definition, { store, id, input: null, worker: "w0" }),
				),
				id,
			).toMatchObject({ _tag: "BadFlowId", id, reason });
			expect(() => startWrite(definition, id, null), id).toThrow(BadFlowId);
			expect(await run(store.load(id)), id).toEqual([]);
		}
		const parent = flow(
			"X.parent",
			() =>
				step(
					"spawn",
					Effect.gen(function* () {
						yield* started(definition, "a/inbox", null);
						return { result: "a/inbox" };
					}),
				),
			{ version: "1", input: Schema.Null },
		);
		const exit = await run(
			Effect.exit(
				runFlow(parent, { store, id: "X.parent:1", input: null, worker: "w0" }),
			),
		);
		expect(
			Exit.isFailure(exit) ? Cause.squash(exit.cause) : undefined,
		).toBeInstanceOf(BadFlowId);
		expect(
			(await run(store.load("X.parent:1"))).map((fact) => fact.kind),
		).toEqual(["flow_started", "step_started"]);
		expect(await run(store.load("a/inbox"))).toEqual([]);

		const closing = flow(
			"X.close",
			(input) =>
				input.n >= 2
					? Effect.succeed("closed once")
					: step("close", continueAs({ n: input.n + 1 })),
			{ version: "1", input: Schema.Struct({ n: Schema.Number }) },
		);
		expect(
			await run(
				runFlow(closing, {
					store,
					id: "X.close:1",
					input: { n: 1 },
					worker: "w0",
				}),
			),
		).toBe("X.close:1#2");
		expect(
			await run(
				runFlow(closing, {
					store,
					id: "X.close:1#2",
					input: { n: 0 },
					worker: "w0",
				}),
			),
		).toBe("closed once");
		expect(
			(await run(store.load("X.close:1#2"))).map((fact) => fact.kind),
		).toEqual(["flow_started", "flow_completed"]);
	});
});

describe("a start from outside refuses an id holding ~, which a step's child and a fork take", () => {
	const failure = <A, E>(effect: Effect.Effect<A, E>) =>
		Effect.runPromise(Effect.flip(effect));
	const REASON =
		"it holds ~, which only a step's started child and a fork take";
	const child = flow("X.y", () => waitFor("go"), {
		version: "1",
		input: Schema.Null,
		waits: { go: { answer: "anyone", payload: Schema.Unknown } },
	});

	it("startFlow and a new runFlow at a~b fail BadFlowId with the reason, writing nothing, while flowIdProblem passes it; a segment's form is named first; started at a~b does not throw, and its step's child lands and runs", async () => {
		expect(flowIdProblem("a~b")).toBeUndefined();
		const store = memoryStore();
		const refused = await failure(
			startFlow(store, { flow: child, id: "a~b", input: null }),
		);
		expect(refused).toBeInstanceOf(BadFlowId);
		expect(refused).toMatchObject({
			_tag: "BadFlowId",
			id: "a~b",
			reason: REASON,
		});
		expect(refused.message).toBe(
			`the id "a~b" cannot be a flow's: ${REASON}; next: start the flow at an id of another form`,
		);
		expect(
			await failure(
				runFlow(child, { store, id: "a~b", input: null, worker: "w0" }),
			),
		).toMatchObject({ _tag: "BadFlowId", id: "a~b", reason: REASON });
		expect(await run(store.load("a~b"))).toEqual([]);
		expect(
			await failure(
				startFlow(store, {
					flow: child,
					id: "a~1#3",
					input: null,
				}),
			),
		).toMatchObject({
			_tag: "BadFlowId",
			reason: "it ends #3, a segment of a longer conversation",
		});

		const parent = flow(
			"X.parent",
			() =>
				step(
					"spawn",
					Effect.gen(function* () {
						yield* started(child, "a~b", null);
						return { result: "a~b" };
					}),
				),
			{ version: "1", input: Schema.Null },
		);
		expect(
			await run(runFlow(parent, { store, id: "a", input: null, worker: "w0" })),
		).toBe("a~b");
		expect((await run(store.load("a~b"))).map((fact) => fact.kind)).toEqual([
			"flow_started",
		]);
		expect(
			await failure(
				runFlow(child, { store, id: "a~b", input: null, worker: "w0" }),
			),
		).toMatchObject({ _tag: "Waiting", name: "go" });
	});

	it("a fork's copy at <id>~<tag> runs: it holds the copied flow_started, so its id is never asked", async () => {
		const store = memoryStore();
		expect(
			await run(startFlow(store, { flow: child, id: "f", input: null })),
		).toBe(true);
		await run(store.fork("f", 1, "t"));
		expect(
			await failure(
				runFlow(child, { store, id: "f~t", input: null, worker: "w0" }),
			),
		).toMatchObject({ _tag: "Waiting", name: "go" });
	});

	it("a start at a conversation's first delegate's id, Order.triage:abc~1, is refused and writes nothing, so the conversation's first delegation lands its child there", async () => {
		const store = memoryStore();
		const triage = flow("Order.triage", () => waitFor("go"), {
			version: "1",
			input: Schema.Null,
			waits: { go: { answer: "anyone", payload: Schema.Unknown } },
		});
		expect(
			await failure(
				startFlow(store, {
					flow: triage,
					id: "Order.triage:abc~1",
					input: null,
				}),
			),
		).toMatchObject({
			_tag: "BadFlowId",
			id: "Order.triage:abc~1",
			reason: REASON,
		});
		expect(await run(store.load("Order.triage:abc~1"))).toEqual([]);
		const conversation = flow(
			"Order.triage",
			() =>
				step(
					"delegate",
					Effect.gen(function* () {
						yield* started(triage, "Order.triage:abc~1", null);
						return { result: "Order.triage:abc~1" };
					}),
					{ key: 1 },
				),
			{ version: "1", input: Schema.Null },
		);
		expect(
			await run(
				runFlow(conversation, {
					store,
					id: "Order.triage:abc",
					input: null,
					worker: "w0",
				}),
			),
		).toBe("Order.triage:abc~1");
		expect(
			(await run(store.load("Order.triage:abc~1"))).map((fact) => fact.kind),
		).toEqual(["flow_started"]);
	});
});

describe("a flow is ended from outside, never migrated by a run", () => {
	const waits = {
		msg: { answer: "anyone" as const, payload: Schema.Unknown },
		retry: { answer: "anyone" as const },
	};
	const held = (version: string) =>
		flow(
			"X.held",
			(input) =>
				Effect.gen(function* () {
					yield* step("a", Effect.succeed({ result: "a" }));
					const got = yield* waitFor("msg");
					return { input, got };
				}),
			{ version, input: Schema.Struct({}), waits },
		);
	const hid = "X.held:1";
	const options = (store: Store, id = hid) => ({
		store,
		id,
		input: {} as never,
		worker: "w0",
	});
	const kinds = async (store: Store, id: string) =>
		(await run(store.load(id))).map((fact) => fact.kind);
	const failing = <A, E>(effect: Effect.Effect<A, E, Caller>) =>
		run(Effect.flip(effect));
	const swept = async (
		store: Store,
		definition: Flow<never, unknown, unknown>,
		id = hid,
	) => {
		const exit = await run(
			Effect.exit(runFlow(definition, options(store, id))),
		);
		if (Exit.isFailure(exit)) {
			const shown = visible(await run(store.load(id)));
			const inbox = await run(store.highest(inboxOf(id)));
			const facts = failureFacts(shown, Cause.squash(exit.cause), "w0", inbox);
			if (facts.length > 0) await run(store.append([{ entityId: id, facts }]));
		}
		return exit;
	};
	const differs = new DefinitionDiffers({
		step: "a",
		tool: "t",
		reason: "not offered",
	});
	const hold = async (store: Store, id = hid) => {
		const shown = await run(store.load(id));
		const facts = failureFacts(shown, differs, "w0", 0);
		await run(store.append([{ entityId: id, facts }]));
		expect((await kinds(store, id)).slice(-2)).toEqual([
			"run_failed",
			"flow_held",
		]);
	};
	const heldNow = async (store: Store, id = hid) => {
		await swept(store, held("1"), id);
		await hold(store, id);
	};

	it("endFlow on a held flow appends one flow_failed { error, by, reason }, fenced, and answers it: the sweep runs it no more, a signal fails FlowEnded ended, a run fails FlowFailed writing nothing, and the replay under its recorded version finds no divergence", async () => {
		const store = memoryStore();
		await heldNow(store);
		const before = await run(store.load(hid));
		const ended = await run(
			endFlow(store, hid, { by: "user:ops", reason: "wrong order" }),
		);
		expect(ended).toMatchObject({
			entityId: hid,
			seq: before.length + 1,
			kind: "flow_failed",
		});
		expect(Object.entries(ended.payload)).toEqual([
			["type", "flow_failed"],
			["error", "ended by user:ops: wrong order"],
			["by", "user:ops"],
			["reason", "wrong order"],
		]);
		const after = await run(store.load(hid));
		expect(after.slice(0, -1)).toEqual(before);
		expect(after.at(-1)?.payload).toEqual(ended.payload);
		expect(await run(runnable(store, hid))).toBe(false);
		expect(
			await failing(signal(store, held("1"), hid, "msg", "late")),
		).toMatchObject({ _tag: "FlowEnded", id: hid, end: "ended" });
		const ran = await failing(runFlow(held("1"), options(store)));
		expect(ran).toBeInstanceOf(FlowFailed);
		expect(ran).toMatchObject({ error: "ended by user:ops: wrong order" });
		expect(await run(store.load(hid))).toEqual(after);
		expect(await run(replay(held("1"), { store, id: hid }))).toEqual({
			id: hid,
			divergence: undefined,
		});
	});

	it("a flow held for a step out of attempts and one held after its fifth failed run, each ended from outside, replay under their own definition with no divergence", async () => {
		const store = memoryStore();
		const stepped = flow(
			"X.stepped",
			() =>
				step("a", Effect.fail("no"), { attempts: 1 }).pipe(Effect.as("never")),
			{ version: "1", input: Schema.Struct({}), waits },
		);
		await swept(store, stepped, "X.stepped:1");
		expect(
			(await run(store.load("X.stepped:1"))).at(-1)?.payload,
		).toMatchObject({ type: "flow_held", reason: "step", step: "a" });
		await run(
			endFlow(store, "X.stepped:1", { by: "user:ops", reason: "stuck" }),
		);
		expect(await run(replay(stepped, { store, id: "X.stepped:1" }))).toEqual({
			id: "X.stepped:1",
			divergence: undefined,
		});

		const dying = flow(
			"X.dying",
			() => step("a", Effect.die(new Error("boom"))),
			{ version: "1", input: Schema.Struct({}), waits },
		);
		for (let n = 1; n <= HOLD_AFTER; n += 1) {
			await swept(store, dying, "X.dying:1");
		}
		expect((await run(store.load("X.dying:1"))).at(-1)?.payload).toMatchObject({
			type: "flow_held",
			reason: "failures",
			failures: HOLD_AFTER,
		});
		await run(endFlow(store, "X.dying:1", { by: "user:ops", reason: "stuck" }));
		expect(await run(replay(dying, { store, id: "X.dying:1" }))).toEqual({
			id: "X.dying:1",
			divergence: undefined,
		});
	});

	it("endFlow refuses NotEnded, writing nothing, an id holding no flow and a flow that is over, completed or failed, naming which, and ends a closed one's next segment; a fact landing between its read and its append fails it StaleWrite, nothing of the end written; a by or a reason that is no non-empty string dies naming it; an end given no by replays with no divergence", async () => {
		const store = memoryStore();
		const end = (id: string) =>
			failing(endFlow(store, id, { by: "user:ops", reason: "x" }));
		const done = flow("X.done", () => Effect.succeed("done"), {
			version: "1",
			input: Schema.Struct({}),
		});
		await run(runFlow(done, options(store, "X.done:1")));
		const refused = flow(
			"X.refused",
			() => step("a", Effect.fail("no"), { attempts: 1, final: true }),
			{ version: "1", input: Schema.Struct({}) },
		);
		await failing(runFlow(refused, options(store, "X.refused:1")));
		const closes = flow("X.closes", () => step("close", continueAs({})), {
			version: "1",
			input: Schema.Struct({}),
		});
		await run(runFlow(closes, options(store, "X.closes:1")));
		for (const [id, reason] of [
			[
				"X.none:1",
				"no flow is recorded there; next: give a flow instance's id",
			],
			["X.done:1", "it is over already (completed); next: end one that is not"],
			["X.refused:1", "it is over already (failed); next: end one that is not"],
		] as const) {
			const before = await run(store.load(id));
			const error = await end(id);
			expect(error).toBeInstanceOf(NotEnded);
			expect(error.message).toBe(`${id} is not ended: ${reason}`);
			expect(await run(store.load(id))).toEqual(before);
		}

		expect(
			await run(endFlow(store, "X.closes:1", { reason: "x" })),
		).toMatchObject({ entityId: "X.closes:1#2", kind: "flow_failed" });
		expect((await end("X.closes:1")).message).toBe(
			"X.closes:1#2 is not ended: it is over already (ended); next: end one that is not",
		);

		const raced = memoryStore();
		await heldNow(raced);
		const racing: Store = {
			...raced,
			append: (writes, appendOptions) =>
				raced
					.append([
						{
							entityId: hid,
							facts: [{ type: "run_failed", worker: "w9", error: "x" }],
						},
					])
					.pipe(Effect.andThen(raced.append(writes, appendOptions))),
		};
		const stale = await failing(
			endFlow(racing, hid, { by: "user:ops", reason: "x" }),
		);
		expect(stale).toBeInstanceOf(StaleWrite);
		expect(stale).toMatchObject({ entityId: hid });
		expect((await kinds(raced, hid)).slice(-2)).toEqual([
			"flow_held",
			"run_failed",
		]);

		for (const [given, named] of [
			[{ by: "", reason: "x" }, 'endFlow: by "" is no party id'],
			[{ by: "ops", reason: "x" }, 'endFlow: by "ops" is no party id'],
			[{ by: 1, reason: "x" }, "endFlow: by 1 is no party id"],
			[{ by: "user:ops", reason: "" }, "endFlow: reason must be a non-empty"],
		] as const) {
			const exit = await run(Effect.exit(endFlow(raced, hid, given as never)));
			expect(Exit.isFailure(exit)).toBe(true);
			const defect = Exit.isFailure(exit) ? Cause.squash(exit.cause) : null;
			expect((defect as Error).message).toContain(named);
		}
		const plain = memoryStore();
		await heldNow(plain);
		const ended = await run(endFlow(plain, hid, { reason: "x" }));
		expect(ended.payload).toEqual({
			type: "flow_failed",
			error: "ended: x",
			reason: "x",
		});
		expect(await run(replay(held("1"), { store: plain, id: hid }))).toEqual({
			id: hid,
			divergence: undefined,
		});
	});

	it("endFlow ends a flow at every state that is not over, each read ended after, due at no time and run no more", async () => {
		const started = {
			type: "flow_started",
			flow: "X.held",
			input: {},
			version: "1",
		};
		const at = { step: "a", worker: "w0" };
		const wait = { type: "wait_started", name: "msg", kind: "signal" };
		const states: Record<Exclude<InstanceState, FlowEnd>, Array<NewFact>> = {
			open: [],
			running: [{ type: "step_started", ...at }],
			retrying: [
				{ type: "step_started", ...at },
				{ type: "step_attempted", attempt: 1, error: "no", ...at },
			],
			waiting: [{ ...wait, until: 1, above: 0 }],
			failing: [wait, { type: "run_failed", worker: "w0", error: "x" }],
			held: [{ type: "flow_held", reason: "failures", inbox: 0 }],
		};
		for (const [state, facts] of Object.entries(states)) {
			const store = memoryStore();
			await run(store.append([{ entityId: hid, facts: [started, ...facts] }]));
			expect((await run(store.instance(hid)))?.state).toBe(state);
			await run(endFlow(store, hid, { reason: "x" }));
			const row = await run(store.instance(hid));
			expect([row?.state, row?.due], state).toEqual(["ended", undefined]);
			expect(await failing(runFlow(held("1"), options(store)))).toBeInstanceOf(
				FlowFailed,
			);
			expect(await kinds(store, hid)).toHaveLength(facts.length + 2);
		}
	});

	it("an end landing while a run is in a step, on a store with no lock: the run's next write is stale, and nothing follows the end", async () => {
		const store = memoryStore();
		const ended = flow(
			"X.midrun",
			() =>
				step(
					"a",
					endFlow(store, "X.midrun:1", { reason: "x" }).pipe(
						Effect.as({ result: "a" }),
					),
				),
			{ version: "1", input: Schema.Struct({}) },
		);
		expect(
			await failing(runFlow(ended, options(store, "X.midrun:1"))),
		).toMatchObject({ _tag: "StaleWrite", entityId: "X.midrun:1" });
		expect(await kinds(store, "X.midrun:1")).toEqual([
			"flow_started",
			"step_started",
			"flow_failed",
		]);
	});

	it("an end stays an end: a held journal ended from outside after the worker read it for a failure: the failure's write, fenced at the head that read found, is refused StaleWrite, nothing landing after the end; a signal is refused FlowEnded failed, keyed or not, nothing written", async () => {
		const store = memoryStore();
		await swept(store, held("1"));
		const write = (journal: ReadonlyArray<Fact>) =>
			failureWrite(hid, journal, differs, "w0", 0) as Write;
		await run(store.append([write(await run(store.load(hid)))]));
		const read = await run(store.load(hid));
		await run(endFlow(store, hid, { by: "user:ops", reason: "x" }));
		expect(await failing(store.append([write(read)]))).toBeInstanceOf(
			StaleWrite,
		);
		expect((await kinds(store, hid)).slice(-2)).toEqual([
			"flow_held",
			"flow_failed",
		]);
		for (const key of [undefined, "k1"]) {
			expect(
				await failing(signal(store, held("1"), hid, "msg", "late", { key })),
			).toMatchObject({ _tag: "FlowEnded", end: "ended" });
		}
		expect(await run(store.load(inboxOf(hid)))).toEqual([]);
	});

	it("the limit of taking a journal back: a flow's journal taken back alone, before a step whose write landed, runs the step's effect again, writing the entity's fact twice under fresh and dying TakenId under new", async () => {
		for (const fence of ["fresh", "new"] as const) {
			const store = memoryStore();
			let effects = 0;
			const placing = flow(
				"X.placing",
				() =>
					Effect.gen(function* () {
						yield* step(
							"place",
							Effect.gen(function* () {
								effects += 1;
								const context = yield* FlowContext;
								const after = yield* context.store.highest("Order:1");
								yield* stage(
									fence === "fresh"
										? {
												entityId: "Order:1",
												fence,
												after,
												facts: [{ type: "OrderPlaced" }],
											}
										: {
												entityId: "Order:1",
												fence,
												facts: [{ type: "OrderPlaced" }],
											},
								);
								return { result: "placed" };
							}),
						);
						yield* waitFor("msg");
						return "done";
					}),
				{ version: "1", input: Schema.Struct({}), waits },
			);
			const id = "X.placing:1";
			await failing(runFlow(placing, options(store, id)));
			const top = await run(store.highest(id));
			await run(
				store.append([
					{ entityId: id, after: top, facts: [{ type: "rewound", to: 1 }] },
				]),
			);
			const exit = await run(Effect.exit(runFlow(placing, options(store, id))));
			expect(effects).toBe(2);
			const placed = await kinds(store, "Order:1");
			if (fence === "fresh") {
				expect(Exit.isFailure(exit) && Cause.squash(exit.cause)).toBeInstanceOf(
					Waiting,
				);
				expect(placed).toEqual(["OrderPlaced", "OrderPlaced"]);
			} else {
				expect(Exit.isFailure(exit) && Cause.squash(exit.cause)).toBeInstanceOf(
					TakenId,
				);
				expect(placed).toEqual(["OrderPlaced"]);
			}
		}
	});
});
