import "../../src/providers/models/gateways/embed.ts";
import { Effect } from "effect";
import { test } from "vitest";
import { google } from "../../src/providers/models/adapters/embedding/google/index.ts";
import { used } from "../../src/providers/models/keys.ts";
import { embeddingPort } from "../../src/providers/models/ports/embedding.ts";

test.runIf(used(google))("the adapter holds its port's contract", async () => {
	await Effect.runPromise(embeddingPort.contract(google.make()));
});
