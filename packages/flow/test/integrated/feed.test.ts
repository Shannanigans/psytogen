import { Effect, type Scope } from "effect";
import pg from "pg";
import { describe, expect, test, vi } from "vitest";
import {
	FEED_START,
	type FeedPosition,
	feedOf,
	readFeed,
} from "../../src/feed.js";
import {
	type Fact,
	type PostgresStore,
	postgresStore,
	runFeeder,
} from "../../src/index.js";
import { withTestDatabase } from "../database.ts";

const TEST_MS = 20_000;

const sleep = (ms: number) =>
	new Promise<void>((resolve) => setTimeout(resolve, ms));

const onStore = (
	url: string,
	use: (store: PostgresStore) => Effect.Effect<void, unknown, Scope.Scope>,
	setup = true,
) =>
	Effect.runPromise(
		Effect.scoped(
			Effect.gen(function* () {
				const store = yield* postgresStore(url);
				if (setup) yield* store.setup;
				yield* use(store);
			}),
		),
	);

const insert = (client: pg.Client, entity: string, seq: number, kind: string) =>
	client.query(
		"INSERT INTO facts (entity_id, seq, kind, payload) VALUES ($1, $2, $3, $4)",
		[entity, seq, kind, JSON.stringify({ type: kind })],
	);

const until = async (done: () => Promise<boolean> | boolean) => {
	const deadline = Date.now() + 10_000;
	while (!(await done())) {
		if (Date.now() > deadline) throw new Error("not settled in 10 s");
		await sleep(50);
	}
};

const drain = (store: PostgresStore, kinds: string[]) =>
	Effect.gen(function* () {
		const read: Fact[] = [];
		let at: FeedPosition = FEED_START;
		for (;;) {
			const page = yield* readFeed(store, at, kinds);
			read.push(...page.facts);
			at = page.upTo;
			if (page.facts.length < 50) return { read, at };
		}
	});

const drained = (url: string, kinds: string[], count: number) =>
	until(async () => {
		let read = 0;
		await onStore(
			url,
			(store) =>
				Effect.gen(function* () {
					read = (yield* drain(store, kinds)).read.length;
				}),
			false,
		);
		return read >= count;
	});

const pauseSessions = async (client: pg.Client, view: string) => {
	await client.query(`CREATE FUNCTION paused() RETURNS SETOF pg_catalog.pg_stat_activity LANGUAGE plpgsql AS
		$$ BEGIN PERFORM pg_advisory_lock_shared(1); PERFORM pg_advisory_unlock_shared(1);
		RETURN QUERY SELECT * FROM pg_catalog.pg_stat_activity; END $$`);
	await client.query(`CREATE VIEW public.pg_stat_activity AS ${view}`);
	await client.query(
		`DO $$ BEGIN EXECUTE format('ALTER DATABASE %I SET search_path = public, pg_catalog', current_database()); END $$`,
	);
};

const reached = (client: pg.Client) =>
	until(async () => {
		const { rowCount } = await client.query(
			"SELECT 1 FROM pg_locks WHERE locktype = 'advisory' AND NOT granted AND database = (SELECT oid FROM pg_database WHERE datname = current_database())",
		);
		return rowCount === 1;
	});

