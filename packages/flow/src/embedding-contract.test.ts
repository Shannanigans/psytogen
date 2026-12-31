import { createHash } from "node:crypto";
import { Effect, Schema } from "effect";
import { describe, expect, it } from "vitest";
import { cellOf } from "../test/fixtures/cells.ts";
import { embeddingContract } from "./embedding-contract.js";
import { flow, runFlow, step } from "./flow.js";
import { memoryStore } from "./memory.js";
import type { EmbeddingAnswer, EmbeddingModel, Usage } from "./model.js";
import { scriptedEmbedder, scriptedModel } from "./model.js";
import { callCost, flatRate, rates } from "./rate.js";
import { ask, priced } from "./tool.js";
import { traceOf } from "./trace.js";

const run = <A, E>(effect: Effect.Effect<A, E>) => Effect.runPromise(effect);

const TEXTS = [
	"A refund is issued within fourteen days of a return.",
	"The courier scans every parcel at the depot.",
];

const planted = (
	answer: (values: ReadonlyArray<string>) => EmbeddingAnswer,
	options: { readonly dimensions?: number } = {},
): EmbeddingModel => ({
	id: "planted",
	dimensions: options.dimensions ?? 768,
	embed: ({ values }) => Effect.sync(() => answer(values)),
});

const passing = (values: ReadonlyArray<string>): EmbeddingAnswer => ({
	vectors: Effect.runSync(scriptedEmbedder(768).embed({ values })).vectors,
	usage: { model: "planted", input: 7 * values.length, output: 0 },
});

describe("the embedding contract on the scripted embedder", () => {
	it("passes at 768 dimensions in three calls, the texts, then reversed, then none; at one dimension fails distinct alone", async () => {
		const embedder = scriptedEmbedder(768);
		expect(await run(embeddingContract(embedder))).toEqual([]);
		expect(embedder.calls.map((call) => call.values)).toEqual([
			TEXTS,
			[...TEXTS].reverse(),
			[],
		]);
		expect(await run(embeddingContract(scriptedEmbedder(1)))).toEqual([
			"distinct: the two texts' vectors have a cosine of 1, not below 0.999",
		]);
	});

	it("gives a value the vector computed by hand: SHA-256 of <block>:<value>, two bytes a number read as u / 32768 - 1, divided by the norm; the same in a second embedder, another for another value, each of unit length", async () => {
		const byHand: Array<number> = [];
		for (let block = 0; byHand.length < 40; block += 1) {
			const bytes = createHash("sha256").update(`${block}:a`, "utf8").digest();
			for (let at = 0; at < bytes.length && byHand.length < 40; at += 2) {
				byHand.push(bytes.readUInt16BE(at) / 32768 - 1);
			}
		}
		const norm = Math.sqrt(byHand.reduce((sum, x) => sum + x * x, 0));
		const first = await run(scriptedEmbedder(40).embed({ values: ["a"] }));
		expect(first.vectors).toEqual([byHand.map((x) => x / norm)]);
		const second = await run(
			scriptedEmbedder(40).embed({ values: ["a", "b"] }),
		);
		expect(second.vectors[0]).toEqual(first.vectors[0]);
		expect(second.vectors[1]).not.toEqual(first.vectors[0]);
		for (const vector of [...first.vectors, ...second.vectors]) {
			const length = Math.sqrt(vector.reduce((sum, x) => sum + x * x, 0));
			expect(Math.abs(length - 1)).toBeLessThan(1e-12);
		}
	});

	it("answers a script's usage, input 0 and output 0, under its id, scripted unless one is given; dies on dimensions that are no whole number of at least 1", async () => {
		expect(
			(await run(scriptedEmbedder(3).embed({ values: ["a"] }))).usage,
		).toEqual({ model: "scripted", input: 0, output: 0 });
		const named = scriptedEmbedder(3, { id: "gemini-embedding-2" });
		expect(named.id).toBe("gemini-embedding-2");
		expect((await run(named.embed({ values: ["a"] }))).usage).toEqual({
			model: "gemini-embedding-2",
			input: 0,
			output: 0,
		});
		for (const dimensions of [0, -1, 1.5, Number.NaN]) {
			expect(() => scriptedEmbedder(dimensions)).toThrow(
				`scriptedEmbedder: its dimensions must be a whole number of at least 1, not ${String(dimensions)}; next: give the length of the vectors the index stores, 768 for one`,
			);
		}
	});
});

