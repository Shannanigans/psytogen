import { randomUUID } from "node:crypto";
import {
	type AnyFlow,
	type Calling,
	flow,
	flowOn,
	historyAt,
	type MarkedFacts,
	migrate,
	type PostgresStore,
	postgresStore,
	runFlow,
	runService,
	userParty,
} from "@psytogen/flow";
import { marksOf, person, personal } from "@psytogen/flow/personal";
import { memoryAt, memoryOf, retention } from "@psytogen/runtime";
import { Effect, Fiber, Schema } from "effect";
import { expect, test, vi } from "vitest";
import { callerStatement } from "../../src/modules/Auth/repository.ts";
import { testDeps } from "../../src/modules/Erasure/deps.ts";
import { definition, NAME } from "../../src/modules/Erasure/flows/walk.ts";
import { erasePerson } from "../../src/modules/Erasure/services/erasePerson.ts";
import { keep } from "../../src/modules/Erasure/services/keep.ts";
import { projected, useFlows } from "../../src/providers/offers/offers.ts";
import { ADMIN } from "../../src/providers/procedures/roles.ts";
import { registrations } from "../../src/wiring/worker/registrations.ts";
import { TEST_ADDRESS } from "../callers.ts";
import { withTestDatabase } from "../database.ts";

vi.mock("../../src/modules/Erasure/retentions.ts", () => ({
	chats: retention({ kind: "Test.chat", after: "30 days" }),
	notes: retention({ kind: "Test", after: "60 days" }),
	briefs: retention({ kind: "Test.brief", after: "1 days" }),
	remembered: retention({ kind: "Memory", after: "30 days" }),
}));

const Noted = Schema.Union([
	Schema.Struct({
		type: Schema.Literal("TestNoted"),
		by: person(Schema.String),
		text: personal(Schema.String),
		flow: Schema.optional(Schema.String),
	}),
]);

const said = Schema.Struct({ text: personal(Schema.String) });

const talk = <N extends string>(name: N, answer: "starter" | "anyone") =>
	flow(name, (_: null, { waitFor }) => waitFor("say"), {
		version: "1",
		input: Schema.Null,
		waits: { say: { answer, payload: said } },
	});

const chat = talk("Test.chat", "starter");
const order = talk("Test.order", "starter");
const brief = talk("Test.brief", "starter");

const FLOWS: readonly AnyFlow[] = [
	...registrations.flatMap(({ flows }) => flows),
	chat,
	order,
	brief,
];
const FACTS: readonly MarkedFacts[] = [
	...registrations.flatMap(({ facts }) => facts ?? []),
	{ Fact: Noted, marks: marksOf(Noted), versions: {}, upcast: {} },
];

const DAY = 86_400_000;

const callerOf = (id: string, role: string | null = null): Calling => ({
	source: "trpc",
	address: TEST_ADDRESS,
	user: { id, role },
});

const WALK: Calling = {
	source: "step",
	user: undefined,
	flow: flowOn(NAME, "standing"),
};

const withStore = (
	use: (store: PostgresStore) => Effect.Effect<void, unknown>,
) =>
	withTestDatabase((url) => {
		useFlows(FLOWS);
		return Effect.runPromise(
			Effect.scoped(
				Effect.gen(function* () {
					const store = projected(
						yield* postgresStore(url, {
							callerStatement,
							facts: FACTS,
							rebuilds: registrations.flatMap((each) =>
								Object.values(each.rebuilds),
							),
							flows: FLOWS,
						}),
						registrations,
					);
					yield* use(store);
				}),
			),
		);
	});

const someone = (store: PostgresStore, name: string, days: number) => {
	const id = `${name}-${randomUUID()}`;
	return Effect.as(
		store.sql`INSERT INTO "user" (id, name, email, "updatedAt", "lastActive") VALUES (${id}, ${name}, ${`${id}@example.com`}, now(), ${new Date(Date.now() - days * DAY).toISOString().slice(0, 10)}::date)`,
		id,
	);
};

const noted = (
	store: PostgresStore,
	id: string,
	by: string,
	text: string,
	after = 0,
) =>
	store.append([
		{ entityId: `Test:${id}`, facts: [{ type: "TestNoted", by, text }], after },
	]);

