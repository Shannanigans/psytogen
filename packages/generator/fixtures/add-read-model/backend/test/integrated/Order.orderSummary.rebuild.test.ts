import {
	type Fact,
	type PostgresStore,
	postgresStore,
	rebuildReadModel,
} from "@psytogen/flow";
import { Effect, type Scope } from "effect";
import { describe, expect, test } from "vitest";
import * as entity from "../../src/modules/Order/facts.ts";
import * as readModel from "../../src/modules/Order/readModels/orderSummary.ts";
import * as registered from "../../src/modules/Order/registration.ts";
import { next } from "../../src/modules/Order/repository.ts";
import { sampleFacts } from "../../src/modules/Order/samples.ts";
import { initial } from "../../src/modules/Order/state.ts";
import { projected } from "../../src/providers/offers/offers.ts";
import { withTestDatabase } from "../database.ts";

type Sql = PostgresStore["sql"];

const entry = registered.rebuilds.orderSummary;
if (entry === undefined) throw new Error("no rebuild entry orderSummary");

const created = (id: string) => sampleFacts(id);

const EACH = sampleFacts("one").length;

const LATER = sampleFacts("c").length + 1;

const KIND = sampleFacts("x")[0]?.type ?? "";

function withStore(
	url: string,
	use: (store: PostgresStore) => Effect.Effect<void, unknown, Scope.Scope>,
	project = true,
): Promise<void> {
	return Effect.runPromise(
		Effect.scoped(
			Effect.gen(function* () {
				const store = yield* postgresStore(url);
				yield* use(
					project ? projected(store, [registered.registration]) : store,
				);
			}),
		),
	);
}

const rows = (sql: Sql) =>
	sql<{
		id: string;
		seq: number;
		state: unknown;
	}>`SELECT id, seq, state FROM "order_summary" ORDER BY id`;

const writtenRows = (sql: Sql, like: object | undefined) =>
	sql<{
		[column: string]: unknown;
	}>`SELECT * FROM "order_summary" ORDER BY id`.pipe(
		Effect.map((all) =>
			like === undefined
				? []
				: all.map((each) =>
						Object.fromEntries(Object.keys(like).map((k) => [k, each[k]])),
					),
		),
	);

function counting(sql: Sql, facts: ReadonlyArray<Fact>) {
	return Effect.gen(function* () {
		const by = new Map<string, { seq: number; count: number }>();
		for (const f of facts) {
			by.set(f.entityId, {
				seq: f.seq,
				count: (by.get(f.entityId)?.count ?? 0) + 1,
			});
		}
		for (const [id, h] of by) yield* count(sql, id, h.seq, h.count);
		return by.size;
	});
}

const count = (sql: Sql, id: string, seq: number, n: number) =>
	sql`INSERT INTO "order_summary" ${sql.insert({ ...readModel.row({ id, seq, state: initial }), state: sql.json({ count: n }) })} ON CONFLICT (id) DO UPDATE SET seq = EXCLUDED.seq, state = EXCLUDED.state WHERE "order_summary".seq < EXCLUDED.seq`;

const countInline = (sql: Sql) => (written: ReadonlyArray<Fact>) =>
	Effect.forEach(
		written,
		(fact) =>
			Effect.gen(function* () {
				const [held] = yield* sql<{
					state: { count: number };
				}>`SELECT state FROM "order_summary" WHERE id = ${fact.entityId}`;
				yield* count(
					sql,
					fact.entityId,
					fact.seq,
					(held?.state.count ?? 0) + 1,
				);
			}),
		{ discard: true },
	);

