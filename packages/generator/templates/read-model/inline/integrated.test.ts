import {
	JournalStore,
	type PostgresStore,
	postgresStore,
} from "@psytogen/flow";
import { Effect } from "effect";
import { describe, expect, test } from "vitest";
import * as entity from "../../src/modules/{{Module}}/facts.ts";
import { list{{Name}} as list } from "../../src/modules/{{Module}}/readModels/{{name}}.ts";
import { registration } from "../../src/modules/{{Module}}/registration.ts";
import { sampleFacts } from "../../src/modules/{{Module}}/samples.ts";
import { apply, initial } from "../../src/modules/{{Module}}/state.ts";
import type { Page } from "../../src/modules/Journal/page.ts";
import { projected } from "../../src/providers/offers/offers.ts";
import { withTestDatabase } from "../database.ts";

const TABLE = "{{table}}";

const created = sampleFacts("one");

const AHEAD = created.length * 2 + 1;

function withStore(
	url: string,
	use: (store: PostgresStore) => Effect.Effect<void, unknown>,
): Promise<void> {
	return Effect.runPromise(
		Effect.scoped(
			Effect.gen(function* () {
				yield* use(projected(yield* postgresStore(url), [registration]));
			}),
		),
	);
}

describe("{{name}}, kept inline, on Postgres", () => {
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
							seq: created.length,
							state: created.reduce(apply, initial),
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
					yield* store.sql`UPDATE ${store.sql(TABLE)} SET seq = ${AHEAD} WHERE id = ${entity.entityId("one")}`;
					yield* store.append([
						{
							entityId: entity.entityId("one"),
							facts: created,
							versions: entity.versions,
						},
					]);
					const rows = yield* store.sql`SELECT seq FROM ${store.sql(TABLE)}`;
					expect(rows).toEqual([{ seq: AHEAD }]);
				}),
			),
		);
	});

	test("the list answers every row once, a page at a time by key", async () => {
		await withTestDatabase((url) =>
			withStore(url, (store) =>
				Effect.gen(function* () {
					for (const id of ["one", "two"]) {
						yield* store.append([
							{
								entityId: entity.entityId(id),
								facts: sampleFacts(id),
								versions: entity.versions,
							},
						]);
					}
					const read = (page: Page) =>
						list(page).pipe(Effect.provideService(JournalStore, store));
					const first = yield* read({ limit: 1 });
					const second = yield* read({ before: first.next, limit: 1 });
					const last = yield* read({ before: second.next, limit: 1 });
					expect([...first.items, ...second.items]).toEqual(
						["one", "two"].map((id) => ({
							state: sampleFacts(id).reduce(apply, initial),
							seq: sampleFacts(id).length,
						})),
					);
					expect(last).toEqual({ items: [] });
				}),
			),
		);
	});
});