const talked = (
	store: PostgresStore,
	of: typeof chat,
	by: string,
	text: string,
	heard = true,
) =>
	Effect.gen(function* () {
		const id = flowOn(of.name, by);
		const run = Effect.exit(
			runFlow(of as typeof chat, {
				store,
				id,
				input: null,
				worker: "test",
				by: userParty(by),
			}),
		);
		yield* run;
		yield* store.append([
			{
				entityId: `${id}/inbox`,
				facts: [
					{
						type: "message_received",
						name: "say",
						payload: { text },
						from: userParty(by),
					},
				],
			},
		]);
		if (heard) yield* run;
	});

const words = (store: PostgresStore) =>
	Effect.map(
		store.sql<{ text: string }>`SELECT DISTINCT word[1] AS text
			FROM facts, regexp_matches(payload::text, 'W[a-z]+', 'g') AS word ORDER BY 1`,
		(rows) => rows.map(({ text }) => text),
	);

const walked = (store: PostgresStore, id: string) =>
	Effect.result(
		runFlow(definition(testDeps({ every: "1 hour" })), {
			store,
			id: flowOn(NAME, id),
			input: {},
			worker: "test",
			interval: "1 millis",
		}),
	);

test("a kind's text goes once its person is quiet past its period, no command run: another kind's, another person's, an active person's and the account stay, and the walk's journal names nobody", () =>
	withStore((store) =>
		Effect.gen(function* () {
			const quiet = yield* someone(store, "quiet", 45);
			const today = yield* someone(store, "today", 0);
			const edge = yield* someone(store, "edge", 30);
			yield* talked(store, chat, quiet, "Wquietchat");
			yield* talked(store, order, quiet, "Wquietorder");
			yield* noted(store, "shared", quiet, "Wquietnote");
			yield* talked(store, chat, today, "Wactivechat");
			yield* talked(store, chat, edge, "Wedgechat");
			expect(yield* walked(store, "one")).toMatchObject({
				failure: { _tag: "Waiting" },
			});
			expect(yield* words(store)).toEqual([
				"Wactivechat",
				"Wedgechat",
				"Wquietnote",
				"Wquietorder",
			]);
			const accounts = yield* store.sql`SELECT 1 FROM "user"`;
			expect(accounts).toHaveLength(3);
			const journal = yield* store.sql<{
				text: string;
			}>`SELECT payload::text AS text FROM facts WHERE entity_id = ${flowOn(NAME, "one")}`;
			expect(journal.length).toBeGreaterThan(0);
			expect(
				journal.filter(({ text }) =>
					[quiet, today, edge].some((id) => text.includes(id)),
				),
			).toEqual([]);
		}),
	));

test("what a person's own agents remember of them goes once they are quiet past its period, and what an always-on agent remembers of them stays, a day kept with both in one among it; an erasure of them takes all", () =>
	withStore((store) =>
		Effect.gen(function* () {
			const quiet = yield* someone(store, "quiet", 45);
			const active = yield* someone(store, "active", 1);
			const root = callerOf(yield* someone(store, "root", 0), ADMIN);
			yield* store.sql`UPDATE "user" SET role = ${ADMIN} WHERE id = ${root.user?.id ?? ""}`;
			const own = flowOn(chat.name, "one");
			const shared = "agent:support#2";
			const remembered = (
				by: string,
				said: readonly { readonly flow: string; readonly text: string }[],
				agent = memoryAt("support", said[0]?.flow ?? ""),
				day = "2026-01-02",
			) =>
				store.append([
					{
						entityId: `Memory:${memoryOf({ agent, party: userParty(by), day })}`,
						facts: said.map((each) => ({ type: "TestNoted", by, ...each })),
					},
				]);
			yield* remembered(quiet, [{ flow: own, text: "Wquiet" }]);
			yield* remembered(quiet, [{ flow: shared, text: "Wshared" }]);
			yield* remembered(active, [{ flow: own, text: "Wactive" }]);
			yield* remembered(
				quiet,
				[
					{ flow: own, text: "Wbothown" },
					{ flow: shared, text: "Wbothshared" },
				],
				"support",
				"2026-01-01",
			);
			yield* runService(keep, {}, WALK, store);
			expect(yield* words(store)).toEqual([
				"Wactive",
				"Wbothown",
				"Wbothshared",
				"Wshared",
			]);
			yield* runService(erasePerson, { person: quiet }, root, store);
			expect(yield* words(store)).toEqual(["Wactive"]);
		}),
	));

