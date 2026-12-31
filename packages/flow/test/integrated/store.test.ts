import { randomBytes } from "node:crypto";
import {
	Cause,
	Effect,
	Exit,
	Fiber,
	Option,
	Redacted,
	Schema,
	Stream,
} from "effect";
import pg from "pg";
import { afterEach, describe, expect, test, vi } from "vitest";
import type {
	Calling,
	Fact,
	PostgresStore,
	Recorded,
	Refusal,
	StagedStatement,
	Store,
} from "../../src/index.js";
import {
	capStarts,
	flow,
	holderOf,
	inStep,
	JournalStore,
	memoryStore,
	postgresStore,
	query,
	refuse,
	replay,
	repository,
	rewind,
	runFlow,
	runService,
	StaleWrite,
	StoreError,
	service,
	stage,
	stageStatement,
	startedInTheLastDay,
	step,
	unstorable,
	wait,
} from "../../src/index.js";
import { withTestDatabase } from "../database.ts";
import { AT } from "../fixtures/callers.ts";

const run = <A, E>(effect: Effect.Effect<A, E>) => Effect.runPromise(effect);

async function databaseClock(connectionString: string): Promise<number> {
	const client = new pg.Client({ connectionString });
	await client.connect();
	try {
		const result = await client.query(
			"SELECT floor(extract(epoch FROM clock_timestamp()) * 1000)::int8 AS t",
		);
		return Number(result.rows[0]?.t);
	} finally {
		await client.end();
	}
}

/** Without the lock 90 of 120 calls failed when measured: a round alone may pass. */
const SETUP_ROUNDS = 10;

afterEach(() => {
	vi.restoreAllMocks();
});

describe("postgresStore", () => {
	test("a stale append at a taken seq rolls back its whole transaction, domain facts included", async () => {
		await withTestDatabase(async (connectionString) => {
			await run(
				Effect.scoped(
					Effect.gen(function* () {
						const store = yield* postgresStore(connectionString);
						yield* store.setup;
						yield* store.append([
							{
								entityId: "f:1",
								facts: [{ type: "flow_started", flow: "F", version: "1" }],
							},
						]);
						yield* store.append([
							{
								entityId: "f:1",
								facts: [{ type: "step_completed", step: "A" }],
								after: 1,
							},
						]);
						const error = yield* Effect.flip(
							store.append([
								{ entityId: "ticket-1", facts: [{ type: "answered" }] },
								{
									entityId: "f:1",
									facts: [{ type: "step_completed", step: "late" }],
									after: 1,
								},
							]),
						);
						expect(error).toBeInstanceOf(StaleWrite);
						expect(error).toMatchObject({ entityId: "f:1", seq: 2 });
						expect(yield* store.load("ticket-1")).toEqual([]);
						const journal = yield* store.load("f:1");
						expect(journal.map((f) => [f.seq, f.kind])).toEqual([
							[1, "flow_started"],
							[2, "step_completed"],
						]);
						expect(journal[1]?.payload).toEqual({
							type: "step_completed",
							step: "A",
						});
						expect(journal[1]?.recordedAt).toBeInstanceOf(Date);
					}),
				),
			);
		});
	});

	test("load takes { after }, { upTo } or both, the facts with after < seq <= upTo, raw and in seq order, none when after >= upTo; highest is the raw highest seq, a rewound included, and 0 for an entity never written", async () => {
		await withTestDatabase(async (connectionString) => {
			await run(
				Effect.scoped(
					Effect.gen(function* () {
						const store = yield* postgresStore(connectionString);
						yield* store.setup;
						yield* store.append([
							{
								entityId: "e",
								facts: [1, 2, 3, 4, 5].map((n) => ({ type: "x", n })),
							},
							{ entityId: "other", facts: [{ type: "y" }] },
						]);
						yield* store.append([
							{ entityId: "e", facts: [{ type: "x", n: 6 }] },
						]);
						const seqs = (range?: Parameters<typeof store.load>[1]) =>
							Effect.map(store.load("e", range), (facts) =>
								facts.map((fact) => fact.seq),
							);
						const all = [1, 2, 3, 4, 5, 6];
						expect(yield* seqs()).toEqual(all);
						expect(yield* seqs({})).toEqual(all);
						expect(yield* seqs({ after: undefined, upTo: undefined })).toEqual(
							all,
						);
						expect(yield* seqs({ after: 0 })).toEqual(all);
						expect(yield* seqs({ after: 2 })).toEqual([3, 4, 5, 6]);
						expect(yield* seqs({ upTo: 2 })).toEqual([1, 2]);
						expect(yield* seqs({ after: 2, upTo: 4 })).toEqual([3, 4]);
						expect(yield* seqs({ after: 5 })).toEqual([6]);
						expect(yield* seqs({ upTo: 1 })).toEqual([1]);
						expect(yield* seqs({ after: 5, upTo: 5 })).toEqual([]);
						expect(yield* seqs({ after: 6, upTo: 2 })).toEqual([]);
						expect(yield* seqs({ upTo: 0 })).toEqual([]);
						expect(yield* seqs({ after: 6 })).toEqual([]);
						const [third] = yield* store.load("e", { after: 2, upTo: 3 });
						expect(third).toMatchObject({
							entityId: "e",
							seq: 3,
							kind: "x",
							payload: { type: "x", n: 3 },
						});
						expect(third?.recordedAt).toBeInstanceOf(Date);
						expect(yield* store.load("nobody", { after: -1 })).toEqual([]);
						expect(yield* store.highest("e")).toBe(6);
						expect(yield* store.highest("other")).toBe(1);
						expect(yield* store.highest("nobody")).toBe(0);
						yield* rewind(store, "e", 2);
						expect(yield* store.highest("e")).toBe(7);
						expect(
							(yield* store.load("e", { after: 5 })).map((fact) => [
								fact.seq,
								fact.kind,
							]),
						).toEqual([
							[6, "x"],
							[7, "rewound"],
						]);
					}),
				),
			);
		});
	});

	test("a step's Recorded write with after behind the entity's highest seq fails StaleWrite, and nothing past step_started is written", async () => {
		await withTestDatabase(async (connectionString) => {
			await run(
				Effect.scoped(
					Effect.gen(function* () {
						const store = yield* postgresStore(connectionString);
						yield* store.setup;
						yield* store.append([
							{
								entityId: "ticket-9",
								facts: [{ type: "opened" }, { type: "moved" }],
							},
						]);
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
						const error = yield* Effect.flip(
							runFlow(definition, {
								store,
								id: "f:fenced",
								input: {},
								worker: "w0",
							}),
						);
						expect(error).toBeInstanceOf(StaleWrite);
						expect(error).toMatchObject({ entityId: "ticket-9", seq: 2 });
						expect((yield* store.load("ticket-9")).map((f) => f.kind)).toEqual([
							"opened",
							"moved",
						]);
						expect((yield* store.load("f:fenced")).map((f) => f.kind)).toEqual([
							"flow_started",
							"step_started",
						]);
					}),
				),
			);
		});
	});

	// Each round's DROP DATABASE waits for a checkpoint of all the server has dirtied: 55 s measured beside other runs.
	test("four concurrent setup calls on a fresh database all succeed", async () => {
		for (let round = 0; round < SETUP_ROUNDS; round++) {
			await withTestDatabase(async (connectionString) => {
				const results = await run(
					Effect.scoped(
						Effect.gen(function* () {
							const stores = yield* Effect.all(
								[1, 2, 3, 4].map(() => postgresStore(connectionString)),
							);
							return yield* Effect.all(
								stores.map((store) => Effect.exit(store.setup)),
								{ concurrency: "unbounded" },
							);
						}),
					),
				);
				expect(results.map((exit) => exit._tag)).toEqual([
					"Success",
					"Success",
					"Success",
					"Success",
				]);
				const client = new pg.Client({ connectionString });
				await client.connect();
				try {
					const columns = await client.query(
						`SELECT column_name, is_nullable, column_default
						 FROM information_schema.columns
						 WHERE table_name = 'facts' ORDER BY ordinal_position`,
					);
					expect(
						columns.rows.map((c) => [c.column_name, c.is_nullable]),
					).toEqual([
						["id", "NO"],
						["entity_id", "NO"],
						["seq", "NO"],
						["kind", "NO"],
						["payload", "NO"],
						["recorded_at", "NO"],
						["version", "NO"],
						["tx", "NO"],
						["erased_at", "YES"],
					]);
					expect(columns.rows[5]?.column_default).toBe("now()");
					expect(columns.rows[6]?.column_default).toBe("1");
				} finally {
					await client.end();
				}
			});
		}
	}, 120_000);

	test("a wait's until is the database's clock_timestamp() plus the duration, whatever the host's clock says", async () => {
		await withTestDatabase(async (connectionString) => {
			const duration = 200;
			const realNow = Date.now.bind(Date);
			vi.spyOn(Date, "now").mockImplementation(() => realNow() + 60_000);
			const definition = flow("waits", () => wait("pause", duration), {
				version: "1",
				input: Schema.Struct({}),
			});
			const before = await databaseClock(connectionString);
			const journal = await run(
				Effect.scoped(
					Effect.gen(function* () {
						const store = yield* postgresStore(connectionString);
						yield* store.setup;
						yield* runFlow(definition, {
							store,
							id: "f:waits",
							input: {},
							worker: "w0",
						});
						return yield* store.load("f:waits");
					}),
				),
			);
			const after = await databaseClock(connectionString);
			const started = journal.find((f) => f.kind === "wait_started");
			const until = started?.payload.until as number;
			expect(until).toBeGreaterThanOrEqual(before + duration);
			expect(until).toBeLessThanOrEqual(after + duration);
			const ended = journal.find((f) => f.kind === "wait_ended");
			expect(ended?.recordedAt.getTime()).toBeGreaterThanOrEqual(until);
		});
	});
});

