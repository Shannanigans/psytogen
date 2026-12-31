import { type PostgresStore, postgresStore } from "@psytogen/flow";
import { Effect } from "effect";
import { describe, expect, test } from "vitest";
import * as entity from "../../src/modules/{{Module}}/facts.ts";
import { catchUp{{Name}} } from "../../src/modules/{{Module}}/readModels/{{name}}.ts";
import { sampleFacts } from "../../src/modules/{{Module}}/samples.ts";
import { apply, initial } from "../../src/modules/{{Module}}/state.ts";
import { withTestDatabase } from "../database.ts";

const TABLE = "{{table}}";

const created = sampleFacts("one");

function withStore(
	url: string,
	use: (store: PostgresStore) => Effect.Effect<void, unknown>,
): Promise<void> {
	return Effect.runPromise(
		Effect.scoped(
			Effect.gen(function* () {
				yield* use(yield* postgresStore(url));
			}),
		),
	);
}

describe("{{name}}, kept after, on Postgres", () => {
	test("a pass writes the row of each entity whose facts landed", async () => {
		await withTestDatabase((url) =>
			withStore(url, (store) =>
				Effect.gen(function* () {
					const landed = yield* store.append([
						{
							entityId: entity.entityId("one"),
							facts: created,
							versions: entity.versions,
						},
					]);
					yield* catchUp{{Name}}(store.sql, landed);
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

	test("the next pass moves the row on to a fact that landed after", async () => {
		await withTestDatabase((url) =>
			withStore(url, (store) =>
				Effect.gen(function* () {
					const landed = yield* store.append([
						{
							entityId: entity.entityId("one"),
							facts: created,
							versions: entity.versions,
						},
					]);
					yield* catchUp{{Name}}(store.sql, landed);
					const later = yield* store.append([
						{
							entityId: entity.entityId("one"),
							facts: created,
							versions: entity.versions,
						},
					]);
					yield* catchUp{{Name}}(store.sql, later);
					const rows = yield* store.sql`SELECT seq FROM ${store.sql(TABLE)}`;
					expect(rows).toEqual([{ seq: created.length * 2 }]);
				}),
			),
		);
	});
});
