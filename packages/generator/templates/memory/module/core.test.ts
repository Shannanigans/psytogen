import { Schema } from "effect";
import { describe, expect, test } from "vitest";
import { decide } from "./decide.ts";
import { Fact } from "./facts.ts";
import { row } from "./readModels/memory.ts";
import { apply, initial } from "./state.ts";

const key = { agent: "support", party: "user:ada", day: "2026-12-21" };

const kept = {
	flow: "Order.triage:c-1",
	at: "2026-12-21T09:00:00.000Z",
	said: [
		{ by: "person" as const, text: "where is order 7?" },
		{ by: "agent" as const, text: "It left today." },
	],
	calls: [{ tool: "get", input: { id: "7" }, outcome: "ran" as const }],
};

describe("a day of an agent's memory with one party", () => {
	test("keep records MemoryKept on the day, the state folds its words and calls, and its row names the party", () => {
		const facts = decide(initial, { type: "keep", key, kept });
		expect(facts).toEqual([{ type: "MemoryKept", ...key, ...kept }]);
		for (const fact of facts)
			expect(Schema.decodeUnknownSync(Fact)(fact)).toEqual(fact);
		const state = facts.reduce(apply, initial);
		expect(state).toMatchObject({
			...key,
			said: kept.said.map((said) => ({
				...said,
				at: kept.at,
				flow: kept.flow,
			})),
			calls: [{ ...kept.calls[0], at: kept.at, flow: kept.flow }],
			summary: null,
		});
		expect(
			row({ id: "Memory:support/user:ada/2026-12-21", seq: 1, state }),
		).toMatchObject({ agent: "support", party: "user:ada", day: "2026-12-21" });
	});

	test("note records NoteKept on the day under its party, the state keeping it among the day's notes", () => {
		const note = {
			text: "read page 2 of the orders",
			at: "2026-12-21T09:30:00.000Z",
			flow: "Order.triage:c-1",
		};
		const facts = decide(initial, { type: "note", key, note });
		expect(facts).toEqual([{ type: "NoteKept", ...key, ...note }]);
		for (const fact of facts)
			expect(Schema.decodeUnknownSync(Fact)(fact)).toEqual(fact);
		expect(facts.reduce(apply, initial)).toMatchObject({
			...key,
			notes: [note],
		});
	});

	test("a keep and a note given vectors record MemoryIndexed after them, numbered on from the day's items, each of the day's party and agent; an embedder that did not answer leaves every vector null; the state ignores it; with no vectors given nothing is indexed", () => {
		const facts = decide(initial, {
			type: "keep",
			key,
			kept,
			vectors: {
				model: "m",
				vectors: [
					[1, 0],
					[0, 1],
				],
			},
		});
		expect(facts.map((fact) => fact.type)).toEqual([
			"MemoryKept",
			"MemoryIndexed",
		]);
		expect(facts[1]).toMatchObject({
			...key,
			model: "m",
			dims: 2,
			encoding: "f16",
			items: [
				{ chunk: 1, by: "person", text: kept.said[0]?.text },
				{ chunk: 2, by: "agent", text: kept.said[1]?.text },
			],
		});
		for (const fact of facts)
			expect(Schema.decodeUnknownSync(Fact)(fact)).toEqual(fact);
		const state = facts.reduce(apply, initial);
		expect(state).toEqual(
			decide(initial, { type: "keep", key, kept }).reduce(apply, initial),
		);
		const note = { text: "n", at: kept.at, flow: kept.flow };
		const noted = decide(state, { type: "note", key, note, vectors: null });
		expect(noted[1]).toMatchObject({
			model: null,
			dims: null,
			items: [{ chunk: 3, by: "note", text: "n", vector: null }],
		});
		expect(decide(state, { type: "note", key, note })).toHaveLength(1);
	});

	test("a day is summarised once: a second summary records nothing", () => {
		const summarised = decide(initial, {
			type: "summarise",
			summary: "s",
		}).reduce(apply, initial);
		expect(summarised.summary).toBe("s");
		expect(decide(summarised, { type: "summarise", summary: "t" })).toEqual([]);
	});

	test("a summary and a note an erasure emptied are none", () => {
		const note = { text: "", at: kept.at, flow: kept.flow };
		const emptied: Fact[] = [
			{ type: "DaySummarised", summary: "" },
			{ type: "NoteKept", ...key, ...note },
		];
		expect(emptied.reduce(apply, initial)).toMatchObject({
			summary: null,
			notes: [],
		});
	});
});
