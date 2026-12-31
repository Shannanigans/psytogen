import { memoryStore } from "@psytogen/flow";
import { Effect, Exit } from "effect";
import { describe, expect, test, vi } from "vitest";
import { entityId, versions } from "../facts.ts";
import { next } from "../repository.ts";
import { sampleFacts } from "../samples.ts";
import { apply, initial } from "../state.ts";
import { advance, passOrderFeed } from "./orderFeed.ts";

const created = sampleFacts("one");

const started = {
	type: "flow_started",
	flow: "Other.flow",
	input: null,
	version: "1",
};

const TABLE = "order_feed";

async function written() {
	const store = memoryStore();
	return Effect.runPromise(
		store.append([
			{ entityId: entityId("one"), facts: created, versions },
			{ entityId: "Other.flow:one", facts: [started] },
		]),
	);
}

describe("orderFeed, kept after", () => {
	test("the entity's facts fold into its row; a flow's facts are not its", async () => {
		const rows = advance(new Map(), await written());
		expect([...rows.values()]).toEqual([
			{
				id: entityId("one"),
				seq: created.length,
				state: created.reduce(apply, initial),
			},
		]);
	});

	test("a pass from the rows it left folds nothing again", async () => {
		const facts = await written();
		expect(advance(advance(new Map(), facts), facts).size).toBe(0);
	});

	test("a failing pass prints one line and fails, so the same facts are handed to it again", async () => {
		const printed: unknown[][] = [];
		const spy = vi.spyOn(console, "error").mockImplementation((...line) => {
			printed.push(line);
		});
		try {
			const sql = Object.assign(
				() => Effect.fail(new Error(`relation "${TABLE}" does not exist`)),
				{ in: (values: unknown) => values },
			) as unknown as Parameters<typeof passOrderFeed>[0];
			const passed = passOrderFeed(sql, await written());
			const exit = await Effect.runPromiseExit(passed);
			expect(Exit.isFailure(exit)).toBe(true);
			expect(printed).toEqual([
				[expect.stringMatching(/^read model orderFeed: Error thrown at /)],
			]);
		} finally {
			spy.mockRestore();
		}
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
