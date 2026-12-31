import { Effect, Schema } from "effect";
import { expect, it } from "vitest";
import { endFlow, flow, runFlow, waitFor } from "./flow.js";
import { memoryStore } from "./memory.js";

it("an instance ended from outside is `ended` in its row, one its own code failed is `failed`", async () => {
	const waits = flow("End.stopped", () => waitFor("m"), {
		version: "1",
		input: Schema.Struct({}),
		waits: { m: { answer: "anyone", payload: Schema.Unknown } },
	});
	const store = memoryStore();
	const states = await Effect.runPromise(
		Effect.gen(function* () {
			yield* Effect.exit(
				runFlow(waits, { store, id: "End.stopped:1", input: {}, worker: "w" }),
			);
			yield* endFlow(store, "End.stopped:1", { reason: "ordered twice" });
			yield* store.append([
				{
					entityId: "End.broke:1",
					facts: [
						{
							type: "flow_started",
							flow: "End.broke",
							input: {},
							version: "1",
						},
						{ type: "flow_failed", error: "broke" },
					],
				},
			]);
			return (yield* store.rows(["End.stopped:1", "End.broke:1"])).map(
				({ id, state }) => [id, state],
			);
		}),
	);
	expect(states).toEqual([
		["End.broke:1", "failed"],
		["End.stopped:1", "ended"],
	]);
});
