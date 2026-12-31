import { Cause, Data, Effect, Exit, Fiber, Schema } from "effect";
import { describe, expect, test } from "vitest";
import type {
	PostgresStore,
	Projection,
	WorkerEvent,
} from "../../src/index.js";
import {
	ask,
	condition,
	type Flow,
	FlowContext,
	flow,
	guard,
	migrate,
	migration,
	NO_STEP_TIMEOUT,
	offer,
	pause,
	postgresStore,
	replay,
	retryDelay,
	runFlow,
	runWorker,
	StoreError,
	scriptedModel,
	signal,
	stage,
	started,
	startFlow,
	statePage,
	step,
	VersionDiffers,
	wait,
	waitFor,
} from "../../src/index.js";
import type { Fixed } from "../../src/separators.js";
import { withTestDatabase } from "../database.ts";
import { sentBy } from "../fixtures/callers.ts";

const WORKER = "failing-worker";
const FLOW = "Order.fulfil";
const ENTITY = "boom";
const ID = `${FLOW}:${ENTITY}`;

const fulfil = flow(
	FLOW,
	() =>
		step(
			"create",
			Effect.gen(function* () {
				yield* stage({ entityId: ENTITY, facts: [{ type: "OrderCreated" }] });
				return { result: 1 };
			}),
		),
	{ version: "1", input: Schema.Struct({}) },
);

const plant: Projection = (written) =>
	written.some((fact) => fact.entityId === ENTITY)
		? Effect.fail(new StoreError({ cause: "planted" }))
		: Effect.void;

const planted = (store: PostgresStore): PostgresStore => ({
	...store,
	append: (writes, options) =>
		store.append(writes, { inline: [plant, ...(options?.inline ?? [])] }),
});

const counter = (type: WorkerEvent["type"], n: number, ms: number) => {
	const events: WorkerEvent[] = [];
	let reached: () => void = () => {};
	const done = new Promise<void>((resolve, reject) => {
		reached = resolve;
		setTimeout(
			() => reject(new Error(`fewer than ${n} ${type} tells in ${ms} ms`)),
			ms,
		);
	});
	const onEvent = (event: WorkerEvent) => {
		events.push(event);
		if (events.filter((e) => e.type === type).length === n) reached();
	};
	return { events, done, onEvent };
};

describe("run_failed on postgresStore", () => {
	test("a run failing in its step's append records one run_failed per run; the flow stays open and reads failing, its failures counted from the facts", async () => {
		await withTestDatabase((url) =>
			Effect.runPromise(
				Effect.scoped(
					Effect.gen(function* () {
						const raw = yield* postgresStore(url);
						yield* raw.setup;
						const store = planted(raw);
						expect(
							yield* startFlow(store, {
								flow: fulfil,
								id: ID,
								input: {},
							}),
						).toBe(true);

						const told = counter("flow-failed", 3, 30_000);
						const worker = yield* Effect.forkChild(
							runWorker({
								store,
								worker: WORKER,
								flows: [fulfil],
								untilIdle: false,
								interval: "100 millis",
								onEvent: told.onEvent,
							}),
						);
						yield* Effect.promise(() => told.done);
						yield* Fiber.interrupt(worker);

						const journal = yield* raw.load(ID);
						const failures = journal.filter((f) => f.kind === "run_failed");
						expect(failures.length).toBeGreaterThanOrEqual(3);
						for (const fact of failures) {
							expect(Object.keys(fact.payload).sort()).toEqual([
								"error",
								"type",
								"worker",
							]);
							expect(fact.payload.worker).toBe(WORKER);
							expect(String(fact.payload.error)).toContain("planted");
						}
						expect(journal.map((f) => f.kind)).not.toContain("flow_completed");
						expect(yield* raw.load(ENTITY)).toEqual([]);
						expect(
							(yield* statePage(raw, { limit: 1000 })).map(({ id, flow }) => ({
								id,
								flow,
							})),
						).toEqual([{ id: ID, flow: FLOW }]);

						const read = yield* condition(raw, [FLOW]);
						expect(read.flows).toHaveLength(1);
						expect(read.flows[0]).toMatchObject({
							id: ID,
							state: "failing",
							worker: WORKER,
							step: "create",
							failures: failures.length,
						});
						expect(read.flows[0]?.error).toContain("planted");
						expect(
							told.events.filter((e) => e.type === "flow-failed").length,
						).toBeGreaterThanOrEqual(failures.length);
					}),
				),
			),
		);
	}, 60_000);

	test("a step given final: true failing its last attempt is flow_failed, and no run_failed is recorded", async () => {
		await withTestDatabase((url) =>
			Effect.runPromise(
				Effect.scoped(
					Effect.gen(function* () {
						const store = yield* postgresStore(url);
						yield* store.setup;
						const refused = flow(
							"Order.charge",
							() =>
								step("charge", Effect.fail(new Error("Refused")), {
									attempts: 1,
									final: true,
								}),
							{ version: "1", input: Schema.Struct({}) },
						);
						const id = "Order.charge:1";
						const events: WorkerEvent[] = [];
						yield* runWorker({
							store,
							worker: WORKER,
							flows: [refused],
							start: [{ flow: refused, id, input: {} }],
							untilIdle: true,
							interval: "50 millis",
							onEvent: (event) => events.push(event),
						});
						const kinds = (yield* store.load(id)).map((f) => f.kind);
						expect(kinds).toContain("flow_failed");
						expect(kinds).not.toContain("run_failed");
						expect(events.map((e) => e.type)).toContain("flow-failed");
					}),
				),
			),
		);
	}, 60_000);

	test("a failure the body went on from and then ended of is named by the run_failed, and the step runs again", async () => {
		await withTestDatabase((url) =>
			Effect.runPromise(
				Effect.scoped(
					Effect.gen(function* () {
						const store = yield* postgresStore(url);
						yield* store.setup;
						let ran = 0;
						const charge = flow(
							"Order.charge",
							() =>
								step(
									"charge",
									Effect.suspend(() =>
										++ran === 1
											? Effect.fail("busy")
											: Effect.succeed({ result: ran }),
									),
								).pipe(
									Effect.tapError(() =>
										step("note", Effect.succeed({ result: null })),
									),
								),
							{ version: "1", input: Schema.Struct({}) },
						);
						const id = "Order.charge:1";
						yield* runWorker({
							store,
							worker: WORKER,
							flows: [charge],
							start: [{ flow: charge, id, input: {} }],
							untilIdle: true,
							interval: "50 millis",
						});
						const facts = yield* store.load(id);
						expect(
							facts.find(({ kind }) => kind === "run_failed")?.payload,
						).toMatchObject({ step: "charge", error: "busy" });
						expect(facts.at(-1)).toMatchObject({
							kind: "flow_completed",
							payload: { result: 2 },
						});
					}),
				),
			),
		);
	}, 60_000);
});

