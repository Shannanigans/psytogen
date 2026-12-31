import { Effect, Schema } from "effect";
import { describe, expect, it } from "vitest";
import { flow, runFlow } from "./flow.js";
import { memoryStore } from "./memory.js";
import type {
	Model,
	ModelReply,
	ModelRequest,
	Opaque,
	Usage,
} from "./model.js";
import {
	routed,
	SCRIPTED_CHUNK,
	SCRIPTED_USAGE,
	scriptedModel,
} from "./model.js";
import { modelContract } from "./model-contract.js";
import { ask, offer, tool } from "./tool.js";

const run = <A, E>(effect: Effect.Effect<A, E>) => Effect.runPromise(effect);

const userText = (request: ModelRequest | undefined): string | undefined => {
	const [only, ...rest] = request?.messages ?? [];
	return rest.length === 0 && only?.role === "user" ? only.text : undefined;
};

const passing: ReadonlyArray<ModelReply & { readonly usage?: Usage }> = [
	{ text: "hello" },
	{ tool: { name: "lookup", input: { orderId: "o-1" } } },
	{ text: "Paris" },
	{
		tools: [
			{ name: "lookup", input: { orderId: "o-1" }, id: "c-1" },
			{ name: "lookup", input: { orderId: "o-2" }, id: "c-2" },
		],
	},
	{ text: "shipped" },
	{ text: '{"city":"Paris","country":"France"}' },
	{ text: "Red." },
];

describe("the model contract on the scripted model", () => {
	it("passes with the seven answers, through call and then through stream: no failures", async () => {
		expect(
			await run(modelContract(scriptedModel([...passing, ...passing]))),
		).toEqual([]);
	});

	it("passes unchanged when its choices carry a text said beside them, through call and stream: the contract asks nothing of said", async () => {
		const said = { text: "Looking that up.", provider: { google: { s: 1 } } };
		const saying = passing.map((reply) =>
			"text" in reply ? reply : { ...reply, said },
		);
		const model = scriptedModel([...saying, ...saying]);
		expect(await run(modelContract(model))).toEqual([]);
		expect(model.calls).toHaveLength(14);
		expect(model.calls[4]?.messages[1]).toEqual({
			role: "model",
			parts: [
				{
					type: "call",
					id: "contract/lookup",
					name: "lookup",
					input: { orderId: "o-1" },
				},
			],
		});
	});

	it("asks fourteen times: no tools, then lookup and describe five times, as ask lists them, the fifth with a shape, then no tools beside an image, through call and again through stream", async () => {
		const model = scriptedModel([...passing, ...passing]);
		await run(modelContract(model));
		expect(model.calls).toHaveLength(14);
		expect(model.calls.slice(7)).toEqual(model.calls.slice(0, 7));
		const listed = [
			{ name: "lookup", description: "Looks up an order by its id." },
			{
				name: "describe",
				description:
					"Gives one offered tool's full description and input schema, by its name.",
			},
		];
		expect(model.calls.slice(0, 7).map((call) => call.tools)).toEqual([
			[],
			listed,
			listed,
			listed,
			listed,
			listed,
			[],
		]);
		expect(model.calls.map((call) => call.shape?.required)).toEqual([
			...[undefined, undefined, undefined, undefined, undefined],
			["city", "country"],
			undefined,
			...[undefined, undefined, undefined, undefined, undefined],
			["city", "country"],
			undefined,
		]);
		expect(userText(model.calls[1])).toBe(
			'Call the tool lookup with the input {"orderId": "o-1"}.',
		);
	});

	it("sends the listing ask sends for a flow offered lookup", async () => {
		const lookup = tool({
			name: "lookup",
			description: "Looks up an order by its id.",
			input: Schema.Struct({ orderId: Schema.String }),
			run: () => Effect.succeed({ status: "shipped" }),
		});
		const asked = scriptedModel([{ text: "done" }]);
		const definition = offer(
			flow(
				"listing",
				() => ask("one", asked, { prompt: "p", tools: [lookup] }),
				{ version: "1", input: Schema.Undefined },
			),
			[lookup],
		);
		await run(
			runFlow(definition, {
				store: memoryStore(),
				id: "f:listing-1",
				input: undefined,
				worker: "w1",
			}),
		);
		const contracted = scriptedModel([...passing, ...passing]);
		await run(modelContract(contracted));
		expect(contracted.calls[1]?.tools).toEqual(asked.calls[0]?.tools);
	});

	it("a routed model of one scripted model passes through call: no failures, seven calls", async () => {
		const inner = scriptedModel(passing);
		const model = routed({ models: { scripted: inner } });
		expect(await run(modelContract(model))).toEqual([]);
		expect(inner.calls).toHaveLength(7);
	});

	it("fills the scripted usage on an entry with none, and keeps an entry's own", async () => {
		const own = { model: "m", input: 3, output: 4 };
		const model = scriptedModel([{ text: "a" }, { text: "b", usage: own }]);
		const request: ModelRequest = {
			messages: [{ role: "user", text: "p" }],
			tools: [],
		};
		expect(await run(model.call(request))).toEqual({
			text: "a",
			usage: SCRIPTED_USAGE,
		});
		expect(await run(model.call(request))).toEqual({ text: "b", usage: own });
		expect(SCRIPTED_USAGE).toEqual({ model: "scripted", input: 0, output: 0 });
	});
});

