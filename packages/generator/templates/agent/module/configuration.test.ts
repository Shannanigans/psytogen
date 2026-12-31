import { memoryStore, type Store } from "@psytogen/flow";
import { Effect } from "effect";
import { describe, expect, test } from "vitest";
import { configurationOf } from "./configuration.ts";
import { decide } from "./decide.ts";
import { entityId, versions } from "./facts.ts";
import { initial } from "./state.ts";

const CONFIGURED = decide(initial, {
	type: "configure",
	id: "support",
	persona: "Answers customers.",
	model: "fast",
	tools: ["get", "refund"],
	callers: ["role:staff"],
	by: "user-1",
});

const record = (store: Store, facts: ReturnType<typeof decide>) =>
	Effect.runPromise(
		store.append([{ entityId: entityId("support"), facts, versions }]),
	);

describe("an agent's configuration", () => {
	test("is recorded on Agent:<id>", () => {
		expect(entityId("support")).toBe("Agent:support");
	});

	test("configurationOf answers the state folded from the facts, undefined for an id with none", async () => {
		const store = memoryStore();
		expect(
			await Effect.runPromise(configurationOf(store, "support")),
		).toBeUndefined();
		await record(store, CONFIGURED);
		expect(
			await Effect.runPromise(configurationOf(store, "support")),
		).toMatchObject({ id: "support", model: "fast", retired: false });
	});
});
