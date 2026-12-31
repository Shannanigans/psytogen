import {
	CallerRead,
	exclusive,
	flow,
	type MarkedFacts,
	type PostgresStore,
	postgresStore,
	runFlow,
	runUnitOfWork,
	type Store,
	signal,
	userParty,
	wait,
} from "@psytogen/flow";
import { marksOf, person, personal } from "@psytogen/flow/personal";
import { Effect, Schema } from "effect";
import { expect, test } from "vitest";
import { withTestDatabase } from "../../../flow/test/database.ts";
import { erasePersonStreams } from "../../src/erase-person.ts";

const Fact = Schema.Union([
	Schema.Struct({
		type: Schema.Literal("Noted"),
		by: person(Schema.String),
		text: personal(Schema.String),
	}),
]);
const FACTS: ReadonlyArray<MarkedFacts> = [
	{ Fact, marks: marksOf(Fact), versions: {}, upcast: {} },
];

const listening = flow(
	"Note.listen",
	(_: null, { waitFor }) =>
		Effect.gen(function* () {
			yield* waitFor("said");
			yield* waitFor("over");
			return null;
		}),
	{
		version: "1",
		input: Schema.Null,
		waits: {
			said: {
				answer: "anyone",
				payload: Schema.Struct({ text: personal(Schema.String) }),
			},
			over: { answer: "anyone", payload: Schema.Null },
		},
	},
);

const using = (use: (store: PostgresStore) => Effect.Effect<void, unknown>) =>
	withTestDatabase((url) =>
		Effect.runPromise(
			Effect.scoped(
				Effect.gen(function* () {
					const store = yield* postgresStore(url, {
						facts: FACTS,
						flows: [listening],
					});
					yield* store.setup;
					yield* use(store);
				}),
			),
		),
	);

const ADA = { source: "command", user: { id: "ada" } } as const;

const listen = (store: Store, id: string, by: string) =>
	Effect.exit(
		runFlow(listening, {
			store,
			id,
			input: null,
			worker: "w",
			by: userParty(by),
		}),
	);

const says = (store: Store, id: string, text: string) =>
	signal(store, listening, id, "said", { text }).pipe(
		Effect.provideService(CallerRead, Effect.succeed(ADA)),
	);

const noted = (store: Store, id: string, by: string, text: string) =>
	store.append([
		{ entityId: `Note:${id}`, facts: [{ type: "Noted", by, text }] },
	]);

const eraseAda = (store: Store) =>
	runUnitOfWork(
		erasePersonStreams("ada", { by: "user:root", reason: "gone" }),
		store,
	);

const holding = (store: PostgresStore, words: string) =>
	Effect.map(
		store.sql<{
			readonly id: string;
		}>`SELECT DISTINCT entity_id AS id FROM facts
			WHERE strpos(payload::text, ${words}) > 0 ORDER BY 1`,
		(rows) => rows.map(({ id }) => id),
	);

const asErased = (
	store: PostgresStore,
	nth: number,
	then: Effect.Effect<unknown, unknown>,
): PostgresStore => {
	let erased = 0;
	return {
		...store,
		append: (writes, options) =>
			Effect.gen(function* () {
				const erases = writes.some(({ facts }) =>
					facts.some(({ type }) => type === "person_erased"),
				);
				if (erases) erased += 1;
				if (erases && erased === nth) yield* Effect.orDie(then);
				return yield* store.append(writes, options);
			}),
	};
};

test("an erasure stopped between two streams leaves the first erased and the second whole, and the next call takes the rest, another person's unmoved", () =>
	using((store) =>
		Effect.gen(function* () {
			yield* noted(store, "1", "ada", "ADA-ONE");
			yield* noted(store, "2", "ada", "ADA-TWO");
			yield* noted(store, "3", "bob", "BOB-THREE");
			const second = yield* store.load("Note:2");

			const stopped = yield* Effect.exit(
				eraseAda(asErased(store, 2, Effect.die("stopped"))),
			);
			expect(stopped._tag).toBe("Failure");
			expect(yield* holding(store, "ADA-")).toEqual(["Note:2"]);
			expect((yield* store.load("Note:1")).map(({ kind }) => kind)).toEqual([
				"Noted",
				"person_erased",
			]);
			expect(yield* store.load("Note:2")).toEqual(second);

			expect(yield* eraseAda(store)).toMatchObject({ facts: 1, left: [] });
			expect(yield* holding(store, "ADA-")).toEqual([]);
			expect(yield* holding(store, "BOB-")).toEqual(["Note:3"]);
			expect(yield* eraseAda(store)).toMatchObject({ facts: 0, left: [] });
		}),
	));

