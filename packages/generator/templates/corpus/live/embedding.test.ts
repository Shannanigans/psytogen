import { embeddingContract } from "@psytogen/flow";
import { Effect } from "effect";
import { expect, test } from "vitest";
import { EMBEDDER } from "../../src/providers/models/gateways/embed.ts";

test(`The project's embedder, ${EMBEDDER.id} at ${EMBEDDER.dimensions} dimensions, passes the embedding contract`, async () => {
	expect(await Effect.runPromise(embeddingContract(EMBEDDER))).toEqual([]);
});
