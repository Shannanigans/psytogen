// The read model orderView of module Order, kept inline, on Postgres, on a
// database of its own that the test helper migrated as `pnpm db:deploy`
// migrates one (its table among the migrations): the row lands with the
// append that writes the fact; an append whose transaction fails leaves
// neither the fact nor the row; a row is never moved back to an older `seq`.
// Its child table `order_view_line`: the child rows land with the root's, in
// the same transaction, replaced wholesale as the root moves; an append that
// fails leaves neither root nor child; a root row that does not move forward
// leaves its children as they are; each child's key is its fact's line, so a
// second fold from the facts writes the same rows, and the rebuild leaves
// root and child rows equal to a fresh fold, its delete taking the children by
// the cascade.

import {
	type PostgresStore,
	postgresStore,
	rebuildReadModel,
} from "@psytogen/flow";
import { Effect } from "effect";
import { describe, expect, test } from "vitest";
import { decide } from "../../src/modules/Order/decide.ts";
import * as entity from "../../src/modules/Order/facts.ts";
import * as registered from "../../src/modules/Order/registration.ts";
import { initial } from "../../src/modules/Order/state.ts";
import { projected } from "../../src/providers/offers/offers.ts";
import { withTestDatabase } from "../database.ts";

/** The read model's table, as its model maps it. */
const TABLE = "order_view";

/** Its child table. */
const LINES = "order_view_line";

/** A line of the order, as the fact that adds it carries it. */
const line = (id: string, quantity: number) => ({
	type: "OrderLineAdded",
	line: id,
	sku: `sku-${id}`,
	quantity,
});

const created = decide(initial, { type: "create", id: "one" });

/** `use` given the worker's store on `url`: the module's inline projections, as its registration hands them to the worker, inside each append. */
function withStore(
	url: string,
	use: (store: PostgresStore) => Effect.Effect<void, unknown>,
): Promise<void> {
	return Effect.runPromise(
		Effect.scoped(
			Effect.gen(function* () {
				yield* use(
					projected(yield* postgresStore(url), [registered.registration]),
				);
			}),
		),
	);
}

