import type { EmbeddingModel, Rates } from "@psytogen/flow";
import {
	callCost,
	evaluate,
	flatRate,
	flow,
	memoryStore,
	modelJudge,
	rates,
	recordHistory,
	runFlow,
	scriptedModel,
	scriptedPerson,
	step,
} from "@psytogen/flow";
import { Effect, Schema } from "effect";
import { describe, expect, it } from "vitest";
import {
	CLOSED_TO_NEW_USERS,
	CONFIRMED_AVAILABLE,
	DEFAULT_EMBEDDING_MODEL,
	DEFAULT_MODEL,
	DEFAULT_XAI_MODEL,
} from "./index.js";

const googleRates = rates({
	[DEFAULT_MODEL]: flatRate({ input: 0.25, output: 1.5, cachedInput: 0.025 }),
});

const googleEmbeddingRates = rates({
	"gemini-embedding-001": flatRate({ input: 0.15, output: 0 }),
	"gemini-embedding-2": flatRate({ input: 0.2, output: 0 }),
});

describe("the default models", () => {
	it("Google's is the only one a live call has shown open, never one closed to new users; its embedder and xAI's model are named", () => {
		expect(DEFAULT_MODEL).toBe("gemini-3.1-flash-lite");
		expect(CONFIRMED_AVAILABLE).toEqual(["gemini-3.1-flash-lite"]);
		expect(CLOSED_TO_NEW_USERS).toEqual(["gemini-2.5-flash-lite"]);
		expect(DEFAULT_EMBEDDING_MODEL).toBe("gemini-embedding-2");
		expect(DEFAULT_XAI_MODEL).toBe("grok-4.3");
	});
});

const embedderOf = (id: string): EmbeddingModel => ({
	id,
	dimensions: 3,
	embed: ({ values }) =>
		Effect.succeed({
			vectors: values.map(() => [1, 0, 0]),
			usage: { model: id, input: 20, output: 0 },
		}),
});

const embedding = (embedder: EmbeddingModel, table: Rates) =>
	flow(
		"embedding",
		() =>
			step(
				"embed",
				embedder.embed({ values: ["a", "b"] }).pipe(
					Effect.map(({ usage }) => ({
						result: { embedded: 2 },
						cost: callCost(usage, {
							reason: "the query",
							at: new Date(0),
							rates: table,
						}),
					})),
				),
			),
		{ version: "1", input: Schema.Undefined },
	);

describe("the swap check on an embedder", () => {
	const table = rates({ ...googleRates, ...googleEmbeddingRates });
	const swapped = (recorded: string, candidate: string, under: Rates) =>
		Effect.gen(function* () {
			const store = memoryStore();
			yield* runFlow(embedding(embedderOf(recorded), table), {
				store,
				id: "f:embedding-1",
				input: undefined,
				worker: "w1",
			});
			const history = yield* recordHistory(store, "f:embedding-1");
			return yield* evaluate({
				case: "recorded",
				name: "embedding",
				history,
				flow: embedding(embedderOf(candidate), under),
				point: { name: "after-start" },
				change: `the embedder ${candidate}`,
				person: scriptedPerson({}),
				judge: modelJudge(
					scriptedModel([{ text: '{"score": 1, "reason": "as recorded"}' }]),
					"Score 1 when the run under the change does what the recorded run did.",
				),
				rates: under,
			});
		});

	it("gemini-embedding-2 run forward on gemini-embedding-001 at the recorded usage fails CheaperModel; the reverse passes, its credits each run's; under the language rates alone the recorded embedder is unpriced", async () => {
		const cheaper = await Effect.runPromise(
			Effect.flip(swapped("gemini-embedding-2", "gemini-embedding-001", table)),
		);
		expect(cheaper).toMatchObject({
			_tag: "CheaperModel",
			step: "embed",
			recorded: "gemini-embedding-2",
			candidate: "gemini-embedding-001",
			recordedCredits: 0.000004,
			candidateCredits: 0.000003,
			message:
				"step embed ran on gemini-embedding-001, cheaper than the recorded gemini-embedding-2 (0.000003 < 0.000004 credits at the recorded usage); next: run the eval on gemini-embedding-2 or a model that costs no less",
		});
		const dearer = await Effect.runPromise(
			swapped("gemini-embedding-001", "gemini-embedding-2", table),
		);
		expect([
			dearer.spend.recorded.credits,
			dearer.spend.replayed.credits,
		]).toEqual([0.000003, 0.000004]);
		const unpriced = await Effect.runPromise(
			Effect.flip(
				swapped("gemini-embedding-2", "gemini-embedding-001", googleRates),
			),
		);
		expect(unpriced).toMatchObject({
			_tag: "UnpricedModel",
			model: "gemini-embedding-2",
		});
	});
});
