import { type Fact, memoryStore, type Projection } from "@psytogen/flow";
import { Effect, Exit } from "effect";
import { describe, expect, test } from "vitest";
import { entityId, versions } from "../facts.ts";
import { type Held, next } from "../repository.ts";
import { sampleFacts } from "../samples.ts";
import { apply, initial } from "../state.ts";

const created = sampleFacts("one");

describe("orderSummary, kept inline", () => {
	test("the append's projection folds the facts it wrote, with their seq", async () => {
		const store = memoryStore();
		let row: Held | undefined;
		const fold: Projection = (written: ReadonlyArray<Fact>) =>
			Effect.sync(() => {
				for (const fact of written) row = next(row, fact);
			});
		await Effect.runPromise(
			store.append([{ entityId: entityId("one"), facts: created, versions }], {
				inline: [fold],
			}),
		);
		expect(row).toEqual({
			id: entityId("one"),
			seq: created.length,
			state: created.reduce(apply, initial),
		});
	});

	test("a projection that fails leaves no fact written", async () => {
		const store = memoryStore();
		const failing: Projection = () => Effect.fail("planted");
		const exit = await Effect.runPromiseExit(
			store.append([{ entityId: entityId("one"), facts: created, versions }], {
				inline: [failing],
			}),
		);
		expect(Exit.isFailure(exit)).toBe(true);
		expect(await Effect.runPromise(store.load(entityId("one")))).toEqual([]);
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
		expect(next(undefined, other)).toBeUndefined();
		expect(() => next(undefined, old)).toThrow(
			`fact 2 of ${entityId("one")}, a ${kind}, does not parse`,
		);
	});
});
