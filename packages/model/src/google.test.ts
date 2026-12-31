import { createHash } from "node:crypto";
import { createGoogleGenerativeAI } from "@ai-sdk/google";
import type {
	Flow,
	Model,
	ModelAnswer,
	ModelRequest,
	Usage,
} from "@psytogen/flow";
import {
	ask,
	askUntil,
	callCost,
	conditionsOf,
	describeFailure,
	embeddingContract,
	flatRate,
	flow,
	type ModelUnavailable,
	memoryStore,
	modelContract,
	offer,
	priced,
	provideCaller,
	rates,
	runFlow,
	scriptedEmbedder,
	signal,
	step,
	tool,
	traceOf,
	UsageSoFar,
	waitFor,
} from "@psytogen/flow";
import { APICallError, simulateReadableStream } from "ai";
import { MockLanguageModelV4 } from "ai/test";
import { Effect, Redacted, Schema } from "effect";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
	DEFAULT_MAX_RETRIES,
	languageModelAdapter,
	ModelCallFailed,
} from "./adapter.js";
import { googleEmbedding, googleModel, googleUsageIn } from "./google.js";
import { DEFAULT_EMBEDDING_MODEL, DEFAULT_MODEL } from "./rates.js";

type LanguageModelV4GenerateResult = Awaited<
	ReturnType<MockLanguageModelV4["doGenerate"]>
>;

const usage = {
	inputTokens: { total: 12, noCache: 12, cacheRead: 0, cacheWrite: 0 },
	outputTokens: { total: 5, text: 5, reasoning: 0 },
};

const text = (value: string): LanguageModelV4GenerateResult => ({
	content: [{ type: "text", text: value }],
	finishReason: { unified: "stop", raw: undefined },
	usage,
	warnings: [],
	response: { modelId: "gemini-answered-id" },
});

const calls = (
	chosen: ReadonlyArray<{ readonly name: string; readonly input: string }>,
	beside?: string,
): LanguageModelV4GenerateResult => ({
	content: [
		...(beside === undefined ? [] : [{ type: "text" as const, text: beside }]),
		...chosen.map((each, index) => ({
			type: "tool-call" as const,
			toolCallId: `call-${index}`,
			toolName: each.name,
			input: each.input,
		})),
	],
	finishReason: { unified: "tool-calls", raw: undefined },
	usage,
	warnings: [],
	response: { modelId: "gemini-answered-id" },
});

const request: ModelRequest = {
	messages: [{ role: "user", text: "p" }],
	tools: [
		{ name: "lookup", description: "Looks up an order by its id." },
		{
			name: "describe",
			description:
				"Gives one offered tool's full description and input schema, by its name.",
		},
	],
};

const answer = (
	result: LanguageModelV4GenerateResult,
	asked: ModelRequest = request,
): Promise<ModelAnswer> =>
	Effect.runPromise(
		languageModelAdapter(new MockLanguageModelV4({ doGenerate: result })).call(
			asked,
		),
	);

const usageAnswered = { model: "gemini-answered-id", input: 12, output: 5 };

type StreamPart =
	Awaited<
		ReturnType<MockLanguageModelV4["doStream"]>
	>["stream"] extends ReadableStream<infer P>
		? P
		: never;

const META: StreamPart = {
	type: "response-metadata",
	id: "r1",
	modelId: "gemini-answered-id",
	timestamp: new Date(0),
};

const textChunks = (
	deltas: ReadonlyArray<string>,
	options: {
		readonly meta?: boolean;
		readonly usage?: Extract<StreamPart, { type: "finish" }>["usage"];
	} = {},
): Array<StreamPart> => [
	{ type: "stream-start", warnings: [] },
	...(options.meta === false ? [] : [META]),
	{ type: "text-start", id: "t" },
	...deltas.map(
		(delta): StreamPart => ({ type: "text-delta", id: "t", delta }),
	),
	{ type: "text-end", id: "t" },
	{
		type: "finish",
		finishReason: { unified: "stop", raw: undefined },
		usage: options.usage ?? usage,
	},
];

const callChunks = (
	chosen: ReadonlyArray<{ readonly name: string; readonly input: string }>,
	beside?: string,
): Array<StreamPart> => [
	{ type: "stream-start", warnings: [] },
	META,
	...(beside === undefined
		? []
		: [
				{ type: "text-start", id: "t" } as const,
				{ type: "text-delta", id: "t", delta: beside } as const,
				{ type: "text-end", id: "t" } as const,
			]),
	...chosen.map(
		(each, index): StreamPart => ({
			type: "tool-call",
			toolCallId: `call-${index}`,
			toolName: each.name,
			input: each.input,
		}),
	),
	{
		type: "finish",
		finishReason: { unified: "tool-calls", raw: undefined },
		usage,
	},
];

const streamed = (chunks: Array<StreamPart>) => ({
	stream: simulateReadableStream({ chunks }),
});

const streamOf = <E>(model: Model<E>): NonNullable<Model<E>["stream"]> => {
	if (model.stream === undefined) {
		throw new Error("the adapter has no stream");
	}
	return model.stream;
};

const streaming = async (
	doStream: MockLanguageModelV4["doStream"] | ReturnType<typeof streamed>,
	asked: ModelRequest = request,
): Promise<{
	readonly deltas: ReadonlyArray<string>;
	readonly answer?: ModelAnswer;
	readonly failed?: ModelCallFailed | ModelUnavailable;
	readonly used: ReadonlyArray<Usage>;
	readonly model: MockLanguageModelV4;
}> => {
	const model = new MockLanguageModelV4({
		doStream: typeof doStream === "function" ? doStream : async () => doStream,
	});
	const deltas: Array<string> = [];
	const used: Array<Usage> = [];
	const result = await Effect.runPromise(
		Effect.result(
			streamOf(languageModelAdapter(model, { usageIn: googleUsageIn }))(
				asked,
				(delta) =>
					Effect.sync(() => {
						deltas.push(delta);
					}),
			).pipe(
				Effect.provideService(UsageSoFar, (usage) => {
					used.push(usage);
				}),
			),
		),
	);
	return result._tag === "Success"
		? { deltas, used, answer: result.success, model }
		: { deltas, used, failed: result.failure, model };
};

describe("the adapter over a language model", () => {
	it("sends each listed tool as its name, short line and an object schema, nothing more", async () => {
		const model = new MockLanguageModelV4({ doGenerate: text("hello") });
		await Effect.runPromise(languageModelAdapter(model).call(request));
		expect(model.doGenerateCalls).toHaveLength(1);
		const sent = model.doGenerateCalls[0];
		expect(sent?.tools).toEqual([
			{
				type: "function",
				name: "lookup",
				inputSchema: { type: "object" },
				description: "Looks up an order by its id.",
			},
			{
				type: "function",
				name: "describe",
				inputSchema: { type: "object" },
				description:
					"Gives one offered tool's full description and input schema, by its name.",
			},
		]);
		expect(sent?.toolChoice).toEqual({ type: "auto" });
		expect(sent?.prompt).toEqual([
			{ role: "user", content: [{ type: "text", text: "p" }] },
		]);
	});

	it("answers a text with its usage", async () => {
		expect(await answer(text("hello"))).toEqual({
			text: "hello",
			usage: usageAnswered,
		});
	});

	it("answers one call with its name and its input parsed", async () => {
		expect(
			await answer(calls([{ name: "lookup", input: '{"orderId":"o-1"}' }])),
		).toEqual({
			tool: { name: "lookup", input: { orderId: "o-1" }, id: "call-0" },
			usage: usageAnswered,
		});
	});

	it("answers the call when a text is beside it, the text kept as said", async () => {
		expect(
			await answer(
				calls([{ name: "lookup", input: '{"orderId":"o-1"}' }], "Let me look."),
			),
		).toEqual({
			tool: { name: "lookup", input: { orderId: "o-1" }, id: "call-0" },
			said: { text: "Let me look." },
			usage: usageAnswered,
		});
	});

	it("passes a name outside the tools through as a choice, for ask to refuse", async () => {
		expect(
			await answer(calls([{ name: "refund", input: '{"amount":5}' }])),
		).toEqual({
			tool: { name: "refund", input: { amount: 5 }, id: "call-0" },
			usage: usageAnswered,
		});
	});

	it("passes an input that is not JSON, or not an object, through as given", async () => {
		expect(
			await answer(calls([{ name: "lookup", input: "not json" }])),
		).toEqual({
			tool: { name: "lookup", input: "not json", id: "call-0" },
			usage: usageAnswered,
		});
		expect(await answer(calls([{ name: "lookup", input: "[1]" }]))).toEqual({
			tool: { name: "lookup", input: [1], id: "call-0" },
			usage: usageAnswered,
		});
	});

	it("answers a text when no tools are offered", async () => {
		const model = new MockLanguageModelV4({ doGenerate: text("hello") });
		expect(
			await Effect.runPromise(
				languageModelAdapter(model).call({
					messages: [{ role: "user", text: "p" }],
					tools: [],
				}),
			),
		).toEqual({ text: "hello", usage: usageAnswered });
		expect(model.doGenerateCalls[0]?.tools ?? []).toEqual([]);
	});

	it("names the model's own id when the response names none", async () => {
		const { response: _, ...unnamed } = text("hello");
		expect(await answer(unnamed)).toEqual({
			text: "hello",
			usage: { model: "mock-model-id", input: 12, output: 5 },
		});
	});

	it("answers a reply holding two calls as several, never dropping one", async () => {
		expect(
			await answer(
				calls([
					{ name: "lookup", input: '{"orderId":"o-1"}' },
					{ name: "describe", input: '{"name":"lookup"}' },
				]),
			),
		).toEqual({
			tools: [
				{ name: "lookup", input: { orderId: "o-1" }, id: "call-0" },
				{ name: "describe", input: { name: "lookup" }, id: "call-1" },
			],
			usage: usageAnswered,
		});
	});

	it("answers a reply whose token counts the provider left undefined, each count not a number, for ask to clamp", async () => {
		const answered = await answer({
			...text("hello"),
			usage: {
				inputTokens: {
					total: undefined,
					noCache: undefined,
					cacheRead: undefined,
					cacheWrite: undefined,
				},
				outputTokens: {
					total: undefined,
					text: undefined,
					reasoning: undefined,
				},
			},
		});
		expect(answered).toEqual({
			text: "hello",
			usage: {
				model: "gemini-answered-id",
				input: Number.NaN,
				output: Number.NaN,
			},
		});
		expect(Number.isNaN(answered.usage.input)).toBe(true);
		expect(Number.isNaN(answered.usage.output)).toBe(true);
	});

	it("carries a reason only, never the SDK's error, and words as it", () => {
		const failed = new ModelCallFailed({ reason: "r" });
		expect(failed._tag).toBe("ModelCallFailed");
		expect({ ...failed }).toEqual({ _tag: "ModelCallFailed", reason: "r" });
		expect(describeFailure(failed)).toBe("r");
	});

	it("passes the model contract over a mock answering its seven cases, the image sent as a file part of its bytes", async () => {
		const two = [
			{ name: "lookup", input: '{"orderId": "o-1"}' },
			{ name: "lookup", input: '{"orderId": "o-2"}' },
		];
		const model = new MockLanguageModelV4({
			doGenerate: [
				text("hello"),
				calls([{ name: "lookup", input: '{"orderId": "o-1"}' }]),
				text("Paris"),
				calls(two),
				text("Shipped."),
				text('{"city":"Paris","country":"France"}'),
				text("Red."),
			],
			doStream: [
				streamed(textChunks(["hel", "lo"])),
				streamed(callChunks([{ name: "lookup", input: '{"orderId": "o-1"}' }])),
				streamed(textChunks(["Par", "is"])),
				streamed(callChunks(two)),
				streamed(textChunks(["Ship", "ped."])),
				streamed(textChunks(['{"city":"Paris",', '"country":"France"}'])),
				streamed(textChunks(["Re", "d."])),
			],
		});
		expect(
			await Effect.runPromise(modelContract(languageModelAdapter(model))),
		).toEqual([]);
		expect(model.doGenerateCalls).toHaveLength(7);
		expect(model.doStreamCalls).toHaveLength(7);
		const image = model.doGenerateCalls[6]?.prompt.at(-1);
		expect(image?.role).toBe("user");
		const parts = image?.role === "user" ? image.content : [];
		expect(parts.map((part) => part.type)).toEqual(["text", "file"]);
		const file = parts[1];
		expect(file?.type === "file" && file.mediaType).toBe("image/png");
		const data =
			file?.type === "file" && file.data.type === "data"
				? file.data.data
				: undefined;
		expect(data).toBeInstanceOf(Uint8Array);
		expect(
			createHash("sha256")
				.update(data as Uint8Array)
				.digest("hex"),
		).toBe("8c147bd925d4bfc304195187ee057d251782e080db72f08c9357bf227232189c");
	});
});

