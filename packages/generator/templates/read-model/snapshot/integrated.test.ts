import { type PostgresStore, postgresStore } from "@psytogen/flow";
import { Effect } from "effect";
import { describe, expect, test } from "vitest";
import * as entity from "../../src/modules/{{Module}}/facts.ts";
import { current{{Name}} } from "../../src/modules/{{Module}}/readModels/{{name}}.ts";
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

describe("{{name}}, kept as a snapshot, on Postgres", () => {
	test("asked, it saves the row it folded; asked again after a fact, the row moves to it", async () => {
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
					expect(yield* current{{Name}}(store, "one")).toEqual({
						id: entity.entityId("one"),
						seq: created.length,
						state: created.reduce(apply, initial),
					});
					yield* store.append([
						{
							entityId: entity.entityId("one"),
							facts: created,
							versions: entity.versions,
						},
					]);
					yield* current{{Name}}(store, "one");
					const rows =
						yield* store.sql`SELECT id, seq FROM ${store.sql(TABLE)}`;
					expect(rows).toEqual([
						{ id: entity.entityId("one"), seq: created.length * 2 },
					]);
				}),
			),
		);
	});
});
