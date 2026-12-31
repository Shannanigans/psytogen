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

const entry = rebuilds.{{name}};
if (entry === undefined) throw new Error("no rebuild entry {{name}}");

const created = (id: string) => sampleFacts(id);

const LATER = sampleFacts("c").length + 1;

const KIND = sampleFacts("x")[0]?.type ?? "";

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

const landedOn = (store: PostgresStore, ids: readonly string[]) =>
	Effect.forEach(ids, (id) => store.load(entity.entityId(id))).pipe(
		Effect.map((each) => each.flat()),
	);

const rows = (store: PostgresStore) =>
	store.sql<{
		id: string;
		seq: number;
		state: unknown;
	}>`SELECT id, seq, state FROM "{{table}}" ORDER BY id`;

const writtenRows = (store: PostgresStore, like: object | undefined) =>
	store.sql<{
		[column: string]: unknown;
	}>`SELECT * FROM "{{table}}" ORDER BY id`.pipe(
		Effect.map((all) =>
			like === undefined
				? []
				: all.map((each) =>
						Object.fromEntries(Object.keys(like).map((k) => [k, each[k]])),
					),
		),
	);

describe("the rebuild of {{name}}, on Postgres", () => {
	test("after a changed fold, every row equals a fresh fold of its facts", async () => {
		await withTestDatabase((url) =>
			withStore(url, (store) =>
				Effect.gen(function* () {
					for (const id of ["a", "b", "c"]) {
						yield* store.append([
							{
								entityId: entity.entityId(id),
								facts: created(id),
								versions: entity.versions,
							},
						]);
					}
					yield* readModel.catchUp{{Name}}(
						store.sql,
						yield* landedOn(store, ["a", "b", "c"]),
					);
					yield* store.sql`UPDATE "{{table}}" SET state = ${store.sql.json({ old: true })}`;
					expect(yield* rebuildReadModel(store, entry, 2)).toEqual({
						entities: 3,
						batches: 2,
						deleted: 3,
						written: 3,
					});
					const fresh = [];
					for (const id of ["a", "b", "c"]) {
						const held = (yield* store.load(entity.entityId(id))).reduce(
							next,
							undefined,
						);
						if (held !== undefined) fresh.push(readModel.row(held));
					}
					expect(yield* writtenRows(store, fresh[0])).toEqual(fresh);
				}),
			),
		);
	});

	test("a fact that no longer parses stops it: its batch rolled back, the batches before it kept", async () => {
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
					yield* readModel.catchUp{{Name}}(
						store.sql,
						yield* landedOn(store, ["a", "b", "c", "d"]),
					);
					yield* store.sql`UPDATE "{{table}}" SET state = ${store.sql.json({ old: true })}`;
					const c = entity.entityId("c");
					yield* store.sql`INSERT INTO facts (entity_id, seq, kind, payload) VALUES (${c}, ${LATER}, ${KIND}, ${store.sql.json({ type: KIND })})`;
					const exit = yield* Effect.exit(rebuildReadModel(store, entry, 2));
					expect(String(exit)).toContain(
						`fact ${LATER} of ${c}, a ${KIND}, does not parse`,
					);
					const fold = (id: string) =>
						store
							.load(entity.entityId(id))
							.pipe(Effect.map((facts) => facts.reduce(next, undefined)));
					expect((yield* rows(store)).map((r) => r.state)).toEqual([
						(yield* fold("a"))?.state,
						(yield* fold("b"))?.state,
						{ old: true },
						{ old: true },
					]);
				}),
			),
		);
	});
});
