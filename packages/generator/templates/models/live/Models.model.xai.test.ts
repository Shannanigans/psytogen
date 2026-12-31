import "../../src/providers/models/models.ts";
import { Effect } from "effect";
import { test } from "vitest";
import { xai } from "../../src/providers/models/adapters/model/xai/index.ts";
import { used } from "../../src/providers/models/keys.ts";
import { modelPort } from "../../src/providers/models/ports/model.ts";

test.runIf(used(xai))("the adapter holds its port's contract", async () => {
	await Effect.runPromise(modelPort.contract(xai.make()));
});
