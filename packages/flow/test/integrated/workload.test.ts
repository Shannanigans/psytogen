import {
	Cause,
	Data,
	Deferred,
	Duration,
	Effect,
	Exit,
	Fiber,
	Schema,
	Stream,
} from "effect";
import { describe, expect, test } from "vitest";
import {
	answerRequest,
	ask,
	concurrency,
	condition,
	dueFlows,
	type FlowVersion,
	flow,
	inboxOf,
	offer,
	POOL_SIZE,
	type PostgresStore,
	postgresStore,
	REQUEST_WAIT,
	requestAt,
	runFlow,
	runGranted,
	runService,
	runWorker,
	scriptedModel,
	service,
	signal,
	startFlow,
	statePage,
	step,
	tool,
	userParty,
	type WorkerEvent,
	wait,
	waitFor,
} from "../../src/index.js";
import { withTestDatabase } from "../database.ts";
import { person, sentBy } from "../fixtures/callers.ts";

const FLOW = "Workload.run";

const FLOWS = 12;

const STEP_MS = 1000;

const DONE_WITHIN = "15 seconds";

const ANSWER_WITHIN = "1000 millis";

const WAIT_MS = 5000;

const SWEEP_MS = 500;

const SAMPLE_AT = "2500 millis";

const FAIL_SWEEP_MS = 100;

const HELD_FOR = "2 seconds";

class Boom extends Data.TaggedError("Boom")<{ readonly n: number }> {}

describe("a workload larger than the pool", () => {
	test("twelve one-second flows on a pool of ten all complete, at most eight at once, and a query on the same pool answers while they run", async () => {
		await withTestDatabase((url) =>
			Effect.runPromise(
				Effect.scoped(
					Effect.gen(function* () {
						const store = yield* postgresStore(url);
						yield* store.setup;
						expect(store.maxConnections).toBe(POOL_SIZE);
						expect(concurrency(store)).toBe(8);

						let now = 0;
						let most = 0;
						const work = flow(
							FLOW,
							() =>
								step(
									"work",
									Effect.acquireUseRelease(
										Effect.sync(() => {
											now += 1;
											most = Math.max(most, now);
										}),
										() => Effect.sleep(Duration.millis(STEP_MS)),
										() =>
											Effect.sync(() => {
												now -= 1;
											}),
									).pipe(Effect.as({ result: 1 })),
								),
							{ version: "1", input: Schema.Null },
						);
						const ids = Array.from({ length: FLOWS }, (_, i) => `${FLOW}:${i}`);
						for (const id of ids)
							yield* startFlow(store, {
								flow: work,
								id,
								input: null,
							});

						const worker = yield* Effect.forkChild(
							runWorker({
								store,
								worker: "workload",
								flows: [work],
								untilIdle: true,
								interval: "200 millis",
							}),
						);

						yield* Effect.sleep("300 millis");
						const open = yield* statePage(store, { limit: 1000 }).pipe(
							Effect.timeoutOption(ANSWER_WITHIN),
						);
						expect(
							open._tag,
							`statePage on the worker's pool answered within ${ANSWER_WITHIN}`,
						).toBe("Some");
						expect(
							open._tag === "Some" ? open.value.length : 0,
						).toBeGreaterThan(0);

						yield* Fiber.join(worker).pipe(Effect.timeout(DONE_WITHIN));
						for (const id of ids) {
							const kinds = (yield* store.load(id)).map((f) => f.kind);
							expect(kinds, id).toContain("flow_completed");
						}
						expect(most).toBe(8);
					}),
				),
			),
		);
	}, 30_000);

	test("a concurrency of nine or ten on a pool of ten, and any worker on a pool of two, is refused before anything runs, naming the bound: the pool less two, one connection the worker's listener's and one a run's statements'", async () => {
		await withTestDatabase((url) =>
			Effect.runPromise(
				Effect.scoped(
					Effect.gen(function* () {
						const store = yield* postgresStore(url, { maxConnections: 10 });
						yield* store.setup;
						const work = flow(
							FLOW,
							() => step("work", Effect.succeed({ result: 1 })),
							{ version: "1", input: Schema.Null },
						);
						yield* startFlow(store, {
							flow: work,
							id: `${FLOW}:0`,
							input: null,
						});
						for (const bound of [9, 10]) {
							const exit = yield* Effect.exit(
								runWorker({
									store,
									worker: "workload",
									flows: [work],
									untilIdle: true,
									concurrency: bound,
								}),
							);
							expect(Exit.isFailure(exit)).toBe(true);
							if (Exit.isFailure(exit))
								expect(String(Cause.squash(exit.cause))).toContain(
									`worker workload: concurrency ${bound} is not a whole number from 1 to 8, the store's 10 connections less two, one the worker's listener and one a run's statements`,
								);
						}
						const two = yield* postgresStore(url, { maxConnections: 2 });
						const small = yield* Effect.exit(
							runWorker({
								store: two,
								worker: "workload",
								flows: [work],
								untilIdle: true,
							}),
						);
						expect(Exit.isFailure(small)).toBe(true);
						if (Exit.isFailure(small))
							expect(String(Cause.squash(small.cause))).toContain(
								"worker workload: the store's 2 connections are fewer than three, one the worker's listener, one a run's statements and one a running flow's lock",
							);
						const kinds = (yield* store.load(`${FLOW}:0`)).map((f) => f.kind);
						expect(kinds).toEqual(["flow_started"]);
					}),
				),
			),
		);
	});
});

