import { Duration, Effect, Latch, Option, Schedule, Schema } from "effect";
import { describe, expect, test } from "vitest";
import {
	capStarts,
	describeFailure,
	describeUnquoted,
	exclusive,
	flow,
	postgresStore,
	rebuildReadModel,
	runWorker,
	started,
	startFlow,
	step,
	type WorkerEvent,
} from "../../src/index.js";
import { withTestDatabase } from "../database.ts";
import { type Wire, withWire } from "../fixtures/wire.ts";

const walk = flow(
	"X.walk",
	() => step("look", Effect.succeed({ result: "seen" })),
	{ version: "1", input: Schema.Null, waits: { retry: { answer: "anyone" } } },
);

describe("a start made again asks the database for nothing it refuses", () => {
	test("a flow started twice, then begun by two workers one after the other, its start answered and no statement refused", async () => {
		await withTestDatabase((database) =>
			withWire(database, (wire) =>
				Effect.runPromise(
					Effect.scoped(
						Effect.gen(function* () {
							const store = yield* postgresStore(wire.url);
							yield* store.setup;
							const start = { flow: walk, id: "X.walk:standing", input: null };
							expect(yield* startFlow(store, start)).toBe(true);
							expect(yield* startFlow(store, start)).toBe(false);
							for (const worker of ["a", "b"]) {
								const events: WorkerEvent[] = [];
								yield* runWorker({
									store,
									worker,
									flows: [walk],
									start: [start],
									untilIdle: true,
									interval: "50 millis",
									onEvent: (event) => events.push(event),
								});
								expect(
									events.filter(({ type }) => type === "flow-done"),
								).toHaveLength(1);
							}
							expect(wire.refused).toEqual([]);
						}),
					),
				),
			),
		);
	});
});

const silences: ReadonlyArray<
	readonly [string, Parameters<Wire["silence"]>[0], landed: boolean]
> = [
	[
		"its insert",
		(statement, bytes) =>
			statement.startsWith("INSERT INTO facts") &&
			bytes.includes("step_completed"),
		false,
	],
	["its commit", (statement) => statement === "COMMIT", false],
	[
		"the answer to a commit that landed",
		(statement) => statement === "COMMIT" && "lost",
		true,
	],
];