describe("the adapter's stream", () => {
	it("emits each text delta as it comes and answers the text joined, with its usage, on one stream with call's tools", async () => {
		const got = await streaming(streamed(textChunks(["Hel", "lo, ", "world"])));
		expect(got.deltas).toEqual(["Hel", "lo, ", "world"]);
		expect(got.answer).toEqual({ text: "Hello, world", usage: usageAnswered });
		expect(got.model.doStreamCalls).toHaveLength(1);
		expect(got.model.doStreamCalls[0]?.tools).toEqual([
			{
				type: "function",
				name: "lookup",
				inputSchema: { type: "object" },
				description: "Looks up an order by its id.",
			},
			{
				type: "function",
				name: "describe",
				inputSchema: { type: "object" },
				description:
					"Gives one offered tool's full description and input schema, by its name.",
			},
		]);
		expect(got.model.doStreamCalls[0]?.prompt).toEqual([
			{ role: "user", content: [{ type: "text", text: "p" }] },
		]);
	});

	it("answers one call with its input parsed, emitting no delta", async () => {
		const got = await streaming(
			streamed(callChunks([{ name: "lookup", input: '{"orderId":"o-1"}' }])),
		);
		expect(got.deltas).toEqual([]);
		expect(got.answer).toEqual({
			tool: { name: "lookup", input: { orderId: "o-1" }, id: "call-0" },
			usage: usageAnswered,
		});
	});

	it("streams a text beside a call as a delta, and answers the call with the text as said", async () => {
		const got = await streaming(
			streamed(
				callChunks(
					[{ name: "lookup", input: '{"orderId":"o-1"}' }],
					"Let me look.",
				),
			),
		);
		expect(got.deltas).toEqual(["Let me look."]);
		expect(got.answer).toEqual({
			tool: { name: "lookup", input: { orderId: "o-1" }, id: "call-0" },
			said: { text: "Let me look." },
			usage: usageAnswered,
		});
	});

	it("answers a reply holding two calls as several, as call does", async () => {
		const got = await streaming(
			streamed(
				callChunks([
					{ name: "lookup", input: '{"orderId":"o-1"}' },
					{ name: "describe", input: '{"name":"lookup"}' },
				]),
			),
		);
		expect(got.answer).toEqual({
			tools: [
				{ name: "lookup", input: { orderId: "o-1" }, id: "call-0" },
				{ name: "describe", input: { name: "lookup" }, id: "call-1" },
			],
			usage: usageAnswered,
		});
	});

	it("passes an input not JSON and a name outside the tools through, as call does", async () => {
		expect(
			(
				await streaming(
					streamed(callChunks([{ name: "lookup", input: "not json" }])),
				)
			).answer,
		).toEqual({
			tool: { name: "lookup", input: "not json", id: "call-0" },
			usage: usageAnswered,
		});
		expect(
			(
				await streaming(
					streamed(callChunks([{ name: "refund", input: '{"amount":5}' }])),
				)
			).answer,
		).toEqual({
			tool: { name: "refund", input: { amount: 5 }, id: "call-0" },
			usage: usageAnswered,
		});
	});

	it("answers token counts left undefined as not a number, and names the model's own id with no response-metadata", async () => {
		const none = {
			inputTokens: {
				total: undefined,
				noCache: undefined,
				cacheRead: undefined,
				cacheWrite: undefined,
			},
			outputTokens: { total: undefined, text: undefined, reasoning: undefined },
		};
		const uncounted = await streaming(
			streamed(textChunks(["hi"], { usage: none })),
		);
		expect(uncounted.deltas).toEqual(["hi"]);
		expect(uncounted.failed).toBeUndefined();
		expect(uncounted.answer).toEqual({
			text: "hi",
			usage: {
				model: "gemini-answered-id",
				input: Number.NaN,
				output: Number.NaN,
			},
		});
		expect(
			(await streaming(streamed(textChunks(["hi"], { meta: false })))).answer,
		).toEqual({
			text: "hi",
			usage: { model: "mock-model-id", input: 12, output: 5 },
		});
	});

	it("fails with the reason when doStream throws, and on an error part after a delta, the delta sent", async () => {
		const thrown = await streaming(async () => {
			throw new Error("boom");
		});
		expect(thrown.deltas).toEqual([]);
		expect(thrown.failed?.reason).toBe("Error: boom");
		const cut = await streaming(
			streamed([
				{ type: "stream-start", warnings: [] },
				META,
				{ type: "text-start", id: "t" },
				{ type: "text-delta", id: "t", delta: "par" },
				{ type: "error", error: new Error("cut") },
			]),
		);
		expect(cut.deltas).toEqual(["par"]);
		expect(cut.failed?.reason).toBe("Error: cut");
		expect(cut.used).toEqual([]);
	});

	it("a stream tells the counts each raw chunk reported as it comes", async () => {
		const counts = (candidatesTokenCount: number): StreamPart => ({
			type: "raw",
			rawValue: {
				modelVersion: "m-1",
				usageMetadata: {
					promptTokenCount: 10,
					cachedContentTokenCount: 4,
					candidatesTokenCount,
					thoughtsTokenCount: 3,
					toolUsePromptTokenCount: null,
				},
			},
		});
		const cut = await streaming(
			streamed([
				{ type: "stream-start", warnings: [] },
				counts(1),
				{ type: "text-start", id: "t" },
				{ type: "text-delta", id: "t", delta: "par" },
				counts(2),
				{ type: "raw", rawValue: "neither JSON nor counts" },
				{ type: "error", error: new Error("cut") },
			]),
		);
		expect(cut.model.doStreamCalls[0]?.includeRawChunks).toBe(true);
		expect(cut.failed?.reason).toBe("Error: cut");
		expect(cut.used).toEqual(
			[4, 5].map((output) => ({ model: "m-1", input: 10, output, cached: 4 })),
		);
	});

	it("aborts the request when the stream is interrupted", async () => {
		let aborted = false;
		const model = new MockLanguageModelV4({
			doStream: async (options) => {
				options.abortSignal?.addEventListener("abort", () => {
					aborted = true;
				});
				return {
					stream: simulateReadableStream({
						chunks: textChunks(["a", "b", "c"]),
						chunkDelayInMs: 200,
					}),
				};
			},
		});
		const deltas: Array<string> = [];
		await Effect.runPromiseExit(
			streamOf(languageModelAdapter(model))(request, (delta) =>
				Effect.sync(() => {
					deltas.push(delta);
				}),
			).pipe(Effect.timeout("700 millis")),
		);
		expect(deltas.length).toBeLessThan(3);
		expect(aborted).toBe(true);
	});
});

