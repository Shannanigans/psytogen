import {
	type Calling,
	JournalStore,
	type PostgresStore,
	postgresStore,
	runService,
} from "@psytogen/flow";
import { Effect } from "effect";
import { expect, test } from "vitest";
import { add{{Name}} } from "../../src/modules/{{Module}}/services/add{{Name}}.ts";
import { read{{Name}} } from "../../src/modules/{{Module}}/tables/{{name}}.ts";
import { TEST_ADDRESS } from "../callers.ts";
import { withTestDatabase } from "../database.ts";

const caller: Calling = {
	source: "trpc",
	address: TEST_ADDRESS,
	user: undefined,
};
const TABLE = "{{table}}";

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

test("add{{Name}} adds a row once, refusing a held id conflict, added after it or at once", async () => {
	await withTestDatabase((url) =>
		withStore(url, (store) =>
			Effect.gen(function* () {
				const add = (id: string, text: string) =>
					Effect.result(runService(add{{Name}}, { id, text }, caller, store));
				const read = (id: string) =>
					read{{Name}}(id).pipe(Effect.provideService(JournalStore, store));
				expect(yield* add("one", "first")).toMatchObject({
					success: { id: "one" },
				});
				expect(yield* add("one", "another text")).toMatchObject({
					failure: { kind: "conflict" },
				});
				expect(yield* read("one")).toEqual({
					id: "one",
					text: "first",
					by: null,
				});
				expect(yield* read("two")).toBeUndefined();
				const ids = ["a", "b", "c", "d", "e", "f", "g", "h", "i", "j"];
				for (const id of ids) {
					const both = yield* Effect.all(
						[add(id, "first"), add(id, "second")],
						{ concurrency: 2 },
					);
					expect(both.map(({ _tag }) => _tag).sort()).toEqual([
						"Failure",
						"Success",
					]);
					expect(both.find(({ _tag }) => _tag === "Failure")).toMatchObject({
						failure: { kind: "conflict" },
					});
				}
				const held =
					yield* store.sql`SELECT id FROM ${store.sql(TABLE)} ORDER BY id`;
				expect(held).toEqual([...ids, "one"].map((id) => ({ id })));
			}),
		),
	);
});
