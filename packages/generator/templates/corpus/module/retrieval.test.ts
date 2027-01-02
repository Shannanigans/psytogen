import {
	agentTool,
	ask,
	Bill,
	type Bills,
	callCost,
	flatRate,
	flow,
	flowOn,
	inStep,
	JournalStore,
	memoryStore,
	offer,
	replaceGateway,
	runFlow,
	runService,
	type Store,
	scriptedEmbedder,
	scriptedModel,
	step,
	userParty,
} from "@psytogen/flow";
import { ModelCallFailed } from "@psytogen/model";
import { encode } from "@psytogen/runtime";
import { Effect, Schema } from "effect";
import { describe, expect, test } from "vitest";
import { TEST_ADDRESS } from "../../../test/callers.ts";
import { ADMIN } from "../../providers/procedures/roles.ts";
import { MOST } from "../Journal/page.ts";
import { decide } from "./decide.ts";
import { entityId, versions } from "./facts.ts";
import { google } from "../../providers/models/adapters/embedding/google/index.ts";
import { on } from "../../providers/models/ports/embedding.ts";
import {
	DIMS,
	embed,
	embedding,
} from "../../providers/models/gateways/embed.ts";
import { memoryIndex, nearest, readIn } from "./retrieval.ts";
import { scriptedCorpus } from "../../../test/{{Module}}.scripted.ts";
import { mayRead } from "./rule.ts";
import { ALL, admits, NONE, type Scope, scopeOf } from "./scope.ts";
import { sampleReceive } from "./samples.ts";
import { search } from "./services/search.ts";
import { split } from "./split.ts";
import { apply, initial, type State } from "./state.ts";

test("an embedding through the port is billed at its rate to whatever runs it, with no word of it from the code that called", async () => {
	const at = { model: "gemini-embedding-2", dimensions: DIMS };
	const vectors = [Array.from({ length: DIMS }, () => 1)];
	const usage = { model: at.model, input: 1_000_000, output: 0 };
	const embedder = on(
		{
			...google,
			make: () => ({
				...google.make(),
				embedder: () =>
					Effect.succeed({
						id: at.model,
						dimensions: DIMS,
						embed: () => Effect.succeed({ vectors, usage }),
					}),
			}),
		},
		at,
	);
	const bill: Bills = { open: [], lost: [] };
	await Effect.runPromise(
		embedder.embed({ values: ["a"] }).pipe(Effect.provideService(Bill, bill)),
	);
	expect(bill.open.map(({ cost }) => cost)).toEqual([
		expect.objectContaining({
			model: at.model,
			credits: expect.any(Number),
		}),
	]);
});

async function document(
	store: Store,
	id: string,
	text: string,
	vector: readonly number[],
	indexed = true,
	by?: string,
	model = "test",
): Promise<void> {
	let state: State = initial;
	const record = async (command: Parameters<typeof decide>[1]) => {
		const facts = decide(state, command);
		await Effect.runPromise(
			store.append([{ entityId: entityId(id), facts, versions }]),
		);
		state = facts.reduce(apply, state);
	};
	await record(sampleReceive(id, text, by));
	const chunks = split(text);
	await record({ type: "split", chunks });
	await record({
		type: "embed",
		model,
		dims: vector.length,
		vectors: chunks.map((chunk) => ({
			index: chunk.index,
			hash: chunk.hash,
			vector: encode(vector),
		})),
	});
	if (indexed) await record({ type: "index" });
}

const found = (
	store: Store,
	documents: readonly string[],
	vector: number[],
	k: number,
	scope: Scope = ALL,
) =>
	Effect.runPromise(
		nearest({ text: "", vector, model: "test", k, scope }).pipe(
			Effect.provideService(JournalStore, store),
			memoryIndex(documents),
		),
	);

