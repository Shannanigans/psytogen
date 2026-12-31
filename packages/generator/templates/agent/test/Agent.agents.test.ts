import {
	type Calling,
	JournalStore,
	type PostgresStore,
	postgresStore,
	runService,
} from "@psytogen/flow";
import { Effect } from "effect";
import { describe, expect, test } from "vitest";
import { entityId, versions } from "../../src/modules/Agent/facts.ts";
import { listAgents } from "../../src/modules/Agent/readModels/agents.ts";
import { registration } from "../../src/modules/Agent/registration.ts";
import { admits, REFUSED } from "../../src/modules/Agent/rule.ts";
import { list } from "../../src/modules/Agent/services/list.ts";
import { projected } from "../../src/providers/offers/offers.ts";
import { TEST_ADDRESS } from "../callers.ts";
import { withTestDatabase } from "../database.ts";
import { admittedRole } from "../users.ts";

const ROLE = admittedRole((role) =>
	admits({
		source: "trpc",
		address: TEST_ADDRESS,
		user: { id: "user-1", role },
	}),
);

type Sql = PostgresStore["sql"];

const configured = (id: string, tools: string[], delegates: string[] = []) => ({
	type: "AgentConfigured",
	id,
	persona: `${id}'s persona`,
	model: "fast",
	tools,
	delegates,
	by: "user-1",
});

function withStore(
	url: string,
	use: (store: PostgresStore) => Effect.Effect<void, unknown>,
): Promise<void> {
	return Effect.runPromise(
		Effect.scoped(
			Effect.gen(function* () {
				yield* use(projected(yield* postgresStore(url), [registration]));
			}),
		),
	);
}

const tables = (sql: Sql) =>
	Effect.all({
		agents: sql`SELECT id, seq, persona, model, "by", retired FROM agents ORDER BY id`,
		tools: sql`SELECT agent_id, tool FROM agent_tools ORDER BY agent_id, tool`,
		delegates: sql`SELECT agent_id, delegate_id FROM agent_delegates ORDER BY agent_id, delegate_id`,
	});

describe("agents, kept inline, on Postgres", () => {
	test("an agent's row, its tools and its delegates land with the append that writes its fact", async () => {
		await withTestDatabase((url) =>
			withStore(url, (store) =>
				Effect.gen(function* () {
					yield* store.append([
						{
							entityId: entityId("triage"),
							facts: [configured("triage", [])],
							versions,
						},
						{
							entityId: entityId("support"),
							facts: [configured("support", ["get"], ["triage"])],
							versions,
						},
					]);
					expect(yield* tables(store.sql)).toEqual({
						agents: [
							{
								id: "Agent:support",
								seq: 1,
								persona: "support's persona",
								model: "fast",
								by: "user-1",
								retired: false,
							},
							{
								id: "Agent:triage",
								seq: 1,
								persona: "triage's persona",
								model: "fast",
								by: "user-1",
								retired: false,
							},
						],
						tools: [{ agent_id: "Agent:support", tool: "get" }],
						delegates: [
							{ agent_id: "Agent:support", delegate_id: "Agent:triage" },
						],
					});
				}),
			),
		);
	});

	test("an append whose transaction fails leaves neither the fact nor any of the three tables' rows", async () => {
		await withTestDatabase((url) =>
			withStore(url, (store) =>
				Effect.gen(function* () {
					const exit = yield* Effect.exit(
						store.append(
							[
								{
									entityId: entityId("support"),
									facts: [configured("support", ["get"], ["triage"])],
									versions,
								},
							],
							{ inline: [() => Effect.fail("planted")] },
						),
					);
					expect(exit._tag).toBe("Failure");
					expect(yield* store.load(entityId("support"))).toEqual([]);
					expect(yield* tables(store.sql)).toEqual({
						agents: [],
						tools: [],
						delegates: [],
					});
				}),
			),
		);
	});

	test("a later configuration replaces the child rows wholesale; a retired agent's row is kept and listed retired, every page full, its next read from the rows", async () => {
		await withTestDatabase((url) =>
			withStore(url, (store) =>
				Effect.gen(function* () {
					const support = entityId("support");
					for (const fact of [
						configured("support", ["get", "refund"], ["triage"]),
						configured("support", ["refund"]),
					]) {
						yield* store.append([
							{ entityId: support, facts: [fact], versions },
						]);
					}
					yield* store.append([
						{
							entityId: entityId("triage"),
							facts: [configured("triage", ["get"])],
							versions,
						},
					]);
					const before = yield* tables(store.sql);
					expect(before.tools).toEqual([
						{ agent_id: "Agent:support", tool: "refund" },
						{ agent_id: "Agent:triage", tool: "get" },
					]);
					expect(before.delegates).toEqual([]);
					yield* store.append([
						{
							entityId: support,
							facts: [{ type: "AgentRetired", by: "user-2" }],
							versions,
						},
					]);
					const after = yield* tables(store.sql);
					expect(after.agents[0]).toMatchObject({
						id: "Agent:support",
						seq: 3,
						by: "user-2",
						retired: true,
					});
					expect(after.tools).toEqual(before.tools);
					const page = (before?: string) =>
						listAgents({ before, limit: 1 }).pipe(
							Effect.provideService(JournalStore, store),
						);
					const first = yield* page();
					expect(first).toMatchObject({
						items: [{ id: "support", standing: "retired", by: "user-2" }],
						next: "Agent:support",
					});
					expect(yield* page(first.next)).toMatchObject({
						items: [{ id: "triage", standing: "usable" }],
						next: "Agent:triage",
					});
				}),
			),
		);
	});

	test("list answers every agent, never its persona, to a caller the module's rule admits, whatever its source, and refuses one it does not, REFUSED", async () => {
		await withTestDatabase((url) =>
			withStore(url, (store) =>
				Effect.gen(function* () {
					yield* store.append([
						{
							entityId: entityId("support"),
							facts: [configured("support", ["get"])],
							versions,
						},
					]);
					const admitted: Calling = {
						source: "mcp",
						address: TEST_ADDRESS,
						user: { id: "user-1", role: ROLE },
					};
					expect(yield* runService(list, {}, admitted, store)).toEqual({
						items: [
							{
								id: "support",
								standing: "usable",
								model: "fast",
								role: null,
								tools: ["get"],
								delegates: [],
								callers: [],
								by: "user-1",
								seq: 1,
							},
						],
					});
					for (const user of [
						undefined,
						...(ROLE === null ? [] : [{ id: "user-2", role: null }]),
					]) {
						const refused = yield* Effect.result(
							runService(
								list,
								{},
								{ source: "trpc", address: TEST_ADDRESS, user },
								store,
							),
						);
						expect(refused._tag === "Failure" && refused.failure).toEqual({
							reason: REFUSED.reason(),
							next: REFUSED.next,
						});
					}
				}),
			),
		);
	});
});
