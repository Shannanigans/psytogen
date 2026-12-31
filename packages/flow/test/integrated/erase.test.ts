import { Deferred, Effect, Fiber, Option, Schema, type Scope } from "effect";
import { expect, test } from "vitest";
import {
	backfillPeople,
	eraseStream,
	type PostgresStore,
	type Projection,
	postgresStore,
	type ReadModelRebuild,
	readFact,
	type Fact as Stored,
} from "../../src/index.js";
import { marksOf, person, personal } from "../../src/personal.js";
import { withTestDatabase } from "../database.js";

const { Array: List, Int, Literal, NullOr, Struct, Union } = Schema;
const who = person(Schema.String);
const Placed = Struct({
	type: Literal("Placed"),
	customer: who,
	address: personal(NullOr(Schema.String)),
	quantity: Int,
});
const Noted = Struct({ type: Literal("Noted"), note: personal(Schema.String) });
const Commented = Struct({
	type: Literal("Commented"),
	comments: List(Struct({ by: who, text: personal(Schema.String) })),
});
const Counted = Struct({ type: Literal("Counted"), n: Int });
const Fact = Union([Placed, Noted, Commented, Counted]);
type Fact = typeof Fact.Type;

const versions = { Placed: 2, Noted: 1, Commented: 1, Counted: 1 };
const FACTS = {
	Fact,
	marks: marksOf(Fact),
	versions,
	upcast: {
		"Placed@1": (old: { readonly where: string }) => {
			const { where, ...rest } = old;
			return { ...rest, address: where };
		},
	},
};

interface Row {
	readonly id: string;
	readonly seq: number;
	readonly state: { readonly texts: ReadonlyArray<string>; readonly n: number };
}

const next = (row: Row | undefined, fact: Stored): Row | undefined => {
	const read = readFact(fact, Fact, FACTS);
	if (read === undefined) return row;
	const { texts, n } = row?.state ?? { texts: [], n: 0 };
	const said =
		read.type === "Placed"
			? [read.address ?? ""]
			: read.type === "Noted"
				? [read.note]
				: read.type === "Commented"
					? read.comments.map(({ text }) => text)
					: [];
	return {
		id: fact.entityId,
		seq: fact.seq,
		state: {
			texts: [...texts, ...said.filter((text) => text !== "")],
			n: n + (read.type === "Counted" ? read.n : 0),
		},
	};
};

type Sql = PostgresStore["sql"];

const save = (sql: Sql, table: string, row: Row) =>
	sql`INSERT INTO ${sql(table)} ${sql.insert({ ...row, state: sql.json(row.state) })}
		ON CONFLICT (id) DO UPDATE SET seq = EXCLUDED.seq, state = EXCLUDED.state
		WHERE ${sql(table)}.seq < EXCLUDED.seq`;

const kept = (sql: Sql, table: string, id: string) =>
	Effect.map(
		sql<Row>`SELECT id, seq, state FROM ${sql(table)} WHERE id = ${id}`,
		([row]) => row,
	);

const project =
	(sql: Sql): Projection =>
	(written) =>
		Effect.forEach(
			written,
			(fact) =>
				Effect.gen(function* () {
					const row = next(yield* kept(sql, "order_view", fact.entityId), fact);
					if (row !== undefined) yield* save(sql, "order_view", row);
				}),
			{ discard: true },
		);

const resumed = (
	store: PostgresStore,
	id: string,
	held: Effect.Effect<unknown> = Effect.void,
	table = "order_snapshot",
) =>
	store.sql.withTransaction(
		Effect.gen(function* () {
			const saved = yield* kept(store.sql, table, id);
			const row = (yield* store.load(id, { after: saved?.seq })).reduce(
				next,
				saved,
			);
			yield* held;
			if (row !== undefined) yield* save(store.sql, table, row);
		}),
	);

const model = (
	table: string,
	refold?: ReadModelRebuild["refold"],
): ReadModelRebuild => ({
	readModel: { name: table, module: "Order", kept: [], tables: [table] },
	kinds: Object.keys(versions),
	clear: (sql, ids) =>
		sql`DELETE FROM ${sql(table)} WHERE ${sql.in("id", ids)}`,
	refold,
});

const refoldView: ReadModelRebuild["refold"] = (sql, facts) => {
	const row = facts.reduce(next, undefined);
	return row === undefined
		? Effect.succeed(0)
		: Effect.as(save(sql, "order_view", row), 1);
};