describe("the model contract fails", () => {
	it("a tool outside the offered set", async () => {
		const model = scriptedModel([
			{ text: "hello" },
			{ tool: { name: "refund", input: { orderId: "o-1" } } },
			{ text: "Paris" },
			passing[3] as ModelReply,
			passing[4] as ModelReply,
			passing[5] as ModelReply,
			passing[6] as ModelReply,
			...passing,
		]);
		expect(await run(modelContract(model))).toEqual([
			"tool: refund is not in the offered set",
			"tool: chose refund, not lookup",
		]);
	});

	it("a usage with an empty model, a negative and a fractional count", async () => {
		const model = scriptedModel([
			{ text: "hello", usage: { model: "", input: -1, output: 0.5 } },
			passing[1] as ModelReply,
			passing[2] as ModelReply,
			passing[3] as ModelReply,
			passing[4] as ModelReply,
			passing[5] as ModelReply,
			passing[6] as ModelReply,
			...passing,
		]);
		expect(await run(modelContract(model))).toEqual([
			"plain: usage.model is not a non-empty string",
			"plain: usage.input -1 is not an integer >= 0",
			"plain: usage.output 0.5 is not an integer >= 0",
		]);
	});

	it("a choice when no tool fits", async () => {
		const model = scriptedModel([
			passing[0] as ModelReply,
			passing[1] as ModelReply,
			{ tool: { name: "lookup", input: { orderId: "o-1" } } },
			passing[3] as ModelReply,
			passing[4] as ModelReply,
			passing[5] as ModelReply,
			passing[6] as ModelReply,
			...passing,
		]);
		expect(await run(modelContract(model))).toEqual([
			"refusal: chose lookup when no tool fits",
		]);
	});

	it("lookup chosen with another input", async () => {
		const model = scriptedModel([
			passing[0] as ModelReply,
			{ tool: { name: "lookup", input: { orderId: "o-2" } } },
			passing[2] as ModelReply,
			passing[3] as ModelReply,
			passing[4] as ModelReply,
			passing[5] as ModelReply,
			passing[6] as ModelReply,
			...passing,
		]);
		expect(await run(modelContract(model))).toEqual([
			'tool: chose lookup with the input {"orderId":"o-2"}, not one whose orderId is "o-1"',
		]);
	});

	it("a text where a choice of lookup was asked", async () => {
		const model = scriptedModel([
			passing[0] as ModelReply,
			{ text: "I would call lookup" },
			passing[2] as ModelReply,
			passing[3] as ModelReply,
			passing[4] as ModelReply,
			passing[5] as ModelReply,
			passing[6] as ModelReply,
			...passing,
		]);
		expect(await run(modelContract(model))).toEqual([
			"tool: answered a text, not a choice of lookup",
		]);
	});

	it("an empty text, and a choice where no tool was offered", async () => {
		const empty = scriptedModel([
			{ text: "" },
			passing[1] as ModelReply,
			passing[2] as ModelReply,
			passing[3] as ModelReply,
			passing[4] as ModelReply,
			passing[5] as ModelReply,
			passing[6] as ModelReply,
			...passing,
		]);
		expect(await run(modelContract(empty))).toEqual([
			"plain: the text is empty",
		]);
		const chose = scriptedModel([
			{ tool: { name: "lookup", input: {} } },
			passing[1] as ModelReply,
			passing[2] as ModelReply,
			passing[3] as ModelReply,
			passing[4] as ModelReply,
			passing[5] as ModelReply,
			passing[6] as ModelReply,
			...passing,
		]);
		expect(await run(modelContract(chose))).toEqual([
			"plain: lookup is not in the offered set",
			"plain: chose lookup when no tool was offered",
		]);
	});
});

