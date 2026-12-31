import { Deferred, Effect, Exit, Schema } from "effect";
import { describe, expect, test } from "vitest";
import {
	agentTool,
	answerRequest,
	Caller,
	type Calling,
	DefinitionDiffers,
	endFlow,
	FlowContext,
	flow,
	offer,
	openRequest,
	type PostgresStore,
	postgresStore,
	REQUEST_WAIT,
	refuse,
	requestAt,
	requestOf,
	runFlow,
	runGranted,
	runService,
	service,
	stage,
	staleRefused,
	step,
	userParty,
} from "../../src/index.js";
import { failureFacts } from "../../src/runner.js";
import { visible } from "../../src/store.js";
import { withTestDatabase } from "../database.js";

const ran: string[] = [];

const amend = service({
	name: "amend",
	description: "Amends a note.",
	input: Schema.Struct({ id: Schema.String }),
	run: ({ id }) =>
		Effect.gen(function* () {
			const caller = yield* Caller;
			if (caller.user === undefined) return yield* refuse("nobody", "sign in");
			ran.push(caller.user.id);
			yield* stage({ entityId: `Note:${id}`, facts: [{ type: "Noted" }] });
			return { id };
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
			granted ? { granted: true } : { granted: false, reason: "no" },
		),
});

const ID = "Note.ask:1";
const REQUEST = requestAt(ID, "access-1");

const asking = offer(
	flow(
		"Note.ask",
		(_, { waitFor }) =>
			Effect.gen(function* () {
				yield* step(
					"access",
					openRequest({
						call: { name: "amend", input: { id: "n" } },
						for: userParty("ada"),
						may: [userParty("bob"), userParty("carol")],
						why: "ada asked",
					}),
					{ key: 1 },
				);
				yield* waitFor(REQUEST_WAIT);
				const state = yield* step(
					"read",
					Effect.gen(function* () {
						const { store } = yield* FlowContext;
						const read = requestOf(yield* Effect.orDie(store.load(REQUEST)));
						return { result: read?.state ?? "none" };
					}),
					{ key: 1 },
				);
				if (state !== "granted") return state;
				return yield* runGranted("access", REQUEST, {
					key: 1,
					tools: TOOLS,
				});
			}),
		{
			version: "1",
			input: Schema.Struct({}),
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

const person = (id: string): Calling => ({ source: "command", user: { id } });

interface Order {
	readonly loserReady: Deferred.Deferred<void>;
	readonly winnerDone: Deferred.Deferred<void>;
}

const winner = (store: PostgresStore, order: Order): PostgresStore => ({
	...store,
	append: (writes, options) =>
		Effect.gen(function* () {
			yield* Deferred.await(order.loserReady);
			const done = yield* store.append(writes, options);
			yield* Deferred.succeed(order.winnerDone, undefined);
			return done;
		}),
});

const loser = (store: PostgresStore, order: Order): PostgresStore => ({
	...store,
	append: (writes, options) =>
		Effect.gen(function* () {
			yield* Deferred.succeed(order.loserReady, undefined);
			yield* Deferred.await(order.winnerDone);
			return yield* store.append(writes, options);
		}),
});

const orderOf = Effect.gen(function* () {
	return {
		loserReady: yield* Deferred.make<void>(),
		winnerDone: yield* Deferred.make<void>(),
	} satisfies Order;
});

const answering = (
	store: PostgresStore,
	who: string,
	granted: boolean,
): Effect.Effect<string> =>
	Effect.match(
		staleRefused(
			runService(answer, { request: REQUEST, granted }, person(who), store),
			[],
		),
		{
			onSuccess: () => `${who} ${granted ? "granted" : "declined"}`,
			onFailure: (error) =>
				`${who} refused ${(error as { kind?: string }).kind}: ${(error as { reason?: string }).reason}`,
		},
	);

const kindsOf = (store: PostgresStore, id: string) =>
	Effect.map(store.load(id), (facts) => facts.map((fact) => fact.kind));

const go = (store: PostgresStore) =>
	Effect.exit(
		runFlow(asking, {
			store,
			id: ID,
			input: {},
			worker: "test",
			by: userParty("ada"),
		}),
	);

const hold = (store: PostgresStore) =>
	Effect.gen(function* () {
		const facts = failureFacts(
			visible(yield* store.load(ID)),
			new DefinitionDiffers({
				step: "access-1",
				tool: "amend",
				reason: "not offered",
			}),
			"test",
			yield* store.highest(`${ID}/inbox`),
		);
		yield* store.append([{ entityId: ID, facts }]);
	});

const onDatabase = (
	body: (store: PostgresStore) => Effect.Effect<void, unknown>,
) =>
	withTestDatabase((url) =>
		Effect.runPromise(
			Effect.scoped(
				Effect.gen(function* () {
					const store = yield* postgresStore(url);
					yield* store.setup;
					yield* body(store);
				}),
			),
		),
	);

describe("a request on Postgres, each order of two moves from open forced", () => {
	for (const first of ["answer", "end"] as const) {
		test(`an answer and an end from outside, the ${first} landing first: of the two moves from open one lands, the end lands either way, and the call never runs`, async () => {
			ran.length = 0;
			await onDatabase((store) =>
				Effect.gen(function* () {
					yield* go(store);
					yield* hold(store);
					const order = yield* orderOf;
					const [answered, ended] = yield* Effect.all(
						[
							answering(
								first === "answer" ? winner(store, order) : loser(store, order),
								"bob",
								true,
							),
							Effect.match(
								endFlow(
									first === "end" ? winner(store, order) : loser(store, order),
									ID,
									{ by: "user:ops", reason: "stuck" },
								),
								{
									onSuccess: (fact) => fact.kind,
									onFailure: (error) => String(error),
								},
							),
						],
						{ concurrency: 2 },
					);
					const moves = yield* kindsOf(store, REQUEST);
					const last = (yield* store.load(REQUEST)).at(-1)?.payload;
					expect(answered).toEqual(
						first === "answer"
							? "bob granted"
							: expect.stringContaining("bob refused conflict"),
					);
					expect(ended).toBe("flow_failed");
					expect(last).toMatchObject({ by: "user:ops" });
					expect(ran).toEqual([]);
					expect(moves).toEqual(
						first === "answer"
							? ["request_opened", "request_granted", "request_withdrawn"]
							: ["request_opened", "request_withdrawn"],
					);
				}),
			);
		});
	}

	for (const [label, bob, carol] of [
		["two grants", true, true],
		["a decline and a grant", false, true],
	] as const) {
		for (const first of ["bob", "carol"] as const) {
			test(`${label} from two people it was put to, ${first} landing first: one lands, the other is refused, and the call runs once under a granter who landed`, async () => {
				ran.length = 0;
				await onDatabase((store) =>
					Effect.gen(function* () {
						yield* go(store);
						const order = yield* orderOf;
						const answers = yield* Effect.all(
							[
								answering(
									first === "bob" ? winner(store, order) : loser(store, order),
									"bob",
									bob,
								),
								answering(
									first === "carol"
										? winner(store, order)
										: loser(store, order),
									"carol",
									carol,
								),
							],
							{ concurrency: 2 },
						);
						const ended = yield* go(store);
						const moves = yield* kindsOf(store, REQUEST);
						const facts = yield* store.load(REQUEST);
						const inbox = (yield* store.load(`${ID}/inbox`)).length;
						const won = first === "bob" ? bob : carol;
						expect(Exit.isSuccess(ended)).toBe(true);
						expect(facts[1]?.payload.by).toBe(userParty(first));
						expect(inbox).toBe(1);
						expect(
							answers.filter((each) => each.includes("refused")),
						).toHaveLength(1);
						expect(moves).toEqual(
							won
								? ["request_opened", "request_granted", "request_ran"]
								: ["request_opened", "request_declined"],
						);
						expect(ran).toEqual(won ? [first] : []);
						expect((yield* store.load("Note:n")).length).toBe(won ? 1 : 0);
					}),
				);
			});
		}
	}
});