describe("a database that answers nothing at a step's write", () => {
	test.concurrent.each(silences)(
		"silent at %s: told while it waits, ended, its failure recorded and the slot given back, and the flow done by the next run",
		async (_, silent, landed) => {
			await withTestDatabase((database) =>
				withWire(database, async (wire) => {
					const events: WorkerEvent[] = [];
					let ran = 0;
					const slow = flow(
						"X.slow",
						() =>
							step(
								"look",
								Effect.sync(() => {
									ran += 1;
									if (ran === 1) wire.silence(silent);
									return { result: "seen" };
								}),
							),
						{
							version: "1",
							input: Schema.Null,
							waits: { retry: { answer: "anyone" } },
						},
					);
					await Effect.runPromise(
						Effect.scoped(
							Effect.gen(function* () {
								const store = yield* postgresStore(wire.url);
								yield* store.setup;
								yield* runWorker({
									store,
									worker: "a",
									flows: [slow],
									start: [{ flow: slow, id: "X.slow:1", input: null }],
									untilIdle: true,
									interval: "50 millis",
									concurrency: 1,
									stepTimeout: "300 millis",
									startTimeout: "300 millis",
									onEvent: (event) => {
										events.push(event);
										if (event.type === "write-unanswered") {
											wire.silence(undefined);
										}
									},
								});
								expect(wire.silenced()).toBe(1);
								expect(events.map(({ type }) => type)).toEqual([
									"lock-held",
									"write-unanswered",
									"flow-failed",
									"lock-held",
									"flow-done",
								]);
								expect(events[1]).toMatchObject({
									id: "X.slow:1",
									step: "look",
								});
								const journal = yield* store.load("X.slow:1");
								expect(journal.map(({ kind }) => kind)).toEqual([
									"flow_started",
									"step_started",
									...(landed
										? ["step_completed", "run_failed"]
										: ["run_failed", "step_started", "step_completed"]),
									"flow_completed",
								]);
								expect(
									journal.find(({ kind }) => kind === "run_failed")?.payload
										.error,
								).toContain("the database did not answer the");
								expect(ran).toBe(landed ? 1 : 2);
							}),
						),
					);
				}),
			);
		},
		60_000,
	);

	test.concurrent.each(["INSERT INTO seen", "RELEASE SAVEPOINT"])(
		"silent at %s, in the transaction an inline projection opens inside the step's write: ended, its failure recorded and the flow done by the next run",
		async (silent) => {
			await withTestDatabase((database) =>
				withWire(database, async (wire) => {
					const events: WorkerEvent[] = [];
					let ran = 0;
					const once = flow(
						"X.nested",
						() =>
							step(
								"look",
								Effect.sync(() => {
									ran += 1;
									if (ran === 1) {
										wire.silence((statement) => statement.startsWith(silent));
									}
									return { result: "seen" };
								}),
							),
						{
							version: "1",
							input: Schema.Null,
							waits: { retry: { answer: "anyone" } },
						},
					);
					await Effect.runPromise(
						Effect.scoped(
							Effect.gen(function* () {
								const opened = yield* postgresStore(wire.url);
								yield* opened.setup;
								const { sql } = opened;
								yield* sql`CREATE TABLE seen (id text)`;
								const store = {
									...opened,
									append: ((writes, options) =>
										opened.append(writes, {
											...options,
											inline: [
												(facts) =>
													sql.withTransaction(
														Effect.forEach(
															facts.filter(
																({ kind }) => kind === "step_completed",
															),
															({ entityId }) =>
																sql`INSERT INTO seen VALUES (${entityId})`,
															{ discard: true },
														),
													),
											],
										})) satisfies typeof opened.append,
								};
								yield* runWorker({
									store,
									worker: "a",
									flows: [once],
									start: [{ flow: once, id: "X.nested:1", input: null }],
									untilIdle: true,
									interval: "50 millis",
									concurrency: 1,
									stepTimeout: "300 millis",
									startTimeout: "300 millis",
									onEvent: (event) => {
										events.push(event);
										if (event.type === "write-unanswered") {
											wire.silence(undefined);
										}
									},
								});
								expect(wire.silenced()).toBe(1);
								expect(
									events
										.map(({ type }) => type)
										.filter((type) => type !== "lock-held"),
								).toEqual(["write-unanswered", "flow-failed", "flow-done"]);
								const failed = (yield* store.load("X.nested:1")).find(
									({ kind }) => kind === "run_failed",
								);
								expect(failed?.payload.error).toMatch(
									/^the database did not answer the \w+ of a write within 300 ms/,
								);
								expect(yield* sql`SELECT id FROM seen`).toEqual([
									{ id: "X.nested:1" },
								]);
							}),
						),
					);
				}),
			);
		},
		60_000,
	);

	test.concurrent("silent at a start's commit: the start told, its slot given back and the start made again", async () => {
		await withTestDatabase((database) =>
			withWire(database, async (wire) => {
				const events: WorkerEvent[] = [];
				await Effect.runPromise(
					Effect.scoped(
						Effect.gen(function* () {
							const store = yield* postgresStore(wire.url);
							yield* store.setup;
							wire.silence((statement) => statement === "COMMIT");
							yield* runWorker({
								store,
								worker: "a",
								flows: [walk],
								start: [{ flow: walk, id: "X.walk:standing", input: null }],
								untilIdle: true,
								interval: "50 millis",
								concurrency: 1,
								startTimeout: "300 millis",
								onEvent: (event) => {
									events.push(event);
									if (event.type === "start-unanswered") {
										wire.silence(undefined);
									}
								},
							});
							expect(wire.silenced()).toBe(1);
							expect(
								events
									.map(({ type }) => type)
									.filter((type) => type !== "lock-held"),
							).toEqual(["start-unanswered", "start-answered", "flow-done"]);
						}),
					),
				);
			}),
		);
	}, 60_000);

	test.concurrent("a connection whose BEGIN is answered as it is cut short is given to nobody: what the next statement of the store writes, another connection reads", async () => {
		await withTestDatabase((database) =>
			Effect.runPromise(
				Effect.scoped(
					Effect.gen(function* () {
						const beside = yield* postgresStore(database);
						yield* beside.setup;
						yield* beside.sql`CREATE TABLE seen (n int)`;
						const waits = [5_002, 5_004, 5_006, 5_008];
						yield* Effect.forEach(
							waits,
							(late) =>
								Effect.promise(() =>
									withWire(database, (wire) =>
										Effect.runPromise(
											Effect.scoped(
												Effect.gen(function* () {
													const store = yield* postgresStore(wire.url, {
														maxConnections: 1,
													});
													yield* store.clock;
													wire.silence(
														(statement) => statement === "BEGIN" && late,
													);
													const cut = store.append(
														[
															{
																entityId: `X:${late}`,
																facts: [{ type: "Placed" }],
															},
														],
														{ within: Duration.millis(300) },
													);
													yield* Effect.exit(cut);
													expect(wire.silenced()).toBe(1);
													wire.silence(undefined);
													yield* store.sql`INSERT INTO seen VALUES (${late}::int4)`;
													expect(
														yield* beside.sql`SELECT n FROM seen WHERE n = ${late}::int4`,
													).toEqual([{ n: late }]);
												}),
											),
										),
									),
								),
							{ concurrency: "unbounded" },
						);
					}),
				),
			),
		);
	}, 60_000);

	test.concurrent("a flow's unlock cancelled before it ran is sent again, so its connection keeps the lock from nobody: another takes it", async () => {
		await withTestDatabase((database) =>
			withWire(database, (wire) =>
				Effect.runPromise(
					Effect.scoped(
						Effect.gen(function* () {
							const beside = yield* postgresStore(database);
							const store = yield* postgresStore(wire.url, {
								maxConnections: 1,
							});
							wire.silence(
								(statement) =>
									statement.includes("pg_advisory_unlock") && "cancelled",
							);
							const ran = yield* exclusive(
								store.sql,
								"X.walk:1",
								Effect.succeed("ran"),
								Duration.millis(300),
							);
							expect(ran).toEqual(Option.some("ran"));
							expect(wire.silenced()).toBe(1);
							const taken = exclusive(
								beside.sql,
								"X.walk:1",
								Effect.succeed("taken"),
							);
							expect(
								yield* taken.pipe(
									Effect.repeat({
										until: Option.isSome,
										times: 40,
										schedule: Schedule.spaced("50 millis"),
									}),
								),
							).toEqual(Option.some("taken"));
						}),
					),
				),
			),
		);
	}, 60_000);

	test("a write held by another transaction is told, then answered, and nothing fails", async () => {
		await withTestDatabase((database) =>
			Effect.runPromise(
				Effect.scoped(
					Effect.gen(function* () {
						const store = yield* postgresStore(database);
						yield* store.setup;
						const events: WorkerEvent[] = [];
						const held = Latch.makeUnsafe();
						const told = Latch.makeUnsafe();
						const once = flow(
							"X.held",
							() =>
								step(
									"look",
									Effect.sync(() => held.openUnsafe()).pipe(
										Effect.andThen(Effect.sleep("300 millis")),
										Effect.as({ result: "seen" }),
									),
								),
							{
								version: "1",
								input: Schema.Null,
								waits: { retry: { answer: "anyone" } },
							},
						);
						yield* Effect.forkScoped(
							Effect.andThen(
								held.await,
								store.sql.withTransaction(
									Effect.andThen(
										store.sql`LOCK TABLE facts IN EXCLUSIVE MODE`,
										told.await,
									),
								),
							),
						);
						yield* runWorker({
							store,
							worker: "a",
							flows: [once],
							start: [{ flow: once, id: "X.held:1", input: null }],
							untilIdle: true,
							interval: "50 millis",
							startTimeout: "500 millis",
							onEvent: (event) => {
								events.push(event);
								if (event.type === "write-unanswered") told.openUnsafe();
							},
						});
						expect(events.map(({ type }) => type)).toEqual([
							"lock-held",
							"write-unanswered",
							"write-answered",
							"flow-done",
						]);
					}),
				),
			),
		);
	}, 60_000);
});