describe("orderView, kept inline, on Postgres", () => {
	test("the row lands with the append that writes the fact", async () => {
		await withTestDatabase((url) =>
			withStore(url, (store) =>
				Effect.gen(function* () {
					yield* store.append([
						{
							entityId: entity.entityId("one"),
							facts: created,
							versions: entity.versions,
						},
					]);
					const rows =
						yield* store.sql`SELECT id, seq, state FROM ${store.sql(TABLE)}`;
					expect(rows).toEqual([
						{
							id: entity.entityId("one"),
							seq: 1,
							state: { id: "one", lines: [] },
						},
					]);
				}),
			),
		);
	});

	test("an append whose transaction fails leaves neither the fact nor the row", async () => {
		await withTestDatabase((url) =>
			withStore(url, (store) =>
				Effect.gen(function* () {
					const exit = yield* Effect.exit(
						store.append(
							[
								{
									entityId: entity.entityId("one"),
									facts: created,
									versions: entity.versions,
								},
							],
							{ inline: [() => Effect.fail("planted")] },
						),
					);
					expect(exit._tag).toBe("Failure");
					expect(yield* store.load(entity.entityId("one"))).toEqual([]);
					expect(yield* store.sql`SELECT id FROM ${store.sql(TABLE)}`).toEqual(
						[],
					);
				}),
			),
		);
	});

	test("a row is never moved back to an older seq", async () => {
		await withTestDatabase((url) =>
			withStore(url, (store) =>
				Effect.gen(function* () {
					yield* store.append([
						{
							entityId: entity.entityId("one"),
							facts: created,
							versions: entity.versions,
						},
					]);
					yield* store.sql`UPDATE ${store.sql(TABLE)} SET seq = 5 WHERE id = ${entity.entityId("one")}`;
					yield* store.append([
						{
							entityId: entity.entityId("one"),
							facts: created,
							versions: entity.versions,
						},
					]);
					const rows = yield* store.sql`SELECT seq FROM ${store.sql(TABLE)}`;
					expect(rows).toEqual([{ seq: 5 }]);
				}),
			),
		);
	});

	test("the child rows land with the root's and are replaced as it moves", async () => {
		await withTestDatabase((url) =>
			withStore(url, (store) =>
				Effect.gen(function* () {
					yield* store.append([
						{
							entityId: entity.entityId("one"),
							facts: [...created, line("a", 1), line("b", 2)],
							versions: entity.versions,
						},
					]);
					yield* store.append([
						{
							entityId: entity.entityId("one"),
							facts: [line("a", 5)],
							versions: entity.versions,
						},
					]);
					const rows =
						yield* store.sql`SELECT order_id, line, quantity FROM ${store.sql(LINES)} ORDER BY line`;
					expect(rows).toEqual([
						{ order_id: entity.entityId("one"), line: "a", quantity: 5 },
						{ order_id: entity.entityId("one"), line: "b", quantity: 2 },
					]);
					const [root] =
						yield* store.sql`SELECT seq FROM ${store.sql(TABLE)} WHERE id = ${entity.entityId("one")}`;
					expect(root).toEqual({ seq: 4 });
				}),
			),
		);
	});

	test("an append whose transaction fails leaves neither the root nor a child row", async () => {
		await withTestDatabase((url) =>
			withStore(url, (store) =>
				Effect.gen(function* () {
					const exit = yield* Effect.exit(
						store.append(
							[
								{
									entityId: entity.entityId("one"),
									facts: [...created, line("a", 1)],
									versions: entity.versions,
								},
							],
							{ inline: [() => Effect.fail("planted")] },
						),
					);
					expect(exit._tag).toBe("Failure");
					expect(yield* store.load(entity.entityId("one"))).toEqual([]);
					expect(yield* store.sql`SELECT id FROM ${store.sql(TABLE)}`).toEqual(
						[],
					);
					expect(
						yield* store.sql`SELECT line FROM ${store.sql(LINES)}`,
					).toEqual([]);
				}),
			),
		);
	});

	test("a root row that does not move forward leaves its children as they are", async () => {
		await withTestDatabase((url) =>
			withStore(url, (store) =>
				Effect.gen(function* () {
					yield* store.append([
						{
							entityId: entity.entityId("one"),
							facts: [...created, line("a", 1)],
							versions: entity.versions,
						},
					]);
					yield* store.sql`UPDATE ${store.sql(TABLE)} SET seq = 9 WHERE id = ${entity.entityId("one")}`;
					yield* store.append([
						{
							entityId: entity.entityId("one"),
							facts: [line("b", 2)],
							versions: entity.versions,
						},
					]);
					const rows =
						yield* store.sql`SELECT line FROM ${store.sql(LINES)} ORDER BY line`;
					expect(rows).toEqual([{ line: "a" }]);
				}),
			),
		);
	});

	test("the rebuild leaves the root and child rows equal to a fresh fold, the children going by the cascade", async () => {
		const entry = registered.rebuilds.orderView;
		if (entry === undefined) throw new Error("no rebuild entry orderView");
		await withTestDatabase((url) =>
			withStore(url, (store) =>
				Effect.gen(function* () {
					yield* store.append([
						{
							entityId: entity.entityId("one"),
							facts: [...created, line("a", 1), line("b", 2)],
							versions: entity.versions,
						},
					]);
					const fresh = {
						roots:
							yield* store.sql`SELECT id, seq, state FROM ${store.sql(TABLE)}`,
						lines:
							yield* store.sql`SELECT order_id, line, sku, quantity FROM ${store.sql(LINES)} ORDER BY line`,
					};
					yield* store.sql`UPDATE ${store.sql(TABLE)} SET state = ${store.sql.json({ old: true })}`;
					yield* store.sql`DELETE FROM ${store.sql(LINES)} WHERE line = 'a'`;
					yield* store.sql`INSERT INTO ${store.sql(LINES)} (order_id, line, sku, quantity) VALUES (${entity.entityId("one")}, 'stray', 'x', 1)`;
					yield* rebuildReadModel(store, entry);
					expect(
						yield* store.sql`SELECT id, seq, state FROM ${store.sql(TABLE)}`,
					).toEqual(fresh.roots);
					expect(
						yield* store.sql`SELECT order_id, line, sku, quantity FROM ${store.sql(LINES)} ORDER BY line`,
					).toEqual(fresh.lines);
				}),
			),
		);
	});
});
