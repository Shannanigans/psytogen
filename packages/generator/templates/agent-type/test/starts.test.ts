import {
	inboxOf,
	type PostgresStore,
	postgresStore,
	runFlow,
	scriptedModel,
	startedInTheLastDay,
	startFlow,
	userParty,
} from "@psytogen/flow";
import { agentTypeCut, capped } from "@psytogen/runtime";
import { Effect } from "effect";
import { describe, expect, test } from "vitest";
import { testDeps } from "../../src/modules/{{Module}}/deps.ts";
import { definition } from "../../src/modules/{{Module}}/flows/{{flow}}.ts";
import { moduleRouter } from "../../src/modules/{{Module}}/router.ts";
import {
	entityId as agentId,
	versions as agentVersions,
} from "../../src/modules/Agent/facts.ts";
import { moduleRouter as agentRouter } from "../../src/modules/Agent/router.ts";
import * as limits from "../../src/modules/Journal/limits.ts";
import {
	TEST_MODEL,
	withTestModel,
} from "../../src/providers/models/models.ts";
import { useFlowStore, useFlows } from "../../src/providers/offers/offers.ts";
import { called } from "../../test/callers.ts";
import { withTestDatabase } from "../database.ts";

const MODULE = "{{Module}}";
const FLOW = "{{flow}}";

const NAME = `${MODULE}.${FLOW}` as const;

const MOST_A_DAY: number | undefined = limits.FLOWS[NAME].MOST_A_DAY;

const copied = (
	store: PostgresStore,
	from: string,
	ids: ReadonlyArray<string>,
	as: (fact: object) => object = (fact) => fact,
) =>
	Effect.runPromise(
		Effect.gen(function* () {
			const [start] = yield* store.load(from, { upTo: 1 });
			if (start === undefined) throw new Error(`${from} was never started`);
			yield* store.append(
				ids.map((id) => ({
					entityId: id,
					facts: [as(start.payload) as typeof start.payload],
					after: 0,
				})),
			);
		}),
	);

const support = (store: PostgresStore) =>
	store.append([
		{
			entityId: agentId("support"),
			facts: [
				{
					type: "AgentConfigured",
					id: "support",
					persona: "You help.",
					model: TEST_MODEL,
					tools: [],
					callers: ["signed-in"],
					by: "root",
				},
			],
			versions: agentVersions,
		},
	]);

const AGENT = "agent:support";

type Send = (input: {
	id: string;
	payload: { text: string };
}) => Promise<unknown>;

const AT_ONCE = 16;

type Session = Exclude<
	Parameters<typeof moduleRouter.createCaller>[0],
	(...args: never[]) => unknown
>["session"];

function signedIn(id: string): Session {
	return { user: { id, role: null } };
}

type Start = (input: { agent: string }) => Promise<{ id: string }>;

const startAs = (id: string) => async () => {
	const caller = moduleRouter.createCaller(
		called(signedIn(id)),
	) as unknown as Record<string, Start>;
	const start = caller[`${FLOW}Start`];
	if (start === undefined) throw new Error(`no procedure ${FLOW}Start`);
	return (await start({ agent: "support" })).id;
};

const startsOf = (
	store: Parameters<typeof startedInTheLastDay>[0],
	user: string,
) => Effect.runPromise(startedInTheLastDay(store, NAME, `user:${user}`));

