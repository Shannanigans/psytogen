import {
	type Calling,
	type PostgresStore,
	postgresStore,
	runService,
	startFlow,
} from "@psytogen/flow";
import { Effect } from "effect";
import { describe, expect, test } from "vitest";
import { testDeps } from "../../src/modules/{{Module}}/deps.ts";
import { definition } from "../../src/modules/{{Module}}/flows/{{flow}}.ts";
import { entityId, versions } from "../../src/modules/Agent/facts.ts";
import { registration } from "../../src/modules/Agent/registration.ts";
import { available } from "../../src/modules/Agent/services/available.ts";
import { projected } from "../../src/providers/offers/offers.ts";
import { TEST_ADDRESS } from "../callers.ts";
import { withTestDatabase } from "../database.ts";

const person = (id: string, role: string | null = null): Calling => ({
	source: "trpc",
	address: TEST_ADDRESS,
	user: { id, role },
});

const configured = (id: string, callers: string[]) => ({
	type: "AgentConfigured",
	id,
	persona: `${id}'s persona`,
	model: "fast",
	tools: [],
	callers,
	by: "user-root",
});

const record = (store: PostgresStore, id: string, facts: object[]) =>
	store.append([{ entityId: entityId(id), facts: facts as never, versions }]);

describe("the agents' available on Postgres", () => {
	test("answers only the agents that answer the caller, by cursor, every page full, a cursor naming one that does not or none answering no page; another's and none answer alike; an agent's tool is refused; running where a flow runs at the agent's party id", async () => {
		await withTestDatabase((url) =>
			Effect.runPromise(
				Effect.scoped(
					Effect.gen(function* () {
						const store = projected(yield* postgresStore(url), [registration]);
						yield* store.setup;
						const ask = (caller: Calling, page = {}) =>
							runService(available, page, caller, store);
						const nobody = yield* ask(person("eve"));
						expect(nobody).toEqual({ items: [] });
						yield* record(store, "alpha", [configured("alpha", ["user:ada"])]);
						yield* record(store, "beta", [configured("beta", ["role:admin"])]);
						yield* record(store, "delta", [
							configured("delta", ["user:ada"]),
							{ type: "AgentRetired", by: "user-root" },
						]);
						yield* record(store, "omega", [configured("omega", ["user:bob"])]);
						expect(yield* ask(person("eve"))).toEqual(nobody);
						yield* record(store, "gamma", [configured("gamma", ["signed-in"])]);
						const off = (id: string) => ({ id, running: false });
						expect(yield* ask(person("ada"))).toEqual({
							items: [off("alpha"), off("gamma")],
						});
						expect(yield* ask(person("root", "admin"))).toEqual({
							items: [off("beta"), off("gamma")],
						});
						expect(yield* ask(person("eve"))).toEqual({
							items: [off("gamma")],
						});
						const first = yield* ask(person("ada"), { limit: 1 });
						expect(first).toEqual({
							items: [off("alpha")],
							next: "Agent:alpha",
						});
						const second = yield* ask(person("ada"), {
							limit: 1,
							before: first.next,
						});
						expect(second).toEqual({
							items: [off("gamma")],
							next: "Agent:gamma",
						});
						expect(
							yield* ask(person("ada"), { limit: 1, before: second.next }),
						).toEqual({ items: [] });
						for (const before of ["Agent:beta", "Agent:delta", "Agent:b"]) {
							expect(yield* ask(person("ada"), { before })).toEqual({
								items: [],
							});
						}
						expect(
							yield* ask({
								source: "trpc",
								user: undefined,
								address: TEST_ADDRESS,
							}),
						).toEqual({ items: [] });
						const tool = yield* Effect.result(
							ask({
								source: "agent",
								user: { id: "ada", role: null },
								agent: { id: "alpha", acts: "sender" },
							}),
						);
						expect(tool._tag).toBe("Failure");
						yield* startFlow(store, {
							flow: definition(testDeps()),
							id: "agent:alpha",
							input: { id: "alpha", agent: "alpha" },
							by: "user:root",
						});
						expect(yield* ask(person("ada"))).toEqual({
							items: [{ id: "alpha", running: true }, off("gamma")],
						});
					}),
				),
			),
		);
	});
});
