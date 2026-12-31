import { Cause, Effect, Exit, Schema } from "effect";
import { describe, expect, test } from "vitest";
import { AT, sentBy } from "../test/fixtures/callers.ts";
import { ticketFlow } from "../test/fixtures/flows/ticket.ts";
import type { Caller } from "./door.js";
import { FlowContext, stage } from "./door.js";
import type { Flow } from "./flow.js";
import {
	continueAs,
	flow,
	replay,
	runFlow,
	signal,
	started,
	step,
	TakenId,
	VersionDiffers,
	waitFor,
} from "./flow.js";
import type { PartyId } from "./id.js";
import { memoryStore } from "./memory.js";
import { ModelMessage, scriptedModel } from "./model.js";
import { startFlow } from "./runner.js";
import { runService, service, stageStart } from "./service.js";
import type { Fact, Store } from "./store.js";
import { ask, offer, tool } from "./tool.js";

const run = <A, E>(effect: Effect.Effect<A, E, Caller>) =>
	Effect.runPromise(effect.pipe(sentBy()));

const subject = ticketFlow({
	answerA: (ticketId) =>
		Effect.gen(function* () {
			yield* stage({
				entityId: ticketId,
				facts: [{ type: "answer_a_recorded", answer: "a" }],
			});
			return { result: "a" };
		}),
	answerB: () => Effect.succeed({ result: "b" }),
	wait: "1 millis",
});

const FLOW_ID = "f:ticket-1";
const INPUT = { ticketId: "ticket-1" };
const START = {
	flow: subject,
	id: FLOW_ID,
	input: INPUT,
};

const shape = (facts: ReadonlyArray<Fact>) =>
	facts.map(({ seq, kind, payload }) => ({ seq, kind, payload }));

const load = async (store: Store, id: string) => run(store.load(id));

const ticking = () => {
	let at = 1_000_000;
	return memoryStore({ clock: () => (at += 1) });
};