describe(`${NAME}'s starts on Postgres`, () => {
	test("a user's start past the cap in a day is refused, nothing written; another user's is taken; a day on, one more; segments and children are not counted", async () => {
		await withTestDatabase((url) =>
			Effect.runPromise(
				Effect.scoped(
					Effect.gen(function* () {
						const store = yield* postgresStore(url);
						yield* store.setup;
						yield* support(store);
						yield* Effect.promise(async () => {
							useFlowStore(capped(store, limits));
							useFlows([definition(testDeps())]);
							try {
								const ada = startAs("ada");
								if (MOST_A_DAY === limits.NONE) {
									for (let i = 1; i <= 3; i += 1) {
										expect(await ada()).toEqual(expect.any(String));
									}
								} else if (MOST_A_DAY === 0) {
									for (const user of ["ada", "grace"]) {
										await expect(startAs(user)()).rejects.toMatchObject({
											code: "TOO_MANY_REQUESTS",
										});
										expect(await startsOf(store, user)).toBe(0);
									}
								} else {
									const CAP = Math.ceil(MOST_A_DAY);
									const first = `${NAME}:${await ada()}`;
									await copied(
										store,
										first,
										Array.from(
											{ length: CAP - 1 },
											(_, i) => `${NAME}:c-${i + 2}`,
										),
									);
									const message = `you have started this ${CAP} times in the last day, the most a person may; next: try again in a day`;
									await expect(ada()).rejects.toMatchObject({
										code: "TOO_MANY_REQUESTS",
										message,
									});
									expect(await startsOf(store, "ada")).toBe(CAP);
									expect(await startAs("ad")()).toEqual(expect.any(String));
									expect(await startAs("grace")()).toEqual(expect.any(String));
									await Effect.runPromise(
										store.sql`UPDATE facts SET recorded_at = recorded_at - interval '2 days' WHERE entity_id = ${first}`,
									);
									await Effect.runPromise(
										store.sql`UPDATE instances SET started_at = started_at - interval '2 days' WHERE id = ${first}`,
									);
									await copied(store, first, [`${first}#2`]);
									await copied(store, first, [`${first}~1`], (fact) => ({
										...fact,
										parent: first,
									}));
									expect(await ada()).toEqual(expect.any(String));
									await expect(ada()).rejects.toMatchObject({
										code: "TOO_MANY_REQUESTS",
									});
								}
							} finally {
								useFlowStore(undefined);
								useFlows(undefined);
							}
						});
					}),
				),
			),
		);
	});

	test("a user's message to the agent at its party id past the cap in a day is refused, nothing written; another user's is taken", async () => {
		await withTestDatabase((url) =>
			Effect.runPromise(
				Effect.scoped(
					Effect.gen(function* () {
						const store = yield* postgresStore(url);
						yield* store.setup;
						yield* support(store);
						const flow = definition(testDeps());
						yield* startFlow(store, {
							flow,
							id: AGENT,
							input: { id: "support", agent: "support" },
							by: "user:root",
						});
						yield* Effect.promise(async () => {
							useFlowStore(capped(store, limits));
							useFlows([flow]);
							try {
								const say = (user: string) =>
									(
										agentRouter.createCaller(
											called(signedIn(user)),
										) as unknown as Record<string, Send>
									).send?.({ id: "support", payload: { text: "Hi" } });
								const kept = async () =>
									(await Effect.runPromise(store.load(inboxOf(AGENT)))).length;
								if (MOST_A_DAY === limits.NONE) {
									for (let i = 1; i <= 3; i += 1) await say("ada");
									expect(await kept()).toBe(3);
								} else if (MOST_A_DAY === 0) {
									await expect(say("ada")).rejects.toMatchObject({
										code: "TOO_MANY_REQUESTS",
									});
									expect(await kept()).toBe(0);
								} else {
									const CAP = Math.ceil(MOST_A_DAY);
									await say("ada");
									const [said] = await Effect.runPromise(
										store.load(inboxOf(AGENT)),
									);
									if (said === undefined)
										throw new Error("ada's message was not kept");
									await Effect.runPromise(
										store.append([
											{
												entityId: inboxOf(AGENT),
												facts: Array.from(
													{ length: CAP - 1 },
													() => said.payload,
												),
											},
										]),
									);
									await expect(say("ada")).rejects.toMatchObject({
										code: "TOO_MANY_REQUESTS",
										message: `you have sent this agent ${CAP} messages in the last day, the most it takes from a person; next: try again in a day`,
									});
									expect(await kept()).toBe(CAP);
									await say("bob");
									expect(await kept()).toBe(CAP + 1);
								}
							} finally {
								useFlowStore(undefined);
								useFlows(undefined);
							}
						});
					}),
				),
			),
		);
	});

	test("starts a user sends at once are taken up to the cap and no further", async () => {
		await withTestDatabase((url) =>
			Effect.runPromise(
				Effect.scoped(
					Effect.gen(function* () {
						const store = yield* postgresStore(url);
						yield* store.setup;
						yield* support(store);
						yield* Effect.promise(async () => {
							useFlowStore(capped(store, limits));
							useFlows([definition(testDeps())]);
							try {
								const ada = startAs("ada");
								const CAP =
									MOST_A_DAY === limits.NONE
										? limits.NONE
										: Math.ceil(MOST_A_DAY);
								const room = CAP === limits.NONE ? AT_ONCE : Math.min(2, CAP);
								if (CAP !== limits.NONE && CAP > room) {
									await copied(
										store,
										`${NAME}:${await ada()}`,
										Array.from(
											{ length: CAP - room - 1 },
											(_, i) => `${NAME}:c-${i + 2}`,
										),
									);
								}
								const sent = await Promise.allSettled(
									Array.from({ length: AT_ONCE }, () => ada()),
								);
								const refused = sent.filter((one) => one.status === "rejected");
								expect(sent.length - refused.length).toBe(room);
								for (const one of refused) {
									expect(one.reason).toMatchObject({
										code: "TOO_MANY_REQUESTS",
									});
								}
								if (CAP !== limits.NONE) {
									expect(
										await Effect.runPromise(
											startedInTheLastDay(store, NAME, "user:ada"),
										),
									).toBe(CAP);
								}
							} finally {
								useFlowStore(undefined);
								useFlows(undefined);
							}
						});
					}),
				),
			),
		);
	});
});

