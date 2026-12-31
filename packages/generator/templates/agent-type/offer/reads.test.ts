import {
	type Fact,
	type PostgresStore,
	postgresStore,
	runFlow,
	runService,
	scriptedModel,
	userParty,
} from "@psytogen/flow";
import { agentTypeCut } from "@psytogen/runtime";
import { Effect } from "effect";
import { describe, expect, test } from "vitest";
import { testDeps } from "../../src/modules/{{Module}}/deps.ts";
import { definition } from "../../src/modules/{{Module}}/flows/{{flow}}.ts";
import { {{flow}}Send } from "../../src/modules/{{Module}}/services/{{flow}}Send.ts";
import * as facts from "../../src/modules/{{Records}}/facts.ts";
import { mayRead, REFUSED } from "../../src/modules/{{Records}}/rule.ts";
import { sampleFacts } from "../../src/modules/{{Records}}/samples.ts";
import {
	entityId as agentId,
	versions as agentVersions,
} from "../../src/modules/Agent/facts.ts";
import * as models from "../../src/providers/models/models.ts";
import { useFlowStore, useFlows } from "../../src/providers/offers/offers.ts";
import { TEST_ADDRESS } from "../callers.ts";
import { withTestDatabase } from "../database.ts";

const NAME = definition(testDeps()).name;

const ENTITY = "{{Records}}-1";
const OWNER = "ada";
const ROLE = "admin";

const admits = async (id: string, role: string | null) =>
	mayRead({ source: "agent", user: { id, role } }, { owner: OWNER });

const looked = (admitted: boolean) =>
	admitted
		? { type: "tool_called", name: "get", output: { seq: 1 } }
		: {
				type: "tool_unavailable",
				name: "get",
				reason: REFUSED.reason(ENTITY),
				next: REFUSED.next,
			};

const user = (store: PostgresStore, id: string, role: string | null) =>
	store.sql`
		INSERT INTO "user" (id, name, email, "emailVerified", "createdAt", "updatedAt", role)
		VALUES (${id}, ${id}, ${`${id}@example.com`}, false, now(), now(), ${role})`;

const holdsState = (value: unknown): boolean =>
	typeof value === "object" &&
	value !== null &&
	(("state" in value && "seq" in value) ||
		Object.values(value).some(holdsState));

const conversation = (store: PostgresStore, id: string, by: string) => {
	const model = scriptedModel([
		{ tool: { name: "get", input: { id: ENTITY } } },
		{ text: "Done." },
		{ tool: { name: "get", input: { id: ENTITY } } },
		{ text: "Done." },
	]);
	const subject = definition(testDeps({ models: models.withTestModel(model) }));
	const flowId = `${NAME}:${id}`;
	const run = Effect.result(
		runFlow(subject, {
			store,
			id: flowId,
			input: { id, agent: "support" },
			worker: "test",
			by: userParty(by),
			cut: agentTypeCut(["get"]),
		}),
	);
	const journal: Effect.Effect<readonly Fact[], unknown> = store.load(flowId);
	return {
		model,
		journal,
		start: run,
		say: (text: string) =>
			Effect.andThen(
				runService(
					{{flow}}Send,
					{ id, payload: { text } },
					{ source: "trpc", address: TEST_ADDRESS, user: { id: by } },
					store,
				),
				run,
			),
		looked: (turn: number) =>
			Effect.map(
				journal,
				(held) =>
					held.find(
						(fact) =>
							fact.kind === "step_completed" &&
							fact.payload.step === `turn-${turn}-1/get`,
					)?.payload.result,
			),
	};
};

const asked = (store: PostgresStore, id: string, by: string) =>
	Effect.gen(function* () {
		const talk = conversation(store, id, by);
		yield* talk.start;
		yield* talk.say("Show me.");
		return yield* talk.looked(1);
	});

const configured = (store: PostgresStore, callers: readonly string[]) =>
	store.append([
		{
			entityId: agentId("support"),
			facts: [
				{
					type: "AgentConfigured",
					id: "support",
					persona: "You help.",
					model: models.TEST_MODEL,
					tools: ["get"],
					callers: [...callers],
					by: "root",
				},
			],
			versions: agentVersions,
		},
	]);

const onDatabase = <E>(
	body: (store: PostgresStore) => Effect.Effect<void, E>,
) =>
	withTestDatabase((url) =>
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
					yield* configured(store, ["signed-in"]);
					yield* store.append([
						{
							entityId: facts.entityId(ENTITY),
							facts: sampleFacts(ENTITY, OWNER).slice(0, 1),
							versions: facts.versions,
						},
					]);
					yield* body(store);
				}),
			),
		),
	);

describe(`${NAME}'s get on Postgres`, () => {
	test("the rule is asked with the role the user table holds when the tool runs: a starter holding the role admin, one holding none, one the table does not hold, and the first once its role is set to NULL", async () => {
		await onDatabase((store) =>
			Effect.gen(function* () {
				yield* user(store, "root", ROLE);
				yield* user(store, "eve", null);
				const withRole = yield* Effect.promise(() => admits("root", ROLE));
				const without = (id: string) => Effect.promise(() => admits(id, null));
				expect(yield* asked(store, "c-1", "root")).toMatchObject(
					looked(withRole),
				);
				expect(yield* asked(store, "c-2", "eve")).toMatchObject(
					looked(yield* without("eve")),
				);
				expect(yield* asked(store, "c-3", "nobody")).toMatchObject(
					looked(yield* without("nobody")),
				);
				yield* store.sql`UPDATE "user" SET role = NULL WHERE id = 'root'`;
				expect(yield* asked(store, "c-4", "root")).toMatchObject(
					looked(yield* without("root")),
				);
			}),
		);
	});

	test("one agent used by two people answers each by their own rule: the entity's owner and another person each answered as the rule answers them, nothing of the entity handed to the model where it refuses; the other given the role between two calls is answered by the role held when the tool runs", async () => {
		await onDatabase((store) =>
			Effect.gen(function* () {
				yield* user(store, OWNER, null);
				yield* user(store, "eve", null);
				const owner = conversation(store, "c-1", OWNER);
				const other = conversation(store, "c-2", "eve");
				yield* owner.start;
				yield* other.start;
				yield* owner.say("Show me.");
				yield* other.say("Show me.");
				for (const [talk, admitted] of [
					[owner, yield* Effect.promise(() => admits(OWNER, null))],
					[other, yield* Effect.promise(() => admits("eve", null))],
				] as const) {
					expect(yield* talk.looked(1)).toMatchObject(looked(admitted));
					expect(holdsState(talk.model.calls)).toBe(admitted);
				}
				yield* store.sql`UPDATE "user" SET role = ${ROLE} WHERE id = 'eve'`;
				yield* other.say("And now?");
				expect(yield* other.looked(2)).toMatchObject(
					looked(yield* Effect.promise(() => admits("eve", ROLE))),
				);
			}),
		);
	});
});
