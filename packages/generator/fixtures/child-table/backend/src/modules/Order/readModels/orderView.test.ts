// The read model orderView, kept inline, on the memory store: a projection
// folding `next` over the facts an append wrote, and one that fails; a fact
// of the module's kinds that no longer parses throws, naming its `seq` and
// kind, and another kind is passed over.

import { type Fact, memoryStore, type Projection } from "@psytogen/flow";
import { Effect, Exit } from "effect";
import { describe, expect, test } from "vitest";
import { decide } from "../decide.ts";
import { entityId, versions } from "../facts.ts";
import { initial } from "../state.ts";
import { type Held, lines, next } from "./orderView.ts";

const created = decide(initial, { type: "create", id: "one" });

describe("orderView, kept inline", () => {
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
			seq: 1,
			state: { id: "one", lines: [] },
		});
	});

	test("each child row is keyed by its fact's line: folded again, the same rows", async () => {
		const store = memoryStore();
		const added = {
			type: "OrderLineAdded",
			line: "a",
			sku: "tea",
			quantity: 2,
		};
		const facts = await Effect.runPromise(
			store.append([
				{ entityId: entityId("one"), facts: [...created, added], versions },
			]),
		);
		const fold = () => facts.reduce<Held | undefined>(next, undefined);
		const first = fold();
		if (first === undefined) throw new Error("unfolded");
		expect(lines(first)).toEqual([
			{ order_id: entityId("one"), line: "a", sku: "tea", quantity: 2 },
		]);
		const again = fold();
		if (again === undefined) throw new Error("unfolded");
		expect(lines(again)).toEqual(lines(first));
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