async function rows(
	connectionString: string,
	query: string,
): Promise<ReadonlyArray<Record<string, unknown>>> {
	const client = new pg.Client({ connectionString });
	await client.connect();
	try {
		return (await client.query(query)).rows;
	} finally {
		await client.end();
	}
}

const keepTop = (store: PostgresStore) => (written: ReadonlyArray<Fact>) =>
	Effect.forEach(
		written,
		(fact) =>
			store.sql`INSERT INTO tops (id, seq) VALUES (${fact.entityId}, ${fact.seq})
				ON CONFLICT (id) DO UPDATE SET seq = EXCLUDED.seq`,
		{ discard: true },
	);

const withTops = <A, E>(
	connectionString: string,
	body: (store: PostgresStore) => Effect.Effect<A, E>,
) =>
	run(
		Effect.scoped(
			Effect.gen(function* () {
				const store = yield* postgresStore(connectionString);
				yield* store.setup;
				yield* store.sql`CREATE TABLE tops (id text PRIMARY KEY, seq integer NOT NULL)`;
				return yield* body(store);
			}),
		),
	);

describe("postgresStore: an unfenced write never fails for a race", () => {
	test("200 unfenced appends racing on one entity from two pools, eight at once a round, all land, none failing StoreError, the entity's seqs 1 to 200 with no gap; a stale fenced write beside an unfenced one still fails StaleWrite, nothing of it landing", async () => {
		await withTestDatabase(async (connectionString) => {
			await run(
				Effect.scoped(
					Effect.gen(function* () {
						const a = yield* postgresStore(connectionString);
						const b = yield* postgresStore(connectionString);
						yield* a.setup;
						const failures: Array<string> = [];
						for (let round = 0; round < 25; round++) {
							const exits = yield* Effect.all(
								[a, b, a, b, a, b, a, b].map((store, i) =>
									Effect.exit(
										store.append([
											{ entityId: "hot", facts: [{ type: "Any", round, i }] },
										]),
									),
								),
								{ concurrency: "unbounded" },
							);
							for (const exit of exits) {
								if (Exit.isFailure(exit)) {
									failures.push(String(Cause.squash(exit.cause)));
								}
							}
						}
						expect(failures).toEqual([]);
						const hot = yield* a.load("hot");
						expect(hot.map((f) => f.seq)).toEqual(
							Array.from({ length: 200 }, (_, i) => i + 1),
						);
						yield* a.append([
							{ entityId: "fenced", facts: [{ type: "First" }] },
						]);
						const mixed = yield* Effect.flip(
							a.append([
								{ entityId: "hot", facts: [{ type: "Any" }] },
								{ entityId: "fenced", facts: [{ type: "Stale" }], after: 0 },
							]),
						);
						expect(mixed).toBeInstanceOf(StaleWrite);
						expect(mixed).toMatchObject({ entityId: "fenced", seq: 1 });
						expect(yield* a.load("hot")).toHaveLength(200);
						expect((yield* a.load("fenced")).map((f) => f.kind)).toEqual([
							"First",
						]);
					}),
				),
			);
		});
	}, 60_000);
});

describe("postgresStore: inline projections", () => {
	test("a projection inserting into its table: the row and the facts both there after", async () => {
		await withTestDatabase(async (connectionString) => {
			const written = await withTops(connectionString, (store) =>
				store.append(
					[{ entityId: "e1", facts: [{ type: "A" }, { type: "B" }] }],
					{ inline: [keepTop(store)] },
				),
			);
			expect(written.map((f) => f.seq)).toEqual([1, 2]);
			expect(
				await rows(
					connectionString,
					"SELECT entity_id, seq FROM facts ORDER BY seq",
				),
			).toEqual([
				{ entity_id: "e1", seq: 1 },
				{ entity_id: "e1", seq: 2 },
			]);
			expect(await rows(connectionString, "SELECT id, seq FROM tops")).toEqual([
				{ id: "e1", seq: 2 },
			]);
		});
	});

	test("a failing projection fails StoreError with its cause, and neither the row nor the facts are there", async () => {
		await withTestDatabase(async (connectionString) => {
			const error = await withTops(connectionString, (store) =>
				Effect.flip(
					store.append([{ entityId: "e2", facts: [{ type: "A" }] }], {
						inline: [keepTop(store), () => Effect.fail("planted")],
					}),
				),
			);
			expect(error).toBeInstanceOf(StoreError);
			expect(error).toMatchObject({ cause: "planted" });
			expect(await rows(connectionString, "SELECT * FROM facts")).toEqual([]);
			expect(await rows(connectionString, "SELECT * FROM tops")).toEqual([]);
		});
	});

	test("a projection reading the facts inside the transaction sees them", async () => {
		await withTestDatabase(async (connectionString) => {
			const counted = await withTops(connectionString, (store) =>
				Effect.gen(function* () {
					let count = -1;
					yield* store.append(
						[{ entityId: "e1", facts: [{ type: "A" }, { type: "B" }] }],
						{
							inline: [
								() =>
									store.sql<{
										n: number;
									}>`SELECT count(*)::int4 AS n FROM facts WHERE entity_id = 'e1'`.pipe(
										Effect.tap(([row]) =>
											Effect.sync(() => {
												count = row?.n ?? -1;
											}),
										),
										Effect.asVoid,
									),
							],
						},
					);
					return count;
				}),
			);
			expect(counted).toBe(2);
		});
	});

	test("the fence still refuses a stale write, the projection not run", async () => {
		await withTestDatabase(async (connectionString) => {
			let ran = false;
			const error = await withTops(connectionString, (store) =>
				Effect.gen(function* () {
					yield* store.append([{ entityId: "f", facts: [{ type: "A" }] }]);
					return yield* Effect.flip(
						store.append(
							[{ entityId: "f", facts: [{ type: "B" }], after: 0 }],
							{
								inline: [
									() =>
										Effect.sync(() => {
											ran = true;
										}),
								],
							},
						),
					);
				}),
			);
			expect(error).toBeInstanceOf(StaleWrite);
			expect(ran).toBe(false);
		});
	});

	test("a failing projection's wake is never delivered: a subscription sees only the next committed append", async () => {
		await withTestDatabase(async (connectionString) => {
			const delivered = await withTops(connectionString, (store) =>
				Effect.gen(function* () {
					yield* store.append([{ entityId: "w", facts: [{ type: "A" }] }]);
					const seen: Array<string> = [];
					const fiber = yield* store.subscribe("w", { from: 1 }).pipe(
						Stream.take(1),
						Stream.runForEach((f) =>
							Effect.sync(() => {
								seen.push(`${f.seq}:${f.kind}`);
							}),
						),
						Effect.forkChild,
					);
					yield* Effect.sleep("200 millis");
					yield* Effect.flip(
						store.append([{ entityId: "w", facts: [{ type: "rolled" }] }], {
							inline: [() => Effect.fail("planted")],
						}),
					);
					yield* Effect.sleep("200 millis");
					const before = [...seen];
					yield* store.append([{ entityId: "w", facts: [{ type: "kept" }] }]);
					yield* Fiber.join(fiber);
					return { before, after: seen };
				}),
			);
			expect(delivered.before).toEqual([]);
			expect(delivered.after).toEqual(["2:kept"]);
		});
	});
});

