import { type Duration, Effect, Fiber, Schema } from "effect";
import { describe, expect, test } from "vitest";
import type { PostgresStore, WorkerEvent } from "../../src/index.js";
import {
	continueAs,
	flow,
	postgresStore,
	runWorker,
	StoreError,
	stage,
	started,
	startFlow,
	step,
} from "../../src/index.js";
import { INSTANCES_LOCK } from "../../src/store.js";
import { withTestDatabase } from "../database.ts";
import { ticketFlow } from "../fixtures/flows/ticket.ts";

const FLOW_ID = "f:ticket-1";
const TICKET = "ticket-1";
const INPUT = { ticketId: TICKET };
const WORKER = "start-worker";

const subjectOf = (calls: { a: number; b: number }) =>
	ticketFlow({
		answerA: (ticketId) =>
			Effect.gen(function* () {
				calls.a += 1;
				yield* stage({
					entityId: ticketId,
					facts: [{ type: "answer_a_recorded", answer: "a" }],
				});
				return { result: `a:${ticketId}` };
			}),
		answerB: () =>
			Effect.sync(() => {
				calls.b += 1;
				return { result: "b" };
			}),
		wait: "1 millis",
	});

describe("startFlow on postgresStore, swept by a worker", () => {
	test("two starts record one flow_started; the worker completes the flow once, its name on each step", async () => {
		await withTestDatabase((url) =>
			Effect.runPromise(
				Effect.scoped(
					Effect.gen(function* () {
						const store = yield* postgresStore(url);
						yield* store.setup;
						const calls = { a: 0, b: 0 };
						const subject = subjectOf(calls);
						const start = {
							flow: subject,
							id: FLOW_ID,
							input: INPUT,
						};
						expect(yield* startFlow(store, start)).toBe(true);
						expect(yield* startFlow(store, start)).toBe(false);
						const started = yield* store.load(FLOW_ID);
						expect(started.map((f) => f.kind)).toEqual(["flow_started"]);
						expect(started[0]?.payload).toMatchObject({
							flow: "ticket",
							input: INPUT,
						});

						const events: WorkerEvent[] = [];
						yield* runWorker({
							store,
							worker: WORKER,
							flows: [subject],
							untilIdle: true,
							interval: "50 millis",
							onEvent: (event) => events.push(event),
						});

						expect(calls).toEqual({ a: 1, b: 1 });
						expect(events.filter((e) => e.type === "flow-done")).toEqual([
							{ type: "flow-done", id: FLOW_ID, result: `a:${TICKET}+b` },
						]);
						const journal = yield* store.load(FLOW_ID);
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
						for (const fact of journal.filter(
							(f) => f.kind === "step_completed",
						)) {
							expect(fact.payload.worker).toBe(WORKER);
						}
						expect((yield* store.load(TICKET)).map((f) => f.kind)).toEqual([
							"answer_a_recorded",
						]);
						expect(yield* startFlow(store, start)).toBe(false);
					}),
				),
			),
		);
	}, 60_000);
});

