import {
	callCost,
	calledAt,
	type EmbeddingModel,
	gateway,
	type Rates,
	type StepCost,
} from "@psytogen/flow";
import { DEFAULT_EMBEDDING_MODEL } from "@psytogen/model";
import { Effect } from "effect";
import { google } from "../adapters/embedding/google/index.ts";
import { on } from "../ports/embedding.ts";

/** Change it together with every chunk table's `halfvec({{dims}})`, in its hand-written migration. */
export const DIMS = {{dims}};

export interface Embedded {
	readonly vectors: ReadonlyArray<ReadonlyArray<number>>;
	readonly model: string;
	readonly dims: number;
	readonly cost?: StepCost | undefined;
}

export const embedding =
	<E>(embedder: EmbeddingModel<E>, rates?: Rates) =>
	(values: ReadonlyArray<string>, reason: string): Effect.Effect<Embedded, E> =>
		values.length === 0
			? Effect.succeed({
					vectors: [],
					model: embedder.id,
					dims: embedder.dimensions,
				})
			: Effect.gen(function* () {
					const at = yield* calledAt;
					const { vectors, usage } = yield* embedder.embed({
						values: [...values],
					});
					return {
						vectors,
						model: embedder.id,
						dims: embedder.dimensions,
						cost: callCost(usage, { reason, at, bound: embedder.bound, rates }),
					};
				});

/** What is already embedded by another is found by its words alone until it is embedded again. */
export const EMBEDDER = on(google, {
	model: DEFAULT_EMBEDDING_MODEL,
	dimensions: DIMS,
});

export const embed = gateway(embedding(EMBEDDER, EMBEDDER.rates), {
	sends: false,
	reaches: "the embedding model",
});
