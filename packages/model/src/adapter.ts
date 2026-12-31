import type {
	Model,
	ModelAnswer,
	ModelCall,
	ModelRequest,
	Opaque,
	Said,
	Usage,
} from "@psytogen/flow";
import { boundedWords, ModelUnavailable, UsageSoFar } from "@psytogen/flow";
import type {
	JSONSchema7,
	JSONValue,
	LanguageModel,
	ModelMessage,
	OutputInterface,
	ProviderMetadata,
	ToolSet,
} from "ai";
import {
	APICallError,
	generateText,
	jsonSchema,
	Output,
	RetryError,
	StreamProviderError,
	streamText,
	tool,
} from "ai";
import { Data, Effect, Redacted, Stream } from "effect";

/** Never holds the SDK's error, which carries the request: a failure is recorded in the journal. */
export class ModelCallFailed extends Data.TaggedError("ModelCallFailed")<{
	readonly reason: string;
}> {
	override get message(): string {
		return this.reason;
	}
}

export const callFailed = (reason: string): ModelCallFailed =>
	new ModelCallFailed({ reason: boundedWords(reason) });

export const reasonOf = (
	error: unknown,
	apiKey?: Redacted.Redacted<string>,
): string => {
	const said =
		error instanceof Error ? `${error.name}: ${error.message}` : String(error);
	const key = apiKey === undefined ? "" : Redacted.value(apiKey);
	return key === "" ? said : said.replaceAll(key, "[the key]");
};

const lastOf = (error: unknown): unknown =>
	RetryError.isInstance(error) ? error.lastError : error;

const retryable = (error: unknown): boolean =>
	(APICallError.isInstance(error) || StreamProviderError.isInstance(error)) &&
	error.isRetryable;

const failing =
	(apiKey: Redacted.Redacted<string> | undefined) =>
	(error: unknown): ModelCallFailed | ModelUnavailable => {
		const reason = reasonOf(error, apiKey);
		return retryable(lastOf(error))
			? new ModelUnavailable({ reason: boundedWords(reason) })
			: callFailed(reason);
	};

export const DEFAULT_MAX_RETRIES = 2;

export const retriesOf = (
	where: string,
	maxRetries: number | undefined,
): number => {
	const retries = maxRetries ?? DEFAULT_MAX_RETRIES;
	if (!Number.isInteger(retries) || retries < 0) {
		throw new Error(
			`${where}: its maxRetries must be a whole number of at least 0, not ${String(retries)}; next: give how many times a request the provider refuses as retryable is tried again, 0 for none`,
		);
	}
	return retries;
};

export const apiKeyProblem = (
	key: Redacted.Redacted<string>,
): string | undefined => {
	const value = Redacted.value(key);
	if (value.trim() === "") return "the key is empty";
	if (!/^[!-~]+$/.test(value)) {
		return "the key holds a space, a line break or another character outside visible ASCII (! to ~); give it as the provider issued it";
	}
	return undefined;
};

export const heldKey = (
	apiKey: () => Redacted.Redacted<string>,
): Redacted.Redacted<string> => {
	const key = apiKey();
	const problem = apiKeyProblem(key);
	if (problem !== undefined) throw new Error(problem);
	return key;
};

const toolsOf = (request: ModelRequest): ToolSet =>
	Object.fromEntries(
		request.tools.map((each) => [
			each.name,
			tool({
				description: each.description,
				inputSchema: jsonSchema(each.inputSchema ?? { type: "object" }),
			}),
		]),
	);

const outputOf = (
	request: ModelRequest,
): { readonly output?: OutputInterface<string, string, never> } =>
	request.shape === undefined
		? {}
		: {
				output: {
					...Output.text(),
					responseFormat: Promise.resolve({
						type: "json",
						schema: request.shape as JSONSchema7,
					}),
				},
			};

interface Prompted {
	readonly instructions?: string;
	readonly temperature?: number;
	readonly maxOutputTokens?: number;
	readonly messages: Array<ModelMessage>;
}

const optionsOf = (
	provider: Opaque | undefined,
): { readonly providerOptions?: ProviderMetadata } =>
	provider === undefined
		? {}
		: { providerOptions: provider as unknown as ProviderMetadata };

const promptOf = (
	request: ModelRequest,
): Effect.Effect<Prompted, ModelCallFailed> => {
	const messages: Array<ModelMessage> = request.messages.map(
		(message): ModelMessage =>
			message.role === "user"
				? {
						role: "user",
						content:
							message.files === undefined || message.files.length === 0
								? message.text
								: [
										{ type: "text", text: message.text },
										...message.files.map((part) =>
											part.type === "file"
												? {
														type: "file" as const,
														data: part.bytes,
														mediaType: part.mediaType,
													}
												: { type: "text" as const, text: part.text },
										),
									],
					}
				: message.role === "model"
					? {
							role: "assistant",
							content: message.parts.map((part) =>
								part.type === "text"
									? {
											type: "text",
											text: part.text,
											...optionsOf(part.provider),
										}
									: {
											type: "tool-call",
											toolCallId: part.id,
											toolName: part.name,
											input: part.input,
											...optionsOf(part.provider),
										},
							),
						}
					: {
							role: "tool",
							content: message.results.map((result) => ({
								type: "tool-result",
								toolCallId: result.id,
								toolName: result.name,
								output: {
									type: "json",
									value: (result.output ?? null) as JSONValue,
								},
							})),
						},
	);
	return Effect.succeed({
		...(request.instructions === undefined || request.instructions === ""
			? {}
			: { instructions: request.instructions }),
		...(request.temperature === undefined
			? {}
			: { temperature: request.temperature }),
		...(request.maxOutputTokens === undefined
			? {}
			: { maxOutputTokens: request.maxOutputTokens }),
		messages,
	});
};