describe("a timer wait holds nothing", () => {
	test("a 5 s wait at a 500 ms sweep ends its run: no advisory lock mid-wait, flow-waiting told, the lock taken twice, wait_ended at or after its until", async () => {
		await withTestDatabase((url) =>
			Effect.runPromise(
				Effect.scoped(
					Effect.gen(function* () {
						const store = yield* postgresStore(url);
						yield* store.setup;
						const name = "Workload.timer";
						const id = `${name}:0`;
						const timer = flow(
							name,
							() =>
								Effect.gen(function* () {
									yield* wait("pause", Duration.millis(WAIT_MS));
									return yield* step("after", Effect.succeed({ result: 1 }));
								}),
							{ version: "1", input: Schema.Null },
						);
						yield* startFlow(store, {
							flow: timer,
							id,
							input: null,
						});

						const events: Array<WorkerEvent> = [];
						const worker = yield* Effect.forkChild(
							runWorker({
								store,
								worker: "workload",
								flows: [timer],
								untilIdle: true,
								interval: Duration.millis(SWEEP_MS),
								onEvent: (event) => events.push(event),
							}),
						);

						yield* Effect.sleep(SAMPLE_AT);
						const [locks] = yield* store.sql<{ readonly n: number }>`
							SELECT count(*)::int AS n FROM pg_locks
							WHERE locktype = 'advisory'
							AND database = (SELECT oid FROM pg_database WHERE datname = current_database())`;
						expect(locks?.n, "advisory locks held mid-wait").toBe(0);
						expect(events.map((event) => event.type)).toEqual([
							"lock-held",
							"flow-waiting",
						]);

						yield* Fiber.join(worker).pipe(Effect.timeout("15 seconds"));
						expect(events).toEqual([
							{ type: "lock-held", id },
							{ type: "flow-waiting", id, name: "pause" },
							{ type: "lock-held", id },
							{ type: "flow-done", id, result: 1 },
						]);
						const facts = yield* store.load(id);
						expect(facts.map((fact) => fact.kind)).toEqual([
							"flow_started",
							"wait_started",
							"wait_ended",
							"step_started",
							"step_completed",
							"flow_completed",
						]);
						const started = facts.find((fact) => fact.kind === "wait_started");
						const ended = facts.find((fact) => fact.kind === "wait_ended");
						expect(ended?.recordedAt.getTime()).toBeGreaterThanOrEqual(
							Number(started?.payload.until),
						);
					}),
				),
			),
		);
	}, 30_000);
});

describe("a failing flow slows, stops and asks for a person", () => {
	test("a step always failing at a 100 ms sweep is held at its fifth run, read held, runs no sixth while held, and a retry resumes it", async () => {
		await withTestDatabase((url) =>
			Effect.runPromise(
				Effect.scoped(
					Effect.gen(function* () {
						const store = yield* postgresStore(url);
						yield* store.setup;
						const name = "Workload.failing";
						const id = `${name}:0`;
						let runs = 0;
						const failing = flow(
							name,
							() =>
								step(
									"call",
									Effect.suspend(() => {
										runs += 1;
										return Effect.fail(new Boom({ n: runs }));
									}),
								),
							{
								version: "1",
								input: Schema.Null,
								waits: { retry: { answer: "anyone" } },
							},
						);
						yield* startFlow(store, {
							flow: failing,
							id,
							input: null,
						});

						const events: Array<WorkerEvent> = [];
						const worker = yield* Effect.forkChild(
							runWorker({
								store,
								worker: "workload",
								flows: [failing],
								interval: Duration.millis(FAIL_SWEEP_MS),
								onEvent: (event) => events.push(event),
							}),
						);
						const kinds = Effect.map(store.load(id), (facts) =>
							facts.map((fact) => fact.kind),
						);
						const until = (
							done: (kinds: ReadonlyArray<string>) => boolean,
							within: Duration.Input,
						) =>
							Effect.gen(function* () {
								for (;;) {
									if (done(yield* kinds)) return;
									yield* Effect.sleep("100 millis");
								}
							}).pipe(Effect.timeout(within));

						yield* until((k) => k.includes("flow_held"), "25 seconds");
						const facts = yield* store.load(id);
						const failed = facts.filter((fact) => fact.kind === "run_failed");
						expect(failed.length).toBe(5);
						expect(runs).toBe(5);
						const gaps = failed
							.slice(1)
							.map(
								(fact, i) =>
									fact.recordedAt.getTime() -
									(failed[i]?.recordedAt.getTime() ?? 0),
							);
						for (const [i, gap] of gaps.entries())
							expect(gap, `the gap before run ${i + 2}`).toBeGreaterThanOrEqual(
								1000 * 2 ** i,
							);
						const hold = facts.find((fact) => fact.kind === "flow_held");
						expect(hold?.payload).toMatchObject({
							type: "flow_held",
							reason: "failures",
							failures: 5,
							inbox: 0,
							worker: "workload",
						});
						expect(String(hold?.payload.error)).toContain("Boom");
						expect(hold?.seq).toBe((failed.at(-1)?.seq ?? 0) + 1);
						const read = (yield* condition(store, [name])).flows[0];
						expect(read).toMatchObject({
							state: "held",
							failures: 5,
							worker: "workload",
							step: "call",
						});
						expect(
							events.filter((event) => event.type === "flow-held"),
						).toEqual([
							{
								type: "flow-held",
								id,
								reason: "failures",
								failures: 5,
								error: String(hold?.payload.error),
							},
						]);

						yield* Effect.sleep(HELD_FOR);
						expect(runs, "no sixth run while held").toBe(5);

						const sent = yield* signal(store, failing, id, "retry", null).pipe(
							sentBy("a person"),
						);
						yield* until(
							(k) => k.filter((x) => x === "run_failed").length > 5,
							"10 seconds",
						);
						yield* Fiber.interrupt(worker);
						const after = yield* store.load(id);
						const resumed = after.filter(
							(fact) => fact.kind === "flow_resumed",
						);
						expect(resumed.map((fact) => fact.payload)).toEqual([
							{
								type: "flow_resumed",
								signal: sent.seq,
								by: "user:a person",
								worker: "workload",
							},
						]);
						expect(after.map((fact) => fact.kind).slice(-4)).toEqual([
							"flow_held",
							"flow_resumed",
							"step_started",
							"run_failed",
						]);
						expect(runs).toBe(6);
						expect((yield* condition(store, [name])).flows[0]).toMatchObject({
							state: "failing",
							failures: 1,
						});
					}),
				).pipe(sentBy()),
			),
		);
	}, 45_000);
});