describe("the feed", () => {
	test(
		"a fact committed after a later one is read, and none is read while the transaction before it runs",
		async () => {
			await withTestDatabase(async (url) => {
				await onStore(url, () => Effect.void);
				const first = new pg.Client({ connectionString: url });
				const second = new pg.Client({ connectionString: url });
				await first.connect();
				await second.connect();
				try {
					await first.query("BEGIN");
					await insert(first, "E:a", 1, "Noted");
					await insert(second, "E:b", 1, "Noted");
					await onStore(
						url,
						(store) =>
							Effect.gen(function* () {
								const page = yield* readFeed(store, FEED_START, ["Noted"]);
								expect(page.facts).toEqual([]);
							}),
						false,
					);
					await first.query("COMMIT");
					await drained(url, ["Noted"], 2);
					await onStore(url, (store) =>
						Effect.gen(function* () {
							const { read } = yield* drain(store, ["Noted"]);
							expect(read.map((fact) => fact.entityId)).toEqual(["E:a", "E:b"]);
						}),
					);
				} finally {
					await first.end();
					await second.end();
				}
			});
		},
		TEST_MS,
	);

	test(
		"it reads a page at a time from a position, no fact of another kind and none before it",
		async () => {
			await withTestDatabase(async (url) => {
				const client = new pg.Client({ connectionString: url });
				await onStore(url, () => Effect.void);
				await client.connect();
				try {
					for (let n = 1; n <= 120; n += 1) {
						await insert(client, `E:${n % 7}`, n, "Noted");
						await insert(client, `F:${n % 7}`, n, "Other");
					}
				} finally {
					await client.end();
				}
				await drained(url, ["Noted"], 120);
				await onStore(url, (store) =>
					Effect.gen(function* () {
						const one = yield* readFeed(store, FEED_START, ["Noted"]);
						const two = yield* readFeed(store, one.upTo, ["Noted"]);
						const three = yield* readFeed(store, two.upTo, ["Noted"]);
						expect([one, two, three].map((page) => page.facts.length)).toEqual([
							50, 50, 20,
						]);
						expect(
							[...one.facts, ...two.facts, ...three.facts].map((f) => f.seq),
						).toEqual(Array.from({ length: 120 }, (_, n) => n + 1));
						const after = yield* readFeed(store, three.upTo, [
							"Noted",
							"Other",
						]);
						expect(after.facts).toEqual([]);
					}),
				);
			});
		},
		TEST_MS,
	);

	test(
		"a reader is handed what lands; a take that fails or dies is handed it again an interval later, a wake meanwhile notwithstanding; its position is recorded after a page",
		async () => {
			await withTestDatabase((url) =>
				onStore(url, (store) =>
					Effect.gen(function* () {
						const taken: string[] = [];
						const handed: string[][] = [];
						const at: number[] = [];
						let fail = 2;
						yield* runFeeder(
							store,
							[
								{
									name: "M.seen",
									kinds: ["Noted"],
									from: "start",
									take: (_, facts) => {
										handed.push(facts.map((f) => `${f.entityId}@${f.seq}`));
										at.push(Date.now());
										fail -= 1;
										if (fail === 1)
											return store
												.append([
													{ entityId: "W:a", facts: [{ type: "Woken" }] },
												])
												.pipe(
													Effect.andThen(Effect.fail(new Error("not yet"))),
												);
										if (fail === 0) return Effect.die(new Error("thrown"));
										return Effect.sync(() => {
											for (const f of facts)
												taken.push(`${f.entityId}@${f.seq}`);
										});
									},
								},
							],
							{ interval: "1 second" },
						);
						yield* store.append([
							{ entityId: "E:a", facts: [{ type: "Noted" }] },
						]);
						yield* Effect.promise(() => until(() => taken.length === 1));
						expect(handed.slice(0, 3)).toEqual([
							["E:a@1"],
							["E:a@1"],
							["E:a@1"],
						]);
						const [first = 0, second = 0, third = 0] = at;
						expect(second - first).toBeGreaterThanOrEqual(990);
						expect(third - second).toBeGreaterThanOrEqual(990);
						for (let n = 1; n <= 61; n += 1) {
							yield* store.append([
								{ entityId: `E:${n}`, facts: [{ type: "Noted" }] },
							]);
						}
						yield* Effect.promise(() => until(() => taken.length >= 62));
						expect(new Set(taken).size).toBe(62);
						yield* Effect.promise(() =>
							until(
								async () =>
									(await Effect.runPromise(store.load(feedOf("M.seen"))))
										.length > 0,
							),
						);
						const recorded = yield* store.load(feedOf("M.seen"));
						expect(recorded.map((fact) => fact.kind)).toEqual(["fed"]);
					}),
				),
			);
		},
		TEST_MS,
	);

	test(
		"a transaction of another database that ends while a reader from now is first fed hands it no fact stored before",
		async () => {
			await withTestDatabase((url) =>
				withTestDatabase(async (elsewhere) => {
					await onStore(url, () => Effect.void);
					const other = new pg.Client({ connectionString: elsewhere });
					const here = new pg.Client({ connectionString: url });
					await Promise.all([other.connect(), here.connect()]);
					try {
						await pauseSessions(here, "SELECT * FROM paused()");
						await here.query("SELECT pg_advisory_lock(1)");
						await other.query("BEGIN");
						await other.query("SELECT pg_current_xact_id()");
						await insert(here, "E:old", 1, "Noted");
						const handed: string[] = [];
						await onStore(
							url,
							(store) =>
								Effect.gen(function* () {
									yield* runFeeder(store, [
										{
											name: "M.now",
											kinds: ["Noted"],
											from: "now",
											take: (_, facts) =>
												Effect.sync(() => {
													for (const f of facts) handed.push(f.entityId);
												}),
										},
									]);
									yield* Effect.promise(() => reached(here));
									yield* Effect.promise(() => other.query("COMMIT"));
									yield* Effect.promise(() =>
										here.query("SELECT pg_advisory_unlock(1)"),
									);
									yield* Effect.promise(() =>
										until(
											async () =>
												(await Effect.runPromise(
													store.highest(feedOf("M.now")),
												)) > 0,
										),
									);
									yield* store.append([
										{ entityId: "E:new", facts: [{ type: "Noted" }] },
									]);
									yield* Effect.promise(() =>
										until(() => handed.includes("E:new")),
									);
								}),
							false,
						);
						expect(handed).toEqual(["E:new"]);
					} finally {
						await Promise.all([other.end(), here.end()]);
					}
				}),
			);
		},
		TEST_MS,
	);

	test(
		"a transaction begun while the sessions are read, and read as another database's, is waited for",
		async () => {
			await withTestDatabase(async (url) => {
				await onStore(url, () => Effect.void);
				const here = new pg.Client({ connectionString: url });
				const writer = new pg.Client({ connectionString: url });
				const running = new pg.Client({ connectionString: url });
				await Promise.all([
					here.connect(),
					writer.connect(),
					running.connect(),
				]);
				try {
					await pauseSessions(
						here,
						"SELECT 'elsewhere' AS datname, backend_xid FROM paused()",
					);
					await here.query("SELECT pg_advisory_lock(1)");
					await running.query("BEGIN");
					await running.query("SELECT pg_current_xact_id()");
					await insert(here, "E:before", 1, "Noted");
					await onStore(
						url,
						(store) =>
							Effect.promise(async () => {
								const first = Effect.runPromise(
									readFeed(store, FEED_START, ["Noted"]),
								);
								await reached(here);
								await writer.query("BEGIN");
								await insert(writer, "E:begun", 1, "Noted");
								await insert(here, "E:later", 1, "Noted");
								await here.query("SELECT pg_advisory_unlock(1)");
								const { facts, upTo } = await first;
								expect(facts.map((f) => f.entityId)).toEqual(["E:before"]);
								await writer.query("COMMIT");
								const next = await Effect.runPromise(
									readFeed(store, upTo, ["Noted"]),
								);
								expect(next.facts.map((f) => f.entityId)).toEqual([
									"E:begun",
									"E:later",
								]);
							}),
						false,
					);
				} finally {
					await Promise.all([here.end(), writer.end(), running.end()]);
				}
			});
		},
		TEST_MS,
	);

	test(
		"a read of it inside a transaction is refused",
		async () => {
			await withTestDatabase((url) =>
				onStore(url, (store) =>
					Effect.gen(function* () {
						const exit = yield* Effect.exit(
							store.sql.withTransaction(readFeed(store, FEED_START, ["Noted"])),
						);
						expect(String(exit)).toContain("never inside one");
					}),
				),
			);
		},
		TEST_MS,
	);

	test(
		"a transaction open in another database holds nothing; one open in this database holds the feed, named in one line, until it ends",
		async () => {
			await withTestDatabase((url) =>
				withTestDatabase(async (elsewhere) => {
					await onStore(url, () => Effect.void);
					const other = new pg.Client({ connectionString: elsewhere });
					const open = new pg.Client({ connectionString: url });
					const later = new pg.Client({ connectionString: url });
					await Promise.all([other.connect(), open.connect(), later.connect()]);
					const printed: string[] = [];
					const spy = vi.spyOn(console, "error").mockImplementation((line) => {
						printed.push(String(line));
					});
					try {
						await other.query("CREATE TABLE t (n int)");
						await other.query("BEGIN");
						await other.query("INSERT INTO t VALUES (1)");
						await insert(later, "E:a", 1, "Noted");
						await onStore(
							url,
							(store) =>
								Effect.promise(() =>
									until(async () => {
										const { facts } = await Effect.runPromise(
											readFeed(store, FEED_START, ["Noted"]),
										);
										return facts.some(({ entityId }) => entityId === "E:a");
									}),
								),
							false,
						);
						await open.query("BEGIN");
						await insert(open, "E:b", 1, "Noted");
						const { rows } = await open.query(
							"SELECT (pg_current_xact_id()::text::bigint % 4294967296)::text AS xid",
						);
						await insert(later, "E:c", 1, "Noted");
						const taken: string[] = [];
						await onStore(
							url,
							(store) =>
								Effect.gen(function* () {
									yield* runFeeder(
										store,
										[
											{
												name: "M.held",
												kinds: ["Noted"],
												from: "start",
												take: (_, facts) =>
													Effect.sync(() => {
														for (const f of facts) taken.push(f.entityId);
													}),
											},
										],
										{ interval: "200 millis" },
									);
									yield* Effect.promise(() =>
										until(() =>
											printed.some((line) =>
												line.includes(`transaction ${rows[0].xid} `),
											),
										),
									);
									expect(taken).toEqual(["E:a"]);
									yield* Effect.promise(() => open.query("COMMIT"));
									yield* Effect.promise(() => until(() => taken.length === 3));
									expect(taken.slice(1).sort()).toEqual(["E:b", "E:c"]);
								}),
							false,
						);
						expect(printed).toHaveLength(1);
					} finally {
						spy.mockRestore();
						await other.query("ROLLBACK");
						await Promise.all([other.end(), open.end(), later.end()]);
					}
				}),
			);
		},
		TEST_MS,
	);
});
