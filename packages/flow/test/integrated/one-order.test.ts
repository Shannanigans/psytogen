import { Deferred, Effect, Exit, Result, Schema } from "effect";
import { expect, test } from "vitest";
import {
	agentTool,
	answerRequest,
	backfillPeople,
	endFlow,
	flow,
	inboxOfParty,
	offer,
	openRequest,
	type PostgresStore,
	postgresStore,
	REQUEST_WAIT,
	requestAt,
	runFlow,
	runGranted,
	runService,
	service,
	step,
} from "../../src/index.js";
import { marksOf, person, personal } from "../../src/personal.js";
import { withTestDatabase } from "../database.js";

const using = (
	body: (store: PostgresStore) => Effect.Effect<void, unknown>,
	options?: Parameters<typeof postgresStore>[1],
): Promise<void> =>
	withTestDatabase((url) =>
		Effect.runPromise(
			Effect.scoped(
				Effect.gen(function* () {
					const store = yield* postgresStore(url, options);
					yield* store.setup;
					yield* body(store);
				}),
			),
		),
	);

const outcome = (result: Result.Result<unknown, unknown>) =>
	Result.isSuccess(result)
		? "landed"
		: (result.failure as { readonly _tag: string })._tag;

const slowed = (store: PostgresStore, table: string) =>
	Effect.andThen(
		store.sql`CREATE FUNCTION slow() RETURNS trigger LANGUAGE plpgsql
			AS 'BEGIN PERFORM pg_sleep(0.1); RETURN NEW; END'`,
		store.sql`CREATE TRIGGER slow BEFORE INSERT ON ${store.sql(table)}
			FOR EACH ROW EXECUTE FUNCTION slow()`,
	);

