import { Effect, Schema } from "effect";
import { expect, test } from "vitest";
import {
	agentTool,
	answerRequest,
	ask,
	backfillPeople,
	Caller,
	type Calling,
	endFlow,
	eraseStream,
	flow,
	notBackfilled,
	offer,
	openRequest,
	type PostgresStore,
	postgresStore,
	priced,
	REQUEST_WAIT,
	ResultErased,
	recordHistory,
	requestAt,
	requestOf,
	runFlow,
	runGranted,
	runService,
	service,
	stage,
	step,
	trace,
} from "../../src/index.js";
import { scriptedModel } from "../../src/model.js";
import { flatRate } from "../../src/rate.ts";
import { isRefused } from "../../src/states.js";
import { withTestDatabase } from "../database.js";

const ID = "Note.ask:1";
const REQUEST = requestAt(ID, "access");
const ran: string[] = [];

const amend = service({
	name: "amend",
	description: "Amends a note.",
	input: Schema.Struct({ text: Schema.String }),
	run: ({ text }) =>
		Effect.gen(function* () {
			yield* Caller;
			ran.push(text);
			yield* stage({ entityId: "Note:n", facts: [{ type: "Noted" }] });
			return { said: text };
		}),
});
const TOOLS = [agentTool(amend, undefined, { approval: true })];

const answer = service({
	name: "answer",
	description: "Answers a request put to the signed-in person.",
	input: Schema.Struct({ request: Schema.String, granted: Schema.Boolean }),
	run: ({ request, granted }) =>
		answerRequest(
			request,
			granted ? { granted: true } : { granted: false, reason: "BOB-NO" },
		),
});

const asking = offer(
	flow(
		"Note.ask",
		(_, { waitFor }) =>
			Effect.gen(function* () {
				yield* step(
					"access",
					openRequest({
						call: { name: "amend", input: { text: "ADA-INPUT" } },
						for: "user:ada",
						may: ["user:bob"],
						why: "ADA-WHY",
					}),
				);
				const told = yield* waitFor(REQUEST_WAIT);
				if (!told.granted) {
					return "declined";
				}
				yield* runGranted("run", REQUEST, { tools: TOOLS });
				return "ran";
			}),
		{
			version: "1",
			input: Schema.Null,
			waits: {
				[REQUEST_WAIT]: {
					answer: "anyone",
					payload: Schema.Struct({
						request: Schema.String,
						granted: Schema.Boolean,
					}),
				},
			},
		},
	),
	TOOLS,
);

const as = (id: string): Calling => ({ source: "command", user: { id } });
const of = (person: string) => ({ person, by: "user:admin" }) as const;
const marks = { facts: [], flows: [asking] };

const using = (use: (store: PostgresStore) => Effect.Effect<void, unknown>) =>
	withTestDatabase((url) =>
		Effect.runPromise(
			Effect.scoped(
				Effect.gen(function* () {
					const store = yield* postgresStore(url, { flows: [asking] });
					yield* store.setup;
					yield* use(store);
				}),
			),
		),
	);

const run = (store: PostgresStore) =>
	Effect.exit(
		runFlow(asking, {
			store,
			id: ID,
			input: null,
			worker: "w",
			by: "user:eva",
		}),
	);
const answered = (store: PostgresStore, granted: boolean) =>
	runService(answer, { request: REQUEST, granted }, as("bob"), store);

const holding = (store: PostgresStore, id: string) =>
	Effect.map(
		store.sql<{
			readonly person: string;
		}>`SELECT person FROM person_streams WHERE entity_id = ${id}::text AND holds ORDER BY person`,
		(rows) => rows.map(({ person }) => person),
	);

const rowsOf = (store: PostgresStore, id: string) =>
	store.sql<{
		readonly kind: string;
		readonly payload: object;
		readonly erased_at: Date | null;
	}>`SELECT id, seq, kind, version, recorded_at, tx, payload, erased_at
		FROM facts WHERE entity_id = ${id}::text ORDER BY seq`;

const textIn = (rows: ReadonlyArray<{ readonly payload: object }>) =>
	JSON.stringify(rows.map(({ payload }) => payload));