describe("the memory index", () => {
	test("each indexed chunk by exact cosine, best first, ties by document then chunk, each score at six decimals, the first k", async () => {
		const store = memoryStore();
		await document(store, "b", "returns are refunded", [1, 0]);
		await document(store, "a", "refunds take a week", [1, 0]);
		await document(store, "c", "stock is counted", [0, 1]);
		const sources = await found(store, ["b", "c", "a"], [1, 0.5], 3);
		expect(sources).toEqual([
			{
				document: "a",
				chunk: 0,
				seq: 4,
				score: 0.894427,
				text: "refunds take a week",
			},
			{
				document: "b",
				chunk: 0,
				seq: 4,
				score: 0.894427,
				text: "returns are refunded",
			},
			{
				document: "c",
				chunk: 0,
				seq: 4,
				score: 0.447214,
				text: "stock is counted",
			},
		]);
		expect(
			(await found(store, ["b", "c", "a"], [1, 0.5], 2)).map(
				(source) => source.document,
			),
		).toEqual(["a", "b"]);
	});

	test("an unindexed document answers none", async () => {
		const store = memoryStore();
		await document(store, "d", "not yet indexed", [1, 0], false);
		expect(await found(store, ["d"], [1, 0], 5)).toEqual([]);
	});

	test("the documents a scope holds alone: every one, those one person ingested, none", async () => {
		const store = memoryStore();
		await document(store, "a", "refunds take a week", [1, 0], true, "ada");
		await document(store, "b", "returns are refunded", [1, 0], true, "bob");
		await document(store, "c", "stock is counted", [1, 0]);
		const named = async (scope: Scope) =>
			(await found(store, ["a", "b", "c"], [1, 0], 5, scope)).map(
				(source) => source.document,
			);
		expect(await named(ALL)).toEqual(["a", "b", "c"]);
		expect(await named({ documents: "owned", by: "ada" })).toEqual(["a"]);
		expect(await named({ documents: "owned", by: "bob" })).toEqual(["b"]);
		expect(await named({ documents: "owned", by: "eve" })).toEqual([]);
		expect(await named(NONE)).toEqual([]);
	});

	test("a document another model embedded is never a candidate, however near: the nearest one asked for is the query's model's", async () => {
		const store = memoryStore();
		await document(store, "a", "refunds take a week", [0.6, 0.8]);
		await document(store, "g", "refunds", [1, 0], true, undefined, "other");
		expect(
			(await found(store, ["a", "g"], [1, 0], 1)).map(
				(source) => source.document,
			),
		).toEqual(["a"]);
	});

	test("on a store with no database, no documents named, or none, it reads the store, which refuses", async () => {
		const search = nearest({
			text: "refunds",
			vector: [1, 0],
			model: "test",
			k: 1,
			scope: ALL,
		}).pipe(Effect.provideService(JournalStore, memoryStore()));
		for (const read of [search, search.pipe(memoryIndex([]))]) {
			await expect(Effect.runPromise(read)).rejects.toThrow(
				"this store has no database",
			);
		}
	});
});

describe("how a read in a flow reads", () => {
	test("a flow whose first fact records a cut is an agent's conversation; the scope its start recorded is the scope it reads within, none where it records one that is no scope; no flow, an unknown id and a start recording none read unbounded", async () => {
		const store = memoryStore();
		const one = flow("{{Module}}.one", () => Effect.succeed(0), {
			version: "1",
			input: Schema.Struct({ scope: Schema.optional(Schema.Unknown) }),
		});
		const at = (entity: string) => flowOn(one.name, entity);
		const started = (entity: string, input: object, cut?: readonly string[]) =>
			Effect.runPromise(
				runFlow(one, {
					store,
					id: at(entity),
					input,
					worker: "test",
					...(cut === undefined ? {} : { cut }),
				}),
			);
		await started("agent", {}, ["search"]);
		await started("person", {});
		await started("owned", { scope: { documents: "owned", by: "ada" } });
		await started("forged", { scope: { documents: "every" } });
		const asked = (id: string | undefined) =>
			Effect.runPromise(
				readIn(id).pipe(Effect.provideService(JournalStore, store)),
			);
		expect(await asked(at("agent"))).toEqual({ agent: true });
		expect(await asked(at("person"))).toEqual({ agent: false });
		expect(await asked(undefined)).toEqual({ agent: false });
		expect(await asked(at("nobody"))).toEqual({ agent: false });
		expect(await asked(at("owned"))).toEqual({
			agent: false,
			within: { documents: "owned", by: "ada" },
		});
		expect(await asked(at("forged"))).toEqual({ agent: false, within: NONE });
	});
});

