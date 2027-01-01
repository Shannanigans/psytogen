import { memoryStore } from "@psytogen/flow";
import { Effect } from "effect";
import { expect, test } from "vitest";
import type { Purge } from "../../providers/purge/purge.ts";
import { entityId, versions } from "./facts.ts";
import { purgedAfter } from "./purge.ts";
import { sampleFacts } from "./samples.ts";

const ROOT = "/mailingList/";

function recording(): Purge & { calls: string[][] } {
	const calls: string[][] = [];
	return { calls, purge: async (paths) => void calls.push([...paths]) };
}

test("an append's paths are purged once it has landed, each once", async () => {
	const fake = recording();
	const store = purgedAfter(memoryStore(), fake, (fact) => [
		`${ROOT}${fact.entityId}`,
		`${ROOT}${fact.entityId}`,
	]);
	const facts = sampleFacts("one");
	await Effect.runPromise(
		store.append([{ entityId: entityId("one"), facts, versions }]),
	);
	expect(fake.calls).toEqual([[`${ROOT}${entityId("one")}`]]);
});
