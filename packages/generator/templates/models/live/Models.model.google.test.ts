import "../../src/providers/models/models.ts";
import { Effect } from "effect";
import { test } from "vitest";
import { google } from "../../src/providers/models/adapters/model/google/index.ts";
import { used } from "../../src/providers/models/keys.ts";
import { modelPort } from "../../src/providers/models/ports/model.ts";

test.runIf(used(google))("the adapter holds its port's contract", async () => {
	await Effect.runPromise(modelPort.contract(google.make()));
});