describe("the request: instructions and messages", () => {
	const instructed: ModelRequest = {
		instructions: "Be brief.",
		messages: [
			{ role: "user", text: "p" },
			{ role: "user", text: "q" },
		],
		tools: [],
	};
	const users = [
		{ role: "user", content: [{ type: "text", text: "p" }] },
		{ role: "user", content: [{ type: "text", text: "q" }] },
	];

	it("sends instructions as the SDK's instructions, one system message before the user messages, through call and stream, and none when empty", async () => {
		const model = new MockLanguageModelV4({
			doGenerate: [text("a"), text("b")],
			doStream: [streamed(textChunks(["c"])), streamed(textChunks(["d"]))],
		});
		const adapter = languageModelAdapter(model);
		const system = { role: "system", content: "Be brief." };
		await Effect.runPromise(adapter.call(instructed));
		expect(model.doGenerateCalls[0]?.prompt).toEqual([system, ...users]);
		await Effect.runPromise(streamOf(adapter)(instructed, () => Effect.void));
		expect(model.doStreamCalls[0]?.prompt).toEqual([system, ...users]);
		const empty: ModelRequest = { ...instructed, instructions: "" };
		await Effect.runPromise(adapter.call(empty));
		expect(model.doGenerateCalls[1]?.prompt).toEqual(users);
		await Effect.runPromise(streamOf(adapter)(empty, () => Effect.void));
		expect(model.doStreamCalls[1]?.prompt).toEqual(users);
	});

	it("sends a model message and a tool message as the SDK's assistant and tool messages, each part's provider data as its providerOptions, an undefined output as null, through call and stream", async () => {
		const model = new MockLanguageModelV4({
			doGenerate: text("a"),
			doStream: streamed(textChunks(["b"])),
		});
		const adapter = languageModelAdapter(model);
		const textSigned = { google: { thoughtSignature: "SIG-T" } };
		const callSigned = { google: { thoughtSignature: "SIG-C" } };
		const replied: ModelRequest = {
			messages: [
				{ role: "user", text: "p" },
				{
					role: "model",
					parts: [
						{ type: "text", text: "x", provider: textSigned },
						{
							type: "call",
							id: "c1",
							name: "lookup",
							input: { orderId: "o-1" },
							provider: callSigned,
						},
					],
				},
				{
					role: "tool",
					results: [{ id: "c1", name: "lookup", output: undefined }],
				},
			],
			tools: [],
		};
		const sent = [
			{ role: "user", content: [{ type: "text", text: "p" }] },
			{
				role: "assistant",
				content: [
					{ type: "text", text: "x", providerOptions: textSigned },
					{
						type: "tool-call",
						toolCallId: "c1",
						toolName: "lookup",
						input: { orderId: "o-1" },
						providerOptions: callSigned,
					},
				],
			},
			{
				role: "tool",
				content: [
					{
						type: "tool-result",
						toolCallId: "c1",
						toolName: "lookup",
						output: { type: "json", value: null },
					},
				],
			},
		];
		await Effect.runPromise(adapter.call(replied));
		expect(model.doGenerateCalls[0]?.prompt).toEqual(sent);
		await Effect.runPromise(streamOf(adapter)(replied, () => Effect.void));
		expect(model.doStreamCalls[0]?.prompt).toEqual(sent);
	});
});

describe("googleModel", () => {
	afterEach(() => {
		vi.unstubAllEnvs();
		vi.unstubAllGlobals();
	});

	it("the key is apiKey's alone", async () => {
		vi.stubEnv("GOOGLE_GENERATIVE_AI_API_KEY", "fake-key-env");
		const headers: Array<string | null> = [];
		vi.stubGlobal(
			"fetch",
			(_url: unknown, init?: { readonly headers?: Headers }) => {
				headers.push(new Headers(init?.headers).get("x-goog-api-key"));
				return Promise.reject(new Error("no request is made in this test"));
			},
		);
		const asked = {
			messages: [{ role: "user" as const, text: "p" }],
			tools: [],
		};
		const apiKey = () => Redacted.make("fake-key-handed");
		const model = googleModel({
			model: "gemini-2.5-flash-lite",
			apiKey,
			maxRetries: 0,
		});
		await Effect.runPromise(Effect.flip(model.call(asked)));
		await Effect.runPromise(
			Effect.flip(streamOf(model)(asked, () => Effect.void)),
		);
		await Effect.runPromise(
			Effect.flip(
				googleEmbedding({ dimensions: 768, apiKey, maxRetries: 0 }).embed({
					values: ["a"],
				}),
			),
		);
		expect(headers).toEqual([
			"fake-key-handed",
			"fake-key-handed",
			"fake-key-handed",
		]);
		let requests = 0;
		vi.stubGlobal("fetch", () => {
			requests += 1;
			return Promise.reject(new Error("no request is made in this test"));
		});
		const missed = "TypeError: apiKey is not a function";
		// @ts-expect-error apiKey is required
		const bare = googleModel({ model: "gemini-2.5-flash-lite" });
		const failed = await Effect.runPromise(Effect.flip(bare.call(asked)));
		expect(failed.reason).toBe(missed);
		const streamFailed = await Effect.runPromise(
			Effect.flip(streamOf(bare)(asked, () => Effect.void)),
		);
		expect(streamFailed.reason).toBe(missed);
		// @ts-expect-error apiKey is required
		const bareEmbedder = googleEmbedding({ dimensions: 768 });
		const embedFailed = await Effect.runPromise(
			Effect.flip(bareEmbedder.embed({ values: ["a"] })),
		);
		expect(embedFailed.reason).toBe(missed);
		expect(requests).toBe(0);
	});

	it("given no model, names DEFAULT_MODEL", () => {
		expect(
			googleModel({ apiKey: () => Redacted.make("no-key-check") }).id,
		).toBe(DEFAULT_MODEL);
	});

	it("passes the model contract offline through call and stream: Google's wire format behind the stubbed global fetch, each of the contract's fourteen requests answered by its case, the image inline, no key read and no network", async () => {
		const usageMetadata = {
			promptTokenCount: 12,
			candidatesTokenCount: 3,
			totalTokenCount: 15,
		};
		const reply = (parts: ReadonlyArray<unknown>, last = true) => ({
			candidates: [
				{
					content: { role: "model", parts },
					...(last ? { finishReason: "STOP" } : {}),
				},
			],
			...(last ? { usageMetadata } : {}),
			modelVersion: "gemini-3.1-flash-lite",
		});
		const call = (id: string, orderId: string) => ({
			functionCall: { id, name: "lookup", args: { orderId } },
		});
		const replies: ReadonlyArray<
			readonly [string, ReadonlyArray<Record<string, unknown>>]
		> = [
			["the status the tool answered", [{ text: "Shipped" }]],
			["lookup twice in one reply", [call("fc-2", "o-1"), call("fc-3", "o-2")]],
			["Call the tool lookup with the input", [call("fc-1", "o-1")]],
			["a clear daytime sky", [{ text: "Blue" }]],
			["the capital of France", [{ text: "Paris" }]],
			["Eiffel Tower", [{ text: '{"city":"Paris","country":"France"}' }]],
			["the colour that fills this image", [{ text: "Red" }]],
		];
		const bodies: Array<string> = [];
		const urls: Array<string> = [];
		vi.stubGlobal(
			"fetch",
			async (url: unknown, init?: { body?: unknown }): Promise<Response> => {
				urls.push(String(url));
				const body = String(init?.body);
				bodies.push(body);
				const parts = replies.find(([marker]) => body.includes(marker))?.[1];
				if (parts === undefined) {
					return new Response("no case of the contract", { status: 500 });
				}
				if (!String(url).includes(":streamGenerateContent")) {
					return new Response(JSON.stringify(reply(parts)), {
						status: 200,
						headers: { "content-type": "application/json" },
					});
				}
				const [first] = parts;
				const text = typeof first?.text === "string" ? first.text : undefined;
				const chunks =
					text === undefined
						? [reply(parts)]
						: [
								reply([{ text: text.slice(0, 2) }], false),
								reply([{ text: text.slice(2) }]),
							];
				return new Response(
					chunks.map((c) => `data: ${JSON.stringify(c)}\n\n`).join(""),
					{ status: 200, headers: { "content-type": "text/event-stream" } },
				);
			},
		);
		vi.stubEnv("GOOGLE_GENERATIVE_AI_API_KEY", undefined);
		const model = googleModel({
			model: "gemini-3.1-flash-lite",
			apiKey: () => Redacted.make("no-key-check"),
		});
		expect(await Effect.runPromise(modelContract(model))).toEqual([]);
		expect(urls.filter((u) => u.endsWith(":generateContent"))).toHaveLength(7);
		expect(
			urls.filter((u) => u.endsWith(":streamGenerateContent?alt=sse")),
		).toHaveLength(7);
		expect(urls).toHaveLength(14);
		const sent = JSON.parse(bodies[6] ?? "{}");
		expect(sent.contents.at(-1).parts[1]).toEqual({
			inlineData: {
				mimeType: "image/png",
				data: "iVBORw0KGgoAAAANSUhEUgAAABAAAAAQCAIAAACQkWg2AAAAFklEQVR42mO4w8BAEmIY1TCqYfhqAADSz9wBDE0DgAAAAABJRU5ErkJggg==",
			},
		});
	});
});

describe("a key held Redacted", () => {
	afterEach(() => {
		vi.unstubAllEnvs();
		vi.unstubAllGlobals();
	});

	const asked = {
		messages: [{ role: "user" as const, text: "p" }],
		tools: [],
	};

	const recorded = () => {
		const headers: Array<string | null> = [];
		vi.stubGlobal(
			"fetch",
			(_url: unknown, init?: { readonly headers?: Headers }) => {
				const key = new Headers(init?.headers).get("x-goog-api-key");
				headers.push(key);
				return Promise.reject(new Error(`rejected ${key}`));
			},
		);
		return headers;
	};

	const answering = () => {
		const calls = { n: 0 };
		return (): Redacted.Redacted<string> => {
			const key = calls.n === 0 ? "key-one" : "key-two";
			calls.n += 1;
			return Redacted.make(key);
		};
	};

	it("the key is asked at each call, and held back from a failure that repeats it", async () => {
		vi.stubEnv("GOOGLE_GENERATIVE_AI_API_KEY", undefined);
		const run = async (
			make: (
				apiKey: () => Redacted.Redacted<string>,
			) => Effect.Effect<unknown, ModelCallFailed | ModelUnavailable>,
		) => {
			const headers = recorded();
			const effect = make(answering());
			const failed = [
				await Effect.runPromise(Effect.flip(effect)),
				await Effect.runPromise(Effect.flip(effect)),
			];
			expect(headers).toEqual(["key-one", "key-two"]);
			for (const each of failed) {
				expect(each.reason).toContain("rejected [the key]");
			}
		};
		await run((apiKey) =>
			googleModel({
				model: "gemini-3.1-flash-lite",
				apiKey,
				maxRetries: 0,
			}).call(asked),
		);
		await run((apiKey) =>
			streamOf(
				googleModel({
					model: "gemini-3.1-flash-lite",
					apiKey,
					maxRetries: 0,
				}),
			)(asked, () => Effect.void),
		);
		await run((apiKey) =>
			googleEmbedding({ dimensions: 768, apiKey, maxRetries: 0 }).embed({
				values: ["a"],
			}),
		);
	});

	it("a key function that throws, or answers a key empty, of spaces, or outside visible ASCII, fails the call, no request made", async () => {
		vi.stubEnv("GOOGLE_GENERATIVE_AI_API_KEY", "no-key-check");
		const calls: Array<string> = [];
		vi.stubGlobal("fetch", () => {
			calls.push("called");
			return Promise.reject(new Error("no request"));
		});
		const refused =
			"Error: the key holds a space, a line break or another character outside visible ASCII (! to ~); give it as the provider issued it";
		const keys: ReadonlyArray<
			readonly [() => Redacted.Redacted<string>, string]
		> = [
			[
				() => {
					throw new Error("no key here");
				},
				"Error: no key here",
			],
			[() => Redacted.make(""), "Error: the key is empty"],
			[() => Redacted.make("  "), "Error: the key is empty"],
			[() => Redacted.make("fake-key-line\nbreak"), refused],
			[() => Redacted.make("fake-key-nul\u0000x"), refused],
			[() => Redacted.make("fake-key-\u2603"), refused],
			[() => Redacted.make(" fake-key-pad "), refused],
		];
		for (const [apiKey, reason] of keys) {
			const model = googleModel({
				model: "gemini-3.1-flash-lite",
				apiKey,
				maxRetries: 0,
			});
			const failed = async <A>(
				effect: Effect.Effect<A, ModelCallFailed | ModelUnavailable>,
			) => {
				const error = await Effect.runPromise(Effect.flip(effect));
				expect(error).toBeInstanceOf(ModelCallFailed);
				expect(error.reason).toBe(reason);
				expect(error.reason).not.toContain("fake-key");
			};
			await failed(model.call(asked));
			await failed(streamOf(model)(asked, () => Effect.void));
			await failed(
				googleEmbedding({ dimensions: 768, apiKey, maxRetries: 0 }).embed({
					values: ["a"],
				}),
			);
		}
		expect(calls).toEqual([]);
	});
});