const FACTS_TABLE_BEFORE = `CREATE TABLE IF NOT EXISTS facts (
	id bigserial PRIMARY KEY,
	entity_id text NOT NULL,
	seq integer NOT NULL,
	kind text NOT NULL,
	payload jsonb NOT NULL,
	recorded_at timestamptz NOT NULL DEFAULT now(),
	UNIQUE (entity_id, seq)
)`;

describe("postgresStore: a table set up before the version column", () => {
	test("a rewind cuts the flow's entities by recorded_at in microseconds, not milliseconds", async () => {
		await withTestDatabase(async (connectionString) => {
			const written = await run(
				Effect.scoped(
					Effect.gen(function* () {
						const store = yield* postgresStore(connectionString);
						yield* store.setup;
						const at = (us: string) => `2026-10-22T00:00:00.${us}Z`;
						const rows: ReadonlyArray<
							readonly [string, number, Record<string, unknown>, string]
						> = [
							["f:f", 1, { type: "flow_started" }, at("000100")],
							[
								"f:f",
								2,
								{ type: "step_completed", entities: ["x"] },
								at("000200"),
							],
							[
								"f:f",
								3,
								{ type: "step_completed", entities: ["x"] },
								at("000300"),
							],
							["x", 1, { type: "XCreated" }, at("000200")],
							["x", 2, { type: "XChanged" }, at("000300")],
						];
						for (const [entity, seq, payload, recorded] of rows) {
							yield* store.sql`INSERT INTO facts (entity_id, seq, kind, payload, recorded_at)
								VALUES (${entity}::text, ${seq}::int4, ${String(payload.type)}::text,
									${JSON.stringify(payload)}::jsonb, ${recorded}::timestamptz)`;
						}
						return yield* rewind(store, "f:f", 2);
					}),
				),
			);
			expect(written.map((f) => [f.entityId, f.kind, f.payload])).toEqual([
				["f:f", "rewound", { type: "rewound", to: 2 }],
				["x", "rewound", { type: "rewound", to: 1 }],
			]);
		});
	});

	test("setup adds facts_kind_entity to a table set up before it, under four concurrent setups", async () => {
		await withTestDatabase(async (connectionString) => {
			const client = new pg.Client({ connectionString });
			await client.connect();
			try {
				await client.query(FACTS_TABLE_BEFORE);
			} finally {
				await client.end();
			}
			const results = await run(
				Effect.scoped(
					Effect.gen(function* () {
						const stores = yield* Effect.all(
							[1, 2, 3, 4].map(() => postgresStore(connectionString)),
						);
						return yield* Effect.all(
							stores.map((store) => Effect.exit(store.setup)),
							{ concurrency: "unbounded" },
						);
					}),
				),
			);
			expect(results.map((exit) => exit._tag)).toEqual([
				"Success",
				"Success",
				"Success",
				"Success",
			]);
			const indexes = await rows(
				connectionString,
				"SELECT indexdef FROM pg_indexes WHERE indexname = 'facts_kind_entity'",
			);
			expect(indexes.map((row) => row.indexdef)).toEqual([
				"CREATE INDEX facts_kind_entity ON public.facts USING btree (kind, entity_id)",
			]);
		});
	});

	test("setup adds version to a table set up before it, each row there read at 1; an append records each fact at its write's version, load, the inline projection and a fork carry it", async () => {
		await withTestDatabase(async (connectionString) => {
			const client = new pg.Client({ connectionString });
			await client.connect();
			try {
				await client.query(FACTS_TABLE_BEFORE);
				await client.query(
					`INSERT INTO facts (entity_id, seq, kind, payload) VALUES ('old', 1, 'Made', '{"type":"Made"}')`,
				);
			} finally {
				await client.end();
			}
			const seen: Array<number> = [];
			const read = await run(
				Effect.scoped(
					Effect.gen(function* () {
						const store = yield* postgresStore(connectionString);
						yield* store.setup;
						const old = yield* store.load("old");
						const written = yield* store.append(
							[
								{
									entityId: "a",
									facts: [{ type: "Made" }, { type: "Other" }],
									versions: { Made: 2, Other: 1 },
								},
							],
							{
								inline: [
									(facts) =>
										Effect.sync(() => {
											seen.push(...facts.map((fact) => fact.version));
										}),
								],
							},
						);
						const fenced = yield* store.append([
							{
								entityId: "a",
								facts: [{ type: "Made" }],
								after: 2,
								versions: { Made: 5 },
							},
						]);
						yield* store.fork("a", 3, "t");
						const bad = yield* Effect.exit(
							store.append([
								{ entityId: "b", facts: [{ type: "Made" }] },
								{
									entityId: "c",
									facts: [{ type: "Made" }],
									versions: { Made: 0 },
								},
							]),
						);
						return {
							old: old.map((fact) => fact.version),
							written: written.map((fact) => fact.version),
							fenced: fenced.map((fact) => fact.version),
							loaded: (yield* store.load("a")).map((fact) => fact.version),
							forked: (yield* store.load("a~t")).map((fact) => fact.version),
							died: Exit.isFailure(bad) && Cause.hasDies(bad.cause),
							b: yield* store.highest("b"),
						};
					}),
				),
			);
			expect(read).toEqual({
				old: [1],
				written: [2, 1],
				fenced: [5],
				loaded: [2, 1, 5],
				forked: [2, 1, 5],
				died: true,
				b: 0,
			});
			expect(seen).toEqual([2, 1]);
			const payloads = await rows(
				connectionString,
				"SELECT payload FROM facts WHERE entity_id = 'a' ORDER BY seq",
			);
			expect(payloads.map((row) => "version" in Object(row.payload))).toEqual([
				false,
				false,
				false,
			]);
		});
	});

	test("a write giving versions names every kind it records: a fact of a kind it does not name dies the append before any insert, naming it, nothing written; a write giving none records each fact at 1", async () => {
		await withTestDatabase(async (connectionString) => {
			const read = await run(
				Effect.scoped(
					Effect.gen(function* () {
						const store = yield* postgresStore(connectionString);
						yield* store.setup;
						const bad = yield* Effect.exit(
							store.append([
								{
									entityId: "c",
									facts: [{ type: "Created" }],
									versions: { Created: 1 },
								},
								{
									entityId: "d",
									facts: [{ type: "Other" }],
									versions: { Created: 1 },
								},
							]),
						);
						const written = yield* store.append([
							{ entityId: "e", facts: [{ type: "Other" }] },
						]);
						return {
							died: Exit.isFailure(bad) && Cause.hasDies(bad.cause),
							message: Exit.isFailure(bad)
								? (Cause.squash(bad.cause) as Error).message
								: undefined,
							c: yield* store.highest("c"),
							d: yield* store.highest("d"),
							written: written.map((fact) => fact.version),
						};
					}),
				),
			);
			expect(read).toEqual({
				died: true,
				message:
					"append: the write to d records Other with no version in versions; next: name every kind the write records in versions (a kind of another module: that module's versions)",
				c: 0,
				d: 0,
				written: [1],
			});
		});
	});

	// Client backends alone: under load an autovacuum worker on this database was counted as a third.
	test("maxConnections bounds the pool: six concurrent statements on two connections", async () => {
		await withTestDatabase(async (connectionString) => {
			const watcher = new pg.Client({ connectionString });
			await watcher.connect();
			let highest = 0;
			let watching = true;
			const watch = (async () => {
				while (watching) {
					const seen = await watcher.query(
						`SELECT count(*)::int AS n FROM pg_stat_activity
						 WHERE datname = current_database() AND pid <> pg_backend_pid()
						   AND backend_type = 'client backend'`,
					);
					highest = Math.max(highest, Number(seen.rows[0]?.n));
					await new Promise((resolve) => setTimeout(resolve, 10));
				}
			})();
			try {
				await run(
					Effect.scoped(
						Effect.gen(function* () {
							const store = yield* postgresStore(connectionString, {
								maxConnections: 2,
							});
							yield* Effect.all(
								[1, 2, 3, 4, 5, 6].map(() => store.sql`SELECT pg_sleep(0.3)`),
								{ concurrency: "unbounded" },
							);
						}),
					),
				);
			} finally {
				watching = false;
				await watch;
				await watcher.end();
			}
			expect(highest).toBeGreaterThan(0);
			expect(highest).toBeLessThanOrEqual(2);
		});
	});
});