describe("a worker given an input a flow does not take", () => {
	test("a start as it boots writes nothing and is told once; a step's child and a close fail their run, the parent's journal saying the path, and write nothing where they would start; a flow beside them runs", async () => {
		await withTestDatabase((url) =>
			Effect.runPromise(
				Effect.scoped(
					Effect.gen(function* () {
						const store = yield* postgresStore(url);
						yield* store.setup;
						const input = Schema.Struct({ country: Schema.String });
						const taking = flow("X.taking", () => Effect.succeed("ran"), {
							version: "1",
							input,
						});
						const bad = {} as typeof input.Type;
						const parent = flow(
							"X.parent",
							() =>
								step(
									"start",
									Effect.as(started(taking, "X.taking:child", bad), {
										result: null,
									}),
								),
							{ version: "1", input: Schema.Null },
						);
						const closing = flow(
							"X.closing",
							() => step("close", continueAs({})),
							{ version: "1", input: Schema.Null },
						);
						const events: WorkerEvent[] = [];
						const told = (id: string) =>
							events.filter((event) => "id" in event && event.id === id);
						yield* Effect.forkScoped(
							runWorker({
								store,
								worker: WORKER,
								flows: [taking, parent, closing],
								interval: "50 millis",
								onEvent: (event) => events.push(event),
								start: [
									{ flow: taking, id: "X.taking:boot", input: bad },
									{ flow: parent, id: "X.parent:1", input: null },
									{ flow: closing, id: "X.closing:1", input: null },
									{
										flow: taking,
										id: "X.taking:good",
										input: { country: "GB" },
									},
								],
							}),
						);
						yield* Effect.promise(async () => {
							const deadline = Date.now() + 20_000;
							const failed = (id: string) =>
								told(id).some((event) => event.type === "flow-failed");
							while (
								!(
									failed("X.taking:boot") &&
									failed("X.parent:1") &&
									failed("X.closing:1") &&
									told("X.taking:good").some(
										(event) => event.type === "flow-done",
									)
								)
							) {
								if (Date.now() > deadline) throw new Error("not settled");
								await new Promise((resolve) => setTimeout(resolve, 25));
							}
						});
						const refused = (id: string, of: string) =>
							`the input ${id} would start with is not one ${of}`;
						const lacks = "X.taking takes: country: Missing key";
						expect(
							told("X.taking:boot").filter(
								(event) => event.type === "flow-failed",
							),
						).toMatchObject([
							{
								error: expect.stringContaining(refused("X.taking:boot", lacks)),
							},
						]);
						for (const [id, next, of] of [
							["X.parent:1", "X.taking:child", lacks],
							[
								"X.closing:1",
								"X.closing:1#2",
								"X.closing takes: Expected null",
							],
						] as const) {
							const run = (yield* store.load(id)).find(
								(fact) => fact.kind === "run_failed",
							);
							expect(run?.payload.error).toContain(refused(next, of));
							expect(yield* store.load(next)).toEqual([]);
						}
						expect(yield* store.load("X.taking:boot")).toEqual([]);
					}),
				),
			),
		);
	}, 60_000);
});

