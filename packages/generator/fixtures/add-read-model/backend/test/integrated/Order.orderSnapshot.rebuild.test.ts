import {
	type PostgresStore,
	postgresStore,
	rebuildReadModel,
} from "@psytogen/flow";
import { Effect } from "effect";
import { describe, expect, test } from "vitest";
import * as entity from "../../src/modules/Order/facts.ts";
import * as readModel from "../../src/modules/Order/readModels/orderSnapshot.ts";
import { rebuilds } from "../../src/modules/Order/registration.ts";
import { next } from "../../src/modules/Order/repository.ts";
import { sampleFacts } from "../../src/modules/Order/samples.ts";
import { withTestDatabase } from "../database.ts";

const TABLE = "order_snapshot";

const entry = rebuilds.orderSnapshot;
if (entry === undefined) throw new Error("no rebuild entry orderSnapshot");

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

describe("the rebuild of orderSnapshot, on Postgres", () => {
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
						yield* readModel.currentOrderSnapshot(store, id);
					}
					yield* store.sql`UPDATE "order_snapshot" SET state = ${store.sql.json({ old: true })}`;
					expect(yield* rebuildReadModel(store, entry)).toEqual({
						entities: 2,
						batches: 1,
						deleted: 2,
						written: 0,
					});
					expect(yield* store.sql`SELECT id FROM ${store.sql(TABLE)}`).toEqual(
						[],
					);
					const read = yield* readModel.currentOrderSnapshot(store, "a");
					expect(read).toEqual(
						(yield* store.load(entity.entityId("a"))).reduce(next, undefined),
					);
				}),
			),
		);
	});
});
