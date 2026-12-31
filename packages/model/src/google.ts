import { createGoogleGenerativeAI } from "@ai-sdk/google";
import type {
	EmbeddingAnswer,
	EmbeddingModel,
	Model,
	ModelUnavailable,
	Usage,
} from "@psytogen/flow";
import type { ProviderMetadata } from "ai";
import { embedMany } from "ai";
import { Effect, Option, Redacted, Schema } from "effect";
import {
	callFailed,
	heldKey,
	keyedModel,
	languageModelAdapter,
	type ModelCallFailed,
	type RetryOptions,
	reasonOf,
	retriesOf,
} from "./adapter.js";
import { DEFAULT_EMBEDDING_MODEL, DEFAULT_MODEL } from "./rates.js";

const COUNT = Schema.optionalKey(Schema.NullOr(Schema.Number));

const COUNTS = Schema.Struct({
	modelVersion: Schema.optionalKey(Schema.String),
	usageMetadata: Schema.Struct({
		promptTokenCount: Schema.Number,
		toolUsePromptTokenCount: COUNT,
		cachedContentTokenCount: COUNT,
		candidatesTokenCount: COUNT,
		thoughtsTokenCount: COUNT,
	}),
});

export const googleUsageIn = (
	raw: unknown,
	model: string,
): Usage | undefined => {
	const read = Schema.decodeUnknownOption(COUNTS)(raw);
	if (Option.isNone(read)) return undefined;
	const { modelVersion, usageMetadata: counts } = read.value;
	const cached = counts.cachedContentTokenCount ?? 0;
	return {
		model: modelVersion ?? model,
		input: counts.promptTokenCount + (counts.toolUsePromptTokenCount ?? 0),
		output:
			(counts.candidatesTokenCount ?? 0) + (counts.thoughtsTokenCount ?? 0),
		...(cached > 0 ? { cached } : {}),
	};
};

export interface GoogleModelOptions extends RetryOptions {
	readonly model?: string;
	readonly apiKey: () => Redacted.Redacted<string>;
}

export const googleModel = ({
	model = DEFAULT_MODEL,
	apiKey,
	maxRetries,
}: GoogleModelOptions): Model<ModelCallFailed | ModelUnavailable> => {
	const options = {
		maxRetries: retriesOf("googleModel", maxRetries),
		usageIn: googleUsageIn,
	};
	return keyedModel(model, () => {
		const key = heldKey(apiKey);
		return languageModelAdapter(
			createGoogleGenerativeAI({ apiKey: Redacted.value(key) })(model),
			{ ...options, apiKey: key },
		);
	});
};

export interface GoogleEmbeddingOptions extends RetryOptions {
	readonly model?: string;
	readonly dimensions: number;
	readonly apiKey: () => Redacted.Redacted<string>;
}

interface Embedded {
	readonly embeddings: ReadonlyArray<ReadonlyArray<number>>;
	readonly responses?:
		| ReadonlyArray<{ readonly body?: unknown } | undefined>
		| undefined;
}

const promptTokenCountOf = (body: unknown): unknown =>
	(
		body as
			| {
					readonly usageMetadata?: {
						readonly promptTokenCount?: unknown;
					} | null;
			  }
			| null
			| undefined
	)?.usageMetadata?.promptTokenCount;

const embeddingOf = (
	model: string,
	dimensions: number,
	values: number,
	result: Embedded,
): Effect.Effect<EmbeddingAnswer, ModelCallFailed> => {
	const fail = (reason: string) => Effect.fail(callFailed(reason));
	const { embeddings } = result;
	if (embeddings.length !== values) {
		return fail(
			`the provider gave ${embeddings.length} vectors for ${values} values`,
		);
	}
	const index = embeddings.findIndex((vector) => vector.length !== dimensions);
	if (index !== -1) {
		return fail(
			`the provider gave a vector of ${embeddings[index]?.length} values at index ${index}, not ${dimensions}`,
		);
	}
	const responses = result.responses ?? [];
	if (responses.length === 0) {
		return fail("the provider gave no token count (no response body)");
	}
	let input = 0;
	for (const [at, response] of responses.entries()) {
		const count = promptTokenCountOf(response?.body);
		if (typeof count !== "number" || !Number.isInteger(count) || count < 0) {
			return fail(
				`the provider gave no token count (response ${at + 1} of ${responses.length}: usageMetadata.promptTokenCount ${JSON.stringify(count) ?? "undefined"})`,
			);
		}
		input += count;
	}
	return Effect.succeed({
		vectors: embeddings,
		usage: { model, input, output: 0 },
	});
};

export const googleEmbedding = ({
	model = DEFAULT_EMBEDDING_MODEL,
	dimensions,
	apiKey,
	maxRetries,
}: GoogleEmbeddingOptions): EmbeddingModel<ModelCallFailed> => {
	if (!Number.isInteger(dimensions) || dimensions < 1) {
		throw new Error(
			`googleEmbedding: its dimensions must be a whole number of at least 1, not ${String(dimensions)}; next: give the length of the vectors the index stores, 768 for one`,
		);
	}
	const retries = retriesOf("googleEmbedding", maxRetries);
	return {
		id: model,
		dimensions,
		embed: ({ values, options }) =>
			values.length === 0
				? Effect.succeed({
						vectors: [],
						usage: { model, input: 0, output: 0 },
					})
				: Effect.try({
						try: () => heldKey(apiKey),
						catch: (error) => callFailed(reasonOf(error)),
					}).pipe(
						Effect.flatMap((key) =>
							Effect.tryPromise({
								try: (signal) =>
									embedMany({
										model: createGoogleGenerativeAI({
											apiKey: Redacted.value(key),
										}).embedding(model),
										values: [...values],
										dimensions,
										maxRetries: retries,
										abortSignal: signal,
										...(options === undefined
											? {}
											: {
													providerOptions:
														options as unknown as ProviderMetadata,
												}),
									}),
								catch: (error) => callFailed(reasonOf(error, key)),
							}),
						),
						Effect.flatMap((result) =>
							embeddingOf(model, dimensions, values.length, result),
						),
					),
	};
};