const noop = service({
	name: "noop",
	description: "Does nothing.",
	input: Schema.Struct({}),
	run: () => Effect.succeed("done"),
});
const TOOLS = [agentTool(noop, undefined, { approval: true })];
const answer = service({
	name: "answer",
	description: "Grants a request put to the signed-in person.",
	input: Schema.Struct({ request: Schema.String }),
	run: ({ request }) => answerRequest(request, { granted: true }),
});
const asking = offer(
	flow(
		"Note.ask",
		(_, { waitFor }) =>
			Effect.gen(function* () {
				yield* step(
					"access",
					openRequest({
						call: { name: "noop", input: {} },
						for: "user:ada",
						may: ["user:bob"],
						why: "",
					}),
				);
				const { request } = yield* waitFor(REQUEST_WAIT);
				yield* runGranted("run", request, { tools: TOOLS });
			}),
		{
			version: "1",
			input: Schema.Null,
			waits: {
				[REQUEST_WAIT]: {
					answer: "flow",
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

test("appends naming the same streams in opposite orders all land, each stream's facts and each append's answer in the order given", () =>
	using((store) =>
		Effect.gen(function* () {
			for (const streams of [
				["Account:a", "Account:b"],
				[inboxOfParty("user:bob"), inboxOfParty("user:cy")],
			]) {
				const given = Array.from({ length: 12 }, (_, n) =>
					n % 2 === 0 ? streams : streams.toReversed(),
				);
				const done = yield* Effect.all(
					given.map((ids) =>
						Effect.result(
							store.append(
								ids.map((entityId) => ({
									entityId,
									facts: [{ type: "Moved" }],
								})),
							),
						),
					),
					{ concurrency: 8 },
				);
				expect(
					done.map((result) =>
						Result.isSuccess(result)
							? result.success.map(({ entityId }) => entityId)
							: outcome(result),
					),
				).toEqual(given);
				for (const id of streams) {
					expect((yield* store.load(id)).map(({ seq }) => seq)).toEqual(
						given.map((_, n) => n + 1),
					);
				}
			}
		}),
	));

test("a run that holds no lock and an end of its flow, each writing the journal and the request at once: one lands and the other is stale", () =>
	using((store) =>
		Effect.gen(function* () {
			const id = "Note.ask:1";
			const request = requestAt(id, "access");
			const run = (on: PostgresStore) =>
				Effect.result(
					runFlow(asking, {
						store: on,
						id,
						input: null,
						worker: "w",
						by: "user:ada",
					}),
				);
			expect(outcome(yield* run(store))).toBe("Waiting");
			yield* runService(
				answer,
				{ request },
				{ source: "command", user: { id: "bob" } },
				store,
			);
			yield* slowed(store, "facts");
			const ran = yield* Deferred.make<void>();
			const both = yield* Deferred.make<void>();
			const together: PostgresStore = {
				...store,
				append: (writes, options) =>
					Effect.gen(function* () {
						if (writes.some(({ entityId }) => entityId === request)) {
							const second = !(yield* Deferred.succeed(ran, undefined));
							if (second) yield* Deferred.succeed(both, undefined);
							yield* Deferred.await(both);
						}
						return yield* store.append(writes, options);
					}),
			};
			const done = yield* Effect.all(
				[
					run(together),
					Effect.andThen(
						Deferred.await(ran),
						Effect.result(
							endFlow(together, id, { by: "user:admin", reason: "gone" }),
						),
					),
				],
				{ concurrency: 2 },
			);
			expect(done.map(outcome).sort()).toEqual(["StaleWrite", "landed"]);
		}),
	));

test("a second append in one transaction is refused in words, whatever its streams, nothing landing; one after an append that failed lands", () =>
	using((store) =>
		Effect.gen(function* () {
			const moved = (entityId: string, after?: number) =>
				store.append([{ entityId, facts: [{ type: "Moved" }], after }]);
			for (const [first, second] of [
				["Note:a", "Note:b"],
				["Note:b", "Note:a"],
				["Note:a", "Note:a"],
			] as const) {
				const exit = yield* Effect.exit(
					store.sql.withTransaction(
						Effect.andThen(moved(first), moved(second)),
					),
				);
				expect(String(Exit.isFailure(exit) && exit.cause)).toContain(
					"this transaction has appended already, and one that appends twice can deadlock with another writer of the same streams; next: give all its facts to one append",
				);
				expect(yield* store.load(first)).toEqual([]);
			}
			yield* moved("Note:c");
			yield* store.sql.withTransaction(
				Effect.andThen(Effect.flip(moved("Note:c", 0)), moved("Note:b")),
			);
			expect(yield* store.highest("Note:b")).toBe(1);
		}),
	));

test("a fork and an append at once of the streams it copies to never deadlock", () =>
	using((store) =>
		Effect.gen(function* () {
			yield* store.append([{ entityId: "Note:1", facts: [{ type: "Moved" }] }]);
			yield* store.append([
				{
					entityId: "Note.make:1",
					facts: [
						{
							type: "flow_started",
							flow: "Note.make",
							version: "1",
							input: null,
						},
						{ type: "step_completed", step: "make", entities: ["Note:1"] },
					],
				},
			]);
			yield* slowed(store, "facts");
			const copies = ["Note:1~x", "Note.make:1~x"];
			const done = yield* Effect.all(
				[
					Effect.result(store.fork("Note.make:1", 2, "x")),
					Effect.result(
						store.append(
							copies.map((entityId) => ({
								entityId,
								facts: [{ type: "Moved" }],
							})),
						),
					),
				],
				{ concurrency: 2 },
			);
			expect(done.map(outcome)).not.toContain("StoreError");
		}),
	));

const Said = Schema.Union([
	Schema.Struct({
		type: Schema.Literal("Said"),
		by: person(Schema.String),
		text: personal(Schema.String),
	}),
]);
const FACTS = [{ Fact: Said, marks: marksOf(Said), versions: {}, upcast: {} }];

test("a page of the backfill and an append of the streams it reads, named in the other order, both land", () =>
	using(
		(store) =>
			Effect.gen(function* () {
				const said = ["Note:b", "Note:a"].map((entityId) => ({
					entityId,
					facts: [{ type: "Said", by: "ada", text: "T" }],
				}));
				yield* store.append(said);
				yield* slowed(store, "person_streams");
				const done = yield* Effect.all(
					[
						Effect.result(store.append(said)),
						Effect.result(backfillPeople(store, { facts: FACTS, flows: [] })),
					],
					{ concurrency: 2 },
				);
				expect(done.map(outcome)).toEqual(["landed", "landed"]);
			}),
		{ facts: FACTS },
	));