describe("a step's write names its strategy on postgresStore", () => {
	test("a child started at an id another entity holds fails TakenId at the parent's first run: a run_failed with its message at every run, retried after 1, 2, 4 and 8 s, the fifth with flow_held; the step's effect run five times, no step_conflicted, the child's id holding its own fact alone", async () => {
		await withTestDatabase((url) =>
			Effect.runPromise(
				Effect.scoped(
					Effect.gen(function* () {
						const store = yield* postgresStore(url);
						yield* store.setup;
						const CHILD = "P.child:taken";
						yield* store.append([
							{ entityId: CHILD, facts: [{ type: "squatter" }] },
						]);
						let effects = 0;
						const child = flow("P.child", () => Effect.succeed("child"), {
							version: "1",
							input: Schema.Null,
						});
						const parent = flow(
							"P.parent",
							() =>
								step(
									"spawn",
									Effect.gen(function* () {
										effects += 1;
										yield* started(child, CHILD, null);
										return { result: CHILD };
									}),
								),
							{ version: "1", input: Schema.Struct({}) },
						);
						const id = "P.parent:1";
						yield* startFlow(store, {
							flow: parent,
							id,
							input: {},
						});
						const told = counter("flow-held", 1, 40_000);
						const worker = yield* Effect.forkChild(
							runWorker({
								store,
								worker: WORKER,
								flows: [parent, child],
								interval: "100 millis",
								onEvent: told.onEvent,
							}),
						);
						yield* Effect.promise(() => told.done);
						yield* Fiber.interrupt(worker);
						const journal = yield* store.load(id);
						const failed = journal.filter((f) => f.kind === "run_failed");
						expect(failed).toHaveLength(5);
						for (const fact of failed) {
							expect(fact.payload).toEqual({
								type: "run_failed",
								worker: WORKER,
								error: `step "spawn" of P.parent writes ${CHILD} as new, and another entity holds it; next: start it at an id no entity holds`,
							});
						}
						expect(journal.at(-1)?.payload).toMatchObject({
							type: "flow_held",
							reason: "failures",
							failures: 5,
						});
						expect(journal.some((f) => f.kind === "step_conflicted")).toBe(
							false,
						);
						expect(effects).toBe(5);
						expect((yield* store.load(CHILD)).map((f) => f.kind)).toEqual([
							"squatter",
						]);
						expect(
							told.events.find((event) => event.type === "flow-held"),
						).toMatchObject({ id, reason: "failures", failures: 5 });
					}),
				),
			),
		);
	}, 60_000);

	test("a flow whose step runs another flow, standing at a version this one's definition of it does not state, records that failure as its own: a run_failed at each run after 1, 2, 4 and 8 s, the fifth with flow_held; the other left as it stands", async () => {
		await withTestDatabase((url) =>
			Effect.runPromise(
				Effect.scoped(
					Effect.gen(function* () {
						const store = yield* postgresStore(url);
						yield* store.setup;
						const other = flow("P.other", () => Effect.succeed("other"), {
							version: "2",
							input: Schema.Null,
						});
						const stood = "P.other:1";
						const outer = flow(
							"P.outer",
							() =>
								step(
									"other",
									runFlow(other, {
										store,
										id: stood,
										input: null,
										worker: WORKER,
									}).pipe(Effect.map((result) => ({ result }))),
								),
							{ version: "1", input: Schema.Null },
						);
						const id = "P.outer:1";
						yield* startFlow(store, {
							flow: flow("P.other", () => Effect.succeed("other"), {
								version: "1",
								input: Schema.Null,
							}),
							id: stood,
							input: null,
						});
						yield* startFlow(store, {
							flow: outer,
							id,
							input: null,
						});
						const told = counter("flow-held", 1, 40_000);
						const worker = yield* Effect.forkChild(
							runWorker({
								store,
								worker: WORKER,
								flows: [outer],
								interval: "100 millis",
								onEvent: told.onEvent,
							}),
						);
						yield* Effect.promise(() => told.done);
						yield* Fiber.interrupt(worker);
						const journal = yield* store.load(id);
						expect(journal.map((f) => f.kind)).toEqual([
							"flow_started",
							...Array.from({ length: 5 }, () => [
								"step_started",
								"run_failed",
							]).flat(),
							"flow_held",
						]);
						const { message: error } = new VersionDiffers({
							id: stood,
							flow: other.name,
							recorded: "1",
							running: "2",
						});
						for (const fact of journal.filter((f) => f.kind === "run_failed")) {
							expect(fact.payload.error).toBe(error);
						}
						expect(journal.at(-1)?.payload).toMatchObject({
							type: "flow_held",
							reason: "failures",
							failures: 5,
							error,
						});
						expect(
							told.events
								.map((event) => event.type)
								.filter((type) => type !== "lock-held"),
						).toEqual([
							...Array.from({ length: 4 }, () => "flow-failed"),
							"flow-held",
						]);
						expect((yield* store.load(stood)).map((f) => f.kind)).toEqual([
							"flow_started",
						]);
					}),
				),
			),
		);
	}, 60_000);

	test("a fresh write raced on every run by the step's own unfenced write after its read: a step_conflicted { step, entityId, seq, worker } per run, the tenth to the fourteenth each followed by a run_failed, the fourteenth with flow_held, the condition held with conflicts 14; a flow raced nine times, then clean, completes with no run_failed, its condition done with conflicts 9", async () => {
		await withTestDatabase((url) =>
			Effect.runPromise(
				Effect.scoped(
					Effect.gen(function* () {
						const store = yield* postgresStore(url);
						yield* store.setup;
						const racing = (name: string, races: number) => {
							let left = races;
							return flow(
								name,
								() =>
									step(
										"bump",
										Effect.gen(function* () {
											const { store: own } = yield* FlowContext;
											const entity = `${name}:e`;
											const read = yield* own.highest(entity);
											if (left > 0) {
												left -= 1;
												yield* own.append([
													{ entityId: entity, facts: [{ type: "Raced" }] },
												]);
											}
											yield* stage({
												entityId: entity,
												facts: [{ type: "Bumped" }],
												after: read,
											});
											return { result: read };
										}),
									),
								{ version: "1", input: Schema.Struct({}) },
							);
						};
						const always = racing("P.always", Number.POSITIVE_INFINITY);
						const nine = racing("P.nine", 9);
						yield* startFlow(store, {
							flow: always,
							id: "P.always:1",
							input: {},
						});
						yield* startFlow(store, {
							flow: nine,
							id: "P.nine:1",
							input: {},
						});
						const told = counter("flow-held", 1, 45_000);
						const worker = yield* Effect.forkChild(
							runWorker({
								store,
								worker: WORKER,
								flows: [always, nine],
								interval: "100 millis",
								onEvent: told.onEvent,
							}),
						);
						yield* Effect.promise(() => told.done);
						yield* Fiber.interrupt(worker);

						const journal = yield* store.load("P.always:1");
						const conflicts = journal.filter(
							(f) => f.kind === "step_conflicted",
						);
						expect(conflicts).toHaveLength(14);
						for (const [i, fact] of conflicts.entries()) {
							expect(Object.keys(fact.payload).sort()).toEqual([
								"entityId",
								"seq",
								"step",
								"type",
								"worker",
							]);
							expect(fact.payload).toMatchObject({
								step: "bump",
								entityId: "P.always:e",
								worker: WORKER,
							});
							const after = journal.find((f) => f.seq === fact.seq + 1);
							expect(after?.kind, String(i + 1)).toBe(
								i < 9 ? "step_started" : "run_failed",
							);
							if (i >= 9) {
								expect(String(after?.payload.error)).toBe(
									`StaleWrite ×${i + 1} on step bump: P.always:e at seq ${fact.payload.seq}`,
								);
							}
						}
						expect(journal.filter((f) => f.kind === "run_failed")).toHaveLength(
							5,
						);
						expect(journal.at(-1)?.payload).toMatchObject({
							type: "flow_held",
							reason: "failures",
							failures: 5,
						});
						const clean = yield* store.load("P.nine:1");
						expect(
							clean.filter((f) => f.kind === "step_conflicted"),
						).toHaveLength(9);
						expect(clean.some((f) => f.kind === "run_failed")).toBe(false);
						expect(clean.at(-1)?.kind).toBe("flow_completed");

						const toldOf = (id: string) =>
							told.events.filter(
								(event) =>
									"id" in event &&
									event.id === id &&
									event.type !== "lock-held" &&
									event.type !== "lock-busy",
							);
						const nineTimes = <T>(value: T) =>
							Array.from({ length: 9 }, () => value);
						expect(toldOf("P.always:1").map((event) => event.type)).toEqual([
							...nineTimes("flow-conflicted"),
							"flow-failed",
							"flow-failed",
							"flow-failed",
							"flow-failed",
							"flow-held",
						]);
						expect(toldOf("P.nine:1").map((event) => event.type)).toEqual([
							...nineTimes("flow-conflicted"),
							"flow-done",
						]);
						for (const id of ["P.always:1", "P.nine:1"]) {
							expect(
								toldOf(id).filter((event) => event.type === "flow-conflicted"),
							).toEqual(
								nineTimes({ type: "flow-conflicted", id, step: "bump" }),
							);
						}
						expect(
							JSON.stringify(
								told.events.filter((event) => event.type === "flow-conflicted"),
							),
						).not.toMatch(/P\.(always|nine):e/);

						const read = yield* condition(store, ["P.always", "P.nine"]);
						expect(
							read.flows.find((cell) => cell.id === "P.always:1"),
						).toMatchObject({ state: "held", failures: 5, conflicts: 14 });
						const done = read.flows.find((cell) => cell.id === "P.nine:1");
						expect(done).toMatchObject({ state: "completed", conflicts: 9 });
						expect(done).not.toHaveProperty("failures");
					}),
				),
			),
		);
	}, 75_000);
});