interface Generated {
	readonly text: string;
	readonly content: ReadonlyArray<{
		readonly type: string;
		readonly providerMetadata?: ProviderMetadata | undefined;
	}>;
	readonly toolCalls: ReadonlyArray<{
		readonly toolCallId: string;
		readonly toolName: string;
		readonly input: unknown;
		readonly providerMetadata?: ProviderMetadata | undefined;
	}>;
	readonly usage: {
		readonly inputTokens: number | undefined;
		readonly inputTokenDetails: {
			readonly cacheReadTokens: number | undefined;
		};
		readonly outputTokens: number | undefined;
	};
	readonly response: { readonly modelId: string };
}

const answerOf = (result: Generated): ModelAnswer => {
	const { inputTokens, outputTokens } = result.usage;
	const read = result.usage.inputTokenDetails.cacheReadTokens;
	const uncounted = inputTokens === 0 && outputTokens === 0;
	const count = (tokens: number | undefined) =>
		tokens === undefined || uncounted ? Number.NaN : tokens;
	const usage: Usage = {
		model: result.response.modelId,
		input: count(inputTokens),
		output: count(outputTokens),
		...(read !== undefined && read > 0 ? { cached: read } : {}),
	};
	const calls = result.toolCalls.map(
		(each): ModelCall => ({
			name: each.toolName,
			input: each.input,
			id: each.toolCallId,
			...(each.providerMetadata === undefined
				? {}
				: { provider: each.providerMetadata as Opaque }),
		}),
	);
	const provider = result.content
		.filter((part) => part.type === "text")
		.map((part) => part.providerMetadata)
		.filter((each) => each !== undefined)
		.at(-1);
	const signed = provider === undefined ? {} : { provider: provider as Opaque };
	const [call, ...more] = calls;
	if (call !== undefined) {
		const said: { readonly said?: Said } =
			result.text === "" ? {} : { said: { text: result.text, ...signed } };
		return more.length > 0
			? { tools: calls, ...said, usage }
			: { tool: call, ...said, usage };
	}
	return { text: result.text, ...signed, usage };
};

export interface RetryOptions {
	readonly maxRetries?: number;
}

export interface AdapterOptions extends RetryOptions {
	readonly apiKey?: Redacted.Redacted<string>;
	readonly providerOptions?: Opaque;
	readonly usageIn?: (chunk: unknown, model: string) => Usage | undefined;
}

export const languageModelAdapter = (
	model: Exclude<LanguageModel, string>,
	options: AdapterOptions = {},
): Model<ModelCallFailed | ModelUnavailable> => {
	const maxRetries = retriesOf("languageModelAdapter", options.maxRetries);
	const { usageIn } = options;
	const failedAs = failing(options.apiKey);
	const sent = optionsOf(options.providerOptions);
	return {
		id: model.modelId,
		call: (request) =>
			promptOf(request).pipe(
				Effect.flatMap((prompted) =>
					Effect.tryPromise({
						try: (signal) =>
							generateText({
								model,
								...prompted,
								tools: toolsOf(request),
								...outputOf(request),
								...sent,
								maxRetries,
								abortSignal: signal,
							}),
						catch: failedAs,
					}),
				),
				Effect.map(answerOf),
			),
		stream: (request, emit) =>
			Effect.gen(function* () {
				const counted = yield* UsageSoFar;
				const prompted = yield* promptOf(request);
				const controller = new AbortController();
				const result = streamText({
					model,
					...prompted,
					tools: toolsOf(request),
					...outputOf(request),
					...sent,
					maxRetries,
					abortSignal: controller.signal,
					include: { rawChunks: usageIn !== undefined },
					onError: () => {},
				});
				yield* Stream.fromAsyncIterable(result.fullStream, failedAs).pipe(
					Stream.runForEach((part) =>
						Effect.suspend(() => {
							if (part.type === "raw") {
								const usage = usageIn?.(part.rawValue, model.modelId);
								if (usage !== undefined) counted(usage);
								return Effect.void;
							}
							return part.type === "text-delta"
								? emit(part.text)
								: part.type === "error"
									? Effect.fail(failedAs(part.error))
									: Effect.void;
						}),
					),
					Effect.onInterrupt(() => Effect.sync(() => controller.abort())),
				);
				const generated = yield* Effect.tryPromise({
					try: async (): Promise<Generated> => ({
						text: await result.text,
						content: await result.content,
						toolCalls: await result.toolCalls,
						usage: await result.usage,
						response: await result.response,
					}),
					catch: failedAs,
				});
				return answerOf(generated);
			}),
	};
};

export const keyedModel = (
	id: string,
	made: () => Model<ModelCallFailed | ModelUnavailable>,
): Model<ModelCallFailed | ModelUnavailable> => {
	const keyed = Effect.try({
		try: made,
		catch: (error) => callFailed(reasonOf(error)),
	});
	return {
		id,
		call: (request) => Effect.flatMap(keyed, (each) => each.call(request)),
		stream: (request, emit) =>
			Effect.flatMap(keyed, (each) =>
				each.stream === undefined
					? each.call(request)
					: each.stream(request, emit),
			),
	};
};