describe("a worker runs the instances of the versions its flows state", () => {
	test("workers of versions 1 and 2 on one database: each instance completes under the version it started at, none failed or held; with version 1's gone, version 2's, told to start one at an instance's id, leaves it as it stands, waiting and then due, tells it once and is idle beside it; a worker of both versions completes it", async () => {
		await withTestDatabase((url) =>
			Effect.runPromise(
				Effect.scoped(
					Effect.gen(function* () {
						const store = yield* postgresStore(url);
						yield* store.setup;
						const name = "Workload.versioned";
						const waits = {
							go: { answer: "anyone" as const, payload: Schema.Unknown },
						};
						const of = (version: string) =>
							flow(
								name,
								() =>
									Effect.gen(function* () {
										yield* step("A", Effect.succeed({ result: version }));
										yield* waitFor("go");
										return yield* step(
											"B",
											Effect.succeed({ result: version }),
										);
									}),
								{ version, input: Schema.Null, waits },
							);
						const v1 = of("1");
						const v2 = of("2");
						const ids = (version: string) =>
							[0, 1, 2, 3].map((n) => `${name}:v${version}-${n}`);
						const begin = (id: string, version: string) =>
							startFlow(store, { flow: of(version), id, input: null });
						const running = (
							label: string,
							flows: ReadonlyArray<typeof v1>,
							start: ReadonlyArray<string> = [],
						) =>
							Effect.gen(function* () {
								const events: Array<WorkerEvent> = [];
								const own = yield* postgresStore(url);
								const fiber = yield* Effect.forkChild(
									runWorker({
										store: own,
										worker: label,
										flows,
										start: start.map((id) => ({
											id,
											flow: v2,
											input: null,
										})),
										interval: Duration.millis(FAIL_SWEEP_MS),
										onEvent: (event) => events.push(event),
									}),
								);
								return { events, stop: Fiber.interrupt(fiber) };
							});
						const last = (id: string, kind: string) =>
							Effect.gen(function* () {
								while ((yield* store.load(id)).at(-1)?.kind !== kind) {
									yield* Effect.sleep("50 millis");
								}
							}).pipe(Effect.timeout("10 seconds"));
						const told = (
							events: ReadonlyArray<WorkerEvent>,
							...types: ReadonlyArray<WorkerEvent["type"]>
						) => events.filter((event) => types.includes(event.type));

						for (const version of ["1", "2"]) {
							for (const id of ids(version)) yield* begin(id, version);
						}
						const left = `${name}:left`;
						yield* begin(left, "1");
						const one = yield* running("v1-worker", [v1]);
						const two = yield* running("v2-worker", [v2]);
						const all = [...ids("1"), ...ids("2")];
						for (const id of [...all, left]) yield* last(id, "wait_started");
						for (const id of all) yield* signal(store, v1, id, "go", null);
						for (const version of ["1", "2"]) {
							for (const id of ids(version)) {
								yield* last(id, "flow_completed");
								const journal = yield* store.load(id);
								expect(journal.at(-1)?.payload.result).toBe(version);
								expect(
									new Set(
										journal.flatMap(({ payload }) => payload.worker ?? []),
									),
								).toEqual(new Set([`v${version}-worker`]));
								expect((yield* store.instance(id))?.version).toBe(version);
							}
						}
						yield* one.stop;
						yield* two.stop;
						for (const { events } of [one, two]) {
							expect(told(events, "flow-held", "flow-failed")).toEqual([]);
						}

						const stood = yield* store.load(left);
						const alone = yield* running("v2-alone", [v2], [left]);
						yield* Effect.sleep(Duration.millis(FAIL_SWEEP_MS * 10));
						const only = [
							{
								type: "flow-unrun",
								id: left,
								flow: name,
								version: "1",
								runs: ["2"],
							},
						];
						expect(told(alone.events, "flow-unrun")).toEqual(only);
						yield* signal(store, v1, left, "go", null);
						yield* Effect.sleep(Duration.millis(FAIL_SWEEP_MS * 10));
						yield* alone.stop;
						expect(
							told(alone.events, "flow-unrun", "flow-failed", "flow-held"),
						).toEqual(only);
						expect(yield* store.load(left)).toEqual(stood);
						yield* runWorker({
							store,
							worker: "v2-idle",
							flows: [v2],
							untilIdle: true,
						}).pipe(Effect.timeout("10 seconds"));

						const both = yield* running("both", [v1, v2]);
						yield* last(left, "flow_completed");
						yield* both.stop;
						expect((yield* store.load(left)).at(-1)?.payload.result).toBe("1");
						expect(told(both.events, "flow-unrun")).toEqual([]);
					}),
				).pipe(sentBy()),
			),
		);
	}, 60_000);
});