test("a rebuild a recorded value stops, and a refusal a trigger raises under a code of Postgres's own, are told by the code, the value in no word of it", async () => {
	await withTestDatabase((database) =>
		Effect.runPromise(
			Effect.scoped(
				Effect.gen(function* () {
					const store = yield* postgresStore(database);
					yield* store.setup;
					yield* store.sql`CREATE TABLE totals (id text PRIMARY KEY, total int NOT NULL)`;
					yield* store.append([
						{
							entityId: "order-1",
							facts: [{ type: "Placed", total: "ada@example.com" }],
						},
					]);
					const stopped = yield* Effect.flip(
						rebuildReadModel(store, {
							readModel: {
								name: "totals",
								module: "Order",
								kept: ["inline"],
								tables: ["totals"],
							},
							kinds: ["Placed"],
							clear: (sql, ids) =>
								sql`DELETE FROM totals WHERE ${sql.in("id", ids)}`,
							refold: (sql, facts) =>
								Effect.as(
									Effect.forEach(
										facts,
										({ entityId, payload }) =>
											sql`INSERT INTO totals SELECT ${entityId}::text, (${String(payload.total)}::text)::int`,
									),
									facts.length,
								),
						}),
					);
					const raised = yield* Effect.flip(
						store.sql.unsafe(
							`DO $$ BEGIN RAISE EXCEPTION 'no total for ada@example.com' USING ERRCODE = 'check_violation'; END $$`,
						),
					);
					expect(describeFailure(raised)).toContain("ada@example.com");
					expect(describeUnquoted(raised)).toMatch(
						/^the database failed it, \w+, 23514$/,
					);
					expect(describeFailure(stopped)).toContain("ada@example.com");
					expect(describeUnquoted(stopped)).toMatch(
						/^the database failed it, \w+, 22P02$/,
					);
				}),
			),
		),
	);
});

