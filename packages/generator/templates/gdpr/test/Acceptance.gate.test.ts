import {
	Acting,
	agentTool,
	ask as asks,
	Caller,
	type Calling,
	flow,
	offer,
	refuse,
	runFlow,
	scriptedModel,
	service,
	signedIn,
	stageStatement,
	userParty,
} from "@psytogen/flow";
import { gatedTool } from "@psytogen/runtime";
import { Effect, Schema } from "effect";
import { expect, test, vi } from "vitest";
import { entityId } from "../../src/modules/Acceptance/facts.ts";
import { POLICIES_OWED } from "../../src/modules/Acceptance/gate.ts";
import { accept } from "../../src/modules/Acceptance/services/accept.ts";
import { owed } from "../../src/modules/Acceptance/services/owed.ts";
import { withdraw } from "../../src/modules/Acceptance/services/withdraw.ts";
import { asked } from "../../src/modules/Erasure/services/asked.ts";
import { openStore, ran } from "../../src/providers/offers/offers.ts";
import { registrations } from "../../src/wiring/worker/registrations.ts";
import { callerOn } from "../callers.ts";
import { withTestDatabase } from "../database.ts";

vi.mock("../../src/modules/Policies/policies.ts", () => {
	const versions = [
		{
			version: 1,
			from: "2026-01-01",
			text: "text",
			hash: "hash 1",
			askAgain: false,
		},
	];
	return {
		terms: { name: "terms", asks: "acceptance", versions },
		news: { name: "news", asks: "consent", versions },
	};
});

const who = Effect.map(Caller, (caller) => caller.user?.id ?? "a stranger");

const ordinary = service({
	name: "ordinary",
	description: "Answers a signed-in person their id.",
	input: Schema.Struct({}),
	run: () =>
		Effect.gen(function* () {
			if (!signedIn(yield* Caller)) {
				return yield* refuse("this is for a signed-in person", "sign in");
			}
			return yield* who;
		}),
});

const open = service({
	name: "open",
	description: "Answers anyone who they are, or hides from a stranger.",
	input: Schema.Struct({ hidden: Schema.optional(Schema.Boolean) }),
	run: ({ hidden }) =>
		Effect.flatMap(who, (id) =>
			hidden === true && id === "a stranger"
				? refuse("no such thing", "ask", "not found")
				: Effect.succeed(id),
		),
});

const heard = service({
	name: "heard",
	description: "Keeps who called it, open to anyone.",
	input: Schema.Struct({}),
	run: () =>
		Effect.gen(function* () {
			const by = (yield* Caller).user?.id ?? null;
			yield* stageStatement((sql) => sql`INSERT INTO heard VALUES (${by})`);
		}),
});

const TERMS = { policies: [{ policy: "terms", version: 1 }] };

const SOURCES = ["trpc", "http", "mcp"] as const;

test("whoever owes terms is a stranger to every service but those of the answer itself, wherever they call from, and themself once they accept", async () => {
	await withTestDatabase((url) =>
		Effect.runPromise(
			Effect.scoped(
				Effect.gen(function* () {
					const { store } = yield* openStore(url, registrations);
					const id = crypto.randomUUID();
					const from = (source: (typeof SOURCES)[number]): Calling =>
						callerOn(source, { id, role: null });
					const refused = {
						_tag: "Failure",
						failure: { kind: "forbidden", code: POLICIES_OWED },
					};
					for (const source of SOURCES) {
						const ask = <O>(run: Effect.Effect<O, unknown>) =>
							Effect.result(run);
						expect(yield* ask(ran(ordinary, {}, from(source)))).toMatchObject(
							refused,
						);
						expect(yield* ran(open, {}, from(source))).toBe("a stranger");
						expect(
							yield* ask(ran(open, { hidden: true }, from(source))),
						).toMatchObject({
							failure: {
								reason: "no such thing",
								kind: "not found",
								code: POLICIES_OWED,
							},
						});
						expect(yield* ask(ran(open, {}, from(source), true))).toMatchObject(
							refused,
						);
						expect((yield* ran(owed, {}, from(source))).owed).toHaveLength(2);
						expect(
							yield* ask(ran(withdraw, { policy: "news" }, from(source))),
						).toMatchObject({ failure: { kind: "invalid" } });
						yield* ran(asked, {}, from(source));
					}

					const both = {
						policies: [
							{ policy: "terms", version: 1 },
							{ policy: "news", version: 1 },
						],
					};
					const twenty = yield* Effect.all(
						Array.from({ length: 20 }, () =>
							Effect.result(ran(accept, both, from("trpc"))),
						),
						{ concurrency: "unbounded" },
					);
					expect(twenty.filter((each) => each._tag === "Failure")).toEqual([]);
					expect(yield* store.load(entityId(id))).toHaveLength(2);

					expect(yield* ran(ordinary, {}, from("mcp"))).toBe(id);
					expect(yield* ran(open, {}, from("http"), true)).toBe(id);
					expect(
						yield* Effect.result(
							ran(ordinary, {}, callerOn("trpc", undefined)),
						),
					).toMatchObject({
						failure: { reason: "this is for a signed-in person" },
					});
				}),
			),
		),
	);
});