describe("the model's id, for pricing and routing", () => {
	it("the adapter names its language model's id", () => {
		expect(
			languageModelAdapter(new MockLanguageModelV4({ modelId: "gemini-x" })).id,
		).toBe("gemini-x");
	});

	it("googleModel names the model it was given", () => {
		expect(
			googleModel({
				model: "gemini-3.1-flash-lite",
				apiKey: () => Redacted.make("no-key-check"),
			}).id,
		).toBe("gemini-3.1-flash-lite");
	});
});

describe("the replies and the runs", () => {
	afterEach(() => {
		vi.unstubAllGlobals();
	});

	const SIGNED = { google: { thoughtSignature: "SIG-1" } };

	it("answers two calls as several, each with its toolCallId as its id and the first's providerMetadata as its provider, through call and stream", async () => {
		const two = [
			{
				type: "tool-call" as const,
				toolCallId: "fc-1",
				toolName: "lookup",
				input: '{"orderId":"o-1"}',
				providerMetadata: SIGNED,
			},
			{
				type: "tool-call" as const,
				toolCallId: "fc-2",
				toolName: "lookup",
				input: '{"orderId":"o-2"}',
			},
		];
		const expected = {
			tools: [
				{
					name: "lookup",
					input: { orderId: "o-1" },
					id: "fc-1",
					provider: SIGNED,
				},
				{ name: "lookup", input: { orderId: "o-2" }, id: "fc-2" },
			],
			usage: usageAnswered,
		};
		expect(await answer({ ...calls([]), content: two })).toStrictEqual(
			expected,
		);
		const got = await streaming(
			streamed([
				{ type: "stream-start", warnings: [] },
				META,
				...two,
				{
					type: "finish",
					finishReason: { unified: "tool-calls", raw: undefined },
					usage,
				},
			]),
		);
		expect(got.answer).toStrictEqual(expected);
	});

	it("answers a text with its text part's providerMetadata as its provider, never the response's own, through call and stream; a text with none has no provider key", async () => {
		const signedText = { google: { thoughtSignature: "SIG-T" } };
		const result: LanguageModelV4GenerateResult = {
			...text("hello"),
			content: [{ type: "text", text: "hello", providerMetadata: signedText }],
			providerMetadata: { google: { usageMetadata: { promptTokenCount: 12 } } },
		};
		expect(await answer(result)).toStrictEqual({
			text: "hello",
			provider: signedText,
			usage: usageAnswered,
		});
		const got = await streaming(
			streamed([
				{ type: "stream-start", warnings: [] },
				META,
				{ type: "text-start", id: "t" },
				{
					type: "text-delta",
					id: "t",
					delta: "hello",
					providerMetadata: signedText,
				},
				{ type: "text-end", id: "t" },
				{
					type: "finish",
					finishReason: { unified: "stop", raw: undefined },
					usage,
					providerMetadata: { google: { usageMetadata: {} } },
				},
			]),
		);
		expect(got.answer).toStrictEqual({
			text: "hello",
			provider: signedText,
			usage: usageAnswered,
		});
		expect(Object.keys(await answer(text("plain")))).toEqual(["text", "usage"]);
	});

	it("a two-call turn is asked again through Google's provider as one model message of both calls, the first's signature kept, then one message of both results by id: 0 warnings", async () => {
		const bodies: Array<{
			readonly contents: ReadonlyArray<unknown>;
			readonly systemInstruction?: unknown;
		}> = [];
		const usageMetadata = {
			promptTokenCount: 1000,
			candidatesTokenCount: 20,
			totalTokenCount: 1020,
		};
		const reply = (parts: ReadonlyArray<unknown>) => ({
			candidates: [{ content: { role: "model", parts }, finishReason: "STOP" }],
			usageMetadata,
			modelVersion: "gemini-3.1-flash-lite",
		});
		const replies = [
			reply([
				{
					functionCall: {
						id: "fc-1",
						name: "lookup",
						args: { orderId: "o-1" },
					},
					thoughtSignature: "SIG-P1",
				},
				{
					functionCall: {
						id: "fc-2",
						name: "lookup",
						args: { orderId: "o-2" },
					},
				},
			]),
			reply([{ text: "o-1 has shipped, o-2 is packed." }]),
		];
		const intercepted = async (_url: unknown, init?: { body?: unknown }) => {
			bodies.push(JSON.parse(String(init?.body)));
			return new Response(JSON.stringify(replies.shift()), {
				status: 200,
				headers: { "content-type": "application/json" },
			});
		};
		const warned: Array<unknown> = [];
		vi.stubGlobal(
			"AI_SDK_LOG_WARNINGS",
			(options: { readonly warnings: ReadonlyArray<unknown> }) => {
				warned.push(...options.warnings);
			},
		);
		const model = languageModelAdapter(
			createGoogleGenerativeAI({
				apiKey: "no-key-check",
				fetch: intercepted as typeof fetch,
			})("gemini-3.1-flash-lite"),
		);
		const lookup = tool({
			name: "lookup",
			description: "Looks up an order by its id.",
			input: Schema.Struct({ orderId: Schema.String }),
			run: ({ orderId }) =>
				Effect.succeed({
					orderId,
					status: orderId === "o-1" ? "shipped" : "packed",
				}),
		});
		const definition = offer(
			flow(
				"agent",
				() =>
					askUntil("turn", model, {
						instructions: "You are the support agent.",
						prompt: "Where are o-1 and o-2?",
						tools: [lookup],
						turns: 3,
					}),
				{ version: "1", input: Schema.Struct({}) },
			),
			[lookup],
		);
		const result = await Effect.runPromise(
			runFlow(definition, {
				store: memoryStore(),
				id: "agent:6",
				input: {},
				worker: "w",
			}),
		);
		expect(result.ended).toBe("until");
		expect(bodies).toHaveLength(2);
		expect(warned).toEqual([]);
		expect(bodies[1]?.contents).toEqual([
			{ role: "user", parts: [{ text: "Where are o-1 and o-2?" }] },
			{
				role: "model",
				parts: [
					{
						functionCall: {
							id: "fc-1",
							name: "lookup",
							args: { orderId: "o-1" },
						},
						thoughtSignature: "SIG-P1",
					},
					{
						functionCall: {
							id: "fc-2",
							name: "lookup",
							args: { orderId: "o-2" },
						},
					},
				],
			},
			{
				role: "user",
				parts: [
					{
						functionResponse: {
							id: "fc-1",
							name: "lookup",
							response: {
								name: "lookup",
								content: { orderId: "o-1", status: "shipped" },
							},
						},
					},
					{
						functionResponse: {
							id: "fc-2",
							name: "lookup",
							response: {
								name: "lookup",
								content: { orderId: "o-2", status: "packed" },
							},
						},
					},
				],
			},
		]);
		expect(bodies[1]?.systemInstruction).toEqual({
			parts: [{ text: "You are the support agent." }],
		});
	});

	it("four asking flows through the adapter over the SDK's mock, its replies carrying toolCallIds and providerMetadata, record no SDK key and no SDK part's type outside a provider value", async () => {
		const SDK_KEYS = new Set([
			"toolCallId",
			"toolName",
			"providerOptions",
			"providerMetadata",
			"providerExecuted",
		]);
		const SDK_TYPES = new Set([
			"tool-call",
			"tool-result",
			"text",
			"reasoning",
			"file",
			"source",
			"tool-error",
		]);
		const sdkShapes = (value: unknown, path: string): Array<string> => {
			if (Array.isArray(value)) {
				return value.flatMap((each, k) => sdkShapes(each, `${path}[${k}]`));
			}
			if (typeof value !== "object" || value === null) return [];
			return Object.entries(value).flatMap(([key, each]) => {
				if (key === "provider") return [];
				const own = SDK_KEYS.has(key)
					? [`${path}.${key}`]
					: key === "type" && typeof each === "string" && SDK_TYPES.has(each)
						? [`${path}.type=${each}`]
						: [];
				return [...own, ...sdkShapes(each, `${path}.${key}`)];
			});
		};
		const generated = (
			content: LanguageModelV4GenerateResult["content"],
		): LanguageModelV4GenerateResult => ({
			...text(""),
			content,
			finishReason: { unified: "stop", raw: undefined },
			providerMetadata: { google: { usageMetadata: { promptTokenCount: 12 } } },
		});
		const callOf = (id: string, name: string, input: string) => ({
			type: "tool-call" as const,
			toolCallId: id,
			toolName: name,
			input,
			providerMetadata: { google: { thoughtSignature: `SIG-${id}` } },
		});
		const said = (value: string) =>
			generated([
				{
					type: "text",
					text: value,
					providerMetadata: { google: { thoughtSignature: "SIG-T" } },
				},
			]);
		const adapter = (results: Array<LanguageModelV4GenerateResult>) =>
			languageModelAdapter(new MockLanguageModelV4({ doGenerate: results }));
		const lookup = tool({
			name: "lookup",
			description: "Looks up an order by its id.",
			input: Schema.Struct({ orderId: Schema.String }),
			run: ({ orderId }) => Effect.succeed({ orderId, status: "shipped" }),
		});
		const store = memoryStore();
		const runOn = (definition: Flow<object, unknown, unknown>, id: string) =>
			Effect.runPromise(
				Effect.exit(runFlow(definition, { store, id, input: {}, worker: "w" })),
			);
		const twoAsks = adapter([
			generated([callOf("d-1", "describe", '{"name":"lookup"}')]),
			generated([callOf("l-1", "lookup", '{"orderId":"o-1"}')]),
		]);
		await runOn(
			offer(
				flow(
					"support",
					() =>
						Effect.gen(function* () {
							const first = yield* ask("triage", twoAsks, {
								prompt: "help with order o-1",
								tools: [lookup],
							});
							return yield* ask("act", twoAsks, {
								prompt: `help with order o-1\n\n${JSON.stringify(first)}`,
								tools: [lookup],
							});
						}),
					{ version: "1", input: Schema.Struct({}) },
				),
				[lookup],
			),
			"f:i",
		);
		const metered = adapter([said("one"), said("two"), said("three")]);
		await runOn(
			priced(
				offer(
					flow(
						"metered",
						() =>
							Effect.gen(function* () {
								for (const name of ["first", "second", "third"] as const) {
									yield* ask(name, metered, {
										prompt: `the ${name} question`,
										tools: [],
									});
								}
							}),
						{ version: "1", input: Schema.Struct({}) },
					),
					[],
				),
				{
					rates: rates({ "mock-model-id": flatRate({ input: 1, output: 1 }) }),
				},
			),
			"f:ii",
		);
		const looped = adapter([
			generated([
				callOf("c-1", "lookup", '{"orderId":"o-1"}'),
				callOf("c-2", "lookup", '{"orderId":"o-2"}'),
			]),
			said("both shipped"),
		]);
		await runOn(
			offer(
				flow(
					"loop",
					() =>
						askUntil("turn", looped, {
							prompt: "help with orders o-1 and o-2",
							tools: [lookup],
							turns: 3,
						}),
					{ version: "1", input: Schema.Struct({}) },
				),
				[lookup],
			),
			"f:iii",
		);
		const refunding = adapter([
			generated([callOf("r-1", "lookup", '{"orderId":"o-1"}')]),
		]);
		const refund = offer(
			flow(
				"refund",
				() =>
					Effect.gen(function* () {
						const answered = yield* ask("triage", refunding, {
							prompt: "help with order o-1",
							tools: [lookup],
						});
						const approval = yield* waitFor<{ readonly approve: boolean }>(
							"approval",
						);
						return { answer: answered.type, approved: approval.approve };
					}),
				{
					version: "1",
					input: Schema.Struct({}),
					waits: {
						approval: {
							answer: "anyone",
							payload: Schema.Struct({ approve: Schema.Boolean }),
						},
					},
				},
			),
			[lookup],
		);
		await runOn(refund, "f:iv");
		await Effect.runPromise(
			signal(store, refund, "f:iv", "approval", { approve: true }).pipe(
				provideCaller({ source: "command", user: undefined }),
			),
		);
		await runOn(refund, "f:iv");
		const facts = (
			await Promise.all(
				["f:i", "f:ii", "f:iii", "f:iv"].map((id) =>
					Effect.runPromise(store.load(id)),
				),
			)
		).flat();
		expect(facts.map((fact) => fact.kind)).toContain("flow_completed");
		expect(facts.filter((fact) => fact.kind === "flow_completed")).toHaveLength(
			4,
		);
		const providers = facts.filter((fact) =>
			JSON.stringify(fact.payload).includes('"provider":{"google"'),
		);
		expect(providers.length).toBeGreaterThan(0);
		expect(
			facts.flatMap((fact) =>
				sdkShapes(fact.payload, `${fact.entityId}#${fact.seq}`),
			),
		).toEqual([]);
	});
});

