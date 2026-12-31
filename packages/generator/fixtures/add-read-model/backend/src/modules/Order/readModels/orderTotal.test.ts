import { JournalStore, memoryStore, type Store } from "@psytogen/flow";
import { Effect } from "effect";
import { describe, expect, test } from "vitest";
import { entityId, versions } from "../facts.ts";
import { load } from "../repository.ts";
import { sampleFacts } from "../samples.ts";
import { apply, initial } from "../state.ts";
import { readOrderTotal } from "./orderTotal.ts";

function loadedFrom(store: Store, id: string) {
	return Effect.runPromise(
		load(id).pipe(Effect.provideService(JournalStore, store)),
	);
}

describe("orderTotal, kept on read", () => {
	test("it is computed when asked from what the module's load reads", async () => {
		const store = memoryStore();
		await Effect.runPromise(
			store.append([
				{
					entityId: entityId("one"),
					facts: sampleFacts("one"),
					versions,
				},
			]),
		);
		const state = readOrderTotal(await loadedFrom(store, "one"));
		expect(state).toEqual(sampleFacts("one").reduce(apply, initial));
	});

	test("a fact of the module's kinds that no longer parses fails the load it is computed from, naming its seq and kind; another kind is passed over", async () => {
		const store = memoryStore();
		const [created] = sampleFacts("one");
		const kind = created?.type ?? "";
		await Effect.runPromise(
			store.append([
				{
					entityId: entityId("one"),
					facts: [{ type: "Elsewhere" }],
					versions: { Elsewhere: 1 },
				},
			]),
		);
		const state = readOrderTotal(await loadedFrom(store, "one"));
		expect(state).toEqual(initial);
		await Effect.runPromise(
			store.append([
				{ entityId: entityId("one"), facts: [{ type: kind }], versions },
			]),
		);
		await expect(loadedFrom(store, "one")).rejects.toThrow(
			`fact 2 of ${entityId("one")}, a ${kind}, does not parse`,
		);
	});
});
