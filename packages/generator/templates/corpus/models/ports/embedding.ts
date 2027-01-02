import {
	type Adapter,
	type EmbeddingModel,
	embeddingContract,
	flatRate,
	port,
	type Rate,
	type Rates,
	rates,
	scriptedEmbedder,
} from "@psytogen/flow";
import { DEVELOPMENT_MODEL, type ModelCallFailed } from "@psytogen/model";
import { nameInMetrics, recorded } from "@psytogen/runtime";
import { Effect } from "effect";
import { answering, use } from "../keys.ts";
import { rateOf } from "../rates.ts";

export interface EmbedderAt {
	readonly model: string;
	readonly dimensions: number;
}

export interface Embeddings {
	readonly embedder: (
		at: EmbedderAt,
	) => Effect.Effect<EmbeddingModel<ModelCallFailed>>;
	readonly rate: (id: string) => Effect.Effect<Rate | undefined>;
	readonly contractEmbedder: () => Effect.Effect<EmbedderAt>;
}

export interface Embedder extends EmbeddingModel<ModelCallFailed> {
	readonly rates: Rates;
}

const contract = (adapter: Embeddings) =>
	Effect.gen(function* () {
		const at = yield* adapter.contractEmbedder();
		if ((yield* adapter.rate(at.model)) === undefined) {
			return yield* Effect.die(new Error(`it gives no rate for ${at.model}`));
		}
		const failures = yield* embeddingContract(yield* adapter.embedder(at));
		if (failures.length > 0) {
			return yield* Effect.die(new Error(failures.join("; ")));
		}
	});

export const embeddingPort = port("embedding", contract);

const DEVELOPED = new WeakSet<object>();

export const development: Embeddings["embedder"] = ({ dimensions }) => {
	const answer = Effect.succeed(
		scriptedEmbedder(dimensions, { id: DEVELOPMENT_MODEL }),
	);
	DEVELOPED.add(answer);
	return answer;
};

export const on = (adapter: Adapter<Embeddings>, at: EmbedderAt): Embedder => {
	const ask = () => adapter.make().embedder(at);
	use(adapter, ask);
	nameInMetrics("model", [at.model]);
	const embedder: Embedder & { readonly rate: Rate } = {
		get id() {
			return DEVELOPED.has(answering(ask)) ? DEVELOPMENT_MODEL : at.model;
		},
		get bound() {
			return DEVELOPED.has(answering(ask))
				? undefined
				: { adapter: `${adapter.port.name}.${adapter.name}`, model: at.model };
		},
		dimensions: at.dimensions,
		rate: rateOf(adapter, at.model),
		rates: rates({
			[at.model]: rateOf(adapter, at.model),
			[DEVELOPMENT_MODEL]: flatRate({ input: 0, output: 0 }),
		}),
		embed: (request) =>
			recorded(
				Effect.suspend(() => answering(ask)).pipe(
					Effect.flatMap((embedder) => embedder.embed(request)),
				),
				embedder,
			),
	};
	return embedder;
};
