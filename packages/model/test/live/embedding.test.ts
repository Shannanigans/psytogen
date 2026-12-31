import type { EmbeddingAnswer, EmbeddingModel } from "@psytogen/flow";
import { embeddingContract } from "@psytogen/flow";
import { Effect } from "effect";
import { expect, it } from "vitest";
import { googleEmbedding } from "../../src/google.js";
import { keyIn } from "./contract.js";

const MODEL = "gemini-embedding-2";

const DIMENSIONS = 768;

const TIMEOUT = 60_000;

it(
	`${MODEL} passes the embedding contract at ${DIMENSIONS} dimensions, each answer of values counted above zero`,
	async () => {
		const inner = googleEmbedding({
			model: MODEL,
			dimensions: DIMENSIONS,
			apiKey: keyIn("GOOGLE_GENERATIVE_AI_API_KEY"),
		});
		const answers: Array<EmbeddingAnswer> = [];
		const recording: EmbeddingModel<unknown> = {
			id: inner.id,
			dimensions: inner.dimensions,
			embed: (request) =>
				inner.embed(request).pipe(
					Effect.tap((answer) =>
						Effect.sync(() => {
							answers.push(answer);
							console.log(
								`values: ${request.values.length}, usage: ${JSON.stringify(answer.usage)}`,
							);
						}),
					),
				),
		};
		expect(await Effect.runPromise(embeddingContract(recording))).toEqual([]);
		expect(answers).toHaveLength(3);
		for (const answer of answers.filter((each) => each.vectors.length > 0)) {
			expect(answer.usage.input).toBeGreaterThan(0);
		}
	},
	TIMEOUT,
);