describe("a start as a worker boots, the store failing it", () => {
	test("refused before it lands or its answer lost, it is made again and the flow runs once; refused for a worker's whole life, nothing is written and the next worker starts it", async () => {
		await withTestDatabase((url) =>
			Effect.runPromise(
				Effect.scoped(
					Effect.gen(function* () {
						const store = yield* postgresStore(url);
						yield* store.setup;
						const walk = flow(
							"X.walk",
							() => step("look", Effect.succeed({ result: "seen" })),
							{ version: "1", input: Schema.Struct({}) },
						);
						const lost = Effect.fail(
							new StoreError({ cause: new Error("planted refusal") }),
						);
						const failing = (times: number, lands: boolean): PostgresStore => ({
							...store,
							append: (writes, options) => {
								if (times <= 0) return store.append(writes, options);
								times -= 1;
								return lands
									? Effect.andThen(store.append(writes, options), lost)
									: lost;
							},
						});
						const ran = (
							id: string,
							on: PostgresStore,
							life: Duration.Input = "20 seconds",
						) =>
							Effect.gen(function* () {
								const events: WorkerEvent[] = [];
								yield* Effect.timeoutOption(
									runWorker({
										store: on,
										worker: WORKER,
										flows: [walk],
										start: [{ flow: walk, id, input: {} }],
										untilIdle: true,
										interval: "50 millis",
										onEvent: (event) => events.push(event),
									}),
									life,
								);
								const kinds = (yield* store.load(id)).map(({ kind }) => kind);
								return { events, kinds };
							});
						const whole = [
							"flow_started",
							"step_started",
							"step_completed",
							"flow_completed",
						];
						const told = {
							type: "flow-unrecorded",
							error: "planted refusal",
							failures: 1,
							retry: 1000,
						};
						for (const lands of [false, true]) {
							const id = `X.walk:${lands}`;
							const { events, kinds } = yield* ran(id, failing(1, lands));
							expect(kinds).toEqual(whole);
							expect(events[0]).toEqual({ ...told, id });
							expect(
								events.filter(({ type }) => type === "flow-done"),
							).toHaveLength(1);
						}
						const id = "X.walk:refused";
						const never = yield* ran(
							id,
							failing(Number.POSITIVE_INFINITY, false),
							"1500 millis",
						);
						expect(never.kinds).toEqual([]);
						expect(never.events).toEqual([
							{ ...told, id },
							{ ...told, id, failures: 2, retry: 2000 },
						]);
						expect((yield* ran(id, store)).kinds).toEqual(whole);
					}),
				),
			),
		);
	}, 60_000);

	test("one that never answers holds back no other flow; one that dies is told once and the worker stops; a journal holding no start is told by each worker and left as it is", async () => {
		await withTestDatabase((url) =>
			Effect.runPromise(
				Effect.scoped(
					Effect.gen(function* () {
						const store = yield* postgresStore(url);
						yield* store.setup;
						const walk = flow(
							"X.walk",
							() => step("look", Effect.succeed({ result: "seen" })),
							{ version: "1", input: Schema.Struct({}) },
						);
						const working = (
							id: string,
							events: WorkerEvent[],
							append: PostgresStore["append"] = store.append,
						) =>
							runWorker({
								store: { ...store, append },
								worker: WORKER,
								flows: [walk],
								start: [{ flow: walk, id, input: {} }],
								untilIdle: true,
								interval: "50 millis",
								onEvent: (event) => events.push(event),
							});

						yield* startFlow(store, {
							flow: walk,
							id: "X.walk:due",
							input: {},
						});
						const beside: WorkerEvent[] = [];
						yield* Effect.timeoutOption(
							working("X.walk:silent", beside, (writes, options) =>
								writes[0]?.entityId === "X.walk:silent"
									? Effect.never
									: store.append(writes, options),
							),
							"3 seconds",
						);
						expect(beside.map(({ type }) => type)).toEqual([
							"lock-held",
							"flow-done",
						]);

						const dying: WorkerEvent[] = [];
						yield* working("X.walk:dying", dying, () =>
							Effect.die(new Error("a mistake")),
						);
						expect(dying).toEqual([
							{ type: "flow-failed", id: "X.walk:dying", error: "a mistake" },
						]);

						const id = "X.walk:none";
						yield* store.append([
							{
								entityId: id,
								facts: [{ type: "run_failed", worker: "w0", error: "refused" }],
							},
						]);
						for (const _ of ["one", "two"]) {
							const events: WorkerEvent[] = [];
							yield* working(id, events);
							expect(events).toEqual([
								{
									type: "flow-failed",
									id,
									error: expect.stringContaining("opens with its flow_started"),
								},
							]);
						}
						expect(yield* store.load(id)).toHaveLength(1);
					}),
				),
			),
		);
	}, 60_000);

	test("one the store leaves unanswered is told once, kept until it answers and gives its slot back; a try cut short that lands later makes no second start, and a run of the flow answers it", async () => {
		await withTestDatabase((url) =>
			Effect.runPromise(
				Effect.scoped(
					Effect.gen(function* () {
						const store = yield* postgresStore(url);
						const second = yield* postgresStore(url);
						yield* store.setup;
						const walk = flow(
							"X.walk",
							() => step("look", Effect.succeed({ result: "seen" })),
							{ version: "1", input: Schema.Struct({}) },
						);
						const whole = [
							"flow_started",
							"step_started",
							"step_completed",
							"flow_completed",
						];
						const unanswered = new Map<string, Date>();
						const ran = (
							id: string,
							events: WorkerEvent[],
							append: PostgresStore["append"] = store.append,
							concurrency = 1,
						) =>
							runWorker({
								store: { ...store, append },
								worker: WORKER,
								flows: [walk],
								start: [{ flow: walk, id, input: {} }],
								concurrency,
								startTimeout: "500 millis",
								unanswered,
								untilIdle: true,
								interval: "50 millis",
								onEvent: (event) => events.push(event),
							});
						const typesOf = (events: WorkerEvent[], id: string) =>
							events
								.filter((event) => "id" in event && event.id === id)
								.map(({ type }) => type);

						const silent = "X.walk:silent";
						const due = "X.walk:due";
						yield* startFlow(store, { flow: walk, id: due, input: {} });
						const beside: WorkerEvent[] = [];
						const worker = yield* second.sql.withTransaction(
							Effect.gen(function* () {
								yield* second.sql`SELECT pg_advisory_xact_lock(${INSTANCES_LOCK}::int4, hashtext(${silent}))`;
								const forked = yield* Effect.forkScoped(ran(silent, beside));
								yield* Effect.sleep("4 seconds");
								expect(typesOf(beside, due)).toEqual([
									"lock-held",
									"flow-done",
								]);
								expect(typesOf(beside, silent)).toEqual(["start-unanswered"]);
								expect([...unanswered.keys()]).toEqual([silent]);
								return forked;
							}),
						);
						yield* Fiber.join(worker);
						expect(typesOf(beside, silent)).toEqual([
							"start-unanswered",
							"start-answered",
							"lock-held",
							"flow-done",
						]);
						expect(unanswered.size).toBe(0);

						const cut = ["start-unanswered", "start-answered"];
						for (const [lands, told] of [
							["before the next try", undefined],
							["after it", undefined],
							["its answer lost", [cut[0], "lock-held", cut[1], "flow-done"]],
							["there already", ["lock-held", "flow-done"]],
						] as const) {
							const id = `X.walk:${lands}`;
							const events: WorkerEvent[] = [];
							let late: Effect.Effect<unknown, unknown> = Effect.void;
							let tries = 0;
							if (lands === "there already") {
								yield* startFlow(store, { flow: walk, id, input: {} });
							}
							yield* ran(
								id,
								events,
								(writes, options) => {
									if (writes[0]?.facts[0]?.type !== "flow_started" || tries > 0)
										return store.append(writes, options);
									tries += 1;
									if (lands === "its answer lost")
										return Effect.andThen(
											store.append(writes, options),
											Effect.never,
										);
									late = Effect.exit(store.append(writes, options));
									return lands === "before the next try"
										? Effect.onInterrupt(Effect.never, () =>
												Effect.asVoid(Effect.ignore(late)),
											)
										: Effect.never;
								},
								lands === "there already" ? 2 : 1,
							);
							if (lands === "after it") yield* late;
							expect((yield* store.load(id)).map(({ kind }) => kind)).toEqual(
								whole,
							);
							const types = typesOf(events, id);
							expect(types.filter((type) => type === "flow-done")).toHaveLength(
								1,
							);
							if (told !== undefined) expect(types).toEqual(told);
							expect([tries, unanswered.size]).toEqual([1, 0]);
						}
					}),
				),
			),
		);
	}, 60_000);
});

test("a step's child at an id no flow may take is a failed run its flow's journal records, tried again after its delay", async () => {
	await withTestDatabase((url) =>
		Effect.runPromise(
			Effect.scoped(
				Effect.gen(function* () {
					const store = yield* postgresStore(url);
					yield* store.setup;
					const nothing = { version: "1", input: Schema.Null };
					const child = flow("X.child", () => Effect.void, nothing);
					const parent = flow(
						"X.parent",
						() =>
							step(
								"open",
								Effect.as(started(child, "user:x", null), { result: null }),
							),
						nothing,
					);
					yield* Effect.timeoutOption(
						runWorker({
							store,
							worker: WORKER,
							flows: [parent, child],
							start: [{ flow: parent, id: "X.parent:1", input: null }],
							interval: "50 millis",
						}),
						"700 millis",
					);
					const facts = yield* store.load("X.parent:1");
					expect(facts.map(({ kind }) => kind)).toEqual([
						"flow_started",
						"step_started",
						"run_failed",
					]);
					expect(facts.at(-1)?.payload.error).toContain('"user:x"');
				}),
			),
		),
	);
}, 60_000);