const NONCHARACTERS = String.fromCharCode(0xfffe, 0xffff);

describe("postgresStore: what jsonb refuses", () => {
	test("a fact holding U+0000, in a value and a key, and a surrogate with no partner is appended, not refused, and load returns U+FFFD there, as the memory store does; a pair, U+FFFE and U+FFFF stored as given", async () => {
		await withTestDatabase((url) =>
			run(
				Effect.scoped(
					Effect.gen(function* () {
						const store = yield* postgresStore(url);
						yield* store.setup;
						const fact = {
							type: "said",
							nul: "a\u0000b",
							"k\u0000": 1,
							high: "a\ud800b",
							low: "a\udc00b",
							kept: `😀${NONCHARACTERS}`,
						};
						const [written] = yield* store.append([
							{ entityId: "e", facts: [fact] },
						]);
						const expected = {
							type: "said",
							nul: "a�b",
							"k�": 1,
							high: "a�b",
							low: "a�b",
							kept: `😀${NONCHARACTERS}`,
						};
						expect(written?.payload).toEqual(expected);
						const [row] = yield* store.load("e");
						expect(row?.payload).toEqual(expected);
						const memory = memoryStore();
						yield* memory.append([{ entityId: "e", facts: [fact] }]);
						const [held] = yield* memory.load("e");
						expect(held?.payload).toEqual(row?.payload);
					}),
				),
			),
		);
	}, 60_000);

	test("every read and write by id answers alike on Postgres and the memory store: an id, a kind or a tag holding U+0000 or an unpaired surrogate reads as never written, never as the id holding U+FFFD there, and dies each write naming it, nothing written; every other id is written and read back as given", async () => {
		const GOOD = [
			"a�b",
			"Order:1",
			"a#2",
			"a~b",
			"a b/c",
			"😀:x",
			"é".repeat(512),
			"x".repeat(1024),
		];
		const BAD = ["a\u0000b", "a\ud800b", "a\udfffb", "\ud83d", "\ude00x"];
		const outcome = <A, E>(effect: Effect.Effect<A, E>) =>
			Effect.map(Effect.exit(effect), (exit) =>
				Exit.isSuccess(exit)
					? { value: exit.value }
					: { died: (Cause.squash(exit.cause) as Error).message },
			);
		const facts = (read: ReadonlyArray<Fact>) =>
			read.map(({ seq, kind, payload }) => ({ seq, kind, payload }));
		const answers = (store: Store) =>
			Effect.gen(function* () {
				for (const id of GOOD) {
					yield* store.append([
						{
							entityId: id,
							facts: [{ type: "flow_started", flow: "F", version: "1" }],
						},
						{
							entityId: `${id.replace(/#2$/, "")}/thread`,
							facts: [{ type: "thread_held", flow: `${id}:next` }],
						},
					]);
				}
				const answered: Array<unknown> = [];
				for (const [n, id] of [...GOOD, ...BAD].entries()) {
					const beside = `beside:${n}`;
					answered.push({
						id,
						append: yield* outcome(
							Effect.map(
								store.append([
									{ entityId: beside, facts: [{ type: "Made" }] },
									{ entityId: id, facts: [{ type: "Made" }] },
								]),
								facts,
							),
						),
						kind: yield* outcome(
							Effect.map(
								store.append([
									{ entityId: beside, facts: [{ type: "Made" }] },
									{ entityId: "kinds", facts: [{ type: `M${id}` }] },
								]),
								facts,
							),
						),
						beside: yield* store.highest(beside),
						fork: yield* outcome(store.fork(id, 1, "t")),
						tag: yield* outcome(store.fork("Order:1", 1, id)),
						whole: facts(yield* store.load(id)),
						first: facts(yield* store.load(id, { after: 0, upTo: 1 })),
						highest: yield* store.highest(id),
						ofKind: yield* store.highestOfKind(id, "flow_started"),
						byKind: yield* store.highestOfKind("kinds", `M${id}`),
						noLater: yield* store.noLaterThan(id, { entityId: id, seq: 1 }),
						noLaterThan: yield* store.noLaterThan("Order:1", {
							entityId: id,
							seq: 1,
						}),
						holder: yield* holderOf(store, id),
						current: yield* store.current(id),
						named: facts(yield* store.named(id, [["x", 0]], 1)),
						keyed: yield* store.keyed(id, "k"),
						heard: Option.map(
							Option.flatten(
								yield* Effect.timeoutOption(
									Stream.runHead(store.subscribe(id, { from: 0 })),
									"200 millis",
								),
							),
							(fact) => fact.kind,
						),
					});
				}
				return answered;
			});
		await withTestDatabase((url) =>
			run(
				Effect.scoped(
					Effect.gen(function* () {
						const postgres = yield* postgresStore(url);
						yield* postgres.setup;
						const onPostgres = yield* answers(postgres);
						expect(onPostgres).toEqual(yield* answers(memoryStore()));
						for (const answer of onPostgres.slice(GOOD.length)) {
							const { id } = answer as { readonly id: string };
							const held = unstorable(id);
							const quoted = JSON.stringify(id);
							expect(answer).toEqual({
								id,
								append: {
									died: `append: the entity id ${quoted} holds ${held}, which the store cannot hold; next: give an id without it`,
								},
								kind: {
									died: `append: the write to "kinds" records the kind ${JSON.stringify(`M${id}`)}, which holds ${held} the store cannot hold; next: name the kind without it`,
								},
								beside: 0,
								fork: {
									died: `fork: the entity id ${quoted} holds ${held}, which the store cannot hold; next: give an id without it`,
								},
								tag: {
									died: `fork: the tag ${quoted} holds ${held}, which the store cannot hold; next: give a tag without it`,
								},
								whole: [],
								first: [],
								highest: 0,
								ofKind: 0,
								byKind: 0,
								noLater: [],
								noLaterThan: [],
								holder: id,
								current: undefined,
								named: [],
								keyed: undefined,
								heard: Option.none(),
							});
						}
						for (const answer of onPostgres.slice(0, GOOD.length)) {
							const { id } = answer as { readonly id: string };
							expect(answer, id).toMatchObject({
								append: { value: [{ seq: 1 }, { seq: 2 }] },
								beside: 2,
								fork: { value: { id: `${id}~t` } },
								tag: { value: { id: `Order:1~${id}` } },
								highest: 2,
								ofKind: 1,
								holder: `${id}:next`,
								heard: Option.some("flow_started"),
							});
						}
					}),
				),
			),
		);
	}, 60_000);

	test("a step recording a result holding U+0000 completes; load of its flow returns it with U+FFFD, and a resume answers the step the same text the live run answered", async () => {
		await withTestDatabase((url) =>
			run(
				Effect.scoped(
					Effect.gen(function* () {
						const store = yield* postgresStore(url);
						yield* store.setup;
						const seen: Array<unknown> = [];
						const definition = flow(
							"U.nul",
							() =>
								Effect.gen(function* () {
									const said = yield* step(
										"say",
										Effect.succeed({ result: { text: "a\u0000b" } }),
									);
									seen.push(said);
									yield* step("after", Effect.succeed({ result: null }));
									return said;
								}),
							{ version: "1", input: Schema.Struct({}) },
						);
						const killing: PostgresStore = {
							...store,
							append: (writes, options) =>
								writes.some((write) =>
									write.facts.some(
										(fact) =>
											fact.type === "step_completed" && fact.step === "after",
									),
								)
									? Effect.die(new Error("killed"))
									: store.append(writes, options),
						};
						const first = yield* Effect.exit(
							runFlow(definition, {
								store: killing,
								id: "U.nul:1",
								input: {},
								worker: "w1",
							}),
						);
						expect(Exit.isFailure(first)).toBe(true);
						const result = yield* runFlow(definition, {
							store,
							id: "U.nul:1",
							input: {},
							worker: "w2",
						});
						const recorded = { text: "a�b" };
						expect(seen).toEqual([recorded, recorded]);
						expect(result).toEqual(recorded);
						const said = (yield* store.load("U.nul:1")).find(
							(fact) =>
								fact.kind === "step_completed" && fact.payload.step === "say",
						);
						expect(said?.payload.result).toEqual(recorded);
					}),
				),
			),
		);
	}, 60_000);
});