async function searched(
	store: Store,
	embedder: ReturnType<typeof scriptedEmbedder>,
	documents: readonly string[],
	query: string,
	k: number,
	by?: string,
) {
	const reading = flow(
		"{{Module}}.reading",
		(_) =>
			step(
				"retrieve",
				inStep(search, { query, k }, () => Effect.succeed(null)),
			),
		{ version: "1", input: Schema.Struct({ id: Schema.String }) },
	);
	const id = `{{Module}}.reading:${by ?? "nobody"}`;
	await Effect.runPromise(
		runFlow(reading, {
			store,
			id,
			input: { id: "r" },
			worker: "test",
			by: by === undefined ? undefined : userParty(by),
		}).pipe(scriptedCorpus(documents, embedder)),
	);
	const done = (await Effect.runPromise(store.load(id))).find(
		(fact) => fact.kind === "step_completed",
	);
	return {
		result: done?.payload.result as {
			query: string;
			sources: { document: string; score: number }[];
		},
		cost: done?.payload.cost,
	};
}

describe("search", () => {
	test("for the person the flow runs for, as the rule answers: the query embedded once, the sources of the documents it admits, the embedding's cost, unpriced; admitted to none, nothing embedded and no source", async () => {
		const store = memoryStore();
		const embedder = scriptedEmbedder(DIMS);
		const texts = { a: "refunds take a week", b: "stock is counted" };
		for (const [id, text] of Object.entries(texts)) {
			const { vectors } = await Effect.runPromise(
				embedder.embed({ values: [text] }),
			);
			await document(
				store,
				id,
				text,
				vectors[0] ?? [],
				true,
				"ada",
				embedder.id,
			);
		}
		for (const by of ["ada", "bob", undefined]) {
			const scope = scopeOf(
				mayRead,
				{
					source: "step",
					user: by === undefined ? undefined : { id: by, role: null },
				},
				{ agent: false },
			);
			const before = embedder.calls.length;
			const { result, cost } = await searched(
				store,
				embedder,
				["a", "b"],
				texts.a,
				1,
				by,
			);
			expect(result.query).toBe(texts.a);
			if (scope.documents === "none") {
				expect(embedder.calls, String(by)).toHaveLength(before);
				expect(result.sources, String(by)).toEqual([]);
				expect(cost, String(by)).toBeUndefined();
				continue;
			}
			expect(embedder.calls, String(by)).toHaveLength(before + 1);
			expect(
				result.sources.map((source) => source.document),
				String(by),
			).toEqual(admits(scope, "ada") ? ["a"] : []);
			if (admits(scope, "ada")) {
				expect(result.sources[0]?.score).toBeCloseTo(1, 2);
			}
			expect(cost, String(by)).toEqual({
				model: "scripted",
				reason: "the query's embedding",
				answered: "scripted",
				at: expect.any(String),
				input: 0,
				output: 0,
			});
		}
	});

	test("an embedding that fails is refused with no word of the gateway's error, unavailable to a call and in words alone to the model through an agent's tool", async () => {
		const words = "the provider's own words";
		const failing = () => Effect.fail(new ModelCallFailed({ reason: words }));
		const refusal = {
			reason: "the query could not be embedded",
			next: "search again later",
		};
		const called = await Effect.runPromise(
			Effect.flip(
				runService(
					search,
					{ query: "refunds" },
					{
						source: "trpc",
						address: TEST_ADDRESS,
						user: { id: "root", role: ADMIN },
					},
					memoryStore(),
				).pipe(replaceGateway(embed, failing), memoryIndex([])),
			),
		);
		expect(called).toEqual({ ...refusal, kind: "unavailable" });
		const store = memoryStore();
		const tools = [agentTool(search, () => Effect.succeed(ADMIN))];
		const talk = offer(
			flow(
				"{{Module}}.talk",
				() =>
					ask(
						"turn",
						scriptedModel([
							{ tool: { name: "search", input: { query: "refunds" } } },
						]),
						{ prompt: "refunds?", tools },
					),
				{ version: "1", input: Schema.Struct({}) },
			),
			tools,
		);
		await Effect.runPromise(
			runFlow(talk, {
				store,
				id: "{{Module}}.talk:t",
				input: {},
				worker: "test",
				by: "user:root",
			}).pipe(replaceGateway(embed, failing), memoryIndex([])),
		);
		const facts = await Effect.runPromise(store.load(`${talk.name}:t`));
		expect(
			facts.find(
				(fact) =>
					fact.kind === "step_completed" && fact.payload.step === "turn/search",
			)?.payload.result,
		).toEqual({
			type: "tool_unavailable",
			id: "turn/search",
			name: "search",
			...refusal,
		});
		expect(JSON.stringify([called, facts])).not.toContain(words);
	});

	test("k, when given, is a whole number from 1 to MOST: 0, -1, 2.5 and MOST + 1 do not decode", () => {
		const decodes = (input: object) =>
			Schema.decodeUnknownResult(search.input)({ query: "refunds", ...input })
				._tag;
		expect([{}, { k: 1 }, { k: MOST }].map(decodes)).toEqual([
			"Success",
			"Success",
			"Success",
		]);
		expect(
			[{ k: 0 }, { k: -1 }, { k: 2.5 }, { k: MOST + 1 }].map(decodes),
		).toEqual(["Failure", "Failure", "Failure", "Failure"]);
	});
});