const user = (store: PostgresStore, id: string, role: string | null) =>
	store.sql`
		INSERT INTO "user" (id, name, email, "emailVerified", "createdAt", "updatedAt", role)
		VALUES (${id}, ${id}, ${`${id}@example.com`}, false, now(), now(), ${role})`;

describe(`${NAME}'s callers on Postgres`, () => {
	test("an agent listing a role alone answers its holder at each message by the role the user table holds then: taken away, the next message ends the conversation refused, no model asked", async () => {
		await withTestDatabase((url) =>
			Effect.runPromise(
				Effect.scoped(
					Effect.gen(function* () {
						const store = yield* postgresStore(url);
						yield* store.setup;
						useFlowStore(store);
						useFlows([definition(testDeps())]);
						yield* Effect.addFinalizer(() =>
							Effect.sync(() => {
								useFlowStore(undefined);
								useFlows(undefined);
							}),
						);
						yield* store.append([
							{
								entityId: agentId("support"),
								facts: [
									{
										type: "AgentConfigured",
										id: "support",
										persona: "You help.",
										model: TEST_MODEL,
										tools: [],
										callers: ["role:admin"],
										by: "root",
									},
								],
								versions: agentVersions,
							},
						]);
						yield* user(store, "root", "admin");
						const model = scriptedModel([{ text: "Done." }, { text: "Done." }]);
						const subject = definition(
							testDeps({ models: withTestModel(model) }),
						);
						const id = `${NAME}:c-1`;
						const run = Effect.result(
							runFlow(subject, {
								store,
								id,
								input: { id: "c-1", agent: "support" },
								worker: "test",
								by: userParty("root"),
								cut: agentTypeCut([]),
							}),
						);
						const send = (
							moduleRouter.createCaller(
								called(signedIn("root")),
							) as unknown as Record<string, Send>
						)[`${FLOW}Send`];
						if (send === undefined) throw new Error(`no procedure ${FLOW}Send`);
						const say = (text: string) =>
							Effect.andThen(
								Effect.promise(() => send({ id: "c-1", payload: { text } })),
								run,
							);
						yield* run;
						yield* say("Hello.");
						expect(model.calls).toHaveLength(1);
						yield* store.sql`UPDATE "user" SET role = NULL WHERE id = 'root'`;
						yield* say("And now?");
						expect(model.calls).toHaveLength(1);
						expect((yield* store.load(id)).at(-1)).toMatchObject({
							kind: "flow_completed",
							payload: { result: { ended: "refused" } },
						});
					}),
				),
			),
		);
	});
});