describe("a granted call the definition no longer honours is held", () => {
	test("a marked refund chosen, its request granted, then removed from the offer by a deploy, swept by a worker: run_failed and flow_held reason definition, failures 1, at once, told flow-held with that reason, read held with the message; a retry under the same definition resumes it and holds it again; refund never runs", async () => {
		await withTestDatabase((url) =>
			Effect.runPromise(
				Effect.scoped(
					Effect.gen(function* () {
						const store = yield* postgresStore(url);
						yield* store.setup;
						const name = "Workload.chosen";
						const id = `${name}:0`;
						const order = { orderId: "o1", amount: 5 };
						const refunds: Array<unknown> = [];
						const lookup = tool({
							name: "lookup",
							description: "Look an order up",
							input: Schema.Struct({ orderId: Schema.String }),
							run: ({ orderId }) => Effect.succeed({ order: orderId }),
						});
						const refund = tool({
							name: "refund",
							description: "Refund an order",
							input: Schema.Struct({
								orderId: Schema.String,
								amount: Schema.Finite,
							}),
							approval: true,
							run: (input) =>
								Effect.sync(() => {
									refunds.push(input);
									return { refunded: input.amount };
								}),
						});
						const chosen = (
							held: ReadonlyArray<typeof lookup | typeof refund>,
						) =>
							offer(
								flow(
									name,
									() =>
										Effect.gen(function* () {
											const answer = yield* ask(
												"act",
												scriptedModel([
													{ tool: { name: "refund", input: order } },
												]),
												{
													prompt: "refund o1",
													tools: held,
													request: () =>
														Effect.succeed({
															for: userParty("ada"),
															may: [userParty("bob")],
															notify: [userParty("bob")],
															why: "refund o1",
														}),
												},
											);
											if (answer.type !== "tool_requested") return answer;
											yield* waitFor(REQUEST_WAIT);
											return yield* runGranted("granted", answer.request, {
												tools: held,
											});
										}),
									{
										version: "1",
										input: Schema.Struct({}),
										waits: {
											[REQUEST_WAIT]: {
												answer: "flow",
												payload: Schema.Struct({
													request: Schema.String,
													granted: Schema.Boolean,
												}),
											},
											retry: { answer: "anyone" },
										},
									},
								),
								held,
							);
						const before = chosen([lookup, refund]);
						const deployed = chosen([lookup]);
						const opened = yield* Effect.exit(
							runFlow(before, { store, id, input: {}, worker: "w0" }),
						);
						expect(Exit.isFailure(opened)).toBe(true);
						yield* runService(
							service({
								name: "grant",
								description: "Grants a request put to the signed-in person.",
								input: Schema.Struct({ request: Schema.String }),
								run: ({ request }) => answerRequest(request, { granted: true }),
							}),
							{ request: requestAt(id, "act/refund") },
							person("bob"),
							store,
						);
						const kinds = Effect.map(store.load(id), (facts) =>
							facts.map((fact) => fact.kind),
						);
						const until = (
							done: (kinds: ReadonlyArray<string>) => boolean,
							within: Duration.Input,
						) =>
							Effect.gen(function* () {
								for (;;) {
									if (done(yield* kinds)) return;
									yield* Effect.sleep("50 millis");
								}
							}).pipe(Effect.timeout(within));
						const events: Array<WorkerEvent> = [];
						const worker = yield* Effect.forkChild(
							runWorker({
								store,
								worker: "deployed",
								flows: [deployed as never],
								interval: Duration.millis(FAIL_SWEEP_MS),
								onEvent: (event) => events.push(event),
							}),
						);
						yield* until((k) => k.includes("flow_held"), "10 seconds");
						const held = yield* store.load(id);
						expect(held.map((fact) => fact.kind).slice(-2)).toEqual([
							"run_failed",
							"flow_held",
						]);
						expect(
							held.filter((fact) => fact.kind === "run_failed"),
						).toHaveLength(1);
						const message =
							"the definition no longer honours a recorded choice (granted/run: refund, not offered); next: run the definition the choice was recorded under, then signal retry";
						expect(held.at(-2)?.payload).toMatchObject({
							type: "run_failed",
							error: message,
						});
						expect(held.at(-1)?.payload).toMatchObject({
							type: "flow_held",
							reason: "definition",
							failures: 1,
							error: message,
							worker: "deployed",
						});
						expect((yield* condition(store, [name])).flows[0]).toMatchObject({
							state: "held",
							error: message,
							failures: 1,
						});
						expect(
							events.filter((event) => event.type === "flow-held"),
						).toEqual([
							{
								type: "flow-held",
								id,
								reason: "definition",
								failures: 1,
								error: message,
							},
						]);
						yield* signal(store, deployed, id, "retry", null);
						yield* until(
							(k) => k.filter((x) => x === "flow_held").length === 2,
							"10 seconds",
						);
						yield* Fiber.interrupt(worker);
						const again = yield* store.load(id);
						expect(
							again.filter((fact) => fact.kind === "flow_resumed"),
						).toHaveLength(1);
						expect(again.at(-1)?.payload).toMatchObject({
							type: "flow_held",
							reason: "definition",
							failures: 1,
						});
						expect(refunds).toEqual([]);
					}),
				).pipe(sentBy()),
			),
		);
	}, 45_000);
});