describe("the cache read", () => {
	it("answers a cache read as usage.cached, the SDK's inputTokenDetails.cacheReadTokens, through call and stream; a read of 0 or none, no cached key", async () => {
		const read = {
			inputTokens: { total: 12, noCache: 4, cacheRead: 8, cacheWrite: 0 },
			outputTokens: usage.outputTokens,
		};
		const answered = { ...usageAnswered, cached: 8 };
		expect((await answer({ ...text("hello"), usage: read })).usage).toEqual(
			answered,
		);
		const streamedRead = await streaming(
			streamed(textChunks(["hello"], { usage: read })),
		);
		expect(streamedRead.answer?.usage).toEqual(answered);
		const none = {
			inputTokens: {
				total: 12,
				noCache: 12,
				cacheRead: undefined,
				cacheWrite: undefined,
			},
			outputTokens: usage.outputTokens,
		};
		for (const each of [usage, none]) {
			const called = (await answer({ ...text("hello"), usage: each })).usage;
			expect(called).toEqual(usageAnswered);
			expect(Object.keys(called)).toEqual(["model", "input", "output"]);
			const streamedNone = await streaming(
				streamed(textChunks(["hello"], { usage: each })),
			);
			expect(Object.keys(streamedNone.answer?.usage ?? {})).toEqual([
				"model",
				"input",
				"output",
			]);
		}
	});
});

describe("full schemas beside names first", () => {
	afterEach(() => {
		vi.unstubAllGlobals();
	});

	it("a listed tool's inputSchema is sent as its schema through call and stream, and through Google's provider as its parametersJsonSchema, its whole description beside it; a tool listed without one is sent an object schema as before", async () => {
		const DESCRIPTION =
			"Looks up an order by its id. Give the id as it is printed on the receipt.";
		const SCHEMA = {
			type: "object",
			properties: { orderId: { type: "string" } },
			required: ["orderId"],
			additionalProperties: true,
		} as const;
		const asked: ModelRequest = {
			messages: [{ role: "user", text: "p" }],
			tools: [
				{ name: "lookup", description: DESCRIPTION, inputSchema: SCHEMA },
				{ name: "note", description: "Notes a remark." },
			],
		};
		const SENT = [
			{
				type: "function",
				name: "lookup",
				inputSchema: SCHEMA,
				description: DESCRIPTION,
			},
			{
				type: "function",
				name: "note",
				inputSchema: { type: "object" },
				description: "Notes a remark.",
			},
		];
		const generating = new MockLanguageModelV4({ doGenerate: text("hello") });
		await Effect.runPromise(languageModelAdapter(generating).call(asked));
		expect(generating.doGenerateCalls[0]?.tools).toEqual(SENT);
		const streamedOnce = await streaming(streamed(textChunks(["ok"])), asked);
		expect(streamedOnce.model.doStreamCalls[0]?.tools).toEqual(SENT);
		const bodies: Array<{ readonly tools?: unknown }> = [];
		const intercepted = async (_url: unknown, init?: { body?: unknown }) => {
			bodies.push(JSON.parse(String(init?.body)));
			return new Response(
				JSON.stringify({
					candidates: [
						{
							content: { role: "model", parts: [{ text: "o-1 has shipped." }] },
							finishReason: "STOP",
						},
					],
					usageMetadata: {
						promptTokenCount: 100,
						candidatesTokenCount: 5,
						totalTokenCount: 105,
					},
					modelVersion: "gemini-3.1-flash-lite",
				}),
				{ status: 200, headers: { "content-type": "application/json" } },
			);
		};
		const model = languageModelAdapter(
			createGoogleGenerativeAI({
				apiKey: "no-key-check",
				fetch: intercepted as typeof fetch,
			})("gemini-3.1-flash-lite"),
		);
		const lookup = tool({
			name: "lookup",
			description: DESCRIPTION,
			input: Schema.Struct({ orderId: Schema.String }),
			run: ({ orderId }) => Effect.succeed({ orderId, status: "shipped" }),
		});
		const definition = offer(
			flow(
				"agent",
				() =>
					ask("triage", model, { prompt: "Where is o-1?", tools: [lookup] }),
				{ version: "1", input: Schema.Struct({}) },
			),
			[lookup],
			{ listing: "full" },
		);
		await Effect.runPromise(
			runFlow(definition, {
				store: memoryStore(),
				id: "agent:4",
				input: {},
				worker: "w",
			}),
		);
		expect(bodies).toHaveLength(1);
		expect(bodies[0]?.tools).toEqual([
			{
				functionDeclarations: [
					{
						name: "lookup",
						description: DESCRIPTION,
						parametersJsonSchema: SCHEMA,
					},
				],
			},
		]);
	});
});