describe("startFlow", () => {
	test("records flow_started { flow, input, version } alone and answers true", async () => {
		const store = memoryStore();
		expect(await run(startFlow(store, START))).toBe(true);
		expect(shape(await load(store, FLOW_ID))).toEqual([
			{
				seq: 1,
				kind: "flow_started",
				payload: {
					type: "flow_started",
					flow: "ticket",
					input: INPUT,
					version: "1",
				},
			},
		]);
		expect(await load(store, "ticket-1")).toEqual([]);
	});

	test("records from beside the input when given", async () => {
		const store = memoryStore();
		const from = {
			page: "/tickets/:id",
			entity: "ticket-1",
			tools: ["lookup"],
		};
		expect(await run(startFlow(store, { ...START, from }))).toBe(true);
		expect(shape(await load(store, FLOW_ID))).toEqual([
			{
				seq: 1,
				kind: "flow_started",
				payload: {
					type: "flow_started",
					flow: "ticket",
					input: INPUT,
					version: "1",
					from,
				},
			},
		]);
	});

	test("records by beside the input when given, and runFlow records a new flow's by", async () => {
		const store = memoryStore();
		expect(await run(startFlow(store, { ...START, by: "user:ada" }))).toBe(
			true,
		);
		expect(shape(await load(store, FLOW_ID))).toEqual([
			{
				seq: 1,
				kind: "flow_started",
				payload: {
					type: "flow_started",
					flow: "ticket",
					input: INPUT,
					version: "1",
					by: "user:ada",
				},
			},
		]);
		const ran = memoryStore();
		await run(
			Effect.exit(
				runFlow(subject, {
					store: ran,
					id: FLOW_ID,
					input: INPUT,
					worker: "w",
					by: "user:ada",
				}),
			),
		);
		expect((await load(ran, FLOW_ID))[0]?.payload).toEqual({
			type: "flow_started",
			flow: "ticket",
			input: INPUT,
			version: "1",
			by: "user:ada",
		});
	});

	test("a body reads FlowContext's by: the starter's id on the start, kept on a resume by another worker given none or another, and in replay; none for a start without one", async () => {
		const seen: Array<string | undefined> = [];
		const reading = flow(
			"reading",
			() =>
				Effect.gen(function* () {
					seen.push((yield* FlowContext).by);
					return yield* waitFor<string>("go");
				}),
			{
				version: "1",
				input: Schema.Undefined,
				waits: { go: { answer: "anyone", payload: Schema.Unknown } },
			},
		);
		const store = memoryStore();
		const runOn = (id: string, worker: string, by?: PartyId) =>
			run(
				Effect.exit(
					runFlow(reading, {
						store,
						id,
						input: undefined,
						worker,
						...(by === undefined ? {} : { by }),
					}),
				),
			);
		await run(
			startFlow(store, {
				flow: reading,
				id: "f:r1",
				input: undefined,
				by: "user:ada",
			}),
		);
		await runOn("f:r1", "w0");
		await runOn("f:r2", "w0", "user:bob");
		await run(signal(store, reading, "f:r1", "go", "x"));
		await run(signal(store, reading, "f:r2", "go", "x"));
		await runOn("f:r1", "w1", "user:eve");
		await runOn("f:r2", "w1");
		await runOn("f:r3", "w0");
		await run(replay(reading, { store, id: "f:r1" }));
		expect(seen).toEqual([
			"user:ada",
			"user:bob",
			"user:ada",
			"user:bob",
			undefined,
			"user:ada",
		]);
	});

	test("a flow it started, run by runFlow with no input, holds the journal runFlow alone gives", async () => {
		const started = ticking();
		await run(startFlow(started, START));
		const fromStart = await run(
			runFlow(subject, {
				store: started,
				id: FLOW_ID,
				input: undefined as never,
				worker: "w",
			}),
		);
		const alone = ticking();
		const fromRun = await run(
			runFlow(subject, {
				store: alone,
				id: FLOW_ID,
				input: INPUT,
				worker: "w",
			}),
		);
		expect(fromStart).toBe("a+b");
		expect(fromStart).toBe(fromRun);
		expect(shape(await load(started, FLOW_ID))).toEqual(
			shape(await load(alone, FLOW_ID)),
		);
		expect(shape(await load(started, "ticket-1"))).toEqual(
			shape(await load(alone, "ticket-1")),
		);
	});

	test("a start from untyped code whose definition states no version, an empty one or a number dies naming it, and the store holds no fact at the id", async () => {
		const { version: _, ...unversioned } = subject;
		const next = `next: give it the flow's version, such as "1"`;
		for (const [given, sentence] of [
			[{}, `startFlow ${FLOW_ID}: it states no version; ${next}`],
			[
				{ version: "" },
				`startFlow ${FLOW_ID}: the version "" is not a non-empty string; ${next}`,
			],
			[
				{ version: 2 },
				`startFlow ${FLOW_ID}: the version 2 is not a non-empty string; ${next}`,
			],
		] as const) {
			const store = memoryStore();
			const exit = await run(
				Effect.exit(
					startFlow(store, {
						...START,
						flow: { ...unversioned, ...given } as typeof subject,
					}),
				),
			);
			expect(Exit.isFailure(exit) && Cause.hasDies(exit.cause), sentence).toBe(
				true,
			);
			const defect = Exit.isFailure(exit) ? Cause.squash(exit.cause) : exit;
			expect(defect, sentence).toBeInstanceOf(Error);
			expect((defect as Error).message).toBe(sentence);
			expect(await load(store, FLOW_ID)).toEqual([]);
		}
	});

	test("a second start answers false and writes nothing: unfenced", async () => {
		const store = memoryStore();
		expect(await run(startFlow(store, START))).toBe(true);
		const before = await load(store, FLOW_ID);
		expect(await run(startFlow(store, START))).toBe(false);
		expect(await load(store, FLOW_ID)).toEqual(before);
		expect(
			(await load(store, FLOW_ID)).filter((f) => f.kind === "flow_started"),
		).toHaveLength(1);
	});

	test("a flow already run answers false and writes nothing", async () => {
		const store = memoryStore();
		await run(
			runFlow(subject, { store, id: FLOW_ID, input: INPUT, worker: "w" }),
		);
		const before = await load(store, FLOW_ID);
		expect(await run(startFlow(store, START))).toBe(false);
		expect(await load(store, FLOW_ID)).toEqual(before);
	});

	test("started: an offered child of version 2 started by a parent's step with by and from writes startFlow's first fact for the same fields, byte for byte, no cut key, then parent, the parent's id; the step's entities name the child; runFlow runs it, another version VersionDiffers; a second parent's step starting the same id fails TakenId, a defect, at its first run and every run after, writing step_started alone", async () => {
		const store = memoryStore();
		const CHILD = "child:1";
		const from = { page: "/orders/:id", entity: "o1" };
		const body = () => step("work", Effect.succeed({ result: "worked" }));
		const child = offer(
			flow("child", body, {
				version: "2",
				input: Schema.Struct({ parent: Schema.String }),
			}),
			[],
		);
		const parent = (name: string) =>
			flow(
				name,
				() =>
					step(
						"spawn",
						Effect.gen(function* () {
							yield* started(
								child,
								CHILD,
								{ parent: name },
								{ by: "user:ada", from },
							);
							return { result: CHILD };
						}),
					),
				{ version: "1", input: Schema.Undefined },
			);
		const runOf = <I, A, E>(definition: Flow<I, A, E>, id: string) =>
			run(
				Effect.result(
					runFlow(definition, {
						store,
						id,
						input: undefined as never,
						worker: "w",
					}),
				),
			);
		expect(await runOf(parent("parent"), "parent:1")).toMatchObject({
			_tag: "Success",
			success: CHILD,
		});
		const first = JSON.stringify((await load(store, CHILD))[0]?.payload);
		const other = memoryStore();
		await run(
			startFlow(other, {
				flow: child,
				id: CHILD,
				input: { parent: "parent" },
				from,
				by: "user:ada",
			}),
		);
		expect(first).toBe(
			JSON.stringify({
				...(await load(other, CHILD))[0]?.payload,
				parent: "parent:1",
			}),
		);
		expect(first).toBe(
			'{"type":"flow_started","flow":"child","input":{"parent":"parent"},"version":"2","from":{"page":"/orders/:id","entity":"o1"},"by":"user:ada","parent":"parent:1"}',
		);
		const spawned = (await load(store, "parent:1")).find(
			(fact) => fact.kind === "step_completed",
		);
		expect(spawned?.payload.entities).toEqual([CHILD]);
		const before = await load(store, CHILD);
		const one = offer(
			flow("child", body, { version: "1", input: Schema.Null }),
			[],
		);
		const differs = await runOf(one, CHILD);
		expect(
			differs._tag === "Failure" ? differs.failure : differs,
		).toBeInstanceOf(VersionDiffers);
		expect(await load(store, CHILD)).toEqual(before);
		expect(await runOf(child, CHILD)).toMatchObject({
			_tag: "Success",
			success: "worked",
		});
		const ran = await load(store, CHILD);
		for (const attempt of [1, 2]) {
			const exit = await run(
				Effect.exit(
					runFlow(parent("parent2"), {
						store,
						id: "parent:2",
						input: undefined as never,
						worker: "w",
					}),
				),
			);
			const defect = Exit.isFailure(exit) ? Cause.squash(exit.cause) : exit;
			expect(defect, String(attempt)).toBeInstanceOf(TakenId);
			expect(defect, String(attempt)).toMatchObject({
				flow: "parent2",
				step: "spawn",
				entityId: CHILD,
			});
		}
		expect((await load(store, "parent:2")).map((fact) => fact.kind)).toEqual([
			"flow_started",
			"step_started",
			"step_started",
		]);
		expect(await load(store, CHILD)).toEqual(ran);
	});
});

