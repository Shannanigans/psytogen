import { flow, type Waits } from "@psytogen/flow";
import { Effect, Schema } from "effect";
import { expect, test } from "vitest";
import { kindProblem, retention, streamKinds } from "./retention.js";

test("a period is whole days from 1, and any other is refused naming the form", () => {
	expect(retention({ kind: "files", after: "365 days" })).toEqual({
		kind: "files",
		days: 365,
	});
	for (const after of [
		"0 days",
		"-1 days",
		"1.5 days",
		"1e3 days",
		"999999 days",
	] as const) {
		expect(() => retention({ kind: "files", after }), after).toThrow(
			`the retention of files: "${after}" is no period: write whole days from 1, as "365 days"`,
		);
	}
});

const talking = (name: string, waits: Waits) =>
	flow(name, () => Effect.succeed(null), {
		version: "1",
		input: Schema.Null,
		waits,
	});

test("a kind is an entry that may have a period, a flow, an agent type or an entity, what agents remember among them", () => {
	const facts = (entityId?: (id: string) => string) => ({
		flows: [],
		facts: {
			Fact: Schema.Never,
			marks: [],
			versions: {},
			upcast: {},
			...(entityId === undefined ? {} : { entityId }),
		},
	});
	const talks = [
		{ flows: [talking("Order.fulfil", {})] },
		facts((id) => `Order:${id}`),
		facts((id) => `Memory:${id}`),
		facts(),
		{ flows: [talking("Order.triage", { renew: { answer: "flow" } })] },
	];
	expect(streamKinds(talks)).toEqual({
		flows: ["Order.fulfil", "Order.triage"],
		entities: ["Order", "Memory"],
	});
	const entries = { files: {}, accounts: { stays: "it stays" } };
	const why = (kind: string) => kindProblem(kind, entries, streamKinds(talks));
	for (const kind of [
		"files",
		"Order.fulfil",
		"Order.triage",
		"Order",
		"Memory",
	]) {
		expect(why(kind), kind).toBeUndefined();
	}
	expect(why("accounts")).toBe("it stays");
	expect(why("agent:support")).toContain("names nothing this project holds");
	expect(why("Orders")).toContain("names nothing this project holds");
	expect(kindProblem("Orders", entries)).toBeUndefined();
});