const changed = (
	rows: ReadonlyArray<{ kind: string; erased_at: Date | null }>,
) => rows.flatMap(({ kind, erased_at }) => (erased_at === null ? [] : [kind]));

test("a request is left whole until it is settled, then emptied of whom it was for, and still reads", () =>
	using((store) =>
		Effect.gen(function* () {
			yield* run(store);
			const before = yield* rowsOf(store, REQUEST);
			const left = { emptied: 0, left: { facts: 1 } };
			expect(yield* eraseStream(store, REQUEST, of("ada"))).toMatchObject({
				...left,
				left: { facts: 1, why: expect.stringContaining("is still open") },
			});
			const waiting = store.waitingFor({ person: { id: "bob" }, limit: 10 });
			expect(yield* waiting).toMatchObject([
				{
					request: REQUEST,
					call: { name: "amend", input: { text: "ADA-INPUT" } },
					why: "ADA-WHY",
				},
			]);
			yield* answered(store, true);
			expect(yield* eraseStream(store, REQUEST, of("ada"))).toMatchObject(left);
			expect((yield* rowsOf(store, REQUEST)).slice(0, 1)).toEqual(before);
			expect(yield* waiting).toEqual([]);
			expect(yield* holding(store, REQUEST)).toEqual(["ada"]);

			ran.length = 0;
			yield* run(store);
			expect(ran).toEqual(["ADA-INPUT"]);
			const settled = yield* rowsOf(store, REQUEST);
			expect(yield* eraseStream(store, REQUEST, of("ada"))).toEqual({
				emptied: 1,
			});
			const after = yield* rowsOf(store, REQUEST);
			expect(after.at(-1)?.kind).toBe("person_erased");
			expect(changed(after)).toEqual(["request_opened"]);
			const same = (rows: typeof after) =>
				rows.map(({ payload, erased_at, ...row }) => row);
			expect(same(after.slice(0, -1))).toEqual(same(settled));
			expect(textIn(after)).not.toContain("ADA-");
			expect(yield* holding(store, REQUEST)).toEqual([]);
			expect(yield* eraseStream(store, REQUEST, of("ada"))).toEqual({
				emptied: 0,
			});
			expect(yield* rowsOf(store, REQUEST)).toEqual(after);

			expect(requestOf(yield* store.load(REQUEST))).toMatchObject({
				state: "ran",
				opened: { call: { name: "amend", input: null }, for: "user:ada" },
			});
			expect(yield* waiting).toEqual([]);
			expect(yield* trace(store, ID)).toBeDefined();
			expect(yield* recordHistory(store, ID)).toBeDefined();
		}),
	));

test("who declined a request loses their own words alone, and a reason taken is not read as an empty one", () =>
	using((store) =>
		Effect.gen(function* () {
			yield* run(store);
			yield* answered(store, false);
			expect(yield* holding(store, REQUEST)).toEqual(["ada", "bob"]);
			expect(yield* eraseStream(store, REQUEST, of("bob"))).toEqual({
				emptied: 1,
			});
			const read = requestOf(yield* store.load(REQUEST));
			expect(read).toMatchObject({
				state: "declined",
				opened: { why: "ADA-WHY" },
			});
			expect(read?.reason).toBeUndefined();
			expect(yield* eraseStream(store, REQUEST, of("ada"))).toEqual({
				emptied: 1,
			});
			ran.length = 0;
			yield* run(store);
			expect(ran).toEqual([]);
			expect((yield* store.load(ID)).at(-1)?.payload.result).toBe("declined");
		}),
	));

test("the words of who ended a flow leave the request its end withdrew", () =>
	using((store) =>
		Effect.gen(function* () {
			yield* run(store);
			yield* endFlow(store, ID, { by: "user:bob", reason: "ADA-LEFT" });
			expect(yield* eraseStream(store, REQUEST, of("ada"))).toEqual({
				emptied: 2,
			});
			expect(textIn(yield* rowsOf(store, REQUEST))).not.toContain("ADA-");
		}),
	));