describe("googleEmbedding", () => {
	afterEach(() => {
		vi.unstubAllEnvs();
		vi.unstubAllGlobals();
	});

	interface Sent {
		readonly url: string;
		readonly body: {
			readonly requests?: ReadonlyArray<Embedded>;
		} & Embedded;
	}

	interface Embedded {
		readonly content?: {
			readonly parts: ReadonlyArray<{ readonly text: string }>;
		};
		readonly outputDimensionality?: number;
		readonly taskType?: string;
	}

	const counted = (n: number): unknown => ({
		promptTokenCount: 10 * n,
		promptTokenDetails: [{ modality: "TEXT", tokenCount: 10 * n }],
	});

	const google = (
		meta: (n: number, url: string) => unknown,
		length: (asked: number) => number = (asked) => asked,
	): Array<Sent> => {
		const sent: Array<Sent> = [];
		vi.stubGlobal(
			"fetch",
			async (url: unknown, init?: { body?: unknown }): Promise<Response> => {
				const body = JSON.parse(String(init?.body)) as Sent["body"];
				sent.push({ url: String(url), body });
				const asked = body.requests ?? [body];
				const vectors = asked.map((each) => {
					const dimensions = length(Number(each.outputDimensionality));
					const [vector] = Effect.runSync(
						scriptedEmbedder(dimensions).embed({
							values: [each.content?.parts[0]?.text ?? ""],
						}),
					).vectors;
					return { values: vector };
				});
				const answer = String(url).endsWith(":embedContent")
					? { embedding: vectors[0] }
					: { embeddings: vectors };
				const usageMetadata = meta(asked.length, String(url));
				return new Response(
					JSON.stringify(
						usageMetadata === undefined ? answer : { ...answer, usageMetadata },
					),
					{ status: 200, headers: { "content-type": "application/json" } },
				);
			},
		);
		vi.stubEnv("GOOGLE_GENERATIVE_AI_API_KEY", undefined);
		return sent;
	};

	const texts = (n: number): Array<string> =>
		Array.from({ length: n }, (_, at) => `text ${at}`);

	const at768 = (model: string) =>
		googleEmbedding({
			model,
			dimensions: 768,
			apiKey: () => Redacted.make("no-key-check"),
		});

	const failure = async (model: string, values: ReadonlyArray<string>) =>
		(await Effect.runPromise(Effect.flip(at768(model).embed({ values }))))
			.reason;

	it("answers each value's vector and the bodies' promptTokenCount summed: two values one batch, 101 values a batch of 100 and a lone request; outputDimensionality 768 and the options' taskType on each request; no values, no request", async () => {
		const sent = google(counted);
		const two = await Effect.runPromise(
			at768("gemini-embedding-2").embed({
				values: ["a", "b"],
				options: { google: { taskType: "RETRIEVAL_QUERY" } },
			}),
		);
		expect(two.vectors.map((vector) => vector.length)).toEqual([768, 768]);
		expect(two.usage).toEqual({
			model: "gemini-embedding-2",
			input: 20,
			output: 0,
		});
		expect(sent.map((each) => each.url)).toEqual([
			"https://generativelanguage.googleapis.com/v1beta/models/gemini-embedding-2:batchEmbedContents",
		]);
		expect(
			(sent[0]?.body.requests ?? []).map((each) => [
				each.outputDimensionality,
				each.taskType,
			]),
		).toEqual([
			[768, "RETRIEVAL_QUERY"],
			[768, "RETRIEVAL_QUERY"],
		]);
		const many = await Effect.runPromise(
			at768("gemini-embedding-2").embed({ values: texts(101) }),
		);
		expect(many.vectors).toHaveLength(101);
		expect(many.usage).toEqual({
			model: "gemini-embedding-2",
			input: 1010,
			output: 0,
		});
		expect(
			sent
				.slice(1)
				.map((each) => [
					each.url.split(":").at(-1),
					each.body.requests?.length ?? 1,
				])
				.sort(),
		).toEqual([
			["batchEmbedContents", 100],
			["embedContent", 1],
		]);
		expect(
			await Effect.runPromise(
				at768("gemini-embedding-2").embed({ values: [] }),
			),
		).toEqual({
			vectors: [],
			usage: { model: "gemini-embedding-2", input: 0, output: 0 },
		});
		expect(sent).toHaveLength(3);
	});

	it("fails a call whose body gives no whole count, never a count invented: gemini-embedding-001's none, a string, a fraction, a negative, and the lone request's null of 101 values", async () => {
		google(() => undefined);
		expect(await failure("gemini-embedding-001", ["a", "b"])).toBe(
			"the provider gave no token count (response 1 of 1: usageMetadata.promptTokenCount undefined)",
		);
		for (const [count, shown] of [
			["20", '"20"'],
			[2.5, "2.5"],
			[-3, "-3"],
		] as const) {
			google(() => ({ promptTokenCount: count }));
			expect(await failure("gemini-embedding-2", ["a", "b"])).toBe(
				`the provider gave no token count (response 1 of 1: usageMetadata.promptTokenCount ${shown})`,
			);
		}
		google((n, url) => (url.endsWith(":embedContent") ? null : counted(n)));
		expect(await failure("gemini-embedding-2", texts(101))).toBe(
			"the provider gave no token count (response 2 of 2: usageMetadata.promptTokenCount undefined)",
		);
	});

	it("fails a vector of another length, naming its index", async () => {
		google(counted, (asked) => asked - 1);
		expect(await failure("gemini-embedding-2", ["a", "b"])).toBe(
			"the provider gave a vector of 767 values at index 0, not 768",
		);
	});

	it("given no model names DEFAULT_EMBEDDING_MODEL; dies on dimensions that are no whole number of at least 1", () => {
		const embedder = googleEmbedding({
			dimensions: 768,
			apiKey: () => Redacted.make("no-key-check"),
		});
		expect([embedder.id, embedder.dimensions]).toEqual([
			DEFAULT_EMBEDDING_MODEL,
			768,
		]);
		for (const dimensions of [0, 1.5]) {
			expect(() =>
				googleEmbedding({
					dimensions,
					apiKey: () => Redacted.make("no-key-check"),
				}),
			).toThrow(
				`googleEmbedding: its dimensions must be a whole number of at least 1, not ${String(dimensions)}; next: give the length of the vectors the index stores, 768 for one`,
			);
		}
	});

	it("passes the embedding contract offline: Google's wire format behind the stubbed global fetch, each text answered with its own vector, its three calls two requests, no key read and no network", async () => {
		const sent = google(counted);
		expect(
			await Effect.runPromise(
				embeddingContract(
					googleEmbedding({
						model: "gemini-embedding-2",
						dimensions: 768,
						apiKey: () => Redacted.make("no-key-check"),
					}),
				),
			),
		).toEqual([]);
		expect(sent.map((each) => each.url.split(":").at(-1))).toEqual([
			"batchEmbedContents",
			"batchEmbedContents",
		]);
	});

	it("a step embedding two values through googleEmbedding and recording callCost under one table of both kinds draws its input tokens and credits on its span, and the condition counts it priced", async () => {
		google(counted);
		const table = rates({
			[DEFAULT_EMBEDDING_MODEL]: flatRate({ input: 0.2, output: 0 }),
		});
		const embedder = at768("gemini-embedding-2");
		const store = memoryStore();
		await Effect.runPromise(
			runFlow(
				flow(
					"embedding",
					() =>
						step(
							"embed",
							embedder.embed({ values: ["a", "b"] }).pipe(
								Effect.map(({ vectors, usage }) => ({
									result: { embedded: vectors.length },
									cost: callCost(usage, {
										reason: "the query",
										at: new Date(0),
										rates: table,
									}),
								})),
								Effect.orDie,
							),
						),
					{ version: "1", input: Schema.Undefined },
				),
				{ store, id: "f:embedding-1", input: undefined, worker: "w1" },
			),
		);
		const facts = await Effect.runPromise(store.load("f:embedding-1"));
		const span = traceOf("f:embedding-1", facts, undefined)?.spans.find(
			(each) => each.name === "step embed",
		);
		expect(span?.attributes["psytogen.tokens.input"]).toBe(20);
		expect(span?.attributes["psytogen.credits"]).toBe(0.000004);
		expect(
			(await Effect.runPromise(conditionsOf(store, ["f:embedding-1"])))[0]
				?.cost,
		).toEqual({
			credits: 0.000004,
			calls: 1,
			unpriced: 0,
		});
	});
});

describe("an interrupted call cancels its request", () => {
	afterEach(() => {
		vi.unstubAllGlobals();
	});

	it("interrupting call aborts the abortSignal generateText hands the language model", async () => {
		const signals: Array<AbortSignal | undefined> = [];
		const model = new MockLanguageModelV4({
			doGenerate: (options) => {
				signals.push(options.abortSignal);
				return new Promise<never>(() => {});
			},
		});
		await Effect.runPromiseExit(
			languageModelAdapter(model)
				.call(request)
				.pipe(Effect.timeout("100 millis")),
		);
		expect(signals).toHaveLength(1);
		expect(signals[0]?.aborted).toBe(true);
	});

	it("interrupting googleEmbedding's embed aborts the signal of the request the stubbed fetch was given", async () => {
		const signals: Array<AbortSignal | null | undefined> = [];
		vi.stubGlobal(
			"fetch",
			(_url: unknown, init?: { signal?: AbortSignal | null }) => {
				signals.push(init?.signal);
				return new Promise<never>(() => {});
			},
		);
		await Effect.runPromiseExit(
			googleEmbedding({
				model: "gemini-embedding-2",
				dimensions: 768,
				apiKey: () => Redacted.make("no-key-check"),
			})
				.embed({ values: ["a", "b"] })
				.pipe(Effect.timeout("100 millis")),
		);
		expect(signals).toHaveLength(1);
		expect(signals[0]?.aborted).toBe(true);
	});
});