test("a person's start under a cap, and each write of its run, land beside an inline projection's own transaction, one inside another", async () => {
	await withTestDatabase((database) =>
		Effect.runPromise(
			Effect.scoped(
				Effect.gen(function* () {
					const opened = yield* postgresStore(database);
					yield* opened.setup;
					const { sql } = opened;
					yield* sql`CREATE TABLE seen (id text PRIMARY KEY)`;
					const projected = {
						...opened,
						append: ((writes, options) =>
							opened.append(writes, {
								...options,
								inline: [
									(facts) =>
										sql.withTransaction(
											Effect.forEach(
												facts.filter(({ kind }) => kind === "flow_started"),
												({ entityId }) =>
													sql`INSERT INTO seen VALUES (${entityId})`,
												{ discard: true },
											),
										),
								],
							})) satisfies typeof opened.append,
					};
					const store = capStarts(projected, {
						mostOf: () => 5,
						over: () => new Error("over"),
						sentOver: () => new Error("sent over"),
					});
					const parent = flow(
						"X.parent",
						() =>
							step(
								"start",
								Effect.as(started(walk, "X.walk:child", null), {
									result: null,
								}),
							),
						{
							version: "1",
							input: Schema.Null,
							waits: { retry: { answer: "anyone" } },
						},
					);
					yield* startFlow(store, {
						flow: parent,
						id: "X.parent:1",
						input: null,
						by: "user:ada",
					});
					const events: WorkerEvent[] = [];
					yield* runWorker({
						store,
						worker: "a",
						flows: [parent, walk],
						untilIdle: true,
						interval: "50 millis",
						onEvent: (event) => events.push(event),
					});
					expect(
						events.filter(
							({ type }) => type !== "lock-held" && type !== "flow-waiting",
						),
					).toEqual([
						{ type: "flow-done", id: "X.parent:1", result: null },
						{ type: "flow-done", id: "X.walk:child", result: "seen" },
					]);
					expect(yield* sql`SELECT id FROM seen ORDER BY id`).toEqual([
						{ id: "X.parent:1" },
						{ id: "X.walk:child" },
					]);
				}),
			),
		),
	);
});