describe("the rebuild of orderSummary, on Postgres", () => {
	test("after a changed fold, every row equals a fresh fold of its facts", async () => {
		await withTestDatabase((url) =>
			withStore(url, (store) =>
				Effect.gen(function* () {
					for (const id of ["a", "b", "c", "d", "e"]) {
						yield* store.append([
							{
								entityId: entity.entityId(id),
								facts: created(id),
								versions: entity.versions,
							},
						]);
						yield* store.append([
							{
								entityId: entity.entityId(id),
								facts: created(id),
								versions: entity.versions,
							},
						]);
					}
					yield* store.sql`UPDATE "order_summary" SET state = ${store.sql.json({ old: true })}`;
					const done = yield* rebuildReadModel(store, entry, 2);
					expect(done).toEqual({
						entities: 5,
						batches: 3,
						deleted: 5,
						written: 5,
					});
					const fresh = [];
					for (const id of ["a", "b", "c", "d", "e"]) {
						const held = (yield* store.load(entity.entityId(id))).reduce(
							next,
							undefined,
						);
						if (held !== undefined) fresh.push(readModel.row(held));
					}
					expect(yield* writtenRows(store.sql, fresh[0])).toEqual(fresh);
				}),
			),
		);
	});

	test("the drafted order leaves a row folded from one fact under a live append; the locked batch does not", async () => {
		await withTestDatabase((url) =>
			withStore(
				url,
				(store) =>
					Effect.gen(function* () {
						const sql = store.sql;
						const live = { inline: [countInline(sql)] };
						yield* store.append(
							[
								{
									entityId: entity.entityId("one"),
									facts: created("one"),
									versions: entity.versions,
								},
							],
							live,
						);
						yield* store.append(
							[
								{
									entityId: entity.entityId("one"),
									facts: created("one"),
									versions: entity.versions,
								},
							],
							live,
						);
						yield* sql`DELETE FROM "order_summary"`;
						yield* store.append(
							[
								{
									entityId: entity.entityId("one"),
									facts: created("one"),
									versions: entity.versions,
								},
							],
							live,
						);
						yield* counting(sql, yield* store.load(entity.entityId("one")));
						expect(yield* rows(sql)).toEqual([
							{
								id: entity.entityId("one"),
								seq: EACH * 3,
								state: { count: EACH },
							},
						]);
						let inside!: () => void;
						const entered = new Promise<void>((r) => {
							inside = r;
						});
						let release!: () => void;
						const held = new Promise<void>((r) => {
							release = r;
						});
						const gated = {
							...entry,
							refold: (s: Sql, facts: ReadonlyArray<Fact>) =>
								Effect.gen(function* () {
									inside();
									yield* Effect.promise(() => held);
									return yield* counting(s, facts);
								}),
						};
						const other = yield* postgresStore(url);
						yield* Effect.promise(async () => {
							const running = Effect.runPromise(rebuildReadModel(other, gated));
							await entered;
							const appending = Effect.runPromise(
								store.append(
									[
										{
											entityId: entity.entityId("one"),
											facts: created("one"),
											versions: entity.versions,
										},
									],
									live,
								),
							);
							await new Promise((r) => setTimeout(r, 300));
							release();
							await running;
							await appending;
						});
						expect(yield* rows(sql)).toEqual([
							{
								id: entity.entityId("one"),
								seq: EACH * 4,
								state: { count: EACH * 4 },
							},
						]);
					}),
				false,
			),
		);
	});

	test("a rebuild beside live appends never moves a row's seq back, and ends equal to a fresh fold", async () => {
		await withTestDatabase((url) =>
			withStore(url, (store) =>
				Effect.gen(function* () {
					const ids = Array.from({ length: 30 }, (_, i) => `e${i}`);
					for (const id of ids) {
						yield* store.append([
							{
								entityId: entity.entityId(id),
								facts: created(id),
								versions: entity.versions,
							},
						]);
					}
					const other = yield* postgresStore(url);
					const seen = new Map<string, number>();
					let backwards = 0;
					yield* Effect.promise(async () => {
						let appending = true;
						const appends = (async () => {
							for (let k = 0; k < 4; k++) {
								for (const id of ids) {
									await Effect.runPromise(
										store.append([
											{
												entityId: entity.entityId(id),
												facts: created(id),
												versions: entity.versions,
											},
										]),
									);
								}
							}
							appending = false;
						})();
						const watch = (async () => {
							while (appending) {
								for (const r of await Effect.runPromise(rows(store.sql))) {
									if (r.seq < (seen.get(r.id) ?? 0)) backwards++;
									seen.set(r.id, r.seq);
								}
							}
						})();
						for (let k = 0; k < 3; k++) {
							await Effect.runPromise(rebuildReadModel(other, entry, 7));
						}
						await appends;
						await watch;
					});
					expect(backwards).toBe(0);
					const fresh = [];
					for (const id of [...ids].sort()) {
						const held = (yield* store.load(entity.entityId(id))).reduce(
							next,
							undefined,
						);
						if (held !== undefined) fresh.push(readModel.row(held));
					}
					expect(yield* writtenRows(store.sql, fresh[0])).toEqual(fresh);
				}),
			),
		);
	});

	test("a fact of the module's kinds that no longer parses stops the rebuild: its batch rolled back, the batches before it kept", async () => {
		await withTestDatabase((url) =>
			withStore(url, (store) =>
				Effect.gen(function* () {
					for (const id of ["a", "b", "c", "d"]) {
						yield* store.append([
							{
								entityId: entity.entityId(id),
								facts: created(id),
								versions: entity.versions,
							},
						]);
					}
					yield* store.sql`UPDATE "order_summary" SET state = ${store.sql.json({ old: true })}`;
					const c = entity.entityId("c");
					yield* store.sql`INSERT INTO facts (entity_id, seq, kind, payload) VALUES (${c}, ${LATER}, ${KIND}, ${store.sql.json({ type: KIND })})`;
					const exit = yield* Effect.exit(rebuildReadModel(store, entry, 2));
					expect(exit._tag).toBe("Failure");
					expect(String(exit)).toContain(
						`fact ${LATER} of ${c}, a ${KIND}, does not parse`,
					);
					const fold = (id: string) =>
						store
							.load(entity.entityId(id))
							.pipe(Effect.map((facts) => facts.reduce(next, undefined)));
					const left = (yield* rows(store.sql)).map((r) => [r.id, r.state]);
					expect(left).toEqual([
						[entity.entityId("a"), (yield* fold("a"))?.state],
						[entity.entityId("b"), (yield* fold("b"))?.state],
						[entity.entityId("c"), { old: true }],
						[entity.entityId("d"), { old: true }],
					]);
				}),
			),
		);
	});
});