const withNotes = <A, E>(
	connectionString: string,
	body: (store: PostgresStore) => Effect.Effect<A, E>,
) =>
	run(
		Effect.scoped(
			Effect.gen(function* () {
				const store = yield* postgresStore(connectionString);
				yield* store.setup;
				yield* store.sql`CREATE TABLE note (id text PRIMARY KEY, n integer NOT NULL)`;
				return yield* body(store);
			}),
		),
	);

const ADA: Calling = { source: "trpc", address: AT, user: { id: "ada" } };

const counted = repository((id: string) =>
	stageStatement(
		(sql) =>
			sql`INSERT INTO note (id, n) VALUES (${id}, 1) ON CONFLICT (id) DO UPDATE SET n = note.n + 1`,
	),
);

const inserted = repository((id: string) =>
	stageStatement((sql) => sql`INSERT INTO note (id, n) VALUES (${id}, 1)`),
);

const noted = service({
	name: "noted",
	description: "Notes an id, then counts or inserts its row.",
	input: Schema.Struct({ id: Schema.String, how: Schema.String }),
	run: ({ id, how }) =>
		Effect.gen(function* () {
			if (how !== "alone") {
				yield* stage({
					entityId: `Note:${id}`,
					facts: [{ type: "Noted" }],
					...(how === "stale" ? { after: 0 } : {}),
				});
			}
			yield* how === "clash" ? inserted(id) : counted(id);
			if (how === "refused") return yield* refuse("refused", "ask again");
			return how;
		}),
});

const stagedAlongside = (statement: StagedStatement) =>
	service({
		name: "alongside",
		description: "Stages a fact and one statement.",
		input: Schema.Struct({ id: Schema.String }),
		run: ({ id }) =>
			Effect.gen(function* () {
				yield* stage({
					entityId: `Note:${id}`,
					facts: [{ type: "Noted" }],
				});
				yield* stageStatement(statement);
			}),
	});

const seeing = service({
	name: "seeing",
	description: "Stages a fact the statement then counts.",
	input: Schema.Struct({ id: Schema.String }),
	run: ({ id }) =>
		Effect.gen(function* () {
			yield* stage({ entityId: `Note:${id}`, facts: [{ type: "Noted" }] });
			yield* stageStatement(
				(sql) =>
					sql`INSERT INTO note (id, n) SELECT ${id}::text, count(*)::int4 FROM facts WHERE entity_id = ${`Note:${id}`}::text`,
			);
		}),
});