describe("a step run again after a stale write is told as a conflict, never as a failed run", () => {
	test("four flows whose one step reads one new entity, waits until all four have read it and writes it fresh, under one worker at the default interval: one write lands; three runs are told flow-conflicted, each exactly { type, id, step }; no flow-failed and no flow-held is told and no event holds the entity's id; every flow's last fact is flow_completed within five seconds, three step_conflicted in all, no run_failed, the entity holding one fact", async () => {
		await withTestDatabase((url) =>
			Effect.runPromise(
				Effect.scoped(
					Effect.gen(function* () {
						const store = yield* postgresStore(url);
						yield* store.setup;
						const entity = "Waitlist:ada@example.org";
						let reads = 0;
						let allRead: () => void = () => {};
						const fourRead = new Promise<void>((resolve) => {
							allRead = resolve;
						});
						const join = flow(
							"Waitlist.join",
							() =>
								step(
									"join",
									Effect.gen(function* () {
										const { store: own } = yield* FlowContext;
										const read = yield* own.highest(entity);
										reads += 1;
										if (reads === 4) allRead();
										yield* Effect.promise(() => fourRead);
										for (const write of read === 0
											? [
													{
														entityId: entity,
														facts: [{ type: "Joined" }],
														after: read,
													},
												]
											: [])
											yield* stage(write);
										return { result: null };
									}),
								),
							{ version: "1", input: Schema.Struct({}) },
						);
						const ids = [0, 1, 2, 3].map((n) => `Waitlist.join:${n}`);
						for (const id of ids) {
							yield* startFlow(store, {
								flow: join,
								id,
								input: {},
							});
						}
						const told = counter("flow-done", 4, 5_000);
						const worker = yield* Effect.forkChild(
							runWorker({
								store,
								worker: WORKER,
								flows: [join],
								onEvent: told.onEvent,
							}),
						);
						yield* Effect.promise(() => told.done);
						yield* Fiber.interrupt(worker);

						const conflicts = told.events.filter(
							(event) => event.type === "flow-conflicted",
						);
						expect(conflicts).toHaveLength(3);
						for (const event of conflicts) {
							expect(event).toEqual({
								type: "flow-conflicted",
								id: expect.stringMatching(/^Waitlist\.join:[0-3]$/),
								step: "join",
							});
						}
						expect(
							told.events.filter(
								(event) =>
									event.type === "flow-failed" || event.type === "flow-held",
							),
						).toEqual([]);
						expect(JSON.stringify(told.events)).not.toContain("@");
						let recorded = 0;
						for (const id of ids) {
							const journal = yield* store.load(id);
							expect(journal.at(-1)?.kind, id).toBe("flow_completed");
							expect(
								journal.some((f) => f.kind === "run_failed"),
								id,
							).toBe(false);
							recorded += journal.filter(
								(f) => f.kind === "step_conflicted",
							).length;
						}
						expect(recorded).toBe(3);
						expect((yield* store.load(entity)).map((f) => f.kind)).toEqual([
							"Joined",
						]);
					}),
				),
			),
		);
	}, 30_000);
});

class Circular extends Data.TaggedError("Circular")<{ self?: unknown }> {}

class Big extends Data.TaggedError("Big")<{ readonly n: bigint }> {}