describe("the adapter keeps what was paid for", () => {
	afterEach(() => {
		vi.unstubAllEnvs();
		vi.unstubAllGlobals();
	});

	const both = [
		{ name: "lookup", input: '{"orderId":"o-1"}' },
		{ name: "lookup", input: '{"orderId":"o-2"}' },
	];
	const bothAnswered = [
		{ name: "lookup", input: { orderId: "o-1" }, id: "call-0" },
		{ name: "lookup", input: { orderId: "o-2" }, id: "call-1" },
	];

	it("answers a text said beside one call as { tool, said } and beside two as { tools, said }, through call and stream; calls alone, or beside an empty text, have no said key", async () => {
		const one = calls(
			[{ name: "lookup", input: '{"orderId":"o-1"}' }],
			"Looking that up.",
		);
		const lone = {
			tool: { name: "lookup", input: { orderId: "o-1" }, id: "call-0" },
			said: { text: "Looking that up." },
			usage: usageAnswered,
		};
		expect(await answer(one)).toStrictEqual(lone);
		const several = {
			tools: bothAnswered,
			said: { text: "Looking both up." },
			usage: usageAnswered,
		};
		expect(await answer(calls(both, "Looking both up."))).toStrictEqual(
			several,
		);
		expect(
			(
				await streaming(
					streamed(
						callChunks(
							[{ name: "lookup", input: '{"orderId":"o-1"}' }],
							"Looking that up.",
						),
					),
				)
			).answer,
		).toStrictEqual(lone);
		expect(
			(await streaming(streamed(callChunks(both, "Looking both up.")))).answer,
		).toStrictEqual(several);
		expect(
			Object.keys(
				await answer(calls([{ name: "lookup", input: '{"orderId":"o-1"}' }])),
			),
		).toEqual(["tool", "usage"]);
		expect(Object.keys(await answer(calls(both)))).toEqual(["tools", "usage"]);
		expect(
			Object.keys(
				await answer(
					calls([{ name: "lookup", input: '{"orderId":"o-1"}' }], ""),
				),
			),
		).toEqual(["tool", "usage"]);
	});

	it("said's provider is the last text part holding provider data, as a text reply's is, never the response's own", async () => {
		const first = { google: { thoughtSignature: "SIG-A" } };
		const last = { google: { thoughtSignature: "SIG-B" } };
		expect(
			await answer({
				...calls([]),
				content: [
					{ type: "text", text: "Looking ", providerMetadata: first },
					{ type: "text", text: "that up.", providerMetadata: last },
					{
						type: "tool-call",
						toolCallId: "fc-1",
						toolName: "lookup",
						input: '{"orderId":"o-1"}',
					},
				],
				providerMetadata: { google: { usageMetadata: {} } },
			}),
		).toStrictEqual({
			tool: { name: "lookup", input: { orderId: "o-1" }, id: "fc-1" },
			said: { text: "Looking that up.", provider: last },
			usage: usageAnswered,
		});
	});

	it("answers a reply whose input count the provider left undefined, through call and stream; an ask on it records input 0 with clamped.input null, and the flow completes", async () => {
		const inputMissing = {
			inputTokens: {
				total: undefined,
				noCache: undefined,
				cacheRead: undefined,
				cacheWrite: undefined,
			},
			outputTokens: usage.outputTokens,
		};
		const called = await answer({ ...text("hello"), usage: inputMissing });
		expect(called.usage.model).toBe("gemini-answered-id");
		expect(Number.isNaN(called.usage.input)).toBe(true);
		expect(called.usage.output).toBe(5);
		const streamedOnce = await streaming(
			streamed(textChunks(["hel", "lo"], { usage: inputMissing })),
		);
		expect(streamedOnce.failed).toBeUndefined();
		expect(Number.isNaN(streamedOnce.answer?.usage.input)).toBe(true);
		const model = languageModelAdapter(
			new MockLanguageModelV4({
				doGenerate: { ...text("hello"), usage: inputMissing },
			}),
		);
		const store = memoryStore();
		const result = await Effect.runPromise(
			runFlow(
				offer(
					flow(
						"A.uncounted",
						() => ask("ask", model, { prompt: "p", tools: [] }),
						{
							version: "1",
							input: Schema.Struct({}),
						},
					),
					[],
				),
				{ store, id: "A.uncounted:1", input: {}, worker: "w" },
			),
		);
		expect(result).toEqual({ type: "model_answered", text: "hello" });
		const facts = await Effect.runPromise(store.load("A.uncounted:1"));
		expect(facts.map((fact) => fact.kind)).toContain("flow_completed");
		const completed = facts.find(
			(fact) => fact.kind === "step_completed" && fact.payload.step === "ask",
		);
		expect(completed?.payload.cost).toStrictEqual({
			model: "mock-model-id",
			reason: "the one model given",
			answered: "gemini-answered-id",
			at: expect.any(String),
			input: 0,
			output: 5,
			clamped: { input: null, output: 5 },
		});
	});

	const overloaded = () =>
		new APICallError({
			message: "overloaded",
			url: "u",
			requestBodyValues: {},
			statusCode: 503,
			isRetryable: true,
			responseHeaders: { "retry-after-ms": "0" },
		});

	it("a retryable 503 reaches call and stream three times by default, DEFAULT_MAX_RETRIES 2, and once under maxRetries: 0, each failing with the SDK's reason", async () => {
		expect(DEFAULT_MAX_RETRIES).toBe(2);
		const throwing = () =>
			new MockLanguageModelV4({
				doGenerate: async () => {
					throw overloaded();
				},
				doStream: async () => {
					throw overloaded();
				},
			});
		const kept = throwing();
		const keptCall = await Effect.runPromise(
			Effect.flip(languageModelAdapter(kept).call(request)),
		);
		expect(kept.doGenerateCalls).toHaveLength(3);
		expect(keptCall.reason).toMatch(/^AI_RetryError: Failed after 3 attempts/);
		const keptStream = await streaming(async () => {
			throw overloaded();
		});
		expect(keptStream.model.doStreamCalls).toHaveLength(3);
		expect(keptStream.failed?.reason).toMatch(
			/^AI_RetryError: Failed after 3 attempts/,
		);
		const once = throwing();
		const adapter = languageModelAdapter(once, { maxRetries: 0 });
		const onceCall = await Effect.runPromise(
			Effect.flip(adapter.call(request)),
		);
		expect(once.doGenerateCalls).toHaveLength(1);
		expect(onceCall.reason).toBe("AI_APICallError: overloaded");
		const onceStream = await Effect.runPromise(
			Effect.flip(streamOf(adapter)(request, () => Effect.void)),
		);
		expect(once.doStreamCalls).toHaveLength(1);
		expect(onceStream.reason).toBe("AI_APICallError: overloaded");
	});

	const refusing = (): { readonly n: number } => {
		const requests = { n: 0 };
		vi.stubGlobal("fetch", async () => {
			requests.n += 1;
			return new Response(
				JSON.stringify({
					error: { code: 503, message: "overloaded", status: "UNAVAILABLE" },
				}),
				{
					status: 503,
					headers: {
						"content-type": "application/json",
						"retry-after-ms": "0",
					},
				},
			);
		});
		vi.stubEnv("GOOGLE_GENERATIVE_AI_API_KEY", undefined);
		return requests;
	};

	it("through Google's provider over a stubbed fetch answering 503, googleModel's call and stream and googleEmbedding's embed each fetch three times by default and once under maxRetries: 0", async () => {
		const asked = {
			messages: [{ role: "user" as const, text: "p" }],
			tools: [],
		};
		const counted = async (
			effect: Effect.Effect<unknown, ModelCallFailed | ModelUnavailable>,
		): Promise<number> => {
			const requests = refusing();
			await Effect.runPromise(Effect.flip(effect));
			return requests.n;
		};
		const model = (maxRetries?: number) =>
			googleModel({
				model: "gemini-3.1-flash-lite",
				apiKey: () => Redacted.make("no-key-check"),
				...(maxRetries === undefined ? {} : { maxRetries }),
			});
		const embedder = (maxRetries?: number) =>
			googleEmbedding({
				model: "gemini-embedding-2",
				dimensions: 768,
				apiKey: () => Redacted.make("no-key-check"),
				...(maxRetries === undefined ? {} : { maxRetries }),
			});
		expect(await counted(model().call(asked))).toBe(3);
		expect(await counted(model(0).call(asked))).toBe(1);
		expect(await counted(streamOf(model())(asked, () => Effect.void))).toBe(3);
		expect(await counted(streamOf(model(0))(asked, () => Effect.void))).toBe(1);
		expect(await counted(embedder().embed({ values: ["a", "b"] }))).toBe(3);
		expect(await counted(embedder(0).embed({ values: ["a", "b"] }))).toBe(1);
		expect(await counted(embedder(1).embed({ values: ["a", "b"] }))).toBe(2);
	});

	it("a call fails ModelUnavailable where the last error the provider answered is retryable, the failures the SDK tries again, and ModelCallFailed otherwise, through call and stream", async () => {
		const answering = (statuses: ReadonlyArray<number>) => {
			const left = [...statuses];
			vi.stubGlobal("fetch", async () => {
				const status = left.shift() ?? 500;
				return new Response(
					JSON.stringify({
						error: { code: status, message: `status ${status}` },
					}),
					{
						status,
						headers: {
							"content-type": "application/json",
							"retry-after-ms": "0",
						},
					},
				);
			});
		};
		const asked = {
			messages: [{ role: "user" as const, text: "p" }],
			tools: [],
		};
		const model = googleModel({
			model: "gemini-3.1-flash-lite",
			apiKey: () => Redacted.make("no-key-check"),
		});
		const cases: ReadonlyArray<
			readonly [ReadonlyArray<number>, "ModelUnavailable" | "ModelCallFailed"]
		> = [
			[[503, 503, 503], "ModelUnavailable"],
			[[429, 429, 429], "ModelUnavailable"],
			[[500, 502, 504], "ModelUnavailable"],
			[[400], "ModelCallFailed"],
			[[403], "ModelCallFailed"],
			[[404], "ModelCallFailed"],
			[[503, 400], "ModelCallFailed"],
		];
		for (const [statuses, tag] of cases) {
			answering(statuses);
			const called = await Effect.runPromise(Effect.flip(model.call(asked)));
			answering(statuses);
			const streamed = await Effect.runPromise(
				Effect.flip(streamOf(model)(asked, () => Effect.void)),
			);
			expect([statuses, called._tag, streamed._tag]).toEqual([
				statuses,
				tag,
				tag,
			]);
		}
	});

	it("a call the provider refuses or cannot answer in words over 200 characters fails ModelCallFailed or ModelUnavailable with them bounded, through call and stream", async () => {
		const words = `Bad request: ${"x".repeat(5000)}`;
		const asked = {
			messages: [{ role: "user" as const, text: "p" }],
			tools: [],
		};
		const model = googleModel({
			model: "gemini-3.1-flash-lite",
			apiKey: () => Redacted.make("no-key-check"),
		});
		for (const [status, named, tag] of [
			[400, "INVALID_ARGUMENT", "ModelCallFailed"],
			[503, "UNAVAILABLE", "ModelUnavailable"],
		] as const) {
			vi.stubGlobal(
				"fetch",
				async () =>
					new Response(
						JSON.stringify({
							error: { code: status, message: words, status: named },
						}),
						{
							status,
							headers: {
								"content-type": "application/json",
								"retry-after-ms": "0",
							},
						},
					),
			);
			for (const failed of [
				await Effect.runPromise(Effect.flip(model.call(asked))),
				await Effect.runPromise(
					Effect.flip(streamOf(model)(asked, () => Effect.void)),
				),
			]) {
				expect(failed._tag).toBe(tag);
				expect(failed.reason.slice(0, 200)).toContain("Bad request: xxx");
				expect(failed.reason).toMatch(/^.{200}… \(\d+ characters\)$/s);
				expect(describeFailure(failed)).toBe(failed.reason);
			}
		}
	});

	it("maxRetries other than a whole number of at least 0 dies at the factory, naming it", () => {
		for (const maxRetries of [-1, 1.5]) {
			expect(() =>
				googleModel({
					maxRetries,
					apiKey: () => Redacted.make("no-key-check"),
				}),
			).toThrow(
				`googleModel: its maxRetries must be a whole number of at least 0, not ${maxRetries}; next: give how many times a request the provider refuses as retryable is tried again, 0 for none`,
			);
			expect(() =>
				googleEmbedding({
					dimensions: 768,
					maxRetries,
					apiKey: () => Redacted.make("no-key-check"),
				}),
			).toThrow(
				`googleEmbedding: its maxRetries must be a whole number of at least 0, not ${maxRetries}; next: give how many times a request the provider refuses as retryable is tried again, 0 for none`,
			);
			expect(() =>
				languageModelAdapter(new MockLanguageModelV4(), { maxRetries }),
			).toThrow(
				`languageModelAdapter: its maxRetries must be a whole number of at least 0, not ${maxRetries}; next: give how many times a request the provider refuses as retryable is tried again, 0 for none`,
			);
		}
	});

	it("temperature and maxOutputTokens reach the SDK's model through call and stream when the request holds them, both undefined when it holds neither; through Google's provider, its generationConfig holds both", async () => {
		const model = new MockLanguageModelV4({
			doGenerate: [text("a"), text("b")],
			doStream: [streamed(textChunks(["c"])), streamed(textChunks(["d"]))],
		});
		const adapter = languageModelAdapter(model);
		const set: ModelRequest = {
			...request,
			temperature: 0.2,
			maxOutputTokens: 512,
		};
		await Effect.runPromise(adapter.call(set));
		await Effect.runPromise(adapter.call(request));
		await Effect.runPromise(streamOf(adapter)(set, () => Effect.void));
		await Effect.runPromise(streamOf(adapter)(request, () => Effect.void));
		for (const sent of [model.doGenerateCalls, model.doStreamCalls]) {
			expect([sent[0]?.temperature, sent[0]?.maxOutputTokens]).toEqual([
				0.2, 512,
			]);
			expect([sent[1]?.temperature, sent[1]?.maxOutputTokens]).toEqual([
				undefined,
				undefined,
			]);
		}
		const bodies: Array<{
			readonly generationConfig?: Readonly<Record<string, unknown>>;
		}> = [];
		const intercepted = async (_url: unknown, init?: { body?: unknown }) => {
			bodies.push(JSON.parse(String(init?.body)));
			return new Response(
				JSON.stringify({
					candidates: [
						{
							content: { role: "model", parts: [{ text: "ok" }] },
							finishReason: "STOP",
						},
					],
					usageMetadata: {
						promptTokenCount: 10,
						candidatesTokenCount: 1,
						totalTokenCount: 11,
					},
					modelVersion: "gemini-3.1-flash-lite",
				}),
				{ status: 200, headers: { "content-type": "application/json" } },
			);
		};
		const google = languageModelAdapter(
			createGoogleGenerativeAI({
				apiKey: "no-key-check",
				fetch: intercepted as typeof fetch,
			})("gemini-3.1-flash-lite"),
		);
		const definition = offer(
			flow(
				"A.set",
				() =>
					Effect.gen(function* () {
						yield* ask("set", google, {
							prompt: "p",
							tools: [],
							temperature: 0.2,
							maxOutputTokens: 512,
						});
						yield* ask("unset", google, { prompt: "q", tools: [] });
					}),
				{ version: "1", input: Schema.Struct({}) },
			),
			[],
		);
		await Effect.runPromise(
			runFlow(definition, {
				store: memoryStore(),
				id: "A.set:1",
				input: {},
				worker: "w",
			}),
		);
		expect(bodies).toHaveLength(2);
		expect(bodies[0]?.generationConfig).toMatchObject({
			temperature: 0.2,
			maxOutputTokens: 512,
		});
		expect(bodies[1]?.generationConfig?.temperature).toBeUndefined();
		expect(bodies[1]?.generationConfig?.maxOutputTokens).toBeUndefined();
	});

	it("through Google's provider, an askUntil turn answered with a text and a call is asked again as one model turn of the text, its signature back on its part, then the functionCall, then its result: 0 warnings", async () => {
		const bodies: Array<{ readonly contents: ReadonlyArray<unknown> }> = [];
		const usageMetadata = {
			promptTokenCount: 100,
			candidatesTokenCount: 10,
			totalTokenCount: 110,
		};
		const reply = (parts: ReadonlyArray<unknown>) => ({
			candidates: [{ content: { role: "model", parts }, finishReason: "STOP" }],
			usageMetadata,
			modelVersion: "gemini-3.1-flash-lite",
		});
		const replies = [
			reply([
				{ text: "Looking that up.", thoughtSignature: "SIG-T" },
				{
					functionCall: {
						id: "fc-1",
						name: "lookup",
						args: { orderId: "o-1" },
					},
					thoughtSignature: "SIG-C",
				},
			]),
			reply([{ text: "o-1 has shipped." }]),
		];
		const intercepted = async (_url: unknown, init?: { body?: unknown }) => {
			bodies.push(JSON.parse(String(init?.body)));
			return new Response(JSON.stringify(replies.shift()), {
				status: 200,
				headers: { "content-type": "application/json" },
			});
		};
		const warned: Array<unknown> = [];
		vi.stubGlobal(
			"AI_SDK_LOG_WARNINGS",
			(options: { readonly warnings: ReadonlyArray<unknown> }) => {
				warned.push(...options.warnings);
			},
		);
		const model = languageModelAdapter(
			createGoogleGenerativeAI({
				apiKey: "no-key-check",
				fetch: intercepted as typeof fetch,
			})("gemini-3.1-flash-lite"),
		);
		const lookup = tool({
			name: "lookup",
			description: "Looks up an order by its id.",
			input: Schema.Struct({ orderId: Schema.String }),
			run: ({ orderId }) => Effect.succeed({ orderId, status: "shipped" }),
		});
		const store = memoryStore();
		const result = await Effect.runPromise(
			runFlow(
				offer(
					flow(
						"agent",
						() =>
							askUntil("turn", model, {
								prompt: "Where is o-1?",
								tools: [lookup],
								turns: 3,
							}),
						{ version: "1", input: Schema.Struct({}) },
					),
					[lookup],
				),
				{ store, id: "agent:8", input: {}, worker: "w" },
			),
		);
		expect(result.ended).toBe("until");
		expect(warned).toEqual([]);
		expect(bodies).toHaveLength(2);
		expect(bodies[1]?.contents.slice(1)).toEqual([
			{
				role: "model",
				parts: [
					{ text: "Looking that up.", thoughtSignature: "SIG-T" },
					{
						functionCall: {
							id: "fc-1",
							name: "lookup",
							args: { orderId: "o-1" },
						},
						thoughtSignature: "SIG-C",
					},
				],
			},
			{
				role: "user",
				parts: [
					{
						functionResponse: {
							id: "fc-1",
							name: "lookup",
							response: {
								name: "lookup",
								content: { orderId: "o-1", status: "shipped" },
							},
						},
					},
				],
			},
		]);
		const chosen = (await Effect.runPromise(store.load("agent:8"))).find(
			(fact) =>
				fact.kind === "step_completed" && fact.payload.step === "turn-1",
		);
		expect(chosen?.payload.result).toStrictEqual({
			type: "tool_chosen",
			name: "lookup",
			input: { orderId: "o-1" },
			id: "fc-1",
			provider: { google: { thoughtSignature: "SIG-C" } },
			said: {
				text: "Looking that up.",
				provider: { google: { thoughtSignature: "SIG-T" } },
			},
		});
	});
});