const REBUILDS = [
	model("order_view", refoldView),
	model("order_snapshot"),
	model("order_shelf"),
];

const ADMIN = { by: "user:admin" } as const;

const onOrders = (
	use: (
		store: PostgresStore,
		url: string,
	) => Effect.Effect<void, unknown, Scope.Scope>,
	rebuilds = REBUILDS,
) =>
	withTestDatabase((url) =>
		Effect.runPromise(
			Effect.scoped(
				Effect.gen(function* () {
					const store = yield* postgresStore(url, {
						facts: [FACTS],
						rebuilds,
					});
					yield* store.setup;
					for (const { readModel } of REBUILDS) {
						yield* store.sql`CREATE TABLE ${store.sql(readModel.name)}
							(id text PRIMARY KEY, seq int NOT NULL, state jsonb NOT NULL)`;
					}
					yield* use(store, url);
				}),
			),
		),
	);

const add = (
	store: PostgresStore,
	entityId: string,
	facts: ReadonlyArray<Fact>,
) =>
	store.append([{ entityId, facts, versions }], {
		inline: [project(store.sql)],
	});

const people = (store: PostgresStore, id: string) =>
	Effect.map(
		store.sql<{
			readonly person: string;
			readonly holds: boolean;
		}>`SELECT person, holds FROM person_streams WHERE entity_id = ${id} ORDER BY person`,
		(rows) => rows.map((row) => `${row.person} ${row.holds}`),
	);

const everything = (store: PostgresStore, id: string) =>
	store.sql<{
		readonly seq: number;
		readonly kind: string;
		readonly payload: object;
		readonly version: number;
		readonly at: string;
		readonly erased: boolean;
	}>`SELECT seq, kind, payload, version, erased_at IS NOT NULL AS erased,
		concat_ws(' ', tx, id, recorded_at) AS at FROM facts WHERE entity_id = ${id} ORDER BY seq`;

test("one person's text leaves a stream they share, over pages and from an older version, every fact in its place and read by its schema, the read models without it; a second run changes nothing", () =>
	onOrders((store) =>
		Effect.gen(function* () {
			const id = "Order:1";
			yield* store.append([
				{
					entityId: id,
					facts: [
						{ type: "Placed", customer: "ada", where: "ada-road", quantity: 3 },
					],
				},
			]);
			yield* add(store, id, [
				{ type: "Noted", note: "ada-note" },
				{
					type: "Commented",
					comments: [
						{ by: "ada", text: "ada-says" },
						{ by: "bob", text: "bob-says" },
					],
				},
				...Array.from(
					{ length: 1_100 },
					(): Fact => ({
						type: "Noted",
						note: "ada-again",
					}),
				),
				{ type: "Counted", n: 7 },
			]);
			yield* resumed(store, id);
			const before = yield* everything(store, id);

			const bob = { person: "bob", ...ADMIN };
			expect(yield* eraseStream(store, id, bob)).toEqual({ emptied: 1 });
			expect(yield* people(store, id)).toEqual([
				" true",
				"ada true",
				"bob false",
			]);
			expect(JSON.stringify(yield* everything(store, id))).toContain(
				'{"by":"ada","text":"ada-says"},{"by":"bob","text":""}',
			);

			const ada = { person: "ada", ...ADMIN };
			expect(yield* eraseStream(store, id, ada)).toEqual({
				emptied: 1_103,
			});
			expect(yield* people(store, id)).toEqual([
				" false",
				"ada false",
				"bob false",
			]);
			const after = yield* everything(store, id);
			expect(JSON.stringify(after)).not.toMatch(/(ada|bob)-/);
			expect(after.slice(0, before.length)).toEqual(
				before.map((fact, i) =>
					fact.kind === "Counted"
						? fact
						: { ...after[i], seq: fact.seq, kind: fact.kind, at: fact.at },
				),
			);
			expect(after[0]).toMatchObject({
				payload: { customer: "ada", address: null, quantity: 3 },
				version: 2,
				erased: true,
			});
			expect(after.slice(-3)).toMatchObject([
				{ payload: { n: 7 }, erased: false },
				{ kind: "person_erased", payload: { person: "bob", ...ADMIN } },
				{ kind: "person_erased", payload: { person: "ada", ...ADMIN } },
			]);

			const folded = (yield* store.load(id)).reduce(next, undefined);
			expect(folded?.state).toEqual({ texts: [], n: 7 });
			expect(yield* kept(store.sql, "order_view", id)).toEqual(folded);
			expect(yield* kept(store.sql, "order_snapshot", id)).toBeUndefined();

			expect(yield* eraseStream(store, id, ada)).toEqual({ emptied: 0 });
			expect(yield* everything(store, id)).toEqual(after);
		}),
	));