describe("a run gone wrong is counted, bounded and paid for once", () => {
	test("a step failing with a tagged error holding a circular field, one holding a BigInt and an Error whose message holds U+0000: under a 100 ms sweep for six seconds each runs at most four times and records one run_failed a run, the NUL recorded as U+FFFD", async () => {
		await withTestDatabase((url) =>
			Effect.runPromise(
				Effect.scoped(
					Effect.gen(function* () {
						const store = yield* postgresStore(url);
						yield* store.setup;
						const circular = new Circular({});
						(circular as { self?: unknown }).self = circular;
						const failing = {
							"U.circular": circular,
							"U.big": new Big({ n: 10n }),
							"U.nul": new Error("bad\u0000byte"),
						} as const;
						const runs = new Map<string, number>();
						const flows = Object.entries(failing).map(([name, error]) =>
							flow(
								name,
								() =>
									step(
										"go",
										Effect.suspend(() => {
											runs.set(name, (runs.get(name) ?? 0) + 1);
											return Effect.fail(error);
										}),
									),
								{ version: "1", input: Schema.Struct({}) },
							),
						);
						for (const definition of flows) {
							yield* startFlow(store, {
								flow: definition,
								id: `${definition.name}:1`,
								input: {},
							});
						}
						const worker = yield* Effect.forkChild(
							runWorker({
								store,
								worker: WORKER,
								flows,
								interval: "100 millis",
							}),
						);
						yield* Effect.sleep("6 seconds");
						yield* Fiber.interrupt(worker);
						const counts: Record<string, { ran: number; recorded: number }> =
							{};
						for (const name of Object.keys(failing)) {
							const journal = yield* store.load(`${name}:1`);
							counts[name] = {
								ran: runs.get(name) ?? 0,
								recorded: journal.filter((f) => f.kind === "run_failed").length,
							};
						}
						expect(
							Object.values(counts).every(
								({ ran, recorded }) => ran >= 1 && ran <= 4 && recorded === ran,
							),
							JSON.stringify(counts),
						).toBe(true);
						for (const name of Object.keys(failing)) {
							const journal = yield* store.load(`${name}:1`);
							const recorded = journal.filter((f) => f.kind === "run_failed");
							for (const fact of recorded) {
								const error = String(fact.payload.error);
								expect(error, name).not.toContain("\n");
								if (name === "U.nul") expect(error).toBe("bad�byte");
								if (name === "U.circular") expect(error).toMatch(/^Circular /);
								if (name === "U.big") {
									expect(error).toMatch(/^Big /);
									expect(error).toContain("10n");
								}
							}
						}
					}),
				),
			),
		);
	}, 60_000);

	test("a store refusing every append holding a run_failed: the failing step runs again after a longer pause each time and is never held, every reader reading it as able to run, until its sixth run completes it", async () => {
		await withTestDatabase((url) =>
			Effect.runPromise(
				Effect.scoped(
					Effect.gen(function* () {
						const raw = yield* postgresStore(url);
						yield* raw.setup;
						const store: PostgresStore = {
							...raw,
							append: (writes, options) =>
								writes.some((write) =>
									write.facts.some((fact) => fact.type === "run_failed"),
								)
									? Effect.fail(new StoreError({ cause: "planted refusal" }))
									: raw.append(writes, options),
						};
						const at: Array<number> = [];
						const boom = flow(
							"U.refused",
							() =>
								step(
									"go",
									Effect.suspend(() => {
										at.push(Date.now());
										return at.length < 6
											? Effect.fail(new Error("boom"))
											: Effect.succeed({ result: at.length });
									}),
								),
							{ version: "1", input: Schema.Struct({}) },
						);
						const id = "U.refused:1";
						yield* startFlow(store, {
							flow: boom,
							id,
							input: {},
						});
						const unrecorded = counter("flow-unrecorded", 5, 40_000);
						let finished: () => void = () => {};
						const done = new Promise<void>((resolve) => {
							finished = resolve;
						});
						const worker = yield* Effect.forkChild(
							runWorker({
								store,
								worker: WORKER,
								flows: [boom],
								interval: "100 millis",
								onEvent: (event) => {
									unrecorded.onEvent(event);
									if (event.type === "flow-done") finished();
								},
							}),
						);
						yield* Effect.promise(() => unrecorded.done);
						const cell = (yield* condition(raw, ["U.refused"])).flows[0];
						expect(cell).toMatchObject({ state: "running", step: "go" });
						yield* Effect.promise(() => done);
						yield* Fiber.interrupt(worker);
						expect(at).toHaveLength(6);
						const pauses = at.slice(1).map((time, i) => time - (at[i] ?? 0));
						for (const [i, pause] of pauses.entries()) {
							expect(pause, String(i)).toBeGreaterThanOrEqual(
								[1000, 2000, 4000, 8000, 16000][i] ?? 0,
							);
							if (i > 0) expect(pause).toBeGreaterThan(pauses[i - 1] ?? 0);
						}
						const journal = yield* raw.load(id);
						expect(journal.some((f) => f.kind === "run_failed")).toBe(false);
						expect(journal.at(-1)?.kind).toBe("flow_completed");
						expect(
							unrecorded.events.filter(
								(event) =>
									event.type === "flow-unrecorded" ||
									event.type === "flow-held" ||
									event.type === "flow-failed",
							),
						).toEqual(
							[1, 2, 3, 4, 5].map((failures) => ({
								type: "flow-unrecorded",
								id,
								error: "boom",
								failures,
								retry: retryDelay(failures),
							})),
						);
					}),
				),
			),
		);
	}, 60_000);

	test("a run fenced out of its failure record: another worker's run_failed lands between the failure path's read and its write; the run writes neither its own nor the fallback's, and is told flow-failed", async () => {
		await withTestDatabase((url) =>
			Effect.runPromise(
				Effect.scoped(
					Effect.gen(function* () {
						const raw = yield* postgresStore(url);
						yield* raw.setup;
						const id = "U.fenced:1";
						let raced = false;
						const store: PostgresStore = {
							...raw,
							append: (writes, options) =>
								!raced &&
								writes.some((write) =>
									write.facts.some((fact) => fact.type === "run_failed"),
								)
									? Effect.suspend(() => {
											raced = true;
											return raw.append([
												{
													entityId: id,
													facts: [
														{
															type: "run_failed",
															worker: "another",
															error: "its own run",
														},
													],
												},
											]);
										}).pipe(Effect.andThen(raw.append(writes, options)))
									: raw.append(writes, options),
						};
						const boom = flow(
							"U.fenced",
							() => step("go", Effect.fail(new Error("boom"))),
							{ version: "1", input: Schema.Struct({}) },
						);
						yield* startFlow(store, {
							flow: boom,
							id,
							input: {},
						});
						const told = counter("flow-failed", 1, 10_000);
						const worker = yield* Effect.forkChild(
							runWorker({
								store,
								worker: WORKER,
								flows: [boom],
								interval: "100 millis",
								onEvent: told.onEvent,
							}),
						);
						yield* Effect.promise(() => told.done);
						yield* Fiber.interrupt(worker);
						const journal = yield* raw.load(id);
						expect(
							journal
								.filter((fact) => fact.kind === "run_failed")
								.map((fact) => fact.payload.worker),
						).toEqual(["another"]);
						expect(
							told.events.filter((event) => event.type === "flow-failed"),
						).toEqual([{ type: "flow-failed", id, error: "boom" }]);
					}),
				),
			),
		);
	}, 30_000);

	test("an ask whose scripted model answers and whose step_completed append is refused writes a run_failed naming the step, the model and both token counts, then the store's reason", async () => {
		await withTestDatabase((url) =>
			Effect.runPromise(
				Effect.scoped(
					Effect.gen(function* () {
						const raw = yield* postgresStore(url);
						yield* raw.setup;
						const store: PostgresStore = {
							...raw,
							append: (writes, options) =>
								writes.some((write) =>
									write.facts.some(
										(fact) =>
											fact.type === "step_completed" && fact.step === "answer",
									),
								)
									? Effect.fail(
											new StoreError({ cause: new Error("planted refusal") }),
										)
									: raw.append(writes, options),
						};
						const model = scriptedModel([
							{
								text: "hello",
								usage: { model: "scripted", input: 12, output: 34 },
							},
						]);
						const asking = offer(
							flow(
								"U.ask",
								() => ask("answer", model, { prompt: "hi", tools: [] }),
								{ version: "1", input: Schema.Struct({}) },
							),
							[],
						);
						const id = "U.ask:1";
						yield* startFlow(store, {
							flow: asking,
							id,
							input: {},
						});
						const told = counter("flow-failed", 1, 20_000);
						const worker = yield* Effect.forkChild(
							runWorker({
								store,
								worker: WORKER,
								flows: [asking],
								interval: "100 millis",
								onEvent: told.onEvent,
							}),
						);
						yield* Effect.promise(() => told.done);
						yield* Fiber.interrupt(worker);
						const [first] = (yield* raw.load(id)).filter(
							(f) => f.kind === "run_failed",
						);
						expect(first?.payload).toEqual({
							type: "run_failed",
							worker: WORKER,
							error:
								'step "answer" answered and its record was not written; its cost (scripted, 12 input and 34 output tokens) is recorded: planted refusal',
						});
					}),
				),
			),
		);
	}, 60_000);

	test("a step given timeout 200 millis over an effect that never returns, or an uninterruptible one of two seconds, fails its run before those two seconds are up, its run_failed StepTimedOut's words; eight such flows and a healthy one on a worker of concurrency 8: the healthy one completes", async () => {
		await withTestDatabase((url) =>
			Effect.runPromise(
				Effect.scoped(
					Effect.gen(function* () {
						const store = yield* postgresStore(url);
						yield* store.setup;
						const stuck = flow(
							"U.stuck",
							() => step("hang", Effect.never, { timeout: "200 millis" }),
							{ version: "1", input: Schema.Struct({}) },
						);
						const stubborn = flow(
							"U.stubborn",
							() =>
								step(
									"hang",
									Effect.uninterruptible(Effect.sleep("2 seconds")).pipe(
										Effect.as({ result: "late" }),
									),
									{ timeout: "200 millis" },
								),
							{ version: "1", input: Schema.Struct({}) },
						);
						const healthy = flow(
							"U.healthy",
							() => step("go", Effect.succeed({ result: "ok" })),
							{ version: "1", input: Schema.Struct({}) },
						);
						const stuckIds = [1, 2, 3, 4, 5, 6, 7, 8].map(
							(n) => `U.stuck:${n}`,
						);
						for (const id of stuckIds) {
							yield* startFlow(store, {
								flow: stuck,
								id,
								input: {},
							});
						}
						yield* startFlow(store, {
							flow: stubborn,
							id: "U.stubborn:1",
							input: {},
						});
						yield* startFlow(store, {
							flow: healthy,
							id: "U.healthy:1",
							input: {},
						});
						const told = counter("flow-done", 1, 20_000);
						const worker = yield* Effect.forkChild(
							runWorker({
								store,
								worker: WORKER,
								flows: [stuck, stubborn, healthy],
								interval: "100 millis",
								concurrency: 8,
								onEvent: told.onEvent,
							}),
						);
						yield* Effect.promise(() => told.done);
						yield* Effect.sleep("1 second");
						yield* Fiber.interrupt(worker);
						expect(
							told.events.find((event) => event.type === "flow-done"),
						).toMatchObject({ id: "U.healthy:1", result: "ok" });
						for (const [name, id] of [
							...stuckIds.map((each) => ["U.stuck", each] as const),
							["U.stubborn", "U.stubborn:1"] as const,
						]) {
							const journal = yield* store.load(id);
							const begun = journal.find((f) => f.kind === "step_started");
							const failed = journal.find((f) => f.kind === "run_failed");
							expect(failed?.payload.error, id).toBe(
								`step "hang" of ${name} did not answer within 200 ms; next: give it a longer timeout, or make its effect answer sooner`,
							);
							expect(
								(failed?.recordedAt.getTime() ?? Number.POSITIVE_INFINITY) -
									(begun?.recordedAt.getTime() ?? 0),
								id,
							).toBeLessThan(2000);
							expect(journal.some((f) => f.kind === "step_completed")).toBe(
								false,
							);
						}
					}),
				),
			),
		);
	}, 60_000);

	test("a worker running four steps of three seconds each, whose store's clock fails one sweep's read, completes all four; sweep-failed { consecutive: 1 } and then sweep-recovered { after: 1 } are told", async () => {
		await withTestDatabase((url) =>
			Effect.runPromise(
				Effect.scoped(
					Effect.gen(function* () {
						const raw = yield* postgresStore(url);
						yield* raw.setup;
						let reads = 0;
						const store: PostgresStore = {
							...raw,
							clock: Effect.suspend(() => {
								reads += 1;
								return reads === 2
									? Effect.fail(new StoreError({ cause: "planted clock" }))
									: raw.clock;
							}),
						};
						const slow = flow(
							"U.slow",
							() =>
								step(
									"wait",
									Effect.sleep("3 seconds").pipe(Effect.as({ result: "done" })),
								),
							{ version: "1", input: Schema.Struct({}) },
						);
						const ids = ["a", "b", "c", "d"].map((each) => `U.slow:${each}`);
						for (const id of ids) {
							yield* startFlow(store, {
								flow: slow,
								id,
								input: {},
							});
						}
						const events: WorkerEvent[] = [];
						yield* runWorker({
							store,
							worker: WORKER,
							flows: [slow],
							untilIdle: true,
							interval: "100 millis",
							onEvent: (event) => events.push(event),
						});
						for (const id of ids) {
							const journal = yield* raw.load(id);
							expect(journal.at(-1)?.kind, id).toBe("flow_completed");
							expect(
								journal.some((f) => f.kind === "run_failed"),
								id,
							).toBe(false);
						}
						const sweeps = events.filter(
							(event) =>
								event.type === "sweep-failed" ||
								event.type === "sweep-recovered",
						);
						expect(sweeps).toHaveLength(2);
						expect(sweeps[0]).toMatchObject({
							type: "sweep-failed",
							consecutive: 1,
						});
						expect(String((sweeps[0] as { error?: unknown }).error)).toContain(
							"planted clock",
						);
						expect(sweeps[1]).toEqual({ type: "sweep-recovered", after: 1 });
						expect(
							events.filter((event) => event.type === "flow-done"),
						).toHaveLength(4);
					}),
				),
			),
		);
	}, 60_000);
});

