import { Effect, Schema } from "effect";
import { expect, test } from "vitest";
import {
	backfillPeople,
	eraseStream,
	type MarkedFacts,
	notBackfilled,
	type PostgresStore,
	postgresStore,
} from "../../src/index.js";
import { marksOf, person, personal } from "../../src/personal.js";
import { withTestDatabase } from "../database.js";

const { Literal, Struct, Union } = Schema;
const who = person(Schema.String);
const text = personal(Schema.String);
const Opened = Struct({ type: Literal("Opened"), by: who });
const Said = Struct({ type: Literal("Said"), text });
const Shipped = { type: Literal("Shipped"), to: who };

const moduleOf = (Fact: Schema.Decoder<unknown>): MarkedFacts => ({
	Fact,
	marks: marksOf(Fact),
	versions: {},
	upcast: {},
});
const FACTS = [moduleOf(Union([Opened, Said, Struct(Shipped)]))];
const MORE = [
	moduleOf(Union([Opened, Said, Struct({ ...Shipped, address: text })])),
];

const onDatabase = (use: (url: string) => Effect.Effect<void, unknown>) =>
	withTestDatabase((url) => Effect.runPromise(use(url)));

const open = <A>(
	url: string,
	facts: ReadonlyArray<MarkedFacts>,
	use: (store: PostgresStore) => Effect.Effect<A, unknown>,
) => Effect.scoped(Effect.flatMap(postgresStore(url, { facts }), use));

const rows = ({ sql }: PostgresStore) =>
	Effect.map(
		sql<{
			readonly entity_id: string;
			readonly person: string;
			readonly holds: boolean;
		}>`SELECT entity_id, person, holds FROM person_streams ORDER BY entity_id, person`,
		(all) => all.map((row) => [row.entity_id, row.person, row.holds]),
	);

const add = (store: PostgresStore, entityId: string, ...facts: object[]) =>
	store.append([
		{
			entityId,
			facts: facts as ReadonlyArray<{ readonly type: string }>,
		},
	]);

test("an append keeps whose data its streams hold, in its transaction, and a fork its copies'; a new store's kinds are done from their first fact, until one gains a mark", () =>
	onDatabase((url) =>
		open(url, FACTS, (store) =>
			Effect.gen(function* () {
				yield* store.setup;
				yield* add(store, "Talk:1", { type: "Opened", by: "ada" });
				yield* add(store, "Talk:1", { type: "Said", text: "" });
				yield* add(store, "Talk:2", { type: "Plain", text: "x" });
				expect(yield* rows(store)).toEqual([["Talk:1", "ada", false]]);

				const refused = yield* Effect.result(
					store.append(
						[{ entityId: "Talk:1", facts: [{ type: "Said", text: "x" }] }],
						{ inline: [() => Effect.fail("refused")] },
					),
				);
				expect(refused._tag).toBe("Failure");
				expect(yield* rows(store)).toEqual([["Talk:1", "ada", false]]);

				yield* add(store, "Talk:1", { type: "Said", text: "hi" });
				yield* add(store, "Talk:1", { type: "Said", text: "" });
				yield* store.sql`UPDATE facts SET erased_at = now() WHERE seq = 1`;
				yield* store.fork("Talk:1", 3, "try");
				expect(yield* rows(store)).toEqual([
					["Talk:1", "", true],
					["Talk:1", "ada", false],
					["Talk:1~try", "", true],
					["Talk:1~try", "ada", false],
				]);
				const [{ erased } = { erased: 0 }] = yield* store.sql<{
					readonly erased: number;
				}>`SELECT count(erased_at)::int4 AS erased FROM facts WHERE entity_id = 'Talk:1~try'`;
				expect(erased).toBe(1);

				yield* add(store, "Order:1", { type: "Shipped", to: "ada" });
				expect(
					yield* notBackfilled(store, { facts: FACTS, flows: [] }),
				).toEqual([]);
				expect(yield* notBackfilled(store, { facts: MORE, flows: [] })).toEqual(
					["Shipped"],
				);
			}),
		),
	));

