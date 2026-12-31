import {
	type EmbeddingModel,
	replaceGateway,
	scriptedEmbedder,
} from "@psytogen/flow";
import type { Effect } from "effect";
import { memoryIndex } from "../src/modules/{{Module}}/retrieval.ts";
import {
	DIMS,
	embed,
	embedding,
} from "../src/providers/models/gateways/embed.ts";

export const scriptedCorpus =
	(
		documents: ReadonlyArray<string>,
		embedder: EmbeddingModel = scriptedEmbedder(DIMS),
	) =>
	<A, E, R>(effect: Effect.Effect<A, E, R>): Effect.Effect<A, E, R> =>
		effect.pipe(
			replaceGateway(embed, embedding(embedder)),
			memoryIndex(documents),
		);