describe("every step's default deadline on postgresStore", () => {
	const stuck = flow("U.stuck", () => step("hang", Effect.never), {
		version: "1",
		input: Schema.Struct({}),
	});
	const healthy = flow(
		"U.healthy",
		() => step("go", Effect.succeed({ result: "ok" })),
		{ version: "1", input: Schema.Struct({}) },
	);
	const stuckIds = [1, 2, 3, 4, 5, 6, 7, 8].map((n) => `U.stuck:${n}`);

	const timedOut = (ms: number) =>
		`step "hang" of U.stuck did not answer within ${ms} ms; next: give it a longer timeout, or make its effect answer sooner`;

	const startAll = (store: PostgresStore) =>
		Effect.gen(function* () {
			yield* store.setup;
			for (const id of stuckIds) {
				yield* startFlow(store, {
					flow: stuck,
					id,
					input: {},
				});
			}
			yield* Effect.sleep("300 millis");
			yield* startFlow(store, {
				flow: healthy,
				id: "U.healthy:1",
				input: {},
			});
		});

	test("eight flows whose one step never returns, written with no timeout, and a healthy flow on a worker of concurrency 8: given stepTimeout 200 millis the healthy flow completes within two seconds and each stuck flow's run_failed holds StepTimedOut's words; given NO_STEP_TIMEOUT, after three seconds the healthy flow's journal is its flow_started alone and no flow-done, flow-failed or flow-held is told", async () => {
		await withTestDatabase((url) =>
			Effect.runPromise(
				Effect.scoped(
					Effect.gen(function* () {
						const store = yield* postgresStore(url);
						yield* startAll(store);
						const told = counter("flow-done", 1, 2_000);
						const worker = yield* Effect.forkChild(
							runWorker({
								store,
								worker: WORKER,
								flows: [stuck, healthy],
								concurrency: 8,
								stepTimeout: "200 millis",
								onEvent: told.onEvent,
							}),
						);
						yield* Effect.promise(() => told.done);
						yield* Effect.sleep("1 second");
						yield* Fiber.interrupt(worker);
						expect(
							told.events.find((event) => event.type === "flow-done"),
						).toMatchObject({ id: "U.healthy:1", result: "ok" });
						for (const id of stuckIds) {
							const failed = (yield* store.load(id)).find(
								(f) => f.kind === "run_failed",
							);
							expect(failed?.payload.error, id).toBe(timedOut(200));
						}
					}),
				),
			),
		);
		await withTestDatabase((url) =>
			Effect.runPromise(
				Effect.scoped(
					Effect.gen(function* () {
						const store = yield* postgresStore(url);
						yield* startAll(store);
						const events: WorkerEvent[] = [];
						const worker = yield* Effect.forkChild(
							runWorker({
								store,
								worker: WORKER,
								flows: [stuck, healthy],
								concurrency: 8,
								stepTimeout: NO_STEP_TIMEOUT,
								onEvent: (event) => events.push(event),
							}),
						);
						yield* Effect.sleep("3 seconds");
						yield* Fiber.interrupt(worker);
						expect(
							(yield* store.load("U.healthy:1")).map((f) => f.kind),
						).toEqual(["flow_started"]);
						expect(
							events.filter(
								(event) =>
									event.type === "flow-done" ||
									event.type === "flow-failed" ||
									event.type === "flow-held",
							),
						).toEqual([]);
					}),
				),
			),
		);
	}, 60_000);

	test("a stuck flow on a worker given stepTimeout 100 millis and a 100 ms sweep: five runs each failed with StepTimedOut's words, then flow_held { reason: failures, failures: 5 }, no other fact; flow-held told once with the reason failures", async () => {
		await withTestDatabase((url) =>
			Effect.runPromise(
				Effect.scoped(
					Effect.gen(function* () {
						const store = yield* postgresStore(url);
						yield* store.setup;
						const id = "U.stuck:1";
						yield* startFlow(store, {
							flow: stuck,
							id,
							input: {},
						});
						const told = counter("flow-held", 1, 40_000);
						const worker = yield* Effect.forkChild(
							runWorker({
								store,
								worker: WORKER,
								flows: [stuck],
								interval: "100 millis",
								stepTimeout: "100 millis",
								onEvent: told.onEvent,
							}),
						);
						yield* Effect.promise(() => told.done);
						// Time for a run after the hold, which there must not be.
						yield* Effect.sleep("1 second");
						yield* Fiber.interrupt(worker);
						const journal = yield* store.load(id);
						expect(journal.map((f) => f.kind)).toEqual([
							"flow_started",
							...Array.from({ length: 5 }, () => [
								"step_started",
								"run_failed",
							]).flat(),
							"flow_held",
						]);
						for (const fact of journal.filter((f) => f.kind === "run_failed")) {
							expect(fact.payload.error).toBe(timedOut(100));
						}
						expect(journal.at(-1)?.payload).toMatchObject({
							type: "flow_held",
							reason: "failures",
							failures: 5,
							error: timedOut(100),
						});
						const held = told.events.filter(
							(event) => event.type === "flow-held",
						);
						expect(held).toHaveLength(1);
						expect(held[0]).toMatchObject({ id, reason: "failures" });
					}),
				),
			),
		);
	}, 60_000);

	test("a worker given a stepTimeout that is no positive duration dies naming it before anything runs: the started flow's journal is its flow_started alone", async () => {
		await withTestDatabase((url) =>
			Effect.runPromise(
				Effect.scoped(
					Effect.gen(function* () {
						const store = yield* postgresStore(url);
						yield* store.setup;
						let ran = 0;
						const work = flow(
							"U.work",
							() =>
								step(
									"work",
									Effect.sync(() => {
										ran += 1;
										return { result: 1 };
									}),
								),
							{ version: "1", input: Schema.Struct({}) },
						);
						yield* startFlow(store, {
							flow: work,
							id: "U.work:1",
							input: {},
						});
						const exit = yield* Effect.exit(
							runWorker({
								store,
								worker: WORKER,
								flows: [work],
								untilIdle: true,
								stepTimeout: 0,
							}),
						);
						expect(Exit.isFailure(exit)).toBe(true);
						if (Exit.isFailure(exit))
							expect(String(Cause.squash(exit.cause))).toContain(
								`worker ${WORKER}: stepTimeout 0 is not a positive duration; next: give one such as "30 minutes", or NO_STEP_TIMEOUT for none`,
							);
						expect(ran).toBe(0);
						expect((yield* store.load("U.work:1")).map((f) => f.kind)).toEqual([
							"flow_started",
						]);
					}),
				),
			),
		);
	}, 60_000);
});