describe("a flow another worker ended is not run again", () => {
	test("two workers, one reading slowly: each of four one-step flows is told flow-done once in all, each fact written once", async () => {
		await withTestDatabase((url) =>
			Effect.runPromise(
				Effect.scoped(
					Effect.gen(function* () {
						const store = yield* postgresStore(url);
						yield* store.setup;
						const name = "Workload.raced";
						const raced = flow(
							name,
							() =>
								step(
									"work",
									Effect.sleep("1500 millis").pipe(Effect.as({ result: 1 })),
								),
							{ version: "1", input: Schema.Null },
						);
						for (let i = 0; i < 4; i += 1) {
							yield* startFlow(store, {
								flow: raced,
								id: `${name}:${i}`,
								input: null,
							});
						}
						const slow = {
							...store,
							load: (id: string) =>
								store
									.load(id)
									.pipe(Effect.tap(() => Effect.sleep("400 millis"))),
						};
						const done: Array<string> = [];
						const tell = (event: WorkerEvent) => {
							if (event.type === "flow-done") done.push(event.id);
						};
						const workers = [
							yield* Effect.forkChild(
								runWorker({
									store,
									worker: "A",
									flows: [raced],
									interval: Duration.millis(100),
									onEvent: tell,
								}),
							),
							yield* Effect.forkChild(
								runWorker({
									store: slow,
									worker: "B",
									flows: [raced],
									interval: Duration.millis(100),
									onEvent: tell,
								}),
							),
						];
						yield* Effect.sleep("7800 millis");
						for (const worker of workers) yield* Fiber.interrupt(worker);
						expect(done.toSorted()).toEqual(
							[0, 1, 2, 3].map((i) => `${name}:${i}`),
						);
						for (let i = 0; i < 4; i += 1) {
							const kinds = (yield* store.load(`${name}:${i}`)).map(
								(fact) => fact.kind,
							);
							expect(kinds).toEqual([
								"flow_started",
								"step_started",
								"step_completed",
								"flow_completed",
							]);
						}
					}),
				),
			),
		);
	}, 30_000);

	test("two workers on one database, B's launch of a due flow held before its lock until A has run the flow to its wait: under the lock B finds the row no longer due and neither runs nor tells it; a signal then completes the flow once in all", async () => {
		await withTestDatabase((url) =>
			Effect.runPromise(
				Effect.scoped(
					Effect.gen(function* () {
						const store = yield* postgresStore(url);
						yield* store.setup;
						const name = "Workload.passed";
						const id = `${name}:0`;
						const passed = flow(
							name,
							() =>
								Effect.gen(function* () {
									yield* step("a", Effect.succeed({ result: 1 }));
									const said = yield* waitFor("go");
									return yield* step("b", Effect.succeed({ result: said }));
								}),
							{
								version: "1",
								input: Schema.Null,
								waits: { go: { answer: "anyone", payload: Schema.Unknown } },
							},
						);
						yield* startFlow(store, {
							flow: passed,
							id,
							input: null,
						});
						const reached = yield* Deferred.make<void>();
						const ran = yield* Deferred.make<void>();
						const looked = yield* Deferred.make<void>();
						const finished = yield* Deferred.make<void>();
						let gated = false;
						const b: PostgresStore = {
							...store,
							wakes: Effect.succeed(Stream.never),
							instance: (each) =>
								store
									.instance(each)
									.pipe(
										Effect.tap(() =>
											each === id
												? Deferred.succeed(looked, undefined)
												: Effect.void,
										),
									),
							sql: new Proxy(store.sql, {
								get: (target, key) => {
									if (key !== "reserve" || gated)
										return Reflect.get(target, key);
									gated = true;
									return Deferred.succeed(reached, undefined).pipe(
										Effect.andThen(Deferred.await(ran)),
										Effect.andThen(target.reserve),
									);
								},
							}),
						};
						const told: Array<{
							readonly worker: string;
							readonly event: WorkerEvent;
						}> = [];
						const B = yield* Effect.forkChild(
							runWorker({
								store: b,
								worker: "B",
								flows: [passed],
								interval: "30 seconds",
								onEvent: (event) => {
									told.push({ worker: "B", event });
									if (event.type === "flow-done") {
										Deferred.doneUnsafe(finished, Effect.void);
									}
								},
							}),
						);
						yield* Deferred.await(reached);
						const A = yield* Effect.forkChild(
							runWorker({
								store,
								worker: "A",
								flows: [passed],
								interval: "30 seconds",
								onEvent: (event) => {
									told.push({ worker: "A", event });
									if (event.type === "flow-waiting") {
										Deferred.doneUnsafe(ran, Effect.void);
									}
									if (event.type === "flow-done") {
										Deferred.doneUnsafe(finished, Effect.void);
									}
								},
							}),
						);
						yield* Deferred.await(ran);
						yield* Deferred.await(looked);
						const flowLocks = store.sql<{ readonly n: number }>`
							SELECT count(*)::int4 AS n FROM pg_locks
							WHERE locktype = 'advisory' AND granted AND objsubid = 1
							AND database = (SELECT oid FROM pg_database WHERE datname = current_database())`;
						yield* eventually(
							Effect.map(flowLocks, ([row]) => (row?.n ?? 0) === 0),
							"10 seconds",
						);
						yield* signal(store, passed, id, "go", "once");
						yield* Deferred.await(finished).pipe(Effect.timeout("10 seconds"));
						yield* Fiber.interrupt(A);
						yield* Fiber.interrupt(B);
						const of = (worker: string) =>
							told
								.filter((each) => each.worker === worker)
								.map((each) => each.event.type);
						expect(of("B")).toEqual([]);
						expect(of("A")).toEqual([
							"lock-held",
							"flow-waiting",
							"lock-held",
							"flow-done",
						]);
						expect((yield* store.load(id)).map((fact) => fact.kind)).toEqual([
							"flow_started",
							"step_started",
							"step_completed",
							"wait_started",
							"wait_ended",
							"step_started",
							"step_completed",
							"flow_completed",
						]);
					}),
				).pipe(sentBy()),
			),
		);
	}, 30_000);
});

const IDLE = 200;

const LATER_MS = 3000;

interface Load {
	readonly entityId: string;
	readonly read: number;
	readonly at: number;
}

const counting = (
	store: PostgresStore,
	options: {
		readonly deaf?: boolean;
		readonly afterLoad?: (
			entityId: string,
			ranged: boolean,
		) => Effect.Effect<void>;
	} = {},
) => {
	let reads = 0;
	const loads: Array<Load> = [];
	const counted: PostgresStore = {
		...store,
		sql: new Proxy(store.sql, {
			apply: (target, self, args) => {
				reads += 1;
				return Reflect.apply(target, self, args);
			},
		}),
		load: (entityId, range) =>
			Effect.suspend(() => {
				loads.push({ entityId, read: reads, at: performance.now() });
				return store
					.load(entityId, range)
					.pipe(
						Effect.tap(
							() =>
								options.afterLoad?.(entityId, range !== undefined) ??
								Effect.void,
						),
					);
			}),
		named: (entityId, names, limit) =>
			Effect.suspend(() => {
				loads.push({ entityId, read: reads, at: performance.now() });
				return store
					.named(entityId, names, limit)
					.pipe(
						Effect.tap(
							() => options.afterLoad?.(entityId, true) ?? Effect.void,
						),
					);
			}),
		...(options.deaf ? { wakes: Effect.succeed(Stream.never) } : {}),
	};
	return { store: counted, reads: () => reads, loads };
};