describe("the embedding contract fails, naming the case", () => {
	it("a NaN in a vector, vectors of the wrong length, a vector too few", async () => {
		const nan = planted((values) => {
			const answer = passing(values);
			return {
				...answer,
				vectors: answer.vectors.map((vector, index) =>
					index === 0
						? vector.map((x, at) => (at === 3 ? Number.NaN : x))
						: vector,
				),
			};
		});
		expect(await run(embeddingContract(nan))).toEqual([
			"vectors: vector 0 holds NaN at 3, not a finite number",
			"order: vector 0 holds NaN at 3, not a finite number",
		]);
		const short = planted((values) => {
			const answer = passing(values);
			return {
				...answer,
				vectors: answer.vectors.map((vector) => vector.slice(1)),
			};
		});
		expect(await run(embeddingContract(short))).toEqual([
			"vectors: vector 0 has 767 values, not 768",
			"vectors: vector 1 has 767 values, not 768",
			"order: vector 0 has 767 values, not 768",
			"order: vector 1 has 767 values, not 768",
		]);
		const fewer = planted((values) => {
			const answer = passing(values);
			return { ...answer, vectors: answer.vectors.slice(1) };
		});
		expect(await run(embeddingContract(fewer))).toEqual([
			"vectors: answered 1 vectors for 2 values",
			"order: answered 1 vectors for 2 values",
		]);
	});

	it("a usage that is not an embedding's: another model, an input that is no count, an output, a cache read", async () => {
		const usages: ReadonlyArray<Usage> = [
			{ model: "other", input: 7, output: 0 },
			{ model: "planted", input: Number.NaN, output: 0 },
			{ model: "planted", input: 7, output: 2 },
			{ model: "planted", input: 7, output: 0, cached: 3 },
		];
		const first: Array<string | undefined> = [];
		for (const usage of usages) {
			const failures = await run(
				embeddingContract(planted((values) => ({ ...passing(values), usage }))),
			);
			first.push(failures[0]);
		}
		expect(first).toEqual([
			"usage: usage.model other is not the embedder's id planted",
			"usage: usage.input NaN is not an integer >= 0",
			"usage: usage.output 2 is not 0",
			"usage: usage.cached 3 is given; an embedding reads nothing from a cache",
		]);
	});

	it("vectors out of the values' order, one vector for every value, an empty request answered, dimensions that are no count", async () => {
		const sorted = planted((values) => passing([...values].sort()));
		const failures = await run(embeddingContract(sorted));
		expect(failures).toHaveLength(2);
		expect(failures[0]).toMatch(
			/^order: text 0's vector, asked again at 1, has a cosine of -?[0-9.e-]+ to its first, not at least 0\.999$/,
		);
		expect(failures[1]).toMatch(
			/^order: text 1's vector, asked again at 0, has a cosine of -?[0-9.e-]+ to its first, not at least 0\.999$/,
		);
		const one = passing(["one"]).vectors[0] as ReadonlyArray<number>;
		const constant = planted((values) => ({
			...passing(values),
			vectors: values.map(() => one),
		}));
		expect(await run(embeddingContract(constant))).toEqual([
			"distinct: the two texts' vectors have a cosine of 1, not below 0.999",
		]);
		const eager = planted((values) =>
			values.length === 0
				? {
						vectors: passing(["one"]).vectors,
						usage: { model: "planted", input: 3, output: 0 },
					}
				: passing(values),
		);
		expect(await run(embeddingContract(eager))).toEqual([
			"empty: answered 1 vectors for 0 values",
			"empty: usage.input 3 for no values, not 0",
		]);
		expect(
			await run(embeddingContract(planted(passing, { dimensions: 0 }))),
		).toEqual(["dimensions: 0 is not a whole number of at least 1"]);
	});
});

const AT = new Date(0);

const TABLE = rates({
	"gemini-embedding-2": flatRate({ input: 0.2, output: 0 }),
});

