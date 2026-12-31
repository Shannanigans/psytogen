import { Effect, Schema } from "effect";
import { expect, test } from "vitest";
import {
	eraseStream,
	flow,
	inboxOf,
	type MarkedFlow,
	memoryStore,
	type NewFact,
	type PersonFact,
	type PostgresStore,
	postgresStore,
	readStream,
	replay,
	requestAt,
	runFlow,
	step,
} from "../../src/index.js";
import { marksOf, person, personal } from "../../src/personal.js";
import { withTestDatabase } from "../database.js";

const { Literal, NullOr, String: Text, Struct, Union } = Schema;
const Fact = Union([
	Struct({ type: Literal("Placed"), of: person(Text), note: personal(Text) }),
	Struct({ type: Literal("Noted"), name: personal(Text) }),
	Struct({
		type: Literal("Said"),
		each: Schema.Array(Struct({ by: person(Text), text: personal(Text) })),
	}),
	Struct({ type: Literal("Agreed"), by: person(Text), to: Text }),
]);
const versions = { Placed: 1, Noted: 1, Said: 1, Agreed: 1 };
const FACTS = { Fact, versions, upcast: {}, marks: marksOf(Fact) };

const TALK: MarkedFlow = {
	name: "Chat.talk",
	input: Struct({
		topic: personal(NullOr(Text)),
		of: Schema.optionalKey(Struct({ who: person(Text), said: personal(Text) })),
	}),
	waits: {
		say: { answer: "anyone", payload: Struct({ text: personal(Text) }) },
	},
};

const start = (more: object = {}): NewFact => ({
	type: "flow_started",
	flow: "Chat.talk",
	version: "1",
	by: "user:ada",
	...more,
});
const took = (from: string | undefined, text: string, name = "say") => ({
	type: "wait_ended",
	name: "next",
	took: name,
	payload: { text },
	...(from === undefined ? {} : { from }),
});
const sent = (from: string, payload: object, name = "say"): NewFact => ({
	type: "message_received",
	name,
	payload,
	from,
});
const stepped = (step: string, more: object): NewFact => ({
	type: "step_completed",
	step,
	...more,
});
const answered = (text: string) => ({ type: "model_answered", text });
const CLOSED = { type: "flow_closed", to: "agent:help#9" };
const passed = (payload: NewFact) => ({
	kind: payload.type,
	at: 1_000,
	payload,
});

const FLOW = "Chat.talk:1";
const ENDED = "Chat.talk:2";
const REQUEST = requestAt(FLOW, "refund");