const telling = () => {
	const told: Array<{ readonly event: WorkerEvent; readonly at: number }> = [];
	return {
		told,
		onEvent: (event: WorkerEvent) => {
			told.push({ event, at: performance.now() });
		},
		of: (type: WorkerEvent["type"], id: string) =>
			told.filter(
				(each) =>
					each.event.type === type &&
					"id" in each.event &&
					each.event.id === id,
			),
	};
};

const eventually = <E>(
	check: Effect.Effect<boolean, E>,
	within: Duration.Input,
): Effect.Effect<void, E | Cause.TimeoutError> =>
	Effect.gen(function* () {
		while (!(yield* check)) yield* Effect.sleep("25 millis");
	}).pipe(Effect.timeout(within));

const waiting = (name: string) =>
	flow(
		name,
		() =>
			Effect.gen(function* () {
				const said = yield* waitFor("go");
				return yield* step("after", Effect.succeed({ result: said }));
			}),
		{
			version: "1",
			input: Schema.Null,
			waits: { go: { answer: "anyone", payload: Schema.Unknown } },
		},
	);

const seedWaiting = (store: PostgresStore, name: string, count: number) =>
	store.append(
		Array.from({ length: count }, (_, i) => ({
			entityId: `${name}:${i}`,
			facts: [
				{ type: "flow_started", flow: name, input: null, version: "1" },
				{ type: "wait_started", name: "go", kind: "signal", worker: "seed" },
			],
		})),
	);

const completed = (store: PostgresStore, id: string) =>
	Effect.map(store.load(id), (facts) =>
		facts.some((fact) => fact.kind === "flow_completed"),
	);