test("what is written of a person while their streams are erased, behind the walk or in a flow begun meanwhile, is taken by the same call", () =>
	using((store) =>
		Effect.gen(function* () {
			yield* noted(store, "5", "ada", "ADA-FIVE");
			const meanwhile = Effect.gen(function* () {
				yield* noted(store, "0", "ada", "ADA-LATE");
				yield* listen(store, "Note.listen:late", "ada");
				yield* says(store, "Note.listen:late", "ADA-SAID");
				yield* listen(store, "Note.listen:late", "ada");
			});
			const beside = Effect.promise(() => Effect.runPromise(meanwhile));

			expect(yield* eraseAda(asErased(store, 1, beside))).toMatchObject({
				ended: 1,
				left: [],
				whenOver: [],
			});
			expect((yield* store.load("Note:0")).length).toBe(2);
			expect(yield* holding(store, "ADA-")).toEqual([]);
		}),
	));

test("a flow of theirs a worker runs is left, its inbox too; another person's open flow that holds their text is apart, whenOver, and a call made once it is over takes it", () =>
	using((store) =>
		Effect.gen(function* () {
			for (const [id, by] of [
				["Note.listen:hers", "ada"],
				["Note.listen:taken", "bob"],
				["Note.listen:unread", "bob"],
			] as const) {
				yield* listen(store, id, by);
				yield* says(store, id, "ADA-SAID");
			}
			yield* listen(store, "Note.listen:taken", "bob");

			const held = yield* exclusive(
				store.sql,
				"Note.listen:hers",
				eraseAda(store),
			);
			if (held._tag === "None") throw new Error("the lock was not free");
			const ids = (of: ReadonlyArray<{ readonly id: string }>) =>
				of.map(({ id }) => id).sort();
			expect(ids(held.value.left)).toEqual([
				"Note.listen:hers",
				"Note.listen:hers/inbox",
			]);
			expect(ids(held.value.whenOver)).toEqual([
				"Note.listen:taken",
				"Note.listen:unread/inbox",
			]);

			expect(yield* eraseAda(store)).toMatchObject({
				ended: 1,
				left: [],
				whenOver: held.value.whenOver,
			});
			expect(yield* holding(store, "ADA-")).toEqual([
				"Note.listen:taken",
				"Note.listen:unread/inbox",
			]);

			for (const id of ["Note.listen:taken", "Note.listen:unread"]) {
				yield* signal(store, listening, id, "over", null).pipe(
					Effect.provideService(CallerRead, Effect.succeed(ADA)),
				);
				yield* listen(store, id, "bob");
			}
			expect(yield* eraseAda(store)).toMatchObject({ left: [], whenOver: [] });
			expect(yield* holding(store, "ADA-")).toEqual([]);
		}),
	));

const chatting = flow("Note.chat", (_: null, { waitFor }) => waitFor("say"), {
	version: "1",
	input: Schema.Null,
	waits: {
		say: {
			answer: "starter",
			payload: Schema.Struct({ text: personal(Schema.String) }),
		},
	},
});

const pausing = flow(
	"Note.pause",
	(_: { readonly text: string }) => wait("long", "1 hour"),
	{ version: "1", input: Schema.Struct({ text: personal(Schema.String) }) },
);

const KINDS = [listening, chatting, pausing];

const usingKinds = (
	use: (store: PostgresStore) => Effect.Effect<void, unknown>,
) =>
	withTestDatabase((url) =>
		Effect.runPromise(
			Effect.scoped(
				Effect.gen(function* () {
					const store = yield* postgresStore(url, {
						facts: FACTS,
						flows: KINDS,
					});
					yield* store.setup;
					yield* use(store);
				}),
			),
		),
	);

const eraseKind = (
	store: Store,
	kind: string,
	still: Effect.Effect<boolean> = Effect.succeed(true),
) =>
	runUnitOfWork(
		erasePersonStreams("ada", {
			by: "user:root",
			reason: "quiet",
			only: {
				kind,
				still,
				starters: (name, on) => name === "Note.chat" && on === "say",
			},
		}),
		store,
	);