describe("the embedding", () => {
	test("one call for the values: a vector each, the model and its length, and its cost priced by the rates given, unpriced with none; no values, no call and no cost; the gateway as a test replaces it answers alike", async () => {
		const usage = { model: "scripted", input: 0, output: 0 };
		const rates = { scripted: flatRate({ input: 1, output: 1 }) };
		const embedder = scriptedEmbedder(DIMS);
		const { vectors } = await Effect.runPromise(
			scriptedEmbedder(DIMS).embed({ values: ["a", "b"] }),
		);
		const priced = await Effect.runPromise(
			embedding(embedder, rates)(["a", "b"], "why"),
		);
		expect(priced).toEqual({
			vectors,
			model: "scripted",
			dims: DIMS,
			cost: {
				...callCost(usage, { reason: "why", at: new Date(0), rates }),
				at: expect.any(String),
			},
		});
		expect(priced.cost).toHaveProperty("credits");
		expect(embedder.calls).toEqual([{ values: ["a", "b"] }]);
		const unpriced = await Effect.runPromise(embedding(embedder)(["a"], "why"));
		expect(unpriced.cost).toEqual({
			...callCost(usage, { reason: "why", at: new Date(0) }),
			at: expect.any(String),
		});
		expect(unpriced.cost).not.toHaveProperty("credits");
		expect(
			await Effect.runPromise(embedding(embedder, rates)([], "why")),
		).toEqual({ vectors: [], model: "scripted", dims: DIMS });
		expect(embedder.calls).toHaveLength(2);
		const replaced = await Effect.runPromise(
			embed(["a", "b"], "why").pipe(scriptedCorpus([], scriptedEmbedder(DIMS))),
		);
		const own = await Effect.runPromise(
			embedding(scriptedEmbedder(DIMS))(["a", "b"], "why"),
		);
		expect(replaced).toEqual({
			...own,
			cost: { ...own.cost, at: expect.any(String) },
		});
	});
});