describe("a request's shape", () => {
	afterEach(() => {
		vi.unstubAllGlobals();
	});

	const Triage = Schema.Struct({
		priority: Schema.Literals(["low", "high"]),
		reason: Schema.String,
	});
	const shape = {
		type: "object",
		properties: {
			priority: { type: "string", enum: ["low", "high"] },
			reason: { type: "string" },
		},
		required: ["priority", "reason"],
		additionalProperties: true,
	} as const;

	it("reaches the SDK's model as a JSON response format through call and stream, its text answered unparsed and streamed in its pieces; a request with none sends none", async () => {
		const model = new MockLanguageModelV4({
			doGenerate: [text("not json"), text("b")],
			doStream: [
				streamed(textChunks(["not ", "json"])),
				streamed(textChunks(["d"])),
			],
		});
		const adapter = languageModelAdapter(model);
		const shaped: ModelRequest = { ...request, shape };
		const called = await Effect.runPromise(adapter.call(shaped));
		await Effect.runPromise(adapter.call(request));
		const pieces: Array<string> = [];
		const streamedAnswer = await Effect.runPromise(
			streamOf(adapter)(shaped, (piece) =>
				Effect.sync(() => {
					pieces.push(piece);
				}),
			),
		);
		await Effect.runPromise(streamOf(adapter)(request, () => Effect.void));
		expect(
			[called, streamedAnswer].map((each) => "text" in each && each.text),
		).toEqual(["not json", "not json"]);
		expect(pieces).toEqual(["not ", "json"]);
		for (const sent of [model.doGenerateCalls, model.doStreamCalls]) {
			expect(sent[0]?.responseFormat).toEqual({ type: "json", schema: shape });
			expect(sent[1]?.responseFormat).toBeUndefined();
		}
	});

	it("through Google's provider, the generation config asks JSON of the shape and the ask answers the decoded value", async () => {
		const bodies: Array<{
			readonly generationConfig?: Readonly<Record<string, unknown>>;
		}> = [];
		const intercepted = async (_url: unknown, init?: { body?: unknown }) => {
			bodies.push(JSON.parse(String(init?.body)));
			return new Response(
				JSON.stringify({
					candidates: [
						{
							content: {
								role: "model",
								parts: [{ text: '{"priority":"high","reason":"late"}' }],
							},
							finishReason: "STOP",
						},
					],
					usageMetadata: {
						promptTokenCount: 10,
						candidatesTokenCount: 8,
						totalTokenCount: 18,
					},
					modelVersion: "gemini-3.1-flash-lite",
				}),
				{ status: 200, headers: { "content-type": "application/json" } },
			);
		};
		const google = languageModelAdapter(
			createGoogleGenerativeAI({
				apiKey: "no-key-check",
				fetch: intercepted as typeof fetch,
			})("gemini-3.1-flash-lite"),
		);
		const definition = flow(
			"A.triage",
			() => ask("triage", google, { prompt: "p", shape: Triage }),
			{ version: "1", input: Schema.Struct({}) },
		);
		const answer = await Effect.runPromise(
			runFlow(definition, {
				store: memoryStore(),
				id: "A.triage:1",
				input: {},
				worker: "w",
			}),
		);
		expect(answer.type === "model_answered" && answer.value).toEqual({
			priority: "high",
			reason: "late",
		});
		expect(bodies[0]?.generationConfig).toMatchObject({
			responseMimeType: "application/json",
			responseJsonSchema: { type: "object", required: ["priority", "reason"] },
		});
	});
});