test("a public service that writes keeps of a person who owes terms what it keeps of a stranger, and once they accept, a consent still owed, themself", async () => {
	await withTestDatabase((url) =>
		Effect.runPromise(
			Effect.scoped(
				Effect.gen(function* () {
					const { store } = yield* openStore(url, registrations);
					const { sql } = store;
					yield* sql`CREATE TABLE heard (by text)`;
					const id = crypto.randomUUID();
					const them = callerOn("trpc", { id, role: null });
					yield* ran(heard, {}, callerOn("trpc", undefined));
					yield* ran(heard, {}, them);
					expect(yield* sql`SELECT by FROM heard`).toEqual([
						{ by: null },
						{ by: null },
					]);
					yield* ran(accept, TERMS, them);
					expect((yield* ran(owed, {}, them)).owed).toMatchObject([
						{ policy: "news" },
					]);
					yield* ran(heard, {}, them);
					expect(yield* sql`SELECT by FROM heard WHERE by IS NOT NULL`).toEqual(
						[{ by: id }],
					);
				}),
			),
		),
	);
});

test("an agent acting for a person who owes terms is told so by an ordinary service, its own reason first, and reads what they owe, and a flow's tool outside any agent alike; once they accept it reads for them", async () => {
	await withTestDatabase((url) =>
		Effect.runPromise(
			Effect.scoped(
				Effect.gen(function* () {
					const { store } = yield* openStore(url, registrations);
					const id = crypto.randomUUID();
					const roleOf = () => Effect.succeed(null);
					const tools = [
						agentTool(ordinary, roleOf),
						agentTool(open, roleOf),
						agentTool(owed, roleOf),
					].map(gatedTool);
					const calls = [
						["ordinary", {}],
						["open", {}],
						["owed", {}],
					] as const;
					const asking = Effect.forEach(calls, ([name, input], turn) =>
						asks("turn", scriptedModel([{ tool: { name, input } }]), {
							key: turn,
							prompt: name,
							tools,
						}),
					);
					const acting = Effect.provideService(asking, Acting, {
						agent: "helper",
						acts: "sender",
						roleOf,
						sender: userParty(id),
					});
					const answers = (body: typeof asking, run: string) =>
						Effect.gen(function* () {
							const at = `Acceptance.talk:${run}-${id}`;
							yield* runFlow(
								offer(
									flow("Acceptance.talk", () => body, {
										version: "1",
										input: Schema.Struct({}),
									}),
									tools,
								),
								{ store, id: at, input: {}, worker: "test", by: userParty(id) },
							);
							const facts = yield* store.load(at);
							return calls.map(
								([name], turn) =>
									facts.find(
										(fact) =>
											fact.kind === "step_completed" &&
											fact.payload.step === `turn-${turn}/${name}`,
									)?.payload.result,
							);
						});
					for (const [name, body] of Object.entries({ asking, acting })) {
						expect(yield* answers(body, name)).toMatchObject([
							{
								type: "tool_unavailable",
								reason:
									"this is for a signed-in person; a policy in force is not accepted yet",
								next: "read the policies you have not accepted and accept them, then try again",
							},
							{ output: "a stranger" },
							{ output: { owed: [{ policy: "terms" }, { policy: "news" }] } },
						]);
					}
					yield* ran(accept, TERMS, callerOn("trpc", { id, role: null }));
					for (const [name, body] of Object.entries({ asking, acting })) {
						expect(yield* answers(body, `${name}-again`)).toMatchObject([
							{ output: id },
							{ output: id },
							{ output: { owed: [{ policy: "news" }] } },
						]);
					}
				}),
			),
		),
	);
});