describe("postgresStore: a staged statement", () => {
	test("a refused run, a stale commit and a failing statement land nothing of the run; a statement alone commits", async () => {
		await withTestDatabase((url) =>
			withNotes(url, (store) =>
				Effect.gen(function* () {
					yield* store.append([
						{ entityId: "Note:d", facts: [{ type: "Noted" }] },
					]);
					yield* store.sql`INSERT INTO note (id, n) VALUES ('e', 1)`;
					expect(
						yield* runService(noted, { id: "a", how: "ok" }, ADA, store),
					).toBe("ok");
					expect(
						yield* Effect.flip(
							runService(noted, { id: "b", how: "refused" }, ADA, store),
						),
					).toEqual({ reason: "refused", next: "ask again" });
					expect(
						yield* runService(noted, { id: "c", how: "alone" }, ADA, store),
					).toBe("alone");
					expect(
						yield* Effect.flip(
							runService(noted, { id: "d", how: "stale" }, ADA, store),
						),
					).toBeInstanceOf(StaleWrite);
					expect(
						yield* Effect.flip(
							runService(noted, { id: "e", how: "clash" }, ADA, store),
						),
					).toBeInstanceOf(StoreError);
					expect(
						yield* store.sql<{
							id: string;
							n: number;
						}>`SELECT id, n FROM note ORDER BY id`,
					).toEqual([
						{ id: "a", n: 1 },
						{ id: "c", n: 1 },
						{ id: "e", n: 1 },
					]);
					expect(
						yield* store.sql<{
							entity_id: string;
						}>`SELECT entity_id FROM facts ORDER BY id`,
					).toEqual([{ entity_id: "Note:d" }, { entity_id: "Note:a" }]);
				}),
			),
		);
	});

	test("a keyed retry runs the statement once, and a racing duplicate loses before its statement", async () => {
		await withTestDatabase((url) =>
			withNotes(url, (store) =>
				Effect.gen(function* () {
					const alone = (id: string, key: string) =>
						runService(noted, { id, how: "alone" }, ADA, store, {
							key,
							for: "caller",
						});
					expect(yield* alone("k", "k1")).toBe("alone");
					expect(yield* alone("k", "k1")).toBe("alone");
					expect(
						yield* Effect.all([alone("p", "k2"), alone("p", "k2")], {
							concurrency: 2,
						}),
					).toEqual(["alone", "alone"]);
					expect(
						yield* store.sql<{
							id: string;
							n: number;
						}>`SELECT id, n FROM note ORDER BY id`,
					).toEqual([
						{ id: "k", n: 1 },
						{ id: "p", n: 1 },
					]);
				}),
			),
		);
	});

	test("a statement beginning COMMIT dies before the transaction, and two statements in one text fail StoreError, nothing kept", async () => {
		await withTestDatabase((url) =>
			withNotes(url, (store) =>
				Effect.gen(function* () {
					const died = yield* Effect.exit(
						runService(
							stagedAlongside((sql) => sql`COMMIT`),
							{ id: "x" },
							ADA,
							store,
						),
					);
					expect(Exit.isFailure(died) && Cause.hasDies(died.cause)).toBe(true);
					const defect = (
						Exit.isFailure(died) ? Cause.squash(died.cause) : undefined
					) as Error | undefined;
					expect(defect?.message).toContain(
						"append: a staged statement begins COMMIT",
					);
					expect(
						yield* Effect.flip(
							runService(
								stagedAlongside(
									(sql) =>
										sql`INSERT INTO note (id, n) VALUES ('a', 1); INSERT INTO note (id, n) VALUES ('b', 1)`,
								),
								{ id: "y" },
								ADA,
								store,
							),
						),
					).toBeInstanceOf(StoreError);
					expect(yield* store.sql`SELECT id FROM note`).toEqual([]);
					expect(yield* store.sql`SELECT entity_id FROM facts`).toEqual([]);
				}),
			),
		);
	});

	test("an inline projection sees no row of this append's statement, and the statement sees its fact", async () => {
		await withTestDatabase((url) =>
			withNotes(url, (store) =>
				Effect.gen(function* () {
					const before: Array<number> = [];
					const wrapped = {
						...store,
						append: (
							writes: Parameters<PostgresStore["append"]>[0],
							options?: Parameters<PostgresStore["append"]>[1],
						) =>
							store.append(writes, {
								...options,
								inline: [
									() =>
										store.sql<{
											n: number;
										}>`SELECT count(*)::int4 AS n FROM note`.pipe(
											Effect.map(([row]) => {
												before.push(row?.n ?? -1);
												return undefined;
											}),
										),
								],
							}),
					};
					yield* runService(seeing, { id: "f" }, ADA, wrapped);
					expect(before).toEqual([0]);
					expect(
						yield* store.sql<{
							id: string;
							n: number;
						}>`SELECT id, n FROM note`,
					).toEqual([{ id: "f", n: 1 }]);
				}),
			),
		);
	});

	test("a step's statement runs once, never on a replay, and not when the step's fact does not land", async () => {
		await withTestDatabase((url) =>
			withNotes(url, (store) =>
				Effect.gen(function* () {
					const counting = flow(
						"Probe.counting",
						() => step("count", inStep(noted, { id: "s", how: "ok" })),
						{ version: "1", input: Schema.Struct({}) },
					);
					const killing = {
						...store,
						append: (
							writes: Parameters<PostgresStore["append"]>[0],
							options?: Parameters<PostgresStore["append"]>[1],
						) =>
							writes.some((write) =>
								write.facts.some((fact) => fact.type === "step_completed"),
							)
								? store.append(writes, {
										...options,
										statements: [
											...(options?.statements ?? []),
											{ statement: (sql) => sql`SELECT 1 / 0` },
										],
									})
								: store.append(writes, options),
					};
					const first = yield* Effect.exit(
						runFlow(counting, {
							store: killing,
							id: "Probe.counting:1",
							input: {},
							worker: "w1",
							by: "user:ada",
						}),
					);
					expect(Exit.isFailure(first)).toBe(true);
					expect(
						yield* store.sql<{
							n: number;
						}>`SELECT count(*)::int4 AS n FROM note`,
					).toEqual([{ n: 0 }]);
					expect(
						yield* store.sql<{
							n: number;
						}>`SELECT count(*)::int4 AS n FROM facts WHERE kind IN ('step_completed', 'Noted')`,
					).toEqual([{ n: 0 }]);
					yield* runFlow(counting, {
						store,
						id: "Probe.counting:1",
						input: {},
						worker: "w2",
						by: "user:ada",
					});
					yield* replay(counting, { store, id: "Probe.counting:1" });
					expect(
						yield* store.sql<{
							id: string;
							n: number;
						}>`SELECT id, n FROM note`,
					).toEqual([{ id: "s", n: 1 }]);
				}),
			),
		);
	});
});

const HELD: Refusal = {
	reason: "the note is held already",
	next: "add it under another id",
	kind: "conflict",
};
const CAPPED: Refusal = {
	reason: "the note is at its most",
	next: "leave it",
	kind: "conflict",
};
const insertedHeld = repository((id: string) =>
	stageStatement((sql) => sql`INSERT INTO note (id, n) VALUES (${id}, 1)`, {
		held: HELD,
	}),
);
const holding = service({
	name: "holding",
	description: "Notes an id, then inserts its row.",
	input: Schema.Struct({ id: Schema.String }),
	run: ({ id }) =>
		Effect.gen(function* () {
			yield* stage({ entityId: `Note:${id}`, facts: [{ type: "Noted" }] });
			yield* insertedHeld(id);
			return id;
		}),
});
const bumped = repository((id: string) =>
	stageStatement(
		(sql) => sql`UPDATE note SET n = n + 1 WHERE id = ${id} AND n < 2`,
		{ none: CAPPED },
	),
);
const bumping = service({
	name: "bumping",
	description: "Notes an id, then bumps its row while it is under two.",
	input: Schema.Struct({ id: Schema.String }),
	run: ({ id }) =>
		Effect.gen(function* () {
			yield* stage({ entityId: `Note:${id}`, facts: [{ type: "Noted" }] });
			yield* bumped(id);
			return id;
		}),
});
const readOne = repository((id: string) =>
	query(
		(sql) =>
			sql<{ id: string; n: number }>`SELECT id, n FROM note WHERE id = ${id}`,
	),
);

