import { encode } from "@psytogen/runtime";
import { expect, test } from "vitest";
import { type Command, decide } from "../../src/modules/{{Module}}/decide.ts";
import { entityId, type Fact } from "../../src/modules/{{Module}}/facts.ts";
import { registration } from "../../src/modules/{{Module}}/registration.ts";
import { sampleReceive } from "../../src/modules/{{Module}}/samples.ts";
import { split } from "../../src/modules/{{Module}}/split.ts";
import { apply, initial } from "../../src/modules/{{Module}}/state.ts";
import { DIMS } from "../../src/providers/models/gateways/embed.ts";
import { textsLeft } from "../erased.ts";

const TEXT = "a refund is issued within fourteen days";

test("{{Module}}'s read models fold its facts emptied of a person, and show no text of theirs", async () => {
	const chunks = split(TEXT);
	const commands: Command[] = [
		sampleReceive("one", TEXT, "ada"),
		{ type: "split", chunks },
		{
			type: "embed",
			model: "test",
			dims: DIMS,
			vectors: chunks.map(({ index, hash }) => ({
				index,
				hash,
				vector: encode(Array.from({ length: DIMS }, () => 0.5)),
			})),
		},
		{ type: "index" },
	];
	const facts: Fact[] = [];
	for (const command of commands) {
		facts.push(...decide(facts.reduce(apply, initial), command));
	}
	expect(await textsLeft(registration, entityId("one"), facts)).toEqual([]);
});