test("refused in words where a kind is not backfilled, and on a flow; nothing for a person the stream does not name", () =>
	onOrders((store) =>
		Effect.gen(function* () {
			yield* add(store, "Order:1", [{ type: "Noted", note: "whose" }]);
			const ada = { person: "ada", ...ADMIN };
			expect(yield* eraseStream(store, "Order:1", ada)).toEqual({
				emptied: 0,
			});
			yield* store.append([
				{
					entityId: "waits:1",
					facts: [{ type: "flow_started", flow: "waits", version: "1" }],
					after: 0,
				},
			]);
			const onFlow = yield* Effect.flip(eraseStream(store, "waits:1", ada));
			expect(onFlow.message).toContain(
				"waits:1 is not erased: the store was opened without ",
			);

			yield* store.sql`DELETE FROM person_marks WHERE kind = 'Noted'`;
			const due = yield* Effect.flip(eraseStream(store, "Order:1", ada));
			expect(due.message).toMatch(/facts of Noted .* run psytogen backfill/);
			expect((yield* everything(store, "Order:1")).length).toBe(1);
		}),
	));

const ADDRESSED: ReadonlyArray<Fact> = [
	{ type: "Placed", customer: "ada", address: "ada-road", quantity: 1 },
];

test("while an erasure is open an append to its stream waits and lands above it, and one to another stream writes the same read model", () => {
	const reached = Deferred.makeUnsafe<void>();
	const go = Deferred.makeUnsafe<void>();
	return onOrders(
		(store) =>
			Effect.gen(function* () {
				yield* add(store, "Order:1", ADDRESSED);
				const erasing = yield* Effect.forkChild(
					eraseStream(store, "Order:1", { person: "ada", ...ADMIN }),
				);
				yield* Deferred.await(reached);
				yield* add(store, "Order:2", [{ type: "Counted", n: 1 }]);
				const same = yield* Effect.forkChild(
					add(store, "Order:1", [{ type: "Counted", n: 1 }]),
				);
				yield* Effect.sleep("200 millis");
				expect(same.pollUnsafe()).toBeUndefined();
				yield* Deferred.succeed(go, undefined);
				expect(yield* Fiber.join(erasing)).toEqual({ emptied: 1 });
				expect((yield* Fiber.join(same)).map(({ seq }) => seq)).toEqual([3]);
			}),
		[
			model("order_view", (sql, facts) =>
				Effect.gen(function* () {
					const wrote = yield* refoldView(sql, facts);
					yield* Deferred.succeed(reached, undefined);
					yield* Deferred.await(go);
					return wrote;
				}),
			),
		],
	);
});

test("a follower that read the text before an erasure and writes the first row beside its fold leaves none of it", () => {
	let follow: (() => Promise<unknown>) | undefined;
	return onOrders(
		(store) =>
			Effect.gen(function* () {
				yield* store.append([
					{ entityId: "Order:1", facts: ADDRESSED, versions },
				]);
				const read = (yield* store.load("Order:1")).reduce(next, undefined);
				follow = () =>
					Effect.runPromise(save(store.sql, "order_view", read as Row));
				yield* eraseStream(store, "Order:1", { person: "ada", ...ADMIN });
				expect(follow).toBeUndefined();
				expect(
					(yield* kept(store.sql, "order_view", "Order:1"))?.state,
				).toEqual({ texts: [], n: 0 });
			}),
		[
			model("order_view", (sql, facts) =>
				Effect.gen(function* () {
					const writes = follow;
					follow = undefined;
					if (writes !== undefined) yield* Effect.promise(writes);
					return yield* refoldView(sql, facts);
				}),
			),
		],
	);
});