describe("the worker reads the rows", () => {
	test("200 flows waiting on a signal at a 100 ms interval: no read of the due rows loads a journal or an inbox; a signal to one runs that flow alone, the only one launched, and none of the other 199 is loaded", async () => {
		await withTestDatabase((url) =>
			Effect.runPromise(
				Effect.scoped(
					Effect.gen(function* () {
						const store = yield* postgresStore(url);
						yield* store.setup;
						const name = "Workload.idle";
						const definition = waiting(name);
						yield* seedWaiting(store, name, IDLE);
						const counted = counting(store);
						expect(counted.store.wakes).toBe(store.wakes);
						const events = telling();
						const worker = yield* Effect.forkChild(
							runWorker({
								store: counted.store,
								worker: "idle",
								flows: [definition],
								interval: "100 millis",
								onEvent: events.onEvent,
							}),
						);
						yield* eventually(
							Effect.sync(() => counted.reads() >= 3),
							"15 seconds",
						);
						expect(counted.loads).toEqual([]);

						const chosen = `${name}:100`;
						yield* signal(store, definition, chosen, "go", "hello");
						yield* eventually(completed(store, chosen), "10 seconds");
						const at = counted.reads();
						yield* eventually(
							Effect.sync(() => counted.reads() >= at + 3),
							"10 seconds",
						);
						yield* Fiber.interrupt(worker);
						expect(
							counted.loads.filter(
								(load) =>
									load.entityId !== chosen && load.entityId !== inboxOf(chosen),
							),
						).toEqual([]);
						expect(
							events.told
								.map((each) => each.event)
								.filter((event) => event.type === "lock-held"),
						).toEqual([{ type: "lock-held", id: chosen }]);
						expect((yield* store.load(chosen)).at(-1)?.payload).toMatchObject({
							type: "flow_completed",
							result: "hello",
						});
					}),
				).pipe(sentBy()),
			),
		);
	}, 45_000);

	test("a held flow is never loaded while held, a fact on its inbox that is no retry launching nothing; a retry's wake resumes it before any interval sweep, the waiting flows beside it never loaded", async () => {
		await withTestDatabase((url) =>
			Effect.runPromise(
				Effect.scoped(
					Effect.gen(function* () {
						const store = yield* postgresStore(url);
						yield* store.setup;
						const heldName = "Workload.held";
						const held = flow(
							heldName,
							() => step("s", Effect.succeed({ result: 1 })),
							{
								version: "1",
								input: Schema.Null,
								waits: { retry: { answer: "anyone" } },
							},
						);
						const idleName = "Workload.beside";
						const id = `${heldName}:0`;
						yield* store.append([
							{
								entityId: id,
								facts: [
									{
										type: "flow_started",
										flow: heldName,
										input: null,
										version: "1",
									},
									{ type: "step_started", step: "s", worker: "seed" },
									{ type: "run_failed", worker: "seed", error: "Boom {}" },
									{
										type: "flow_held",
										reason: "failures",
										failures: 5,
										error: "Boom {}",
										inbox: 0,
										worker: "seed",
									},
								],
							},
						]);
						yield* seedWaiting(store, idleName, 3);
						const counted = counting(store);
						const events = telling();
						const worker = yield* Effect.forkChild(
							runWorker({
								store: counted.store,
								worker: "held",
								flows: [held, waiting(idleName)],
								interval: "30 seconds",
								onEvent: events.onEvent,
							}),
						);
						yield* eventually(
							Effect.sync(() => counted.reads() >= 2),
							"10 seconds",
						);
						yield* Effect.sleep("1 second");
						expect(counted.reads()).toBe(2);
						expect(counted.loads).toEqual([]);

						yield* store.append([
							{
								entityId: inboxOf(id),
								facts: [
									{ type: "message_received", name: "other", payload: null },
								],
							},
						]);
						yield* eventually(
							Effect.sync(() => counted.reads() >= 3),
							"5 seconds",
						);
						yield* Effect.sleep("500 millis");
						expect(counted.loads).toEqual([]);
						expect(events.of("lock-held", id)).toEqual([]);

						yield* signal(store, held, id, "retry", null);
						yield* eventually(completed(store, id), "10 seconds");
						yield* Fiber.interrupt(worker);
						expect(events.of("lock-held", id)).toHaveLength(1);
						expect(
							counted.loads.filter((load) =>
								load.entityId.startsWith(idleName),
							),
						).toEqual([]);
						expect(
							(yield* store.load(id)).map((fact) => fact.kind).slice(4),
						).toEqual([
							"flow_resumed",
							"step_started",
							"step_completed",
							"flow_completed",
						]);
					}),
				).pipe(sentBy()),
			),
		);
	}, 45_000);

	test("at a 100 ms interval, a flow inside a failed run's 1 s delay and one at a 3 s timer are not loaded between their two runs, each launched twice in all; the next fact of each recorded at or after its time", async () => {
		await withTestDatabase((url) =>
			Effect.runPromise(
				Effect.scoped(
					Effect.gen(function* () {
						const store = yield* postgresStore(url);
						yield* store.setup;
						let calls = 0;
						const once = flow(
							"Workload.once",
							() =>
								step(
									"call",
									Effect.suspend(() => {
										calls += 1;
										return calls === 1
											? Effect.fail(new Boom({ n: calls }))
											: Effect.succeed({ result: calls });
									}),
								),
							{ version: "1", input: Schema.Null },
						);
						const later = flow(
							"Workload.later",
							() =>
								Effect.gen(function* () {
									yield* wait("pause", Duration.millis(LATER_MS));
									return yield* step("after", Effect.succeed({ result: 1 }));
								}),
							{ version: "1", input: Schema.Null },
						);
						for (const definition of [once, later]) {
							yield* startFlow(store, {
								flow: definition,
								id: `${definition.name}:0`,
								input: null,
							});
						}
						const counted = counting(store);
						const events = telling();
						const worker = yield* Effect.forkChild(
							runWorker({
								store: counted.store,
								worker: "timed",
								flows: [once, later],
								interval: "100 millis",
								onEvent: events.onEvent,
							}),
						);
						for (const definition of [once, later]) {
							yield* eventually(
								completed(store, `${definition.name}:0`),
								"15 seconds",
							);
						}
						yield* Fiber.interrupt(worker);

						for (const [definition, ended] of [
							[once, "flow-failed"],
							[later, "flow-waiting"],
						] as const) {
							const id = `${definition.name}:0`;
							const [end] = events.of(ended, id);
							const launches = events.of("lock-held", id);
							expect(launches, id).toHaveLength(2);
							expect(
								counted.loads.filter(
									(load) =>
										(load.entityId === id || load.entityId === inboxOf(id)) &&
										load.at > (end?.at ?? 0) &&
										load.at < (launches[1]?.at ?? 0),
								),
								id,
							).toEqual([]);
							const facts = yield* store.load(id);
							const failed = facts.find((fact) => fact.kind === "run_failed");
							const opened = facts.find((fact) => fact.kind === "wait_started");
							const time =
								definition === once
									? (failed?.recordedAt.getTime() ?? 0) + 1000
									: Number(opened?.payload.until);
							const next = facts.find(
								(fact) => fact.seq === ((failed ?? opened)?.seq ?? 0) + 1,
							);
							expect(next?.recordedAt.getTime(), id).toBeGreaterThanOrEqual(
								time,
							);
						}
					}),
				),
			),
		);
	}, 45_000);

	test("dueFlows given A.one alone, on a database also holding a due B.two, answers A.one alone with its version and its inbox's highest seq; given both, both; statePage answers both; no flows, none; a due instance of another version of A.one and a due outside party's delivery are listed but for a told name and version", async () => {
		await withTestDatabase((url) =>
			Effect.runPromise(
				Effect.scoped(
					Effect.gen(function* () {
						const store = yield* postgresStore(url);
						yield* store.setup;
						for (const name of ["A.one", "B.two"]) {
							yield* store.append([
								{
									entityId: `${name}:1`,
									facts: [
										{
											type: "flow_started",
											flow: name,
											input: null,
											version: "1",
										},
										{
											type: "wait_started",
											name: "go",
											kind: "signal",
											worker: "w",
										},
									],
								},
								{
									entityId: inboxOf(`${name}:1`),
									facts: [
										{ type: "message_received", name: "go", payload: null },
									],
								},
							]);
						}
						const at = yield* store.clock;
						const one = { name: "A.one", version: "1" };
						const two = { name: "B.two", version: "1" };
						expect(yield* dueFlows(store, [one], at)).toEqual([
							{ id: "A.one:1", flow: "A.one", version: "1", inbox: 1 },
						]);
						expect(
							(yield* dueFlows(store, [one, two], at)).map((row) => row.id),
						).toEqual(["A.one:1", "B.two:1"]);
						expect(
							(yield* statePage(store, { limit: 1000 }))
								.map((row) => row.id)
								.sort(),
						).toEqual(["A.one:1", "B.two:1"]);
						expect(yield* dueFlows(store, [], at)).toEqual([]);
						const party = "outside:Sms.send/+15550100";
						const older = "A.one:older";
						yield* store.append([
							{
								entityId: older,
								facts: [
									{
										type: "flow_started",
										flow: "A.one",
										input: null,
										version: "0",
									},
								],
							},
							{
								entityId: party,
								facts: [
									{
										type: "flow_started",
										flow: "Sms.send",
										input: null,
										version: "1",
									},
								],
							},
						]);
						const later = yield* store.clock;
						const listed = (told: ReadonlyArray<FlowVersion>) =>
							Effect.map(dueFlows(store, [one], later, told), (rows) =>
								rows.map((row) => row.id),
							);
						const left = { name: "A.one", version: "0" };
						const sms = { name: "Sms.send", version: "1" };
						expect(yield* listed([])).toEqual(["A.one:1", older, party]);
						expect(yield* listed([left])).toEqual(["A.one:1", party]);
						expect(yield* listed([left, sms])).toEqual(["A.one:1"]);
						expect(yield* listed([{ ...sms, version: "2" }])).toEqual([
							"A.one:1",
							older,
							party,
						]);
					}),
				),
			),
		);
	});

	test("on a store whose wakes never come, a signal's flow still completes, launched by an interval sweep, and the other waiting flows are never loaded", async () => {
		await withTestDatabase((url) =>
			Effect.runPromise(
				Effect.scoped(
					Effect.gen(function* () {
						const store = yield* postgresStore(url);
						yield* store.setup;
						const name = "Workload.deaf";
						const definition = waiting(name);
						yield* seedWaiting(store, name, 20);
						const counted = counting(store, { deaf: true });
						const worker = yield* Effect.forkChild(
							runWorker({
								store: counted.store,
								worker: "deaf",
								flows: [definition],
								interval: "300 millis",
							}),
						);
						yield* eventually(
							Effect.sync(() => counted.reads() >= 3),
							"10 seconds",
						);
						const chosen = `${name}:0`;
						const signalled = counted.reads();
						expect(counted.loads).toEqual([]);
						yield* signal(store, definition, chosen, "go", 1);
						yield* eventually(completed(store, chosen), "10 seconds");
						yield* Fiber.interrupt(worker);
						expect(
							counted.loads.filter((load) => load.entityId === chosen)[0]?.read,
						).toBeGreaterThan(signalled);
						expect(
							counted.loads.filter(
								(load) =>
									load.entityId !== chosen && load.entityId !== inboxOf(chosen),
							),
						).toEqual([]);
					}),
				).pipe(sentBy()),
			),
		);
	}, 30_000);

	test("the worker's listener ended on the server: the worker tells no failure, listens again, and a signal sent afterwards completes its flow at a 30 s interval", async () => {
		await withTestDatabase((url) =>
			Effect.runPromise(
				Effect.scoped(
					Effect.gen(function* () {
						const store = yield* postgresStore(url);
						yield* store.setup;
						const name = "Workload.relisten";
						const definition = waiting(name);
						yield* seedWaiting(store, name, 5);
						const events = telling();
						const worker = yield* Effect.forkChild(
							runWorker({
								store,
								worker: "relisten",
								flows: [definition],
								interval: "30 seconds",
								onEvent: events.onEvent,
							}),
						);
						const listeners = store.sql<{ readonly pid: number }>`
							SELECT pid FROM pg_stat_activity
							WHERE datname = current_database() AND query LIKE 'LISTEN%'`;
						yield* eventually(
							Effect.map(listeners, (rows) => rows.length === 1),
							"10 seconds",
						);
						const [first] = yield* listeners;
						const ended = yield* store.sql<{ readonly ok: boolean }>`
							SELECT pg_terminate_backend(pid) AS ok FROM pg_stat_activity
							WHERE datname = current_database() AND query LIKE 'LISTEN%'`;
						expect(ended.map((row) => row.ok)).toEqual([true]);
						yield* eventually(
							Effect.map(
								listeners,
								(rows) => rows.length === 1 && rows[0]?.pid !== first?.pid,
							),
							"10 seconds",
						);
						const chosen = `${name}:2`;
						yield* signal(store, definition, chosen, "go", "again");
						yield* eventually(completed(store, chosen), "10 seconds");
						yield* Fiber.interrupt(worker);
						expect(
							events.told
								.map((each) => each.event.type)
								.filter(
									(type) => type === "sweep-failed" || type === "flow-failed",
								),
						).toEqual([]);
					}),
				).pipe(sentBy()),
			),
		);
	}, 45_000);

	test("a run that ends at a wait while a signal lands after it read its inbox runs again at once, its row due from the wait's own append: no wake heard, no interval sweep, one read of the due rows as the run ends and nothing loaded before the second run", async () => {
		await withTestDatabase((url) =>
			Effect.runPromise(
				Effect.scoped(
					Effect.gen(function* () {
						const store = yield* postgresStore(url);
						yield* store.setup;
						const name = "Workload.late";
						const id = `${name}:0`;
						const late = flow(
							name,
							() =>
								Effect.gen(function* () {
									yield* step("a", Effect.succeed({ result: 1 }));
									const said = yield* waitFor("go");
									return yield* step("b", Effect.succeed({ result: said }));
								}),
							{
								version: "1",
								input: Schema.Null,
								waits: { go: { answer: "anyone", payload: Schema.Unknown } },
							},
						);
						yield* startFlow(store, {
							flow: late,
							id,
							input: null,
						});
						let sent = false;
						const counted = counting(store, {
							deaf: true,
							afterLoad: (entityId, ranged) =>
								entityId === inboxOf(id) && ranged && !sent
									? Effect.suspend(() => {
											sent = true;
											return signal(store, late, id, "go", "late").pipe(
												sentBy(),
											);
										}).pipe(Effect.asVoid, Effect.orDie)
									: Effect.void,
						});
						const events = telling();
						const worker = yield* Effect.forkChild(
							runWorker({
								store: counted.store,
								worker: "late",
								flows: [late],
								interval: "30 seconds",
								onEvent: events.onEvent,
							}),
						);
						yield* eventually(completed(store, id), "10 seconds");
						yield* Fiber.interrupt(worker);
						expect(sent).toBe(true);
						expect(counted.reads()).toBe(2);
						const [waited] = events.of("flow-waiting", id);
						const launches = events.of("lock-held", id);
						expect(launches).toHaveLength(2);
						const between = counted.loads.filter(
							(load) =>
								load.at > (waited?.at ?? 0) && load.at < (launches[1]?.at ?? 0),
						);
						expect(between).toEqual([]);
						const facts = yield* store.load(id);
						expect(facts.map((fact) => fact.kind).slice(-5)).toEqual([
							"wait_started",
							"wait_ended",
							"step_started",
							"step_completed",
							"flow_completed",
						]);
						expect(facts.at(-1)?.payload).toMatchObject({ result: "late" });
					}),
				).pipe(sentBy()),
			),
		);
	}, 30_000);
});