test("the shortest period takes nothing of whoever used the service today or the day before", () =>
	withStore((store) =>
		Effect.gen(function* () {
			for (const [days, text] of [
				[0, "Wtoday"],
				[1, "Wyesterday"],
				[2, "Wbefore"],
			] as const) {
				const id = yield* someone(store, "ada", days);
				yield* talked(store, brief, id, text);
			}
			yield* runService(keep, {}, WALK, store);
			expect(yield* words(store)).toEqual(["Wtoday", "Wyesterday"]);
		}),
	));

test("a walk killed while it keeps finishes the day when it is taken up again: nobody is erased twice, nor whoever came back meanwhile", () =>
	withStore((store) =>
		Effect.gen(function* () {
			const first = yield* someone(store, "first", 93);
			const second = yield* someone(store, "second", 92);
			const back = yield* someone(store, "back", 91);
			yield* store.sql`INSERT INTO "user" (id, name, email, "updatedAt", "lastActive")
				SELECT 'many-' || n, 'many', 'many-' || n || '@example.com', now(), now()::date - 90 FROM generate_series(1, 100) AS n`;
			const last = yield* someone(store, "last", 89);
			yield* talked(store, chat, first, "Wfirst", false);
			yield* talked(store, chat, second, "Wsecond");
			yield* talked(store, chat, back, "Wback");
			yield* talked(store, chat, last, "Wlast");
			const slow = flowOn(chat.name, second);
			yield* store.sql.unsafe(`CREATE FUNCTION slow() RETURNS trigger AS $$ BEGIN
				IF NEW.entity_id LIKE '${slow}%' THEN PERFORM pg_sleep(3); END IF; RETURN NEW; END $$ LANGUAGE plpgsql`);
			yield* store.sql`CREATE TRIGGER slow BEFORE UPDATE ON facts FOR EACH ROW EXECUTE FUNCTION slow()`;
			const killed = yield* Effect.forkChild(walked(store, "killed"));
			while ((yield* words(store)).includes("Wfirst")) {
				yield* Effect.sleep("20 millis");
			}
			yield* Fiber.interrupt(killed);
			expect(yield* words(store)).toEqual(["Wback", "Wlast", "Wsecond"]);
			yield* store.sql`DROP TRIGGER slow ON facts`;
			yield* store.sql`UPDATE "user" SET "lastActive" = now()::date WHERE id = ${back}`;
			const ofFirst = store.sql`SELECT entity_id, seq, kind, payload, xmin::text AS written
				FROM facts WHERE entity_id LIKE ${`${flowOn(chat.name, first)}%`} ORDER BY entity_id, seq`;
			const before = yield* ofFirst;
			expect(yield* walked(store, "killed")).toMatchObject({
				failure: { _tag: "Waiting" },
			});
			expect(yield* words(store)).toEqual(["Wback"]);
			expect(yield* ofFirst).toEqual(before);
			const kept = yield* store.sql<{ kind: string }>`SELECT kind FROM facts
				WHERE entity_id = ${flowOn(NAME, "killed")} AND payload->>'step' = 'keep-1' ORDER BY seq`;
			expect(kept.filter(({ kind }) => kind === "step_completed")).toHaveLength(
				1,
			);
		}),
	));

test("an entity two wrote loses the quiet person's words alone; a chat of theirs left waiting for them is ended with them, and a day done is not done again", () =>
	withStore((store) =>
		Effect.gen(function* () {
			const quiet = yield* someone(store, "quiet", 90);
			const bob = yield* someone(store, "bob", 1);
			yield* noted(store, "shared", quiet, "Wquiet");
			yield* noted(store, "shared", bob, "Wbob", 1);
			yield* talked(store, chat, quiet, "Wwaiting", false);
			yield* talked(store, chat, bob, "Wbobwaits", false);
			const { day } = yield* runService(keep, {}, WALK, store);
			expect(yield* words(store)).toEqual(["Wbob", "Wbobwaits"]);
			const open =
				yield* store.sql`SELECT id FROM instances WHERE state = 'waiting'`;
			expect(open).toEqual([{ id: flowOn(chat.name, bob) }]);
			yield* noted(store, "later", quiet, "Wlater");
			yield* runService(keep, { day }, WALK, store);
			expect(yield* words(store)).toContain("Wlater");
			yield* runService(keep, { day: "2020-01-01" }, WALK, store);
			expect(yield* words(store)).not.toContain("Wlater");
		}),
	));