test("a kind that had facts before its marks stays due whatever is appended, until a backfill reads them all, one stopped part way run again and appends beside it kept; a store of other marks makes it due again", () =>
	onDatabase((url) =>
		Effect.gen(function* () {
			const talk = (n: number) => [
				{ type: "Opened", by: `user:${n % 7}` },
				...(n % 3 === 0 ? [{ type: "Said", text: "hi" }] : []),
			];
			const expected = (id: string, n: number) => [
				`${id} ${n % 7} false`,
				...(n % 3 === 0 ? [`${id}  true`] : []),
			];
			yield* open(url, [], (store) =>
				Effect.gen(function* () {
					yield* store.setup;
					for (let n = 0; n < 30; n++) {
						yield* add(store, `Talk:${n}`, ...talk(n));
					}
					expect(yield* rows(store)).toEqual([]);
				}),
			);
			yield* open(url, FACTS, (store) =>
				Effect.gen(function* () {
					yield* add(store, "Talk:new", { type: "Said", text: "hi" });
					yield* add(store, "Talk:new", { type: "Said", text: "ho" });
					const due = ["Opened", "Said"];
					expect(
						yield* notBackfilled(store, { facts: FACTS, flows: [] }),
					).toEqual(due);

					yield* store.sql`UPDATE facts SET version = 2 WHERE entity_id = 'Talk:20' AND seq = 1`;
					const stopped = yield* Effect.result(
						backfillPeople(store, { facts: FACTS, flows: [] }, { page: 4 }),
					);
					expect(stopped._tag).toBe("Failure");
					expect((yield* rows(store)).length).toBe(21);
					expect(
						yield* notBackfilled(store, { facts: FACTS, flows: [] }),
					).toEqual(due);
					yield* store.sql`UPDATE facts SET version = 1`;

					yield* Effect.all(
						[
							backfillPeople(store, { facts: FACTS, flows: [] }, { page: 4 }),
							Effect.forEach([...Array(40).keys()], (n) =>
								add(store, `Talk:late-${n}`, ...talk(n)),
							),
						],
						{ concurrency: "unbounded" },
					);
					expect(
						yield* notBackfilled(store, { facts: FACTS, flows: [] }),
					).toEqual([]);
					expect(
						new Set((yield* rows(store)).map((row) => row.join(" "))),
					).toEqual(
						new Set([
							"Talk:new  true",
							...[...Array(30).keys()].flatMap((n) => expected(`Talk:${n}`, n)),
							...[...Array(40).keys()].flatMap((n) =>
								expected(`Talk:late-${n}`, n),
							),
						]),
					);
				}),
			);
			yield* open(url, [], (store) =>
				add(store, "Talk:back", { type: "Said", text: "hi" }),
			);
			yield* open(url, FACTS, (store) =>
				Effect.gen(function* () {
					expect(
						yield* notBackfilled(store, { facts: FACTS, flows: [] }),
					).toEqual(["Said"]);
					yield* backfillPeople(store, { facts: FACTS, flows: [] });
					expect(
						yield* notBackfilled(store, { facts: FACTS, flows: [] }),
					).toEqual([]);
					expect(yield* rows(store)).toContainEqual(["Talk:back", "", true]);
				}),
			);
		}),
	));

test("rows naming a person as a party, from before both forms were one, make their kinds due, and a backfill keeps them by the bare id", () =>
	onDatabase((url) =>
		open(url, FACTS, (store) =>
			Effect.gen(function* () {
				yield* store.setup;
				const marks = { facts: FACTS, flows: [] };
				const ids = ["Talk:1", "Talk:2", "Talk:3"];
				for (const id of ids) {
					yield* add(store, id, { type: "Opened", by: "user:ada" });
					yield* add(store, id, { type: "Said", text: "hi" });
				}
				yield* store.sql`UPDATE person_streams SET person = 'user:ada' WHERE person = 'ada'`;
				yield* store.sql`UPDATE person_marks SET marks = 'person Opened.by' WHERE kind = 'Opened'`;
				expect(yield* notBackfilled(store, marks)).toEqual(["Opened"]);
				yield* add(store, "Talk:3", { type: "Shipped", to: "ada" });
				yield* backfillPeople(store, marks, { page: 2 });
				expect(yield* rows(store)).toEqual(
					ids.flatMap((id) => [
						[id, "", true],
						[id, "ada", false],
					]),
				);
				for (const [n, person] of ["ada", "user:ada"].entries()) {
					expect(
						yield* eraseStream(store, `Talk:${n + 1}`, {
							person,
							by: "user:admin",
						}),
					).toEqual({ emptied: 1 });
				}
			}),
		),
	));
