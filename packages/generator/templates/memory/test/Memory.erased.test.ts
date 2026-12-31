import { memoryOf } from "@psytogen/runtime";
import { expect, test } from "vitest";
import { entityId, type Fact } from "../../src/modules/Memory/facts.ts";
import { registration } from "../../src/modules/Memory/registration.ts";
import { textsLeft } from "../erased.ts";

const key = { agent: "support", party: "user:ada", day: "2026-12-21" };
const at = { flow: "agent:support", at: "2026-12-21T09:00:00.000Z" };

const facts: Fact[] = [
	{
		type: "MemoryKept",
		...key,
		...at,
		said: [{ by: "person", text: "a refund, please" }],
		calls: [{ tool: "refund", input: "order nine", outcome: "ran" }],
	},
	{ type: "NoteKept", ...key, ...at, text: "prefers email" },
	{ type: "DaySummarised", summary: "asked about a refund" },
	{
		type: "MemoryIndexed",
		...key,
		model: null,
		dims: null,
		encoding: "f16",
		items: [{ chunk: 1, by: "person", text: "a refund, please", vector: null }],
	},
];

test("Memory's read models fold its facts emptied of a person, and show no text of theirs", async () => {
	expect(await textsLeft(registration, entityId(memoryOf(key)), facts)).toEqual(
		[],
	);
});
