import { createXai } from "@ai-sdk/xai";
import type {
	Model,
	ModelRequest,
	ModelUnavailable,
	Usage,
} from "@psytogen/flow";
import { Option, Redacted, Schema } from "effect";
import {
	heldKey,
	keyedModel,
	languageModelAdapter,
	type ModelCallFailed,
	type RetryOptions,
	retriesOf,
} from "./adapter.js";
import { DEFAULT_XAI_MODEL } from "./rates.js";

const COUNTS = Schema.Struct({
	response: Schema.Struct({
		model: Schema.optionalKey(Schema.NullOr(Schema.String)),
		usage: Schema.Struct({
			input_tokens: Schema.Number.check(Schema.isGreaterThan(0)),
			output_tokens: Schema.Number,
			input_tokens_details: Schema.optionalKey(
				Schema.NullOr(
					Schema.Struct({
						cached_tokens: Schema.optionalKey(Schema.NullOr(Schema.Number)),
					}),
				),
			),
		}),
	}),
});

export const xaiUsageIn = (
	chunk: unknown,
	model: string,
): Usage | undefined => {
	const read = Schema.decodeUnknownOption(COUNTS)(chunk);
	if (Option.isNone(read)) return undefined;
	const { model: answered, usage } = read.value.response;
	const cached = usage.input_tokens_details?.cached_tokens ?? 0;
	return {
		model: answered ?? model,
		input: usage.input_tokens,
		output: usage.output_tokens,
		...(cached > 0 ? { cached } : {}),
	};
};

const READABLE = new Set([
	"image/jpeg",
	"image/png",
	"image/webp",
	"image/x-icon",
	"image/vnd.microsoft.icon",
]);

const readable = (request: ModelRequest): ModelRequest => ({
	...request,
	messages: request.messages.map((message) =>
		message.role !== "user" || message.files === undefined
			? message
			: {
					...message,
					files: message.files.map((part) =>
						part.type === "text" || READABLE.has(part.mediaType)
							? part
							: {
									type: "text" as const,
									text: `[a file this model cannot read: ${part.mediaType} of ${part.bytes.length} bytes]`,
								},
					),
				},
	),
});

const UNKEPT = { xai: { store: false } };

export interface XaiModelOptions extends RetryOptions {
	readonly model?: string;
	readonly apiKey: () => Redacted.Redacted<string>;
}

export const xaiModel = ({
	model = DEFAULT_XAI_MODEL,
	apiKey,
	maxRetries,
}: XaiModelOptions): Model<ModelCallFailed | ModelUnavailable> => {
	const options = {
		maxRetries: retriesOf("xaiModel", maxRetries),
		usageIn: xaiUsageIn,
		providerOptions: UNKEPT,
	};
	return keyedModel(model, () => {
		const key = heldKey(apiKey);
		const adapted = languageModelAdapter(
			createXai({ apiKey: Redacted.value(key) })(model),
			{ ...options, apiKey: key },
		);
		const { stream } = adapted;
		return {
			call: (request) => adapted.call(readable(request)),
			...(stream === undefined
				? {}
				: { stream: (request, emit) => stream(readable(request), emit) }),
		};
	});
};