test("a call repeated under an emptied receipt's key is answered as done and never run, another is refused", () =>
	using((store) =>
		Effect.gen(function* () {
			const call = (text: string, by = "bob") =>
				runService(amend, { text }, as(by), store, {
					key: "k",
					for: "user:ada",
				});
			ran.length = 0;
			expect(yield* call("ADA-TEXT")).toEqual({ said: "ADA-TEXT" });
			expect(yield* holding(store, "receipt:k")).toEqual(["ada", "bob"]);
			expect(yield* eraseStream(store, "receipt:k", of("ada"))).toEqual({
				emptied: 1,
			});
			expect(yield* call("ADA-TEXT")).toEqual(
				new ResultErased({ key: "k", service: "amend" }),
			);
			for (const other of [call("other"), call("ADA-TEXT", "carol")]) {
				expect(yield* Effect.flip(other)).toMatchObject({
					reason: "the key k already names a call",
				});
			}
			expect(ran).toEqual(["ADA-TEXT"]);
			expect(yield* eraseStream(store, "receipt:k", of("bob"))).toEqual({
				emptied: 0,
			});
			expect(yield* holding(store, "receipt:k")).toEqual([]);
		}),
	));

test("messages, requests and receipts recorded before are due one backfill, which names whom an append would", () =>
	using((store) =>
		Effect.gen(function* () {
			yield* run(store);
			yield* answered(store, false);
			yield* runService(amend, { text: "x" }, as("bob"), store, {
				key: "k",
				for: "caller",
			});
			expect(yield* notBackfilled(store, marks)).toEqual([]);
			const kept = store.sql`SELECT * FROM person_streams ORDER BY entity_id, person`;
			const byAppend = yield* kept;
			yield* store.sql`DELETE FROM person_streams`;
			yield* store.sql`DELETE FROM person_marks`;
			const due = [
				"message_received",
				"Note.ask",
				"request_declined",
				"request_opened",
				"service_ran",
			];
			expect(yield* notBackfilled(store, marks)).toEqual(due);
			const refused = yield* Effect.flip(
				eraseStream(store, "receipt:k", of("bob")),
			);
			expect(refused.message).toContain("psytogen backfill");
			yield* backfillPeople(store, marks);
			expect(yield* notBackfilled(store, marks)).toEqual([]);
			expect(yield* kept).toEqual(byAppend);
			yield* eraseStream(store, "receipt:k", of("bob"));
			yield* backfillPeople(store, marks);
			expect(yield* holding(store, "receipt:k")).toEqual([]);
		}),
	));

test("an ask's answer goes with the person it says it is of, and a refused ask still reads refused", () =>
	withTestDatabase((url) => {
		const model = scriptedModel([
			{ text: "ADA-TOLD", usage: { model: "m", input: 10, output: 5 } },
		]);
		const said = { prompt: "p", tools: [], whose: "user:ada" } as const;
		const asks = priced(
			offer(
				flow(
					"Note.tell",
					() =>
						Effect.gen(function* () {
							yield* ask("told", model, said);
							yield* ask("refused", model, {
								...said,
								budget: { spent: 1, most: 1 },
							});
							return "done";
						}),
					{ version: "1", input: Schema.Null },
				),
				[],
			),
			{ rates: { scripted: flatRate({ input: 1, output: 1 }) } },
		);
		return Effect.runPromise(
			Effect.scoped(
				Effect.gen(function* () {
					const store = yield* postgresStore(url, { flows: [asks] });
					yield* store.setup;
					const id = "Note.tell:1";
					yield* runFlow(asks, { store, id, input: null, worker: "w" });
					expect(yield* eraseStream(store, id, of("ada"))).toEqual({
						emptied: 1,
					});
					const steps = (yield* store.load(id)).filter(
						({ kind }) => kind === "step_completed",
					);
					expect(steps.map(({ payload }) => payload.result)).toMatchObject([
						null,
						{ type: "ask_refused", reason: "budget" },
					]);
					expect(steps.map(({ payload }) => isRefused(payload))).toEqual([
						false,
						true,
					]);
					expect(yield* trace(store, id)).toBeDefined();
					expect(yield* recordHistory(store, id)).toBeDefined();
				}),
			),
		);
	}));