describe("the model contract's shaped case", () => {
	it.each([
		[
			{ text: "Paris, France." },
			'shaped: the text "Paris, France." is not JSON',
		],
		[
			{ text: '{"city":"Paris"}' },
			'shaped: the value {"city":"Paris"} is not an object of city and country, each a string, and no other key',
		],
		[
			{ text: '{"city":"Paris","country":"France","river":"Seine"}' },
			'shaped: the value {"city":"Paris","country":"France","river":"Seine"} is not an object of city and country, each a string, and no other key',
		],
		[
			{ tool: { name: "lookup", input: { orderId: "o-1" } } },
			"shaped: chose lookup where a text of the shape was asked",
		],
	])(
		"fails an answer to a shape that is not JSON of it: %j",
		async (reply, failure) => {
			const model = scriptedModel([
				...passing.slice(0, 5),
				reply as ModelReply,
				passing[6] as ModelReply,
				...passing,
			]);
			const failures = await run(modelContract(model));
			expect(failures.at(-1)).toBe(failure);
		},
	);
});

describe("the model contract on stream", () => {
	it("fails a model whose deltas do not join to its text, with the join line", async () => {
		const inner = scriptedModel([...passing, ...passing]);
		const model: Model = {
			call: inner.call,
			stream: (request, emit) =>
				inner.stream(request, (text) => emit(`${text}-`)),
		};
		expect(await run(modelContract(model))).toEqual([
			'stream plain: the deltas joined "hell-o-" are not the text "hello"',
			'stream refusal: the deltas joined "Pari-s-" are not the text "Paris"',
			'stream paired: the deltas joined "ship-ped-" are not the text "shipped"',
			`stream shaped: the deltas joined ${JSON.stringify('{"ci-ty":-"Par-is",-"cou-ntry-":"F-ranc-e"}-')} are not the text ${JSON.stringify(passing[5] && "text" in passing[5] ? passing[5].text : "")}`,
			'stream image: the deltas joined "Red.-" are not the text "Red."',
		]);
	});

	it("prefixes a stream case's failure with stream, as the call case's", async () => {
		const model = scriptedModel([
			...passing,
			passing[0] as ModelReply,
			{ tool: { name: "refund", input: { orderId: "o-1" } } },
			passing[2] as ModelReply,
			passing[3] as ModelReply,
			passing[4] as ModelReply,
			passing[5] as ModelReply,
			passing[6] as ModelReply,
		]);
		expect(await run(modelContract(model))).toEqual([
			"stream tool: refund is not in the offered set",
			"stream tool: chose refund, not lookup",
		]);
	});

	it("runs no stream case on a model without stream: seven calls", async () => {
		const inner = scriptedModel(passing);
		expect(await run(modelContract({ call: inner.call }))).toEqual([]);
		expect(inner.calls).toHaveLength(7);
	});
});