const STREAMS: Readonly<Record<string, ReadonlyArray<NewFact>>> = {
	"Order:1": [
		{ type: "Placed", of: "ada", note: "ADA-1" },
		{ type: "Noted", name: "ADA-2" },
		{
			type: "Said",
			each: [
				{ by: "user:bob", text: "BOB-1" },
				{ by: "ada", text: "ADA-3" },
				{ by: "", text: "UNNAMED-1" },
			],
		},
		{ type: "Agreed", by: "bob", to: "the terms" },
	],
	[FLOW]: [
		start({ input: { topic: "ADA-1", of: { who: "bob", said: "BOB-1" } } }),
		took("user:bob", "BOB-2"),
		took("user:ada", "ADA-2"),
		took("user:bob", "UNSTATED-1 of bob", "dropped"),
		{
			...took("user:bob", ""),
			payload: { text: "BOB-3", to: "ada", re: "UNSTATED-2" },
		},
		stepped("reply", {
			result: "ADA-3",
			whose: "user:ada",
			instructions: "ADA-6",
		}),
		stepped("gate", { refused: { reason: "ADA-7", next: "n" } }),
		stepped("tool", {
			result: { type: "tool_unavailable", reason: "ADA-8", next: "n" },
		}),
		{
			type: "wait_ended",
			name: `ended:${ENDED}`,
			payload: { result: "ADA-9" },
		},
		stepped("other", {
			result: "BOB-4",
			whose: "user:bob",
			instructions: "SEVERAL-1",
		}),
		{ type: "step_attempted", step: "reply", error: "ADA-4" },
		{ type: "flow_completed", result: { said: "ADA-5" } },
	],
	[ENDED]: [
		start({ input: { topic: "ADA-1" } }),
		{
			type: "flow_failed",
			by: "user:bob",
			error: "ended by user:bob: ANOTHERS-1",
			reason: "ANOTHERS-1",
		},
	],
	[inboxOf(FLOW)]: [
		sent("user:ada", { text: "ADA-1" }),
		sent("user:bob", { text: "BOB-1" }),
		sent("user:bob", { said: "UNSTATED-1", to: "user:ada" }, "dropped"),
	],
	[inboxOf("user:ada")]: [
		sent("agent:help", { text: "ADA-1" }),
		sent("user:bob", { text: "BOB-1 to ada" }),
		sent("user:ada", { text: "ADA-2" }),
	],
	[REQUEST]: [
		{
			type: "request_opened",
			opened: {
				call: { name: "refund", input: { why: "ADA-1" } },
				for: "user:ada",
				may: ["user:bob"],
				why: "ADA-2",
			},
		},
		{ type: "request_declined", by: "user:bob", reason: "BOB-1 to ada" },
	],
	"receipt:own": [
		{ type: "service_ran", input: "d", by: "user:ada", result: "ADA-1" },
	],
	"receipt:for": [
		{
			type: "service_ran",
			input: "d",
			by: "user:bob",
			for: "user:ada",
			result: "SEVERAL-1",
		},
	],
	"agent:each": [
		start({ input: { topic: null }, by: "user:admin" }),
		took("user:ada", "ADA-1"),
		stepped("answer", { result: answered("ADA-2"), whose: "user:ada" }),
		took("user:bob", "BOB-1"),
		{ ...CLOSED, to: "agent:each#2" },
	],
	"agent:each#2": [
		start({
			by: "user:admin",
			whose: ["user:ada", "user:bob"],
			input: { topic: "SEVERAL-1", of: { who: "ada", said: "ADA-1" } },
		}),
		stepped("answer", { result: answered("BOB-1"), whose: "user:bob" }),
		{ ...CLOSED, to: "agent:each#3" },
	],
	"agent:each#3": [
		start({ by: "user:admin", whose: ["user:ada"], input: { topic: "ADA-1" } }),
		took("user:bob", "BOB-1"),
		stepped("answer", {
			result: answered("BOB-2"),
			whose: "user:bob",
			instructions: "SEVERAL-1",
		}),
		{ ...CLOSED, to: "agent:each#4" },
	],
	[inboxOf("agent:help")]: [
		sent("user:ada", { text: "ADA-1" }),
		sent("user:bob", { text: "BOB-1" }),
	],
	"agent:help": [
		start({ input: { topic: null }, by: "user:admin" }),
		took("user:ada", "ADA-1"),
		stepped("answer", { result: answered("ADA-2"), whose: "user:ada" }),
		stepped("old summary", { result: answered("NOBODYS-1") }),
		{ type: "step_attempted", step: "summary", error: "TURN-1 of ada" },
		took("user:bob", "BOB-1"),
		stepped("tool", { refused: { reason: "TURN-1 of bob", next: "n" } }),
		{ ...CLOSED, to: "agent:help#2" },
	],
	"agent:help#2": [
		start({
			by: "user:admin",
			input: { topic: "MEMORY-1", of: { who: "ada", said: "MEMORY-2" } },
			snapshot: {
				from: "agent:help",
				at: 1,
				spent: 0,
				open: [],
				passed: [
					passed(took("user:ada", "ADA-1")),
					passed(took("user:bob", "BOB-1")),
				],
			},
		}),
		stepped("answer", {
			result: answered("BOB-2"),
			whose: "user:bob",
			instructions: "MEMORY-3",
		}),
		{ ...CLOSED, to: "agent:help#3" },
	],
	"agent:help#3": [
		start({ by: "user:admin", whose: [], input: { topic: "the memory" } }),
		took("user:bob", "BOB-1"),
		took("user:ada", "ADA-1"),
		{ type: "flow_completed", result: "TURN-1 of ada" },
	],
};

const using = (use: (store: PostgresStore) => Effect.Effect<void, unknown>) =>
	withTestDatabase((url) =>
		Effect.runPromise(
			Effect.scoped(
				Effect.gen(function* () {
					const store = yield* postgresStore(url, {
						facts: [FACTS],
						flows: [TALK],
					});
					yield* store.setup;
					yield* use(store);
				}),
			),
		),
	);