test("every start is read by its flow's input where its first fact is made: startFlow, runFlow and a staged start fail InputRefused, a refusal of kind invalid naming the path, a child's start and a close die with it, and nothing is written; an instance already started is never asked", async () => {
	const Input = Schema.Struct({ id: Schema.String, country: Schema.String });
	const taking = flow("X.taking", (input) => Effect.succeed(input.country), {
		version: "1",
		input: Input,
	});
	const bad = { id: "1" } as typeof Input.Type;
	const reason = (id: string) =>
		`the input ${id} would start with is not one X.taking takes: country: Missing key`;
	const store = memoryStore();
	const refusal = {
		_tag: "InputRefused",
		reason: reason("X.taking:1"),
		kind: "invalid",
	};
	const start = { flow: taking, id: "X.taking:1", input: bad };
	const options = { store, id: "X.taking:1", input: bad, worker: "w" };
	expect(
		await Effect.runPromise(Effect.flip(startFlow(store, start))),
	).toMatchObject(refusal);
	expect(
		await Effect.runPromise(Effect.flip(runFlow(taking, options))),
	).toMatchObject(refusal);
	const placing = service({
		name: "place",
		description: "Begins it.",
		input: Schema.Struct({ id: Schema.String }),
		run: ({ id }) =>
			stageStart(taking, `X.taking:${id}`, bad).pipe(
				Effect.catchTag("BadFlowId", Effect.die),
			),
	});
	expect(
		await Effect.runPromise(
			Effect.flip(
				runService(
					placing,
					{ id: "1" },
					{ source: "trpc", address: AT, user: undefined },
					store,
				),
			),
		),
	).toMatchObject({ reason: refusal.reason, kind: "invalid" });
	expect(await Effect.runPromise(store.load("X.taking:1"))).toEqual([]);

	for (const [id, act] of [
		["X.child:1", started(taking, "X.taking:2", bad)],
		["X.child:2", continueAs({ id: 1 })],
	] as const) {
		const parent = flow(
			"X.child",
			() => step("act", Effect.as(act, { result: null }), { attempts: 1 }),
			{ version: "1", input: Schema.Null },
		);
		const exit = await Effect.runPromiseExit(
			runFlow(parent, { store, id, input: null, worker: "w" }),
		);
		expect(Exit.isFailure(exit) && Cause.squash(exit.cause)).toMatchObject({
			_tag: "InputRefused",
		});
		expect(
			(await Effect.runPromise(store.load(id))).map((fact) => fact.kind),
		).toEqual(["flow_started", "step_started"]);
	}
	expect(await Effect.runPromise(store.load("X.taking:2"))).toEqual([]);

	const looser = flow("X.taking", () => Effect.succeed("ran"), {
		version: "1",
		input: Schema.Struct({ id: Schema.String }),
	});
	await Effect.runPromise(
		startFlow(store, { flow: looser, id: "X.taking:3", input: { id: "3" } }),
	);
	expect(
		await Effect.runPromise(
			runFlow(
				{ ...taking, body: looser.body },
				{ ...options, id: "X.taking:3" },
			),
		),
	).toBe("ran");
});