const words = (store: PostgresStore) =>
	Effect.map(
		store.sql<{ text: string }>`SELECT DISTINCT word[1] AS text
			FROM facts, regexp_matches(payload::text, 'W[a-z]+', 'g') AS word ORDER BY 1`,
		(rows) => rows.map(({ text }) => text),
	);

test("one kind of a person's streams is erased, another kind's and another person's words left; asked before each stream, it stops once they are back", () =>
	usingKinds((store) =>
		Effect.gen(function* () {
			yield* noted(store, "one", "ada", "Wone");
			yield* store.append([
				{
					entityId: "Note:one",
					facts: [{ type: "Noted", by: "bob", text: "Wbob" }],
					after: 1,
				},
			]);
			yield* noted(store, "two", "ada", "Wtwo");
			yield* listen(store, "Note.listen:n", "ada");
			yield* says(store, "Note.listen:n", "Wsaid");
			let asked = 0;
			const back = Effect.sync(() => {
				asked += 1;
				return asked === 1;
			});
			expect(yield* eraseKind(store, "Note", back)).toMatchObject({ facts: 1 });
			expect(yield* words(store)).toEqual(["Wbob", "Wsaid", "Wtwo"]);
			expect(yield* eraseKind(store, "Note")).toMatchObject({
				facts: 1,
				left: [],
			});
			expect(yield* words(store)).toEqual(["Wbob", "Wsaid"]);
			expect(yield* eraseKind(store, "Note")).toMatchObject({ facts: 0 });
		}),
	));

test("of one kind of flow, one waiting for its person is ended and emptied; one waiting on a timer, on anybody, or another person's is left open", () =>
	usingKinds((store) =>
		Effect.gen(function* () {
			const begin = <I>(
				of: Parameters<typeof runFlow<I, unknown, never>>[0],
				id: string,
				by: string,
				input: I,
			) =>
				Effect.exit(
					runFlow(of, {
						store,
						id,
						input,
						worker: "w",
						by: userParty(by),
						interval: "1 millis",
					}),
				);
			yield* begin(chatting as never, "Note.chat:ada", "ada", null);
			yield* store.append([
				{
					entityId: "Note.chat:ada/inbox",
					facts: [
						{
							type: "message_received",
							name: "say",
							payload: { text: "Wchat" },
							from: "user:ada",
						},
					],
				},
			]);
			yield* begin(pausing as never, "Note.pause:ada", "ada", {
				text: "Wpause",
			});
			for (const by of ["ada", "bob"]) {
				yield* listen(store, `Note.listen:${by}`, by);
				yield* says(store, `Note.listen:${by}`, `Wto${by}`);
			}
			expect(yield* eraseKind(store, "Note.chat")).toMatchObject({
				ended: 1,
				left: [],
			});
			for (const kind of ["Note.pause", "Note.listen"]) {
				const { ended, left } = yield* eraseKind(store, kind);
				expect(ended).toBe(0);
				expect(left.length, kind).toBeGreaterThan(0);
			}
			expect(yield* words(store)).toEqual(["Wpause", "Wtoada", "Wtobob"]);
			const open = yield* store.sql<{
				id: string;
			}>`SELECT id FROM instances WHERE state = 'waiting' ORDER BY id`;
			expect(open.map(({ id }) => id)).toEqual([
				"Note.listen:ada",
				"Note.listen:bob",
				"Note.pause:ada",
			]);
		}),
	));

test("of a flow an agent runs at its own id, what a person said to it is reached by no kind, where a conversation of their own is", () =>
	usingKinds((store) =>
		Effect.gen(function* () {
			for (const [id, text] of [
				["agent:support", "Wshared"],
				["Note.chat:own", "Wown"],
			] as const) {
				yield* Effect.exit(
					runFlow(chatting, {
						store,
						id,
						input: null,
						worker: "w",
						by: userParty("ada"),
					}),
				);
				yield* store.append([
					{
						entityId: `${id}/inbox`,
						facts: [
							{
								type: "message_received",
								name: "say",
								payload: { text },
								from: "user:ada",
							},
						],
					},
				]);
			}
			expect(yield* eraseKind(store, "Note.chat")).toMatchObject({ ended: 1 });
			expect(yield* words(store)).toEqual(["Wshared"]);
		}),
	));