describe("postgresStore: a staged statement's refusal, a deadlock and a query", () => {
	test("a held key refuses the keyed call and keeps no receipt, and the same call after the row is gone commits", async () => {
		await withTestDatabase((url) =>
			withNotes(url, (store) =>
				Effect.gen(function* () {
					yield* store.sql`INSERT INTO note (id, n) VALUES ('h', 1)`;
					expect(
						yield* Effect.flip(
							runService(holding, { id: "h" }, ADA, store, {
								key: "k",
								for: "caller",
							}),
						),
					).toStrictEqual(HELD);
					expect(yield* store.sql`SELECT entity_id FROM facts`).toEqual([]);
					yield* store.sql`DELETE FROM note WHERE id = 'h'`;
					expect(
						yield* runService(holding, { id: "h" }, ADA, store, {
							key: "k",
							for: "caller",
						}),
					).toBe("h");
					expect(
						yield* runService(holding, { id: "h" }, ADA, store, {
							key: "k",
							for: "caller",
						}),
					).toBe("h");
					expect(
						yield* store.sql<{
							id: string;
							n: number;
						}>`SELECT id, n FROM note ORDER BY id`,
					).toEqual([{ id: "h", n: 1 }]);
					expect(
						(yield* store.sql<{
							entity_id: string;
						}>`SELECT entity_id FROM facts ORDER BY id`).map(
							(row) => row.entity_id,
						),
					).toEqual(["Note:h", "receipt:k"]);
				}),
			),
		);
	});

	test("a guarded update answers none from the row count, the fact landing only when a row changed", async () => {
		await withTestDatabase((url) =>
			withNotes(url, (store) =>
				Effect.gen(function* () {
					yield* store.sql`INSERT INTO note (id, n) VALUES ('b', 1)`;
					expect(yield* runService(bumping, { id: "b" }, ADA, store)).toBe("b");
					expect(
						yield* Effect.flip(runService(bumping, { id: "b" }, ADA, store)),
					).toStrictEqual(CAPPED);
					expect(
						yield* store.sql<{
							id: string;
							n: number;
						}>`SELECT id, n FROM note`,
					).toEqual([{ id: "b", n: 2 }]);
					expect(
						yield* store.sql<{
							entity_id: string;
						}>`SELECT entity_id FROM facts`,
					).toEqual([{ entity_id: "Note:b" }]);
				}),
			),
		);
	});

	test("a deadlock of two commits runs once more, and a second deadlock running is refused", async () => {
		await withTestDatabase((url) =>
			withNotes(url, (store) =>
				Effect.gen(function* () {
					yield* store.sql`CREATE SEQUENCE bumps`;
					yield* store.sql`INSERT INTO note (id, n) VALUES ('x', 1), ('y', 1)`;
					const bump = (a: string, b: string) =>
						service({
							name: "bump",
							description: "Bumps two notes in the order given.",
							input: Schema.Struct({}),
							run: () =>
								Effect.gen(function* () {
									yield* stage({
										entityId: `Note:${a}${b}`,
										facts: [{ type: "Noted" }],
									});
									yield* stageStatement((sql) => sql`SELECT nextval('bumps')`);
									yield* stageStatement(
										(sql) => sql`UPDATE note SET n = n + 1 WHERE id = ${a}`,
									);
									yield* stageStatement((sql) => sql`SELECT pg_sleep(0.4)`);
									yield* stageStatement(
										(sql) => sql`UPDATE note SET n = n + 10 WHERE id = ${b}`,
									);
								}),
						});
					yield* Effect.all(
						[
							runService(bump("x", "y"), {}, ADA, store),
							runService(bump("y", "x"), {}, ADA, store),
						],
						{ concurrency: 2 },
					);
					expect(
						yield* store.sql<{
							id: string;
							n: number;
						}>`SELECT id, n FROM note ORDER BY id`,
					).toEqual([
						{ id: "x", n: 12 },
						{ id: "y", n: 12 },
					]);
					expect(
						yield* store.sql<{
							n: number;
						}>`SELECT count(*)::int4 AS n FROM facts`,
					).toEqual([{ n: 2 }]);
					expect(
						yield* store.sql<{
							last_value: number;
						}>`SELECT last_value::int4 AS last_value FROM bumps`,
					).toEqual([{ last_value: 3 }]);
					yield* store.sql.unsafe("CREATE SEQUENCE tries");
					yield* store.sql.unsafe(
						"CREATE FUNCTION always_deadlocks() RETURNS integer LANGUAGE plpgsql AS $$ BEGIN PERFORM nextval('tries'); RAISE EXCEPTION 'deadlock detected' USING ERRCODE = '40P01'; END $$",
					);
					const deadlocking = service({
						name: "deadlocking",
						description: "Stages a fact and a statement that deadlocks.",
						input: Schema.Struct({}),
						run: () =>
							Effect.gen(function* () {
								yield* stage({
									entityId: "Note:dead",
									facts: [{ type: "Noted" }],
								});
								yield* stageStatement((sql) => sql`SELECT always_deadlocks()`);
							}),
					});
					expect(
						yield* Effect.flip(runService(deadlocking, {}, ADA, store)),
					).toStrictEqual({
						reason: "another write took the same rows at the same moment",
						next: "call it again",
						kind: "conflict",
					});
					expect(
						yield* store.sql<{
							last_value: number;
						}>`SELECT last_value::int4 AS last_value FROM tries`,
					).toEqual([{ last_value: 2 }]);
					expect(
						yield* store.sql<{
							n: number;
						}>`SELECT count(*)::int4 AS n FROM facts`,
					).toEqual([{ n: 2 }]);
				}),
			),
		);
	});

	test("a query reads what is committed, and one that is not a read dies with nothing written", async () => {
		await withTestDatabase((url) =>
			withNotes(url, (store) =>
				Effect.gen(function* () {
					yield* store.sql`INSERT INTO note (id, n) VALUES ('q', 3)`;
					const looking = service({
						name: "looking",
						description: "Stages an insert and reads the id at once.",
						input: Schema.Struct({ id: Schema.String }),
						run: ({ id }) =>
							Effect.gen(function* () {
								yield* inserted(id);
								return yield* readOne(id);
							}),
					});
					expect(yield* runService(looking, { id: "r" }, ADA, store)).toEqual(
						[],
					);
					expect(
						yield* readOne("q").pipe(
							Effect.provideService(JournalStore, store),
						),
					).toEqual([{ id: "q", n: 3 }]);
					expect(
						yield* query(
							(sql) => sql`WITH m AS (SELECT 1 AS one) SELECT one FROM m`,
						).pipe(Effect.provideService(JournalStore, store)),
					).toEqual([{ one: 1 }]);
					const died = yield* Effect.exit(
						query((sql) => sql`INSERT INTO note (id, n) VALUES ('w', 1)`).pipe(
							Effect.provideService(JournalStore, store),
						),
					);
					expect(Exit.isFailure(died) && Cause.hasDies(died.cause)).toBe(true);
					const defect = (
						Exit.isFailure(died) ? Cause.squash(died.cause) : undefined
					) as Error | undefined;
					expect(defect?.message).toContain(
						"query: its statement begins INSERT",
					);
					expect(
						(yield* store.sql<{
							id: string;
						}>`SELECT id FROM note ORDER BY id`).map((row) => row.id),
					).toEqual(["q", "r"]);
				}),
			),
		);
	});

	test("a statement or a projection writing a value longer than its column or an index on it holds refuses invalid, nothing of the commit landing, outside a flow and in a step alike", async () => {
		await withTestDatabase((url) =>
			withNotes(url, (store) =>
				Effect.gen(function* () {
					yield* store.sql`ALTER TABLE note ADD COLUMN code varchar(4)`;
					const coded = service({
						name: "coded",
						description: "Notes an id, then inserts its row with a code.",
						input: Schema.Struct({ id: Schema.String, code: Schema.String }),
						run: ({ id, code }) =>
							Effect.gen(function* () {
								yield* stage({
									entityId: `Note:${id.slice(0, 8)}`,
									facts: [{ type: "Noted" }],
								});
								yield* stageStatement(
									(sql) =>
										sql`INSERT INTO note (id, n, code) VALUES (${id}, 1, ${code})`,
								);
								return id;
							}),
					});
					const tooLong: Refusal = {
						reason: "a value given is longer than the store holds",
						next: "give a shorter one",
						kind: "invalid",
					};
					const pastTheIndex = randomBytes(2250).toString("base64");
					expect(
						yield* Effect.flip(
							runService(coded, { id: pastTheIndex, code: "c" }, ADA, store),
						),
					).toStrictEqual(tooLong);
					expect(
						yield* Effect.flip(
							runService(coded, { id: "k", code: "12345" }, ADA, store),
						),
					).toStrictEqual(tooLong);
					const stepped = flow(
						"Probe.coded",
						() => step("add", inStep(coded, { id: pastTheIndex, code: "c" })),
						{ version: "1", input: Schema.Struct({}) },
					);
					expect(
						yield* Effect.flip(
							runFlow(stepped, {
								store,
								id: "Probe.coded:1",
								by: "user:ada",
								input: {},
								worker: "w",
							}),
						),
					).toStrictEqual(tooLong);
					const projected: Store = {
						...store,
						append: (writes, options) =>
							store.append(writes, {
								...options,
								inline: [
									(written) =>
										Effect.forEach(
											written,
											(fact) =>
												store.sql`INSERT INTO note (id, n) VALUES (${String(fact.payload.id)}, 1)`,
										),
								],
							}),
					};
					const projecting = service({
						name: "projecting",
						description: "Notes an id its projection writes as a row.",
						input: Schema.Struct({ id: Schema.String }),
						run: ({ id }) =>
							Effect.as(
								stage({ entityId: "Note:p", facts: [{ type: "Noted", id }] }),
								id,
							),
					});
					expect(
						yield* Effect.flip(
							runService(projecting, { id: pastTheIndex }, ADA, projected),
						),
					).toStrictEqual(tooLong);
					expect(yield* store.sql`SELECT id FROM note`).toEqual([]);
					expect(
						yield* store.sql`SELECT entity_id FROM facts WHERE entity_id LIKE 'Note:%'`,
					).toEqual([]);
				}),
			),
		);
	});

	test("text a run makes lands in a table as in a fact's payload: U+0000 and a lone surrogate written U+FFFD, a JSON value's alike, bytes as given", async () => {
		await withTestDatabase((url) =>
			withNotes(url, (store) =>
				Effect.gen(function* () {
					yield* store.sql`ALTER TABLE note ADD COLUMN text text, ADD COLUMN data jsonb, ADD COLUMN bytes bytea`;
					const made = service({
						name: "made",
						description: "Notes a text it makes from its input.",
						input: Schema.Struct({ id: Schema.String, text: Schema.String }),
						run: ({ id, text }) =>
							Effect.gen(function* () {
								const own = text
									.replaceAll("|", "\u0000")
									.replaceAll("^", "\ud800");
								yield* stage({
									entityId: `Note:${id}`,
									facts: [{ type: "Noted", text: own }],
								});
								yield* stageStatement(
									(sql) =>
										sql`INSERT INTO note (id, n, text, data, bytes) VALUES (${id}, 1, ${own}, ${sql.json({ text: own })}, ${new Uint8Array([0, 0xd8])})`,
								);
								return id;
							}),
					});
					expect(
						yield* runService(made, { id: "m", text: "a|b^c" }, ADA, store),
					).toBe("m");
					const [fact] = yield* store.load("Note:m");
					expect(fact?.payload.text).toBe("a\ufffdb\ufffdc");
					const rows = yield* store.sql<{
						readonly text: string;
						readonly data: { readonly text: string };
						readonly bytes: Uint8Array;
					}>`SELECT text, data, bytes FROM note WHERE id = 'm'`;
					expect(
						rows.map(({ text, data, bytes }) => [text, data.text, [...bytes]]),
					).toEqual([[fact?.payload.text, fact?.payload.text, [0, 0xd8]]]);
				}),
			),
		);
	});

	test("a step fails with the real store's refusal at its commit, the effect run once and nothing of it written", async () => {
		await withTestDatabase((url) =>
			withNotes(url, (store) =>
				Effect.gen(function* () {
					yield* store.sql`INSERT INTO note (id, n) VALUES ('s', 1)`;
					let runs = 0;
					const adding = service({
						name: "adding",
						description: "Inserts a note that may already be held.",
						input: Schema.Struct({ id: Schema.String }),
						run: ({ id }) =>
							Effect.gen(function* () {
								runs += 1;
								yield* insertedHeld(id);
								return id;
							}),
					});
					const addingFlow = flow(
						"Probe.adding",
						() => step("add", inStep(adding, { id: "s" })),
						{ version: "1", input: Schema.Struct({}) },
					);
					const id = "Probe.adding:1";
					expect(
						yield* Effect.flip(
							runFlow(addingFlow, {
								store,
								id,
								by: "user:ada",
								input: {},
								worker: "w",
							}),
						),
					).toStrictEqual(HELD);
					expect(runs).toBe(1);
					expect((yield* store.load(id)).map((fact) => fact.kind)).toEqual([
						"flow_started",
						"step_started",
					]);
					expect(
						yield* store.sql<{
							id: string;
							n: number;
						}>`SELECT id, n FROM note`,
					).toEqual([{ id: "s", n: 1 }]);
				}),
			),
		);
	});

	test("a connection string held Redacted opens, and its clock is above 0", async () => {
		await withTestDatabase(async (connectionString) => {
			const clock = await Effect.runPromise(
				Effect.scoped(
					Effect.flatMap(
						postgresStore(Redacted.make(connectionString)),
						(store) => store.clock,
					),
				),
			);
			expect(clock).toBeGreaterThan(0);
		});
	});
});