describe("a flow's mistakes hold it on postgresStore", () => {
	const anyone = { answer: "anyone" as const, payload: Schema.Unknown };
	const waits = { go: anyone, retry: { answer: "anyone" as const } };

	const watch = (
		reached: (events: ReadonlyArray<WorkerEvent>) => boolean,
		ms: number,
	) => {
		const events: WorkerEvent[] = [];
		let resolve: () => void = () => {};
		const done = new Promise<void>((ok, fail) => {
			resolve = ok;
			setTimeout(() => fail(new Error(`not reached in ${ms} ms`)), ms);
		});
		const onEvent = (event: WorkerEvent) => {
			events.push(event);
			if (reached(events)) resolve();
		};
		return { events, done, onEvent };
	};

	test("under a worker, a waitFor of an unlisted name, a repeated step and a wait of retry each hold their flow at its first failed run: the journal ending run_failed, flow_held { reason: body } with the error's message, no flow_failed, flow-held told with the reason body; the same version listing the name, or naming its step and wait otherwise, resumed by a retry, completes", async () => {
		await withTestDatabase((url) =>
			Effect.runPromise(
				Effect.scoped(
					Effect.gen(function* () {
						const store = yield* postgresStore(url);
						yield* store.setup;
						const twice = <const N>(second: Fixed<N>) =>
							Effect.gen(function* () {
								yield* step("x", Effect.succeed({ result: 1 }));
								yield* step(second, Effect.succeed({ result: 2 }));
								return yield* waitFor("go");
							});
						const cases = [
							{
								broken: flow("Mistake.unlisted", () => waitFor("go"), {
									version: "1",
									input: Schema.Struct({}),
									waits: { retry: { answer: "anyone" as const } },
								}),
								fixed: flow("Mistake.unlisted", () => waitFor("go"), {
									version: "1",
									input: Schema.Struct({}),
									waits,
								}),
								error: `wait "go" is not listed in Mistake.unlisted's waits; next: list it with who may answer it`,
							},
							{
								broken: flow("Mistake.repeated", () => twice("x"), {
									version: "1",
									input: Schema.Struct({}),
									waits,
								}),
								fixed: flow("Mistake.repeated", () => twice("y"), {
									version: "1",
									input: Schema.Struct({}),
									waits,
								}),
								error: `step "x" is called twice in one pass of Mistake.repeated, and the two would share one answer (a guard's check is the step of its name); next: give each step a name of its own, or a key`,
							},
							{
								broken: flow("Mistake.reserved", () => waitFor("retry"), {
									version: "1",
									input: Schema.Struct({}),
									waits,
								}),
								fixed: flow("Mistake.reserved", () => waitFor("go"), {
									version: "1",
									input: Schema.Struct({}),
									waits,
								}),
								error: `wait "retry" is reserved in Mistake.reserved: a signal of it resumes a held flow; next: name the wait otherwise`,
							},
						];
						for (const { broken } of cases) {
							yield* startFlow(store, {
								flow: broken,
								id: `${broken.name}:1`,
								input: {},
							});
						}
						const held = watch(
							(events) =>
								events.filter((event) => event.type === "flow-held").length ===
								cases.length,
							30_000,
						);
						const worker = yield* Effect.forkChild(
							runWorker({
								store,
								worker: WORKER,
								flows: cases.map((each) => each.broken),
								untilIdle: false,
								interval: "100 millis",
								onEvent: held.onEvent,
							}),
						);
						yield* Effect.promise(() => held.done);
						yield* Fiber.interrupt(worker);

						for (const { broken, fixed, error } of cases) {
							const id = `${broken.name}:1`;
							const journal = yield* store.load(id);
							const kinds = journal.map((fact) => fact.kind);
							expect(kinds.slice(-2), id).toEqual(["run_failed", "flow_held"]);
							expect(kinds).not.toContain("flow_failed");
							expect(journal.at(-1)?.payload).toMatchObject({
								type: "flow_held",
								reason: "body",
								failures: 1,
								error,
								worker: WORKER,
							});
							expect(
								held.events.find(
									(event) => event.type === "flow-held" && event.id === id,
								),
							).toMatchObject({ reason: "body", failures: 1, error });
							yield* signal(store, fixed, id, "go", "on");
							yield* signal(store, fixed, id, "retry", null);
						}
						yield* runWorker({
							store,
							worker: WORKER,
							flows: cases.map((each) => each.fixed),
							untilIdle: true,
							interval: "100 millis",
						});
						for (const { broken } of cases) {
							const journal = yield* store.load(`${broken.name}:1`);
							expect(journal.map((fact) => fact.kind)).toContain(
								"flow_resumed",
							);
							expect(journal.at(-1)?.payload).toMatchObject({
								type: "flow_completed",
								result: "on",
							});
						}
					}),
				).pipe(sentBy()),
			),
		);
	}, 60_000);

	test("a run whose failure holds its flow is told flow-held alone: a body repeating a step name, under a worker with a 100 ms sweep, is held for body once, and the worker tells flow-held for it and no flow-failed", async () => {
		await withTestDatabase((url) =>
			Effect.runPromise(
				Effect.scoped(
					Effect.gen(function* () {
						const store = yield* postgresStore(url);
						yield* store.setup;
						const repeated = flow(
							"Mistake.told",
							() =>
								Effect.gen(function* () {
									yield* step("x", Effect.succeed({ result: 1 }));
									yield* step("x", Effect.succeed({ result: 2 }));
								}),
							{
								version: "1",
								input: Schema.Struct({}),
								waits: { retry: { answer: "anyone" as const } },
							},
						);
						const id = `${repeated.name}:1`;
						yield* startFlow(store, {
							flow: repeated,
							id,
							input: {},
						});
						const held = watch(
							(events) => events.some((event) => event.type === "flow-held"),
							30_000,
						);
						const worker = yield* Effect.forkChild(
							runWorker({
								store,
								worker: WORKER,
								flows: [repeated],
								untilIdle: false,
								interval: "100 millis",
								onEvent: held.onEvent,
							}),
						);
						yield* Effect.promise(() => held.done);
						// Several sweeps, in which a tell after the hold would come.
						yield* Effect.sleep("500 millis");
						yield* Fiber.interrupt(worker);

						const journal = yield* store.load(id);
						expect(
							journal.filter((fact) => fact.kind === "flow_held"),
						).toHaveLength(1);
						expect(journal.at(-1)?.payload).toMatchObject({
							type: "flow_held",
							reason: "body",
							failures: 1,
						});
						expect(
							held.events
								.filter(
									(event) =>
										event.type === "flow-failed" || event.type === "flow-held",
								)
								.map((event) => [
									event.type,
									event.type === "flow-held" ? event.reason : undefined,
								]),
						).toEqual([["flow-held", "body"]]);
					}),
				),
			),
		);
	}, 60_000);

	test("a guard whose check takes 30 ms raced with a 3 s timer, under a worker with a 100 ms sweep: the run fails WaitForked at the guard before its check runs, and the flow is held for body at that run, within 2 s: one run_failed, then flow_held { reason: body } naming the guard, nothing of the guard or the timer written, flow-held told with the reason body and no flow-waiting for it", async () => {
		await withTestDatabase((url) =>
			Effect.runPromise(
				Effect.scoped(
					Effect.gen(function* () {
						const store = yield* postgresStore(url);
						yield* store.setup;
						const raced = flow(
							"Mistake.raced",
							() =>
								Effect.gen(function* () {
									const winner = yield* Effect.race(
										guard(
											"approve",
											Effect.sleep("30 millis").pipe(
												Effect.as(pause("needs a person")),
											),
										).pipe(Effect.as("guard")),
										wait("deadline", "3 seconds").pipe(Effect.as("timer")),
									);
									yield* step("after", Effect.succeed({ result: winner }));
									return winner;
								}),
							{
								version: "1",
								input: Schema.Struct({}),
								waits: {
									approve: anyone,
									retry: { answer: "anyone" as const },
								},
							},
						);
						const id = `${raced.name}:1`;
						yield* startFlow(store, {
							flow: raced,
							id,
							input: {},
						});
						const held = watch(
							(events) =>
								events.some(
									(event) => event.type === "flow-held" && event.id === id,
								),
							2_000,
						);
						const worker = yield* Effect.forkChild(
							runWorker({
								store,
								worker: WORKER,
								flows: [raced],
								untilIdle: false,
								interval: "100 millis",
								onEvent: held.onEvent,
							}),
						);
						yield* Effect.promise(() => held.done);
						yield* Fiber.interrupt(worker);

						const journal = yield* store.load(id);
						expect(journal.map((fact) => fact.kind)).toEqual([
							"flow_started",
							"run_failed",
							"flow_held",
						]);
						const error = `guard "approve" of Mistake.raced is not run by the body itself: Effect.timeout, Effect.race, Effect.all with concurrency or a fork is around it, and would leave it behind when the other side ends; next: write waitFor("<name>", { within }) or guard("<name>", check, { within }) for a deadline, or waitFor("<name>", { or: ["<other>"] }) for another signal`;
						expect(journal.at(-1)?.payload).toMatchObject({
							type: "flow_held",
							reason: "body",
							failures: 1,
							error,
							worker: WORKER,
						});
						const told = held.events.filter(
							(event) => "id" in event && event.id === id,
						);
						expect(
							told.find((event) => event.type === "flow-held"),
						).toMatchObject({ reason: "body", failures: 1, error });
						expect(told.map((event) => event.type)).not.toContain(
							"flow-waiting",
						);
					}),
				).pipe(sentBy()),
			),
		);
	}, 60_000);

	test("under a worker, a step given attempts: 3 failing three times holds its flow, flow_held { reason: step, step } after its step_failed, no flow_failed; after a retry, its effect now answering, the flow completes and its journal replays with no divergence; the same step given final: true ends flow_failed, no run_failed", async () => {
		await withTestDatabase((url) =>
			Effect.runPromise(
				Effect.scoped(
					Effect.gen(function* () {
						const store = yield* postgresStore(url);
						yield* store.setup;
						const state = { failing: true, calls: 0 };
						const charge = (final?: true) =>
							step(
								"charge",
								Effect.suspend(() => {
									state.calls += 1;
									return state.failing
										? Effect.fail(new Error("Refused"))
										: Effect.succeed({ result: "charged" });
								}),
								{ attempts: 3, final },
							);
						const holding = flow("Order.hold", () => charge(), {
							version: "1",
							input: Schema.Struct({}),
							waits: { retry: { answer: "anyone" as const } },
						});
						const ending = flow("Order.end", () => charge(true), {
							version: "1",
							input: Schema.Struct({}),
							waits: { retry: { answer: "anyone" as const } },
						});
						const HELD = "Order.hold:1";
						const ENDED = "Order.end:1";
						for (const definition of [holding, ending]) {
							yield* startFlow(store, {
								flow: definition,
								id: `${definition.name}:1`,
								input: {},
							});
						}
						const told = watch(
							(events) =>
								events.some(
									(event) => event.type === "flow-held" && event.id === HELD,
								) &&
								events.some(
									(event) => event.type === "flow-failed" && event.id === ENDED,
								),
							30_000,
						);
						const worker = yield* Effect.forkChild(
							runWorker({
								store,
								worker: WORKER,
								flows: [holding, ending],
								untilIdle: false,
								interval: "100 millis",
								onEvent: told.onEvent,
							}),
						);
						yield* Effect.promise(() => told.done);
						yield* Fiber.interrupt(worker);

						const endedKinds = (yield* store.load(ENDED)).map((f) => f.kind);
						expect(endedKinds.slice(-2)).toEqual([
							"step_failed",
							"flow_failed",
						]);
						expect(
							endedKinds.filter((kind) => kind === "step_attempted"),
						).toHaveLength(3);
						expect(endedKinds).not.toContain("run_failed");
						expect(endedKinds).not.toContain("flow_held");

						const before = yield* store.load(HELD);
						const heldKinds = before.map((f) => f.kind);
						expect(heldKinds.slice(-3)).toEqual([
							"step_failed",
							"run_failed",
							"flow_held",
						]);
						expect(
							heldKinds.filter((kind) => kind === "step_attempted"),
						).toHaveLength(3);
						expect(heldKinds).not.toContain("flow_failed");
						expect(before.at(-1)?.payload).toMatchObject({
							type: "flow_held",
							reason: "step",
							step: "charge",
							failures: 1,
							worker: WORKER,
						});
						expect(String(before.at(-1)?.payload.error)).toMatch(
							/^step "charge" failed after 3 attempts: /,
						);
						expect(
							told.events.find(
								(event) => event.type === "flow-held" && event.id === HELD,
							),
						).toMatchObject({ reason: "step", failures: 1 });

						state.failing = false;
						const calls = state.calls;
						yield* signal(store, holding, HELD, "retry", null);
						yield* runWorker({
							store,
							worker: WORKER,
							flows: [holding, ending],
							untilIdle: true,
							interval: "100 millis",
						});
						const after = yield* store.load(HELD);
						expect(after.map((f) => f.kind).slice(before.length)).toEqual([
							"flow_resumed",
							"step_started",
							"step_completed",
							"flow_completed",
						]);
						expect(after.at(-1)?.payload).toMatchObject({
							result: "charged",
						});
						expect(state.calls).toBe(calls + 1);
						expect(yield* replay(holding, { store, id: HELD })).toEqual({
							id: HELD,
							divergence: undefined,
						});
					}),
				).pipe(sentBy()),
			),
		);
	}, 60_000);
});

