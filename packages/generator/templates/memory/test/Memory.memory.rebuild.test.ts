import {
	JournalStore,
	type PostgresStore,
	postgresStore,
	rebuildReadModel,
} from "@psytogen/flow";
import { memoryOf } from "@psytogen/runtime";
import { Effect, type Scope } from "effect";
import { describe, expect, test } from "vitest";
import { entityId, versions } from "../../src/modules/Memory/facts.ts";
import { search } from "../../src/modules/Memory/memory.ts";
import {
	rebuilds,
	registration,
} from "../../src/modules/Memory/registration.ts";
import { projected } from "../../src/providers/offers/offers.ts";
import { withTestDatabase } from "../database.ts";

type Sql = PostgresStore["sql"];

const entry = rebuilds.memory;
if (entry === undefined) throw new Error("no rebuild entry memory");

const kept = (party: string, text: string) => ({
	type: "MemoryKept",
	agent: "support",
	party,
	day: "2026-12-21",
	flow: "agent:support",
	at: "2026-12-21T09:00:00.000Z",
	said: [{ by: "person", text }],
	calls: [],
});

function withStore(
	url: string,
	use: (store: PostgresStore) => Effect.Effect<void, unknown, Scope.Scope>,
): Promise<void> {
	return Effect.runPromise(
		Effect.scoped(
			Effect.gen(function* () {
				yield* use(projected(yield* postgresStore(url), [registration]));
			}),
		),
	);
}

const noted = (party: string, day: string, text: string) => ({
	type: "NoteKept",
	agent: "support",
	party,
	day,
	flow: "agent:support",
	at: `${day}T10:00:00.000Z`,
	text,
});

const rows = (sql: Sql) =>
	sql`SELECT id, seq, state, agent, party, day FROM memory ORDER BY id`;

describe("the read model memory, on Postgres", () => {
	test("keeps a row a day for each agent and party, found by its party, and its rebuild re-creates the rows from the facts", async () => {
		await withTestDatabase((url) =>
			withStore(url, (store) =>
				Effect.gen(function* () {
					for (const party of ["user:ada", "user:bob"]) {
						const id = memoryOf({
							agent: "support",
							party,
							day: "2026-12-21",
						});
						yield* store.append([
							{
								entityId: entityId(id),
								facts: [kept(party, `${party} asks`)],
								versions,
							},
						]);
					}
					const ada =
						yield* store.sql`SELECT id, day FROM memory WHERE party = ${"user:ada"} AND agent = ${"support"}`;
					expect(ada).toEqual([
						{ id: "Memory:support/user:ada/2026-12-21", day: "2026-12-21" },
					]);
					const folded = yield* rows(store.sql);
					yield* store.sql`UPDATE memory SET party = 'edited by hand'`;
					const done = yield* rebuildReadModel(store, entry);
					expect(done).toMatchObject({ entities: 2, written: 2 });
					expect(yield* rows(store.sql)).toEqual(folded);
				}),
			),
		);
	});

	test("search reads one party's own messages and notes in an agent's memories, never another agent's, by its query's words or its days, newest first whichever memory holds each, paged by the place it answered last", async () => {
		await withTestDatabase((url) =>
			withStore(url, (store) =>
				Effect.gen(function* () {
					for (const [party, agent, day, hour, text] of [
						["user:ada", "support", "2026-12-20", "10", "the parcel for ada"],
						["user:ada", "support", "2026-12-21", "10", "ada asks again"],
						["user:ada", "agent:support", "2026-12-21", "11", "ada asks all"],
						["user:ada", "support", "2026-12-21", "12", "ada asks last"],
						["user:bob", "support", "2026-12-21", "10", "the parcel for bob"],
						["user:ada", "billing", "2026-12-21", "10", "a parcel at billing"],
					] as const) {
						const at = `${day}T${hour}:00:00.000Z`;
						const id = entityId(memoryOf({ agent, party, day }));
						const after = (yield* store.load(id)).length;
						yield* store.append([
							{
								entityId: id,
								facts: [{ ...kept(party, text), agent, day, at }],
								versions,
								after,
							},
						]);
					}
					yield* store.append([
						{
							entityId: entityId(
								memoryOf({
									agent: "support",
									party: "user:ada",
									day: "2026-12-21",
								}),
							),
							facts: [noted("user:ada", "2026-12-21", "parcels read")],
							versions,
						},
					]);
					const asked = {
						agents: ["support", "agent:support"],
						party: "user:ada",
						from: "2026-12-01",
						to: "2026-12-21",
						after: undefined,
						k: 10,
					};
					const read = (more: Partial<Parameters<typeof search>[0]>) =>
						search({ ...asked, query: undefined, ...more }).pipe(
							Effect.provideService(JournalStore, store),
						);
					const texts = (found: ReadonlyArray<{ readonly text: string }>) =>
						found.map((each) => each.text);
					expect(texts(yield* read({ query: "parcel" }))).toEqual([
						"parcels read",
						"the parcel for ada",
					]);
					expect(texts(yield* read({}))).toEqual([
						"ada asks last",
						"ada asks all",
						"ada asks again",
						"parcels read",
						"the parcel for ada",
					]);
					expect(texts(yield* read({ from: "2026-12-21" }))).toEqual([
						"ada asks last",
						"ada asks all",
						"ada asks again",
						"parcels read",
					]);
					const [first] = yield* read({ k: 1 });
					expect(texts(yield* read({ k: 10, after: first?.place }))).toEqual([
						"ada asks all",
						"ada asks again",
						"parcels read",
						"the parcel for ada",
					]);
					expect(
						texts(yield* read({ party: "user:bob", query: "parcel" })),
					).toEqual(["the parcel for bob"]);
					for (const hostile of [
						`parcel & !ada:* <-> 'x' "y`,
						"'); DROP TABLE memory; --",
						"\\",
						'"',
					]) {
						expect(yield* read({ query: hostile })).toEqual([]);
					}
					expect(texts(yield* read({ query: "parcel" }))).toHaveLength(2);
				}),
			),
		);
	});
});