describe("callCost, an embedding's step cost by an ask's rule", () => {
	it("records the model, the reason, the model as answered and the counts, credits by the rate when the rates price the usage's model, none otherwise", () => {
		const usage = { model: "gemini-embedding-2", input: 20, output: 0 };
		expect(
			callCost(usage, { reason: "the query", at: AT, rates: TABLE }),
		).toEqual({
			model: "gemini-embedding-2",
			reason: "the query",
			answered: "gemini-embedding-2",
			at: expect.any(String),
			input: 20,
			output: 0,
			credits: 0.000004,
		});
		expect(callCost(usage, { reason: "the query", at: AT })).toEqual({
			model: "gemini-embedding-2",
			reason: "the query",
			answered: "gemini-embedding-2",
			at: expect.any(String),
			input: 20,
			output: 0,
		});
		expect(
			callCost(
				{ ...usage, model: "gemini-embedding-001" },
				{ reason: "the query", at: AT, rates: TABLE },
			),
		).toEqual({
			model: "gemini-embedding-001",
			reason: "the query",
			answered: "gemini-embedding-001",
			at: AT.toISOString(),
			input: 20,
			output: 0,
		});
	});

	it("is the cost ask records for a scripted model of that id and usage under the same rates, a sane usage and one outside the contract alike; a clamped usage records clamped last", async () => {
		for (const usage of [
			{ model: "gemini-embedding-2", input: 20, output: 0 },
			{ model: "gemini-embedding-2", input: -5, output: Number.NaN },
		]) {
			const model = scriptedModel([{ text: "ok", usage }], {
				id: "gemini-embedding-2",
			});
			const store = memoryStore();
			await run(
				runFlow(
					priced(
						flow("asking", () => ask("a", model, { prompt: "p", tools: [] }), {
							version: "1",
							input: Schema.Undefined,
						}),
						{ rates: TABLE },
					),
					{ store, id: "f:asking-1", input: undefined, worker: "w1" },
				),
			);
			const facts = await run(store.load("f:asking-1"));
			const recorded = facts.find((fact) => fact.kind === "step_completed")
				?.payload.cost;
			expect(recorded).toBeDefined();
			expect(
				JSON.stringify(
					callCost(usage, {
						reason: "the one model given",
						at: new Date(String((recorded as { at?: unknown }).at)),
						rates: TABLE,
					}),
				),
			).toBe(JSON.stringify(recorded));
		}
		const clamped = callCost(
			{ model: "gemini-embedding-2", input: -5, output: 0 },
			{ reason: "the query", at: AT },
		);
		expect(clamped).toEqual({
			model: "gemini-embedding-2",
			reason: "the query",
			answered: "gemini-embedding-2",
			at: expect.any(String),
			input: 0,
			output: 0,
			clamped: { input: -5, output: 0 },
		});
		expect(Object.keys(clamped).at(-1)).toBe("clamped");
	});

	it("a step returning it: the span step embed draws the model, the tokens and the credits and no unknown count, and the condition counts the call priced", async () => {
		const store = memoryStore();
		const usage = { model: "gemini-embedding-2", input: 20, output: 0 };
		await run(
			runFlow(
				flow(
					"embedding",
					() =>
						step(
							"embed",
							Effect.succeed({
								result: { embedded: 2 },
								cost: callCost(usage, {
									reason: "the query",
									at: AT,
									rates: TABLE,
								}),
							}),
						),
					{ version: "1", input: Schema.Undefined },
				),
				{ store, id: "f:embedding-1", input: undefined, worker: "w1" },
			),
		);
		const facts = await run(store.load("f:embedding-1"));
		const span = traceOf("f:embedding-1", facts, undefined)?.spans.find(
			(each) => each.name === "step embed",
		);
		expect(span?.attributes).toMatchObject({
			"psytogen.model": "gemini-embedding-2",
			"psytogen.tokens.input": 20,
			"psytogen.tokens.output": 0,
			"psytogen.credits": 0.000004,
		});
		expect(span?.attributes).not.toHaveProperty("psytogen.tokens.unknown");
		expect((await cellOf(store, "f:embedding-1")).cost).toEqual({
			credits: 0.000004,
			calls: 1,
			unpriced: 0,
		});
	});
});