const planted = (store: PostgresStore) =>
	Effect.forEach(
		Object.entries(STREAMS),
		([entityId, facts]) =>
			store.append([
				{ entityId, facts, ...(entityId === "Order:1" ? { versions } : {}) },
			]),
		{ discard: true },
	);

const TEXT =
	/\b(?:ADA|BOB|ANOTHERS|UNSTATED|UNNAMED|SEVERAL|NOBODYS|MEMORY|TURN)-\d(?: \w+ \w+)?/g;
const textsOf = (value: unknown): ReadonlyArray<string> =>
	[...(JSON.stringify(value).match(TEXT) ?? [])].sort();

const reading = (
	store: PostgresStore,
	id: string,
	who: string,
	limit?: number,
) =>
	Effect.gen(function* () {
		const facts: Array<PersonFact> = [];
		for (let after: number | undefined = 0; after !== undefined; ) {
			const page: Effect.Success<ReturnType<typeof readStream>> =
				yield* readStream(store, id, { person: who, after, limit });
			facts.push(...page.facts);
			after = page.next;
		}
		return facts;
	});

const inStream = (store: PostgresStore, id: string) =>
	Effect.map(store.load(id), (facts) =>
		textsOf(facts.map(({ payload }) => payload)),
	);

const less = (all: ReadonlyArray<string>, some: ReadonlyArray<string>) => {
	const left = [...all];
	for (const each of some) {
		const at = left.indexOf(each);
		expect(at, `${each} among ${left}`).toBeGreaterThanOrEqual(0);
		left.splice(at, 1);
	}
	return left;
};

test.each([
	["ada", "ADA-", "BOB-1 to ada"],
	["bob", "BOB-", undefined],
])(
	"%s is read their own text of every kind of stream and nobody else's, and an erasure then takes all of it, and beside it only what the read says it kept or an agent's own",
	(who, own, toThem) =>
		using((store) =>
			Effect.gen(function* () {
				yield* planted(store);
				const cases = new Set<string>();
				for (const id of Object.keys(STREAMS)) {
					const before = yield* inStream(store, id);
					const read = yield* reading(store, id, who);
					const answered = textsOf(read);
					expect(answered, id).toEqual(
						before.filter((text) => text.startsWith(own)),
					);
					expect(yield* reading(store, id, `user:${who}`, 1), id).toEqual(read);

					const erased = yield* eraseStream(store, id, {
						person: who,
						by: "user:admin",
					});
					expect(erased.left, id).toBe(undefined);
					const beside = less(
						less(before, yield* inStream(store, id)),
						answered,
					);
					const told = read.flatMap(({ withheld = [] }) => withheld);
					const kept = beside.filter(
						(text) => !/^(?:NOBODYS|MEMORY)-/.test(text),
					);
					for (const text of beside) {
						expect(
							text === toThem || /^(?:ADA|BOB)-/.test(text) === false,
							`${id}: ${text}`,
						).toBe(true);
						if (text.startsWith("TURN-")) expect(text).toContain(who);
						cases.add(
							text === toThem ? "ANOTHERS" : String(text.split("-")[0]),
						);
					}
					expect(told.length, id).toBe(kept.length);
					expect(yield* readStream(store, id, { person: who })).toEqual({
						facts: [],
					});
				}
				expect([...cases].sort()).toEqual([
					...(toThem === undefined ? [] : ["ANOTHERS"]),
					"MEMORY",
					"NOBODYS",
					"SEVERAL",
					"TURN",
					...(who === "ada" ? ["UNNAMED"] : []),
					"UNSTATED",
				]);
			}),
		),
);