test("an erasure beside a backfill that has read its text and not yet kept whose it is leaves nobody holding", () =>
	onOrders((store) =>
		Effect.gen(function* () {
			yield* add(store, "Order:1", ADDRESSED);
			yield* add(store, "Order:2", ADDRESSED);
			const locked = yield* Deferred.make<void>();
			const go = yield* Deferred.make<void>();
			const holding = yield* Effect.forkChild(
				store.sql.withTransaction(
					Effect.gen(function* () {
						yield* store.sql`SELECT 1 FROM person_streams WHERE entity_id = 'Order:1' FOR UPDATE`;
						yield* Deferred.succeed(locked, undefined);
						yield* Deferred.await(go);
					}),
				),
			);
			yield* Deferred.await(locked);
			const filling = yield* Effect.forkChild(
				backfillPeople(store, { facts: [FACTS], flows: [] }),
			);
			yield* Effect.sleep("200 millis");
			const erasing = yield* Effect.forkChild(
				eraseStream(store, "Order:2", { person: "ada", ...ADMIN }),
			);
			yield* Effect.sleep("200 millis");
			yield* Deferred.succeed(go, undefined);
			yield* Fiber.join(holding);
			yield* Fiber.join(filling);
			expect(yield* Fiber.join(erasing)).toEqual({ emptied: 1 });
			expect(yield* people(store, "Order:2")).toEqual(["ada false"]);
		}),
	));

test("a reader that read the text before an erasure and saves its snapshot after leaves none of it", () =>
	onOrders((store) =>
		Effect.gen(function* () {
			yield* add(store, "Order:1", [
				{ type: "Placed", customer: "ada", address: "ada-road", quantity: 1 },
			]);
			const read = yield* Deferred.make<void>();
			const go = yield* Deferred.make<void>();
			const reading = yield* Effect.forkChild(
				resumed(
					store,
					"Order:1",
					Effect.andThen(Deferred.succeed(read, undefined), Deferred.await(go)),
				),
			);
			yield* Deferred.await(read);
			const erasing = yield* Effect.forkChild(
				eraseStream(store, "Order:1", { person: "ada", ...ADMIN }),
			);
			yield* Effect.sleep("200 millis");
			yield* Deferred.succeed(go, undefined);
			yield* Fiber.join(reading);
			yield* Fiber.join(erasing);
			expect(
				yield* kept(store.sql, "order_snapshot", "Order:1"),
			).toBeUndefined();
		}),
	));

test("a transaction that read a snapshot and then appends to its stream, beside an erasure of it, lands, and what it wrote is still held", () =>
	onOrders((store) =>
		Effect.gen(function* () {
			yield* add(store, "Order:1", ADDRESSED);
			const ada = { person: "ada", ...ADMIN };
			const read = yield* Deferred.make<void>();
			const go = yield* Deferred.make<void>();
			const writing = yield* Effect.forkChild(
				store.sql.withTransaction(
					Effect.gen(function* () {
						yield* resumed(store, "Order:1");
						yield* Deferred.succeed(read, undefined);
						yield* Deferred.await(go);
						return yield* add(store, "Order:1", [
							{ type: "Commented", comments: [{ by: "ada", text: "late" }] },
						]);
					}),
				),
			);
			yield* Deferred.await(read);
			const erasing = yield* Effect.forkChild(
				eraseStream(store, "Order:1", ada),
			);
			yield* Effect.sleep("200 millis");
			yield* Deferred.succeed(go, undefined);
			expect((yield* Fiber.join(writing)).map(({ seq }) => seq)).toEqual([3]);
			expect(yield* Fiber.join(erasing)).toEqual({ emptied: 1 });
			expect(
				yield* kept(store.sql, "order_snapshot", "Order:1"),
			).toBeUndefined();
			expect(yield* people(store, "Order:1")).toEqual(["ada true"]);
			expect(yield* eraseStream(store, "Order:1", ada)).toEqual({ emptied: 1 });
			expect(yield* people(store, "Order:1")).toEqual(["ada false"]);
		}),
	));

