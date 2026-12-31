import {
	type PostgresStore,
	postgresStore,
	rebuildReadModel,
} from "@psytogen/flow";
import { Effect, type Scope } from "effect";
import { describe, expect, test } from "vitest";
import { entityId, versions } from "../../src/modules/Agent/facts.ts";
import {
	rebuilds,
	registration,
} from "../../src/modules/Agent/registration.ts";
import { projected } from "../../src/providers/offers/offers.ts";
import { withTestDatabase } from "../database.ts";

type Sql = PostgresStore["sql"];

const entry = rebuilds.agents;
if (entry === undefined) throw new Error("no rebuild entry agents");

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
	use: (store: PostgresStore) => Effect.Effect<void, unknown, Scope.Scope>,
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
		agents: sql`SELECT id, seq, state, persona, model, "by", retired FROM agents ORDER BY id`,
		tools: sql`SELECT agent_id, tool FROM agent_tools ORDER BY agent_id, tool`,
		delegates: sql`SELECT agent_id, delegate_id FROM agent_delegates ORDER BY agent_id, delegate_id`,
	});

describe("the rebuild of agents, on Postgres", () => {
	test("re-creates the root and child rows from the facts; a delegate retired after it was named is kept as recorded", async () => {
		await withTestDatabase((url) =>
			withStore(url, (store) =>
				Effect.gen(function* () {
					yield* store.append([
						{
							entityId: entityId("triage"),
							facts: [configured("triage", ["get"])],
							versions,
						},
					]);
					yield* store.append([
						{
							entityId: entityId("support"),
							facts: [configured("support", ["get", "refund"], ["triage"])],
							versions,
						},
					]);
					yield* store.append([
						{
							entityId: entityId("triage"),
							facts: [{ type: "AgentRetired", by: "user-2" }],
							versions,
						},
					]);
					const folded = yield* tables(store.sql);
					yield* store.sql`DELETE FROM agent_tools`;
					yield* store.sql`UPDATE agents SET persona = 'edited by hand'`;
					const done = yield* rebuildReadModel(store, entry);
					expect(done).toEqual({
						entities: 2,
						batches: 1,
						deleted: 2,
						written: 2,
					});
					const rebuilt = yield* tables(store.sql);
					expect(rebuilt).toEqual(folded);
					expect(rebuilt.delegates).toEqual([
						{ agent_id: "Agent:support", delegate_id: "Agent:triage" },
					]);
					expect(rebuilt.agents[1]).toMatchObject({
						id: "Agent:triage",
						retired: true,
					});
				}),
			),
		);
	});
});