describe("capStarts", () => {
	test("capStarts counts a user's starts of a flow in the last day from outside a flow: an id ending #1 counted, a segment's and a step's child's, its parent recorded, not; one past the cap dies with over's defect, nothing written; another user's taken", async () => {
		await withTestDatabase(async (connectionString) => {
			await run(
				Effect.scoped(
					Effect.gen(function* () {
						const store = yield* postgresStore(connectionString);
						yield* store.setup;
						const flow = "f";
						const over = { flow, count: 2, most: 2 };
						const day = capStarts(store, {
							mostOf: () => 2,
							over: () => over,
							sentOver: () => over,
						});
						const start = (id: string, by: string) =>
							day.append([
								{
									entityId: id,
									facts: [{ type: "flow_started", flow, by, version: "1" }],
								},
							]);
						yield* start("a#1", "user:ada");
						yield* store.append([
							{
								entityId: "a#2",
								facts: [
									{ type: "flow_started", flow, by: "user:ada", version: "1" },
								],
							},
							{
								entityId: "a~1",
								facts: [
									{
										type: "flow_started",
										flow,
										by: "user:ada",
										parent: "a#1",
										version: "1",
									},
								],
							},
						]);
						expect(yield* startedInTheLastDay(store, flow, "user:ada")).toBe(1);
						yield* start("b", "user:ada");
						const died = yield* Effect.exit(start("c", "user:ada"));
						expect(Exit.isFailure(died)).toBe(true);
						if (Exit.isFailure(died)) {
							expect(Cause.squash(died.cause)).toEqual(over);
						}
						expect(yield* store.load("c")).toEqual([]);
						expect(yield* start("g", "user:grace")).toHaveLength(1);
					}),
				),
			);
		});
	});

	test("a user at the cap still has a close's next segment and a step's child appended through capStarts, neither counted; a start of their own still dies with over's value of the count before it, no fact and no row written", async () => {
		await withTestDatabase(async (connectionString) => {
			await run(
				Effect.scoped(
					Effect.gen(function* () {
						const store = yield* postgresStore(connectionString);
						yield* store.setup;
						const flow = "f";
						const day = capStarts(store, {
							mostOf: () => 1,
							over: (named, count, most) => ({ flow: named, count, most }),
							sentOver: (_, named, count, most) => ({
								flow: named,
								count,
								most,
							}),
						});
						const started = (by: string, parent?: string) => ({
							type: "flow_started",
							flow,
							by,
							version: "1",
							...(parent === undefined ? {} : { parent }),
						});
						yield* day.append([
							{ entityId: "a#1", facts: [started("user:ada")] },
						]);
						expect(
							yield* day.append([
								{ entityId: "a#2", facts: [started("user:ada")] },
								{ entityId: "a~1", facts: [started("user:ada", "a#1")] },
							]),
						).toHaveLength(2);
						expect(yield* startedInTheLastDay(store, flow, "user:ada")).toBe(1);
						const died = yield* Effect.exit(
							day.append([{ entityId: "b", facts: [started("user:ada")] }]),
						);
						expect(
							Exit.isFailure(died) ? Cause.squash(died.cause) : undefined,
						).toEqual({ flow, count: 1, most: 1 });
						expect(yield* store.load("b")).toEqual([]);
						expect(yield* store.instance("b")).toBeUndefined();
					}),
				),
			);
		});
	});
});