describe("the scripted model's stream", () => {
	const request: ModelRequest = {
		messages: [{ role: "user", text: "p" }],
		tools: [],
	};
	const streamed = (
		model: ReturnType<typeof scriptedModel>,
	): Promise<{ answer: unknown; deltas: Array<string> }> => {
		const deltas: Array<string> = [];
		return run(
			model
				.stream(request, (text) => Effect.sync(() => deltas.push(text)))
				.pipe(Effect.map((answer) => ({ answer, deltas }))),
		);
	};

	it("emits SCRIPTED_CHUNK code points at a time, never splitting a surrogate pair, and answers what call would", async () => {
		expect(SCRIPTED_CHUNK).toBe(4);
		const text = "a😀bcdefg😀h";
		const got = await streamed(scriptedModel([{ text }]));
		expect(got.deltas).toEqual(["a😀bc", "defg", "😀h"]);
		expect(got.deltas.join("")).toBe(text);
		expect(got.answer).toEqual(
			await run(scriptedModel([{ text }]).call(request)),
		);
	});

	it("takes the same script entry and pushes to the same calls as call", async () => {
		const own = { model: "m", input: 3, output: 4 };
		const model = scriptedModel([{ text: "a" }, { text: "b", usage: own }]);
		expect(await run(model.call(request))).toEqual({
			text: "a",
			usage: SCRIPTED_USAGE,
		});
		expect(await streamed(model)).toEqual({
			answer: { text: "b", usage: own },
			deltas: ["b"],
		});
		expect(model.calls).toEqual([request, request]);
	});

	it("emits nothing for a tool reply, and dies past the end of the script", async () => {
		const model = scriptedModel([passing[1] as ModelReply]);
		expect(await streamed(model)).toEqual({
			answer: {
				tool: { name: "lookup", input: { orderId: "o-1" } },
				usage: SCRIPTED_USAGE,
			},
			deltas: [],
		});
		const exit = await Effect.runPromiseExit(
			model.stream(request, () => Effect.void),
		);
		expect(exit._tag).toBe("Failure");
		expect(model.calls).toHaveLength(2);
	});
});