test("each text says what it is: its fact, its field, its step or message, and when, one a segment's start carries as the fact it was; what is kept says why and none of it", () =>
	using((store) =>
		Effect.gen(function* () {
			yield* planted(store);
			const at = expect.any(Date);
			expect(yield* reading(store, "Order:1", "ada")).toEqual([
				{
					seq: 1,
					kind: "Placed",
					at,
					texts: [{ field: "note", value: "ADA-1" }],
				},
				{
					seq: 2,
					kind: "Noted",
					at,
					texts: [{ field: "name", value: "ADA-2" }],
				},
				{
					seq: 3,
					kind: "Said",
					at,
					texts: [{ field: "each[].text", value: "ADA-3" }],
					withheld: [
						{
							field: "each[].text",
							why: expect.stringContaining("names nobody"),
						},
					],
				},
			]);
			expect(yield* reading(store, "agent:help#2", "ada")).toEqual([
				{
					seq: 1,
					kind: "wait_ended",
					name: "say",
					at: new Date(1_000),
					texts: [{ field: "payload.text", value: "ADA-1" }],
				},
			]);
			expect(yield* reading(store, "agent:each#2", "bob")).toEqual([
				{
					seq: 1,
					kind: "flow_started",
					at,
					texts: [],
					withheld: [
						{
							field: "input.topic",
							why: expect.stringContaining("several people"),
						},
					],
				},
				{
					seq: 2,
					kind: "step_completed",
					name: "answer",
					at,
					texts: [{ field: "result", value: answered("BOB-1") }],
				},
			]);
			expect(yield* reading(store, "receipt:for", "ada")).toEqual([
				{
					seq: 1,
					kind: "service_ran",
					at,
					texts: [],
					withheld: [
						{ field: "result", why: expect.stringContaining("several people") },
					],
				},
			]);
		}),
	));

test("an open flow is read, nothing written; who a stream does not name, and who names no stream, are answered alike; a store in memory refuses", () =>
	using((store) =>
		Effect.gen(function* () {
			const id = "Chat.talk:open";
			yield* store.append([
				{
					entityId: id,
					facts: [
						start({ input: { topic: "ADA-1" } }),
						took("user:bob", "BOB-1"),
					],
				},
			]);
			const everything = store.sql`SELECT f.*, f.xmin::text AS row, p.person, p.holds,
				p.xmin::text AS kept FROM facts AS f JOIN person_streams AS p USING (entity_id)
				ORDER BY f.id, p.person`;
			const before = yield* everything;
			expect(textsOf(yield* reading(store, id, "ada"))).toEqual(["ADA-1"]);
			expect(textsOf(yield* reading(store, id, "bob"))).toEqual(["BOB-1"]);
			expect(yield* readStream(store, id, { person: "bob", limit: 1 })).toEqual(
				{ facts: [], next: 1 },
			);
			expect(yield* everything).toEqual(before);

			const absent = yield* readStream(store, "Chat.talk:none", {
				person: "ada",
			});
			expect(yield* readStream(store, id, { person: "eva" })).toEqual(absent);
			expect(absent).toEqual({ facts: [] });

			const memory = memoryStore();
			const refusals = [
				yield* Effect.flip(readStream(memory, id, { person: "ada" })),
				yield* Effect.flip(
					eraseStream(memory, id, { person: "ada", by: "user:admin" }),
				),
			];
			expect(refusals[0]).toEqual(refusals[1]);
		}),
	));

test("a caught failure's words and value are the starter's: read to them alone, and emptied, a replay says erased", () =>
	using((store) =>
		Effect.gen(function* () {
			const id = "Chat.talk:caught";
			const talk = flow(
				"Chat.talk",
				() =>
					Effect.gen(function* () {
						const said = yield* step(
							"find",
							Effect.fail({ _tag: "NotFound", who: "ADA-2" } as const),
						).pipe(
							Effect.catchTag("NotFound", ({ who }) => Effect.succeed(who)),
						);
						return yield* step(
							"next",
							Effect.succeed({ result: String(said).length }),
						);
					}),
				{ version: "1", input: Schema.Any, waits: {} },
			);
			yield* runFlow(talk, {
				store,
				id,
				input: { topic: null },
				worker: "w",
				by: "user:ada",
			});
			expect((yield* replay(talk, { store, id })).divergence).toBe(undefined);
			expect(
				(yield* reading(store, id, "ada")).filter(
					({ kind }) => kind === "step_failed",
				),
			).toHaveLength(1);
			expect(textsOf(yield* reading(store, id, "bob"))).toEqual([]);

			yield* eraseStream(store, id, { person: "ada", by: "user:admin" });
			const rows = yield* store.load(id);
			expect(JSON.stringify(rows)).not.toContain("ADA-2");
			const failed = rows.find(({ kind }) => kind === "step_failed");
			expect(failed?.payload).toMatchObject({ error: "", failure: null });
			expect(yield* replay(talk, { store, id })).toMatchObject({
				divergence: undefined,
				erased: failed?.seq,
				words: expect.stringContaining("erased"),
			});
		}),
	));