describe("an instance migrated to new code, on postgresStore", () => {
	test("instances started at version 1, a worker at 2 stating a migration from 1: one a signal wakes is left as it stands, told once, and none is migrated; migrate called on each, one of them never woken, the worker completes each <id>#2 with the signal it was sent, the step before the wait not run again", async () => {
		await withTestDatabase((url) =>
			Effect.runPromise(
				Effect.scoped(
					Effect.gen(function* () {
						const store = yield* postgresStore(url);
						yield* store.setup;
						const anyone = {
							answer: "anyone" as const,
							payload: Schema.Unknown,
						};
						const waits = { go: anyone, retry: { answer: "anyone" as const } };
						const NAME = "Moving.order";
						const body = (input: unknown) =>
							Effect.gen(function* () {
								yield* step("a", Effect.succeed({ result: "a" }));
								const got = yield* waitFor("go");
								return { input, got };
							});
						const v1 = flow(NAME, body, {
							version: "1",
							input: Schema.Struct({ id: Schema.String }),
							waits,
						});
						const v2 = flow(NAME, body, {
							version: "2",
							input: Schema.Struct({ carried: Schema.Unknown }),
							waits,
							migrations: {
								"1": migration({
									transform: ({ input, ...rest }) => ({
										...rest,
										input: { carried: input },
									}),
								}),
							},
						});
						const waiting = `${NAME}:waiting`;
						const woken = `${NAME}:woken`;
						const until = (
							name: string,
							flows: ReadonlyArray<Flow<never, unknown, unknown>>,
							reached: (events: ReadonlyArray<WorkerEvent>) => boolean,
						) =>
							Effect.gen(function* () {
								const events: WorkerEvent[] = [];
								let resolve: () => void = () => {};
								const done = new Promise<void>((ok, fail) => {
									resolve = ok;
									setTimeout(
										() => fail(new Error(`${name}: not reached in 30 s`)),
										30_000,
									);
								});
								const worker = yield* Effect.forkChild(
									runWorker({
										store,
										worker: name,
										flows,
										interval: "100 millis",
										onEvent: (event) => {
											events.push(event);
											if (reached(events)) resolve();
										},
									}),
								);
								yield* Effect.promise(() => done);
								yield* Fiber.interrupt(worker);
								return events;
							});
						const of = (
							events: ReadonlyArray<WorkerEvent>,
							type: WorkerEvent["type"],
						) => events.filter((event) => event.type === type);

						for (const id of [waiting, woken]) {
							yield* startFlow(store, {
								flow: v1,
								id,
								input: { id },
							});
						}
						yield* until(
							"v1",
							[v1],
							(events) => of(events, "flow-waiting").length === 2,
						);
						const stood = yield* store.load(woken);
						yield* signal(store, v1, woken, "go", "h");
						const left = yield* until(
							"v2-leaving",
							[v2],
							(events) => of(events, "flow-unrun").length === 1,
						);
						expect(left).toEqual([
							{
								type: "flow-unrun",
								id: woken,
								flow: NAME,
								version: "1",
								runs: ["2"],
							},
						]);
						expect(yield* store.load(woken)).toEqual(stood);

						yield* signal(store, v1, waiting, "go", "w");
						for (const id of [woken, waiting]) {
							expect(yield* store.load(`${id}#2`)).toEqual([]);
							expect(yield* migrate(store, v2, id, { apply: true })).toEqual({
								id,
								next: `${id}#2`,
								from: "1",
								to: "2",
								state: "waiting",
								live: expect.any(String),
								unreached: [],
								leftOut: [],
								applied: true,
							});
						}
						yield* until("v2", [v2], (events) =>
							[`${waiting}#2`, `${woken}#2`].every((id) =>
								events.some(
									(event) => event.type === "flow-done" && event.id === id,
								),
							),
						);
						for (const [id, got] of [
							[waiting, "w"],
							[woken, "h"],
						] as const) {
							expect((yield* store.load(id)).at(-1)?.payload).toMatchObject({
								type: "flow_closed",
								to: `${id}#2`,
							});
							const next = yield* store.load(`${id}#2`);
							expect(next[0]?.payload).toMatchObject({
								flow: NAME,
								input: { carried: { id } },
								version: "2",
							});
							expect(next.at(-1)?.payload).toMatchObject({
								type: "flow_completed",
								result: { input: { carried: { id } }, got },
							});
							expect(next.map((fact) => fact.kind)).not.toContain(
								"step_started",
							);
						}
					}),
				).pipe(sentBy()),
			),
		);
	}, 60_000);
});
