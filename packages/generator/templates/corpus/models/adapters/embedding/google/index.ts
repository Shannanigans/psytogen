import { adapter, flatRate, rates } from "@psytogen/flow";
import { DEFAULT_EMBEDDING_MODEL, googleEmbedding } from "@psytogen/model";
import { Effect } from "effect";
import { GOOGLE_GENERATIVE_AI_API_KEY } from "../../../../env/env.ts";
import { keyed } from "../../../keys.ts";
import {
	development,
	type Embeddings,
	embeddingPort,
} from "../../../ports/embedding.ts";

const RATES = rates({
	"gemini-embedding-001": flatRate({ input: 0.15, output: 0 }),
	"gemini-embedding-2": flatRate({ input: 0.2, output: 0 }),
});

export const google = adapter(
	embeddingPort,
	"google",
	(): Embeddings => ({
		embedder: keyed(
			{ GOOGLE_GENERATIVE_AI_API_KEY },
			development,
			(apiKey) =>
				({ model, dimensions }) =>
					Effect.succeed(
						googleEmbedding({ model, dimensions, apiKey: () => apiKey }),
					),
		),
		rate: (id) => Effect.succeed(RATES[id]),
		contractEmbedder: () =>
			Effect.succeed({ model: DEFAULT_EMBEDDING_MODEL, dimensions: 768 }),
	}),
);
