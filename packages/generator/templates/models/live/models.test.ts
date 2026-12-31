import { modelContract } from "@psytogen/flow";
import { Effect } from "effect";
import { expect, test } from "vitest";
import { MODELS } from "../../src/providers/models/models.ts";

for (const [name, model] of Object.entries(MODELS)) {
	const chain =
		model.fallback === undefined
			? ""
			: `, which falls back to ${model.fallback.join(", ")},`;
	test(`${name}${chain} passes the model contract`, async () => {
		expect(await Effect.runPromise(modelContract(model))).toEqual([]);
	});
}