test("while erasures wait for a snapshot's reader appends to its stream land; one stopped there leaves the stream held though the one before it ends, and the next finishes it with no record of its own", () =>
	onOrders((store) =>
		Effect.gen(function* () {
			const id = "Order:1";
			const late: Fact = {
				type: "Commented",
				comments: [{ by: "ada", text: "late" }],
			};
			const lands = (fact: Fact) =>
				Effect.gen(function* () {
					const adding = yield* Effect.forkChild(add(store, id, [fact]));
					const landed = yield* Effect.timeoutOption(
						Fiber.join(adding),
						"2 seconds",
					);
					return Option.isSome(landed);
				});
			const erasing = Effect.gen(function* () {
				const erasure = yield* Effect.forkChild(
					eraseStream(store, id, { person: "ada", ...ADMIN }),
				);
				yield* Effect.sleep("200 millis");
				return erasure;
			});
			yield* add(store, id, ADDRESSED);
			const read = yield* Deferred.make<void>();
			const go = yield* Deferred.make<void>();
			const reading = yield* Effect.forkChild(
				resumed(
					store,
					id,
					Effect.andThen(Deferred.succeed(read, undefined), Deferred.await(go)),
				),
			);
			yield* Deferred.await(read);
			const first = yield* erasing;
			const landed = yield* lands(late);
			if (!landed) yield* Deferred.succeed(go, undefined);
			expect(landed).toBe(true);
			const stopped = yield* erasing;
			expect(yield* lands({ type: "Counted", n: 1 })).toBe(true);
			yield* Fiber.interrupt(stopped);
			yield* Deferred.succeed(go, undefined);
			yield* Fiber.join(reading);
			expect(yield* Fiber.join(first)).toEqual({ emptied: 1 });
			expect(yield* people(store, id)).toEqual(["ada true"]);

			yield* resumed(store, id);
			expect(yield* Fiber.join(yield* erasing)).toEqual({ emptied: 0 });
			expect(yield* kept(store.sql, "order_snapshot", id)).toBeUndefined();
			expect(yield* people(store, id)).toEqual(["ada false"]);
			expect((yield* everything(store, id)).map(({ kind }) => kind)).toEqual([
				"Placed",
				"person_erased",
				"Commented",
				"person_erased",
				"Counted",
			]);
		}),
	));

test("erasures of two streams, their read models listed in either order, raced by appends to both, readers and a backfill, all end, and leave no text, no row behind its facts and nobody's text unlisted", () =>
	onOrders((store, url) =>
		Effect.gen(function* () {
			const reversed = yield* postgresStore(url, {
				facts: [FACTS],
				rebuilds: [...REBUILDS].reverse(),
			});
			yield* Effect.forEach(
				Array.from({ length: 30 }, (_, n) => n),
				(n) =>
					Effect.gen(function* () {
						const ids = [`Order:${n}-a`, `Order:${n}-b`] as const;
						const both = (facts: ReadonlyArray<Fact>) =>
							store.append(
								ids.map((entityId) => ({ entityId, facts, versions })),
								{ inline: [project(store.sql)] },
							);
						yield* both(ADDRESSED);
						const ada = { person: "ada", ...ADMIN };
						yield* Effect.all(
							[
								both([{ type: "Counted", n: 1 }]),
								eraseStream(store, ids[0], ada),
								resumed(store, ids[0]),
								resumed(store, ids[1], Effect.void, "order_shelf"),
								backfillPeople(store, { facts: [FACTS], flows: [] }),
								eraseStream(reversed, ids[1], ada),
								both([
									{
										type: "Commented",
										comments: [{ by: "ada", text: "late" }],
									},
								]),
							],
							{ concurrency: "unbounded" },
						);
						for (const id of ids) {
							const facts = JSON.stringify(yield* everything(store, id));
							expect(facts).not.toContain("ada-road");
							expect(yield* people(store, id)).toEqual([
								`ada ${facts.includes("late")}`,
							]);
							const folded = (yield* store.load(id)).reduce(next, undefined);
							expect(folded?.state.n).toBe(1);
							expect(yield* kept(store.sql, "order_view", id)).toEqual(folded);
							for (const table of ["order_snapshot", "order_shelf"]) {
								const row = yield* kept(store.sql, table, id);
								expect(JSON.stringify(row ?? "")).not.toContain("ada-road");
							}
						}
					}),
				{ concurrency: 2, discard: true },
			);
		}),
	));

test("a person is one person in either form, a bare id or a party's: whichever the facts hold and the erasure is given, nothing of theirs is left", () =>
	onOrders((store) =>
		Effect.gen(function* () {
			const given = ["ada", "user:ada"];
			for (const [n, person] of given.entries()) {
				const id = `Order:${n}`;
				yield* add(store, id, [
					{ type: "Placed", customer: "user:ada", address: "x", quantity: 1 },
					{ type: "Noted", note: "x" },
					{
						type: "Commented",
						comments: [
							{ by: "ada", text: "x" },
							{ by: "agent:ada", text: "kept" },
						],
					},
				]);
				const rows = [" true", "ada true", "agent:ada true"];
				expect(yield* people(store, id)).toEqual(rows);
				expect(yield* eraseStream(store, id, { person, ...ADMIN })).toEqual({
					emptied: 3,
				});
				expect(yield* people(store, id)).toEqual([
					" false",
					"ada false",
					"agent:ada true",
				]);
				const { state } = (yield* kept(store.sql, "order_view", id)) as Row;
				expect(state.texts).toEqual(["kept"]);
			}
		}),
	));
