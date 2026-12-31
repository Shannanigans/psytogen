import {
	type PostgresStore,
	postgresStore,
	rebuildReadModel,
} from "@psytogen/flow";
import { Effect } from "effect";
import { describe, expect, test } from "vitest";
import * as entity from "../../src/modules/{{Module}}/facts.ts";
import * as readModel from "../../src/modules/{{Module}}/readModels/{{name}}.ts";
import { rebuilds } from "../../src/modules/{{Module}}/registration.ts";
import { next } from "../../src/modules/{{Module}}/repository.ts";
import { sampleFacts } from "../../src/modules/{{Module}}/samples.ts";
import { withTestDatabase } from "../database.ts";

const TABLE = "{{table}}";

const entry = rebuilds.{{name}};
if (entry === undefined) throw new Error("no rebuild entry {{name}}");

const created = (id: string) => sampleFacts(id);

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

describe("the rebuild of {{name}}, on Postgres", () => {
	test("its rows deleted, each folded again when read, equal to a fresh fold", async () => {
		await withTestDatabase((url) =>
			withStore(url, (store) =>
				Effect.gen(function* () {
					for (const id of ["a", "b"]) {
						yield* store.append([
							{
								entityId: entity.entityId(id),
								facts: created(id),
								versions: entity.versions,
							},
						]);
						yield* readModel.current{{Name}}(store, id);
					}
					yield* store.sql`UPDATE "{{table}}" SET state = ${store.sql.json({ old: true })}`;
					expect(yield* rebuildReadModel(store, entry)).toEqual({
						entities: 2,
						batches: 1,
						deleted: 2,
						written: 0,
					});
					expect(yield* store.sql`SELECT id FROM ${store.sql(TABLE)}`).toEqual(
						[],
					);
					const read = yield* readModel.current{{Name}}(store, "a");
					expect(read).toEqual(
						(yield* store.load(entity.entityId("a"))).reduce(next, undefined),
					);
				}),
			),
		);
	});
});
