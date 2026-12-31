import { memoryStore } from "@psytogen/flow";
import { Effect } from "effect";
import { describe, expect, test } from "vitest";
import { entityId, versions } from "../facts.ts";
import { sampleFacts } from "../samples.ts";
import { apply, initial } from "../state.ts";
import { resume } from "./orderSnapshot.ts";

const created = sampleFacts("one");

describe("orderSnapshot, kept as a snapshot", () => {
	test("resumed from a saved row, it folds only the facts after the row's seq", async () => {
		const store = memoryStore();
		const facts = await Effect.runPromise(
			store.append([{ entityId: entityId("one"), facts: created, versions }]),
		);
		const row = resume(undefined, facts);
		expect(row).toEqual({
			id: entityId("one"),
			seq: created.length,
			state: created.reduce(apply, initial),
		});
		expect(resume(row, facts)).toBe(row);
	});

	test("a fact of the module's kinds that no longer parses throws, naming its seq and kind; another kind is passed over", async () => {
		const store = memoryStore();
		const kind = created[0]?.type ?? "";
		const [other, old] = await Effect.runPromise(
			store.append([
				{
					entityId: entityId("one"),
					facts: [{ type: "Elsewhere" }],
					versions: { Elsewhere: 1 },
				},
				{ entityId: entityId("one"), facts: [{ type: kind }], versions },
			]),
		);
		if (other === undefined || old === undefined) throw new Error("unwritten");
		expect(resume(undefined, [other])).toBeUndefined();
		expect(() => resume(undefined, [other, old])).toThrow(
			`fact 2 of ${entityId("one")}, a ${kind}, does not parse`,
		);
	});
});
