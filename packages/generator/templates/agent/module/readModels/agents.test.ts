import {
	type Fact,
	memoryStore,
	type NewFact,
	type Projection,
} from "@psytogen/flow";
import { Effect } from "effect";
import { describe, expect, test } from "vitest";
import { entityId, versions } from "../facts.ts";
import { type Held, next } from "../repository.ts";
import { delegates, row, tools } from "./agents.ts";

const ID = entityId("support");

const configured = (tools: string[], delegates: string[]) => ({
	type: "AgentConfigured",
	id: "support",
	persona: "Answers customers.",
	model: "fast",
	tools,
	delegates,
	by: "user-1",
});

async function folded(facts: NewFact[]): Promise<Held | undefined> {
	const store = memoryStore();
	let held: Held | undefined;
	const fold: Projection = (written: ReadonlyArray<Fact>) =>
		Effect.sync(() => {
			for (const fact of written) held = next(held, fact);
		});
	for (const fact of facts) {
		await Effect.runPromise(
			store.append([{ entityId: ID, facts: [fact], versions }], {
				inline: [fold],
			}),
		);
	}
	return held;
}

describe("agents, kept inline", () => {
	test("a configuration folds into the row and the child rows, with its seq", async () => {
		const held = await folded([configured(["get"], ["triage"])]);
		if (held === undefined) throw new Error("unfolded");
		expect(row(held)).toMatchObject({
			id: "Agent:support",
			seq: 1,
			persona: "Answers customers.",
			model: "fast",
			by: "user-1",
			retired: false,
		});
		expect(tools(held)).toEqual([{ agent_id: ID, tool: "get" }]);
		expect(delegates(held)).toEqual([
			{ agent_id: ID, delegate_id: "Agent:triage" },
		]);
	});

	test("a later configuration replaces the tools and delegates wholesale; retiring keeps the row, retired", async () => {
		const held = await folded([
			configured(["get", "refund"], ["triage"]),
			configured(["refund"], []),
			{ type: "AgentRetired", by: "user-2" },
		]);
		if (held === undefined) throw new Error("unfolded");
		expect(tools(held)).toEqual([{ agent_id: ID, tool: "refund" }]);
		expect(delegates(held)).toEqual([]);
		expect(row(held)).toMatchObject({ seq: 3, retired: true, by: "user-2" });
	});

	test("a fact of the module's kinds that no longer parses throws, naming its seq and kind; another kind is passed over", async () => {
		const store = memoryStore();
		const [other, old] = await Effect.runPromise(
			store.append([
				{
					entityId: ID,
					facts: [{ type: "Elsewhere" }],
					versions: { Elsewhere: 1 },
				},
				{ entityId: ID, facts: [{ type: "AgentConfigured" }], versions },
			]),
		);
		if (other === undefined || old === undefined) throw new Error("unwritten");
		expect(next(undefined, other)).toBeUndefined();
		expect(() => next(undefined, old)).toThrow(
			"fact 2 of Agent:support, a AgentConfigured, does not parse",
		);
	});
});
