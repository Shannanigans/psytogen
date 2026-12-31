import {
	type Calling,
	JournalStore,
	type PostgresStore,
	postgresStore,
	runService,
} from "@psytogen/flow";
import { Effect } from "effect";
import pg from "pg";
import { expect, test } from "vitest";
import { callerStatement } from "../../src/modules/Auth/repository.ts";
import { ADD_LEDGER_ENTRY_ARCHIVE_REFUSED } from "../../src/modules/Order/rule.ts";
import { addLedgerEntryArchive } from "../../src/modules/Order/services/addLedgerEntryArchive.ts";
import { readLedgerEntryArchive } from "../../src/modules/Order/tables/ledgerEntryArchive.ts";
import { ADMIN } from "../../src/providers/procedures/roles.ts";
import { TEST_ADDRESS } from "../callers.ts";
import { endPool, untilLock, withTestDatabase } from "../database.ts";

const caller: Calling = {
	source: "trpc",
	address: TEST_ADDRESS,
	user: { id: "ada", role: ADMIN },
};
const carol: Calling = {
	source: "trpc",
	address: TEST_ADDRESS,
	user: { id: "carol", role: ADMIN },
};
const ONE = { id: "one", text: "first" };
const TABLE = "ledger_entry_archive";

function withStore<A>(
	url: string,
	use: (store: PostgresStore) => Effect.Effect<A, unknown>,
): Promise<A> {
	return Effect.runPromise(
		Effect.scoped(
			Effect.gen(function* () {
				return yield* use(yield* postgresStore(url, { callerStatement }));
			}),
		),
	);
}

const admins = (store: PostgresStore) =>
	store.sql`INSERT INTO "user" (id, name, email, role, "updatedAt") VALUES ('ada', 'ada', 'ada@example.com', ${ADMIN}, now()), ('carol', 'carol', 'carol@example.com', ${ADMIN}, now())`;

const added = (store: PostgresStore, who: Calling) =>
	Effect.result(runService(addLedgerEntryArchive, ONE, who, store));

test("addLedgerEntryArchive adds a row once, refusing a held id conflict, added after it or at once", async () => {
	await withTestDatabase((url) =>
		withStore(url, (store) =>
			Effect.gen(function* () {
				yield* admins(store);
				const add = (id: string, text: string) =>
					Effect.result(
						runService(addLedgerEntryArchive, { id, text }, caller, store),
					);
				const read = (id: string) =>
					readLedgerEntryArchive(id).pipe(
						Effect.provideService(JournalStore, store),
					);
				expect(yield* add("one", "first")).toMatchObject({
					success: { id: "one" },
				});
				expect(yield* add("one", "another text")).toMatchObject({
					failure: { kind: "conflict" },
				});
				expect(yield* read("one")).toEqual({
					id: "one",
					text: "first",
					by: "ada",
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

test("a caller who is not an admin is refused and the table stays empty", async () => {
	await withTestDatabase((url) =>
		withStore(url, (store) =>
			Effect.gen(function* () {
				expect(
					yield* Effect.result(
						runService(
							addLedgerEntryArchive,
							{ id: "one", text: "first" },
							{
								source: "trpc",
								address: TEST_ADDRESS,
								user: { id: "bob", role: null },
							},
							store,
						),
					),
				).toMatchObject({ failure: ADD_LEDGER_ENTRY_ARCHIVE_REFUSED });
				expect(
					yield* store.sql`SELECT id, text FROM ${store.sql(TABLE)}`,
				).toEqual([]);
			}),
		),
	);
});

test("an admin whose role is taken away while their call waits on that change, or before it, is refused, nothing written, and another admin's call then lands", async () => {
	await withTestDatabase(async (url) => {
		const pool = new pg.Pool({ connectionString: url });
		const holder = await pool.connect();
		try {
			await withStore(url, admins);
			await holder.query("BEGIN");
			await holder.query(`UPDATE "user" SET role = NULL WHERE id = 'ada'`);
			let settled = false;
			const pending = withStore(url, (store) => added(store, caller)).finally(
				() => {
					settled = true;
				},
			);
			try {
				expect(await untilLock(pool, 1, () => settled)).toBe(true);
				await holder.query("COMMIT");
				expect(await pending).toMatchObject({
					failure: { kind: "forbidden" },
				});
			} finally {
				await holder.query("ROLLBACK").catch(() => undefined);
				await pending.catch(() => undefined);
			}
			await withStore(url, (store) =>
				Effect.gen(function* () {
					expect(yield* added(store, caller)).toMatchObject({
						failure: { kind: "forbidden" },
					});
					expect(yield* store.sql`SELECT id FROM ${store.sql(TABLE)}`).toEqual(
						[],
					);
					expect(yield* added(store, carol)).toMatchObject({
						success: { id: "one" },
					});
				}),
			);
		} finally {
			holder.release();
			await endPool(pool);
		}
	});
}, 60_000);