test("a close hands on the messages of an ask whose tool answered nothing beside a refused call that gave no input: the journal holds neither key, and ModelMessage reads them so and nothing looser", async () => {
	const hush = tool({
		name: "hush",
		description: "Answers nothing.",
		input: Schema.Struct({}),
		run: () => Effect.succeed(undefined),
	});
	const model = scriptedModel([
		{
			tools: [
				{ name: "hush", input: {} },
				{ name: "hush", input: undefined },
			],
		},
	]);
	const talking = offer(
		flow(
			"X.talk",
			() =>
				Effect.gen(function* () {
					const answer = yield* ask("hush", model, { prompt: "Hush." });
					const calls = answer.type === "tools_called" ? answer.calls : [];
					return yield* step(
						"close",
						continueAs({
							messages: [
								{
									role: "model",
									parts: calls.map(({ id, name, input }) => ({
										type: "call",
										id,
										name,
										input,
									})),
								},
								{
									role: "tool",
									results: calls.map((call) => ({
										id: call.id,
										name: call.name,
										output:
											call.type === "tool_called" ? call.output : undefined,
									})),
								},
							],
						}),
					);
				}),
			{
				version: "1",
				input: Schema.Struct({ messages: Schema.Array(ModelMessage) }),
			},
		),
		[hush],
	);
	const store = memoryStore();
	const id = "X.talk:1";
	expect(
		await run(
			runFlow(talking, { store, id, input: { messages: [] }, worker: "w" }),
		),
	).toBe(`${id}#2`);
	const call = { id: expect.any(String), name: "hush" };
	expect((await load(store, `${id}#2`))[0]?.payload.input).toStrictEqual({
		messages: [
			{
				role: "model",
				parts: [
					{ type: "call", ...call, input: {} },
					{ type: "call", ...call },
				],
			},
			{ role: "tool", results: [call, call] },
		],
	});
	const reads = Schema.is(ModelMessage);
	expect(reads({ role: "tool", results: [{ id: "c" }] })).toBe(false);
	expect(reads({ role: "tool", results: [{ name: "hush" }] })).toBe(false);
});