test("one person's failure is told without their id and stops nobody else's, and a run after it takes what it left", () =>
	withStore((store) =>
		Effect.gen(function* () {
			const stuck = yield* someone(store, "stuck", 90);
			const next = yield* someone(store, "next", 89);
			yield* noted(store, "stuck", stuck, "Wstuck");
			yield* noted(store, "next", next, "Wnext");
			yield* store.sql.unsafe(`CREATE FUNCTION refuse() RETURNS trigger AS $$ BEGIN
				IF NEW.entity_id = 'Test:stuck' THEN RAISE EXCEPTION 'no % here', '${stuck}'; END IF; RETURN NEW; END $$ LANGUAGE plpgsql`);
			yield* store.sql`CREATE TRIGGER refuse BEFORE UPDATE ON facts FOR EACH ROW EXECUTE FUNCTION refuse()`;
			const told = vi.spyOn(process.stderr, "write").mockReturnValue(true);
			yield* runService(keep, {}, WALK, store);
			const lines = told.mock.calls.map(([line]) => String(line));
			told.mockRestore();
			expect(lines.join("")).toContain(
				"Erasure.walk: Test of one person was not erased",
			);
			expect(lines.join("")).not.toContain(stuck);
			expect(lines.join("")).not.toContain("here");
			expect(yield* words(store)).toEqual(["Wstuck"]);
			yield* store.sql`DROP TRIGGER refuse ON facts`;
			yield* runService(keep, {}, WALK, store);
			expect(yield* words(store)).toEqual([]);
		}),
	));

test("what an erasure left in another person's open flow is taken by the walk's next day once that flow is over", () =>
	withStore((store) =>
		Effect.gen(function* () {
			const ada = yield* someone(store, "ada", 0);
			const bob = yield* someone(store, "bob", 0);
			const root = callerOf(yield* someone(store, "root", 0), ADMIN);
			yield* store.sql`UPDATE "user" SET role = ${ADMIN} WHERE id = ${root.user?.id ?? ""}`;
			const id = flowOn(order.name, bob);
			yield* talked(store, order, bob, "Wbob", false);
			yield* store.append([
				{
					entityId: `${id}/inbox`,
					facts: [
						{
							type: "message_received",
							name: "say",
							payload: { text: "Wada" },
							from: userParty(ada),
						},
					],
					after: 1,
				},
			]);
			const remainder = store.sql`SELECT person FROM erasure_remainder`;
			expect(
				yield* runService(erasePerson, { person: ada }, root, store),
			).toMatchObject({ state: "erased", whenOver: [{ id: `${id}/inbox` }] });
			expect(yield* remainder).toEqual([{ person: ada }]);
			yield* runService(keep, {}, WALK, store);
			expect(yield* words(store)).toEqual(["Wada", "Wbob"]);
			expect(yield* remainder).toEqual([{ person: ada }]);
			yield* Effect.exit(
				runFlow(order as typeof chat, {
					store,
					id,
					input: null,
					worker: "test",
					by: userParty(bob),
				}),
			);
			yield* runService(keep, {}, WALK, store);
			expect(yield* words(store)).toEqual(["Wbob"]);
			expect(yield* remainder).toEqual([]);
		}),
	));

test("a walk of version 1 open at its rest crosses to this version and goes on", () =>
	withStore((store) =>
		Effect.gen(function* () {
			const { id, facts } = yield* historyAt(
				`${import.meta.dirname}/../../src/modules/Erasure/flows/walk.from-1.history.json`,
				() => Effect.die("no history of version 1"),
			);
			const quiet = yield* someone(store, "quiet", 45);
			yield* talked(store, chat, quiet, "Wquiet");
			for (const { seq, ...fact } of facts) {
				yield* store.append([
					{
						entityId: fact.entityId,
						facts: [{ ...fact.payload, type: fact.kind } as never],
						after: seq - 1,
					},
				]);
			}
			const subject = definition(testDeps({ every: "1 hour" }));
			const crossed = yield* migrate(store, subject, id, { apply: true });
			expect(crossed.problem).toBeUndefined();
			const segment = `${id}#2`;
			expect(
				yield* Effect.result(
					runFlow(subject, {
						store,
						id: segment,
						input: {},
						worker: "test",
						interval: "1 millis",
					}),
				),
			).toMatchObject({ failure: { _tag: "Waiting" } });
			expect(yield* words(store)).toEqual([]);
			const [row] =
				yield* store.sql`SELECT version, state FROM instances WHERE id = ${segment}`;
			expect(row).toEqual({ version: "3", state: "waiting" });
		}),
	));