describe("the contract's cases of several calls, their provider data and a result paired by id", () => {
	const planted = (at: 3 | 4, plant: ModelReply) =>
		scriptedModel([
			...passing.map((each, k) => (k === at ? plant : each)),
			...passing,
		]);

	it("several: one call, or two whose orderIds are not o-1 and o-2, or a call with no id, or two calls sharing an id, where two calls were asked", async () => {
		const call = (orderId: string, id?: string) => ({
			name: "lookup",
			input: { orderId },
			...(id === undefined ? {} : { id }),
		});
		expect(
			await run(modelContract(planted(3, { tool: call("o-1", "c-1") }))),
		).toEqual(["several: answered one call, not two calls of lookup"]);
		expect(
			await run(
				modelContract(
					planted(3, { tools: [call("o-1", "c-1"), call("o-3", "c-2")] }),
				),
			),
		).toEqual([
			'several: the calls\' orderIds are ["o-1","o-3"], not ["o-1","o-2"]',
		]);
		expect(
			await run(
				modelContract(planted(3, { tools: [call("o-1", "c-1"), call("o-2")] })),
			),
		).toEqual(["several: a call has no id"]);
		expect(
			await run(
				modelContract(
					planted(3, { tools: [call("o-1", "c-1"), call("o-2", "c-1")] }),
				),
			),
		).toEqual(["several: two calls share an id"]);
	});

	it("provider: a call of the one-tool case or of the two-call case carrying provider data that is not a plain object", async () => {
		const notAnObject = "SIG" as unknown as Opaque;
		const script = [
			passing[0] as ModelReply,
			{
				tool: {
					name: "lookup",
					input: { orderId: "o-1" },
					provider: notAnObject,
				},
			},
			passing[2] as ModelReply,
			{
				tools: [
					{ name: "lookup", input: { orderId: "o-1" }, id: "c-1" },
					{
						name: "lookup",
						input: { orderId: "o-2" },
						id: "c-2",
						provider: ["x"] as unknown as Opaque,
					},
				],
			},
			passing[4] as ModelReply,
			passing[5] as ModelReply,
			passing[6] as ModelReply,
			...passing,
		];
		expect(await run(modelContract(scriptedModel(script)))).toEqual([
			"provider: the call of lookup carries a provider that is not an object",
			"provider: the call of lookup carries a provider that is not an object",
		]);
	});

	it("paired: the one-tool case's call sent back with its id and provider and its result by id, answered by a text that does not name shipped, or by a call", async () => {
		const signed = { google: { thoughtSignature: "SIG-B" } };
		const model = scriptedModel([
			passing[0] as ModelReply,
			{
				tool: {
					name: "lookup",
					input: { orderId: "o-1" },
					id: "b-1",
					provider: signed,
				},
			},
			passing[2] as ModelReply,
			passing[3] as ModelReply,
			{ text: "I do not know" },
			passing[5] as ModelReply,
			passing[6] as ModelReply,
			...passing,
		]);
		expect(await run(modelContract(model))).toEqual([
			'paired: the text "I do not know" does not name shipped',
		]);
		expect(model.calls[4]?.messages).toEqual([
			{
				role: "user",
				text: 'Call the tool lookup with the input {"orderId": "o-1"}.',
			},
			{
				role: "model",
				parts: [
					{
						type: "call",
						id: "b-1",
						name: "lookup",
						input: { orderId: "o-1" },
						provider: signed,
					},
				],
			},
			{
				role: "tool",
				results: [
					{
						id: "b-1",
						name: "lookup",
						output: { orderId: "o-1", status: "shipped" },
					},
				],
			},
			{
				role: "user",
				text: "Reply with one word: the status the tool answered.",
			},
		]);
		const unnamed = planted(4, {
			tool: { name: "lookup", input: { orderId: "o-1" } },
		});
		expect(await run(modelContract(unnamed))).toEqual([
			"paired: chose lookup, not a text naming shipped",
		]);
		expect(unnamed.calls[4]?.messages.slice(1, 3)).toEqual([
			{
				role: "model",
				parts: [
					{
						type: "call",
						id: "contract/lookup",
						name: "lookup",
						input: { orderId: "o-1" },
					},
				],
			},
			{
				role: "tool",
				results: [
					{
						id: "contract/lookup",
						name: "lookup",
						output: { orderId: "o-1", status: "shipped" },
					},
				],
			},
		]);
	});
});

describe("the contract's cache case", () => {
	it("cached: a usage.cached of 0, above its input or not an integer, through call or stream, is reported; none given passes", async () => {
		const read = (cached: number): Usage => ({
			model: "scripted",
			input: 10,
			output: 5,
			cached,
		});
		const at = (k: number, usage?: Usage) =>
			usage === undefined
				? (passing[k] as ModelReply)
				: { ...(passing[k] as ModelReply), usage };
		const model = scriptedModel([
			at(0, read(0)),
			at(1, read(11)),
			at(2, read(10)),
			at(3),
			at(4, read(2.5)),
			at(5, read(3)),
			at(6),
			at(0),
			at(1, read(4)),
			at(2),
			at(3),
			at(4, read(12)),
			at(5, read(0)),
			at(6),
		]);
		expect(await run(modelContract(model))).toEqual([
			"cached: the plain answer's usage.cached 0 is not an integer from 1 to its usage.input 10",
			"cached: the tool answer's usage.cached 11 is not an integer from 1 to its usage.input 10",
			"cached: the paired answer's usage.cached 2.5 is not an integer from 1 to its usage.input 10",
			"stream cached: the paired answer's usage.cached 12 is not an integer from 1 to its usage.input 10",
			"stream cached: the shaped answer's usage.cached 0 is not an integer from 1 to its usage.input 10",
		]);
		expect(model.calls).toHaveLength(14);
	});
});
