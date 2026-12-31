import { Cause, Effect, Exit, Option, Schema } from "effect";
import { describe, expect, it } from "vitest";
import { AT } from "../test/fixtures/callers.ts";
import { Caller, type Calling, JournalStore, stage } from "./door.js";
import type { Flow, StepCost } from "./flow.js";
import { flow, replay, runFlow, step } from "./flow.js";
import type { PartyId } from "./id.js";
import { memoryStore } from "./memory.js";
import { scriptedModel } from "./model.js";
import { callCost, flatRate, rates } from "./rate.js";
import {
	agentTool,
	gateway,
	inStep,
	refuse,
	replaceGateway,
	repository,
	runService,
	service,
	spend,
} from "./service.js";
import type { Fact, Store } from "./store.js";
import { ask, offer } from "./tool.js";

const PRICES = rates({ "real-embedding": flatRate({ input: 0.2, output: 0 }) });

let reached = 0;

const embed = gateway(
	(values: ReadonlyArray<string>) =>
		Effect.sync(() => {
			reached += 1;
			return {
				vectors: values.map(() => [1, 0]),
				usage: { model: "real-embedding", input: 7 * values.length, output: 0 },
			};
		}),
	{ sends: false, reaches: "an embedding model" },
);

const embedAgain = gateway(
	(values: ReadonlyArray<string>) =>
		Effect.succeed({
			vectors: values.map(() => [0, 1]),
			usage: { model: "real-embedding", input: 1, output: 0 },
		}),
	{ sends: false, reaches: "an embedding model" },
);

const scripted = (values: ReadonlyArray<string>) =>
	Effect.succeed({
		vectors: values.map(() => [0, 0]),
		usage: { model: "scripted-embedding", input: 0, output: 0 },
	});

const costOf = (usage: {
	readonly model: string;
	readonly input: number;
	readonly output: number;
}): StepCost =>
	callCost(usage, {
		reason: "the query's embedding",
		at: new Date(0),
		rates: PRICES,
	});

const noteOf = (id: string): string => `Note:${id}`;

const note = repository((id: string, text: string) =>
	stage({
		entityId: noteOf(id),
		facts: [{ type: "Noted", text }],
		fence: "new",
	}),
);

const search = service({
	name: "search",
	description: "Embeds a query and answers its vector.",
	input: Schema.Struct({
		query: Schema.String,
		id: Schema.optional(Schema.String),
	}),
	run: ({ query, id }) =>
		Effect.gen(function* () {
			const caller = yield* Caller;
			if (caller.user?.id !== "ada") {
				return yield* refuse("only ada searches", "ask ada to search");
			}
			const { vectors, usage } = yield* embed([query]);
			yield* spend(costOf(usage));
			if (id !== undefined) yield* note(id, query);
			return { query, vector: vectors[0] ?? [] };
		}),
});

const judged = service({
	name: "judged",
	description: "Embeds a query, then refuses it.",
	input: Schema.Struct({ query: Schema.String }),
	run: ({ query }) =>
		Effect.gen(function* () {
			const { usage } = yield* embed([query]);
			yield* spend(costOf(usage));
			yield* note("judged", query);
			return yield* refuse("the query is refused", "ask another question");
		}),
});

const twice = service({
	name: "twice",
	description: "Embeds twice.",
	input: Schema.Struct({ query: Schema.String }),
	run: ({ query }) =>
		Effect.gen(function* () {
			const first = yield* embed([query]);
			yield* spend(costOf(first.usage));
			const second = yield* embedAgain([query]);
			yield* spend(costOf(second.usage));
			yield* note("twice", query);
			return query;
		}),
});

const outer = service({
	name: "outer",
	description: "Asks judged, then answers its own.",
	input: Schema.Struct({ query: Schema.String }),
	run: ({ query }) =>
		judged.run({ query }).pipe(Effect.catch(() => Effect.succeed("fallback"))),
});

const free = service({
	name: "free",
	description: "Embeds without reporting a cost.",
	input: Schema.Struct({ query: Schema.String }),
	run: ({ query }) => Effect.map(embed([query]), ({ vectors }) => vectors[0]),
});

const ADA: Calling = { source: "trpc", address: AT, user: { id: "ada" } };

const facts = async (store: Store, entityId: string): Promise<Fact[]> => [
	...(await Effect.runPromise(store.load(entityId))),
];

const completed = async (
	store: Store,
	id: string,
	name: string,
): Promise<Fact[]> =>
	(await facts(store, id)).filter(
		(fact) => fact.kind === "step_completed" && fact.payload.step === name,
	);

const killing = (inner: Store, at: string): Store => {
	let armed = true;
	return {
		...inner,
		append: (writes, options) => {
			const hit =
				armed &&
				writes.some((write) =>
					write.facts.some(
						(fact) => fact.type === "step_completed" && fact.step === at,
					),
				);
			if (!hit) return inner.append(writes, options);
			armed = false;
			return Effect.die(new Error(`killed before ${at} lands`));
		},
	};
};

const searching = flow(
	"Probe.searching",
	() => step("search", inStep(search, { query: "refunds", id: "s" })),
	{ version: "1", input: Schema.Struct({}) },
);

const judging = flow(
	"Probe.judging",
	() => step("judged", inStep(judged, { query: "refunds" })),
	{ version: "1", input: Schema.Struct({}) },
);

const outering = flow(
	"Probe.outer",
	() => step("outer", inStep(outer, { query: "refunds" })),
	{ version: "1", input: Schema.Struct({}) },
);

const freeing = flow(
	"Probe.free",
	() => step("free", inStep(free, { query: "refunds" })),
	{ version: "1", input: Schema.Struct({}) },
);

const asking = (
	name: string,
	tools: ReadonlyArray<ReturnType<typeof agentTool>>,
	input: unknown,
) =>
	offer(
		flow(
			name,
			() =>
				ask(
					"a",
					scriptedModel([{ tool: { name: tools[0]?.name ?? "", input } }]),
					{ prompt: "p", tools },
				),
			{ version: "1", input: Schema.Struct({}) },
		),
		tools,
	);

const run = <A, E>(
	definition: Flow<Record<string, never>, A, E>,
	id: string,
	store: Store,
	by: PartyId = "user:ada",
) => runFlow(definition, { store, id, input: {}, worker: "w", by });

describe("a service's cost", () => {
	it("in a step, is recorded on the step's step_completed, once, and a replay records no second", async () => {
		const store = memoryStore();
		await Effect.runPromise(run(searching, "Probe.searching:1", store));
		const done = await completed(store, "Probe.searching:1", "search");
		expect(done).toHaveLength(1);
		expect(done[0]?.payload.cost).toEqual(
			costOf({ model: "real-embedding", input: 7, output: 0 }),
		);
		expect(done[0]?.payload.cost).toMatchObject({ credits: 0.0000014 });
		expect(done[0]?.payload.entities).toEqual([noteOf("s")]);
		const replayed = await Effect.runPromise(
			replay(searching, { store, id: "Probe.searching:1" }),
		);
		expect(replayed.divergence).toBeUndefined();
		const all = (await facts(store, "Probe.searching:1")).filter(
			(fact) => fact.payload.cost !== undefined,
		);
		expect(all).toHaveLength(1);
	});

	it("killed before its step's fact lands, no cost is recorded; the resume records its own, once", async () => {
		const store = memoryStore();
		const first = await Effect.runPromise(
			Effect.exit(
				run(searching, "Probe.searching:2", killing(store, "search")),
			),
		);
		expect(Exit.isFailure(first)).toBe(true);
		expect(await completed(store, "Probe.searching:2", "search")).toHaveLength(
			0,
		);
		await Effect.runPromise(run(searching, "Probe.searching:2", store));
		const done = await completed(store, "Probe.searching:2", "search");
		expect(done).toHaveLength(1);
		expect(done[0]?.payload.cost).toEqual(
			costOf({ model: "real-embedding", input: 7, output: 0 }),
		);
	});

	it("a run that spends nothing records what it recorded before: no cost key", async () => {
		const store = memoryStore();
		await Effect.runPromise(run(freeing, "Probe.free:1", store));
		const [done] = await completed(store, "Probe.free:1", "free");
		expect(done?.payload).not.toHaveProperty("cost");
		expect(Object.keys(done?.payload ?? {})).toEqual([
			"type",
			"step",
			"result",
			"worker",
			"entities",
		]);
	});

	it("a run refused before it spends records no cost, on any runner", async () => {
		const store = memoryStore();
		const stepped = await Effect.runPromise(
			Effect.exit(run(searching, "Probe.searching:eve", store, "user:eve")),
		);
		expect(Exit.isFailure(stepped)).toBe(true);
		expect(
			(await facts(store, "Probe.searching:eve")).some(
				(fact) => fact.payload.cost !== undefined,
			),
		).toBe(false);
		const tools = [agentTool(search, undefined, { approval: false })];
		const answer = await Effect.runPromise(
			run(
				asking("Probe.asking", tools, { query: "q" }),
				"Probe.asking:eve",
				store,
				"user:eve",
			),
		);
		expect(answer).toMatchObject({
			type: "tool_unavailable",
			reason: "only ada searches",
		});
		const [ran] = await completed(store, "Probe.asking:eve", "a/search");
		expect(ran?.payload).not.toHaveProperty("cost");
		const outside = await Effect.runPromise(
			Effect.exit(
				runService(
					search,
					{ query: "q" },
					{ source: "trpc", address: AT, user: { id: "eve" } },
					store,
				),
			),
		);
		expect(
			Exit.isFailure(outside) ? Cause.squash(outside.cause) : undefined,
		).toEqual({ reason: "only ada searches", next: "ask ada to search" });
	});

	it("as an agent's tool, is recorded on its run step's step_completed with its record; the ask's own cost stays the ask's", async () => {
		const store = memoryStore();
		const tools = [agentTool(search, undefined, { approval: false })];
		const answer = await Effect.runPromise(
			run(
				asking("Probe.agent", tools, { query: "q", id: "t" }),
				"Probe.agent:1",
				store,
			),
		);
		expect(answer).toMatchObject({ type: "tool_called" });
		const [ran] = await completed(store, "Probe.agent:1", "a/search");
		expect(ran?.payload.cost).toEqual(
			costOf({ model: "real-embedding", input: 7, output: 0 }),
		);
		expect(ran?.payload.entities).toEqual([noteOf("t")]);
		const [chose] = await completed(store, "Probe.agent:1", "a");
		expect(chose?.payload.cost).toMatchObject({ model: "scripted" });
		const replayed = await Effect.runPromise(
			replay(asking("Probe.agent", tools, { query: "q", id: "t" }), {
				store,
				id: "Probe.agent:1",
			}),
		);
		expect(replayed.divergence).toBeUndefined();
	});

	it("a run that spent and then refused: in a step nothing of it is recorded, its cost among it; as an agent's tool its cost is recorded beside tool_unavailable, its writes not", async () => {
		const store = memoryStore();
		const stepped = await Effect.runPromise(
			Effect.exit(run(judging, "Probe.judging:1", store)),
		);
		expect(Exit.isFailure(stepped)).toBe(true);
		expect(await completed(store, "Probe.judging:1", "judged")).toHaveLength(0);
		const tools = [agentTool(judged, undefined, { approval: false })];
		const answer = await Effect.runPromise(
			run(asking("Probe.judge", tools, { query: "q" }), "Probe.judge:1", store),
		);
		expect(answer).toMatchObject({
			type: "tool_unavailable",
			reason: "the query is refused",
			next: "ask another question",
		});
		const [ran] = await completed(store, "Probe.judge:1", "a/judged");
		expect(ran?.payload.cost).toEqual(
			costOf({ model: "real-embedding", input: 7, output: 0 }),
		);
		expect(ran?.payload.entities).toEqual([]);
		expect(await facts(store, noteOf("judged"))).toHaveLength(0);
	});

	it("a service object written by hand, its run not wrapped by service(), offered as an agent's tool that spends, stages and refuses: its cost recorded, its write not", async () => {
		const byHand: typeof judged = {
			...judged,
			run: ({ query }) =>
				Effect.gen(function* () {
					const { usage } = yield* embed([query]);
					yield* spend(costOf(usage));
					yield* note("byHand", query);
					return yield* refuse("the query is refused", "ask another question");
				}),
		};
		const store = memoryStore();
		const answer = await Effect.runPromise(
			run(
				asking(
					"Probe.byHand",
					[agentTool(byHand, undefined, { approval: false })],
					{ query: "q" },
				),
				"Probe.byHand:1",
				store,
			),
		);
		expect(answer).toMatchObject({ type: "tool_unavailable" });
		const [ran] = await completed(store, "Probe.byHand:1", "a/judged");
		expect(ran?.payload.cost).toEqual(
			costOf({ model: "real-embedding", input: 7, output: 0 }),
		);
		expect(ran?.payload.entities).toEqual([]);
		expect(await facts(store, noteOf("byHand"))).toHaveLength(0);
	});

	it("a service yielding another's run that spent and refused keeps that cost: the step records it once", async () => {
		const store = memoryStore();
		await Effect.runPromise(run(outering, "Probe.outer:1", store));
		const [done] = await completed(store, "Probe.outer:1", "outer");
		expect(done?.payload.result).toBe("fallback");
		expect(done?.payload.cost).toEqual(
			costOf({ model: "real-embedding", input: 7, output: 0 }),
		);
		expect(done?.payload.entities).toEqual([]);
	});

	it("outside a flow, runService answers the output and records no cost: its writes land alone", async () => {
		const store = memoryStore();
		const answer = await Effect.runPromise(
			runService(search, { query: "q", id: "r" }, ADA, store, {
				key: "k1",
				for: "caller",
			}),
		);
		expect(answer).toEqual({ query: "q", vector: [1, 0] });
		const written = await facts(store, noteOf("r"));
		expect(written.map((fact) => fact.kind)).toEqual(["Noted"]);
		const [receipt] = await facts(store, "receipt:k1");
		expect(Object.keys(receipt?.payload ?? {})).toEqual([
			"type",
			"service",
			"input",
			"by",
			"source",
			"result",
		]);
	});

	it("a run that spends twice dies naming both, nothing written, on every runner", async () => {
		const store = memoryStore();
		const outside = await Effect.runPromise(
			Effect.exit(runService(twice, { query: "q" }, ADA, store)),
		);
		expect(Exit.isFailure(outside) && Exit.hasDies(outside)).toBe(true);
		expect(String(Exit.isFailure(outside) ? outside.cause : "")).toContain(
			"service twice: its run spent twice, real-embedding then real-embedding; a step records one cost; next: run each paid call in a step of its own",
		);
		const stepped = await Effect.runPromise(
			Effect.exit(
				run(
					flow(
						"Probe.twice",
						() => step("twice", inStep(twice, { query: "q" })),
						{
							version: "1",
							input: Schema.Struct({}),
						},
					),
					"Probe.twice:1",
					store,
				),
			),
		);
		expect(
			String(Exit.isFailure(stepped) ? Cause.squash(stepped.cause) : ""),
		).toContain(
			"service twice: its run spent twice, real-embedding then real-embedding; a step records one cost; next: run each paid call in a step of its own",
		);
		expect(await completed(store, "Probe.twice:1", "twice")).toHaveLength(0);
		expect(await facts(store, noteOf("twice"))).toHaveLength(0);
	});

	it("spend dies on a cost that is not one, naming what it lacks", async () => {
		const bad = service({
			name: "bad",
			description: "Spends a cost with no model.",
			input: Schema.Struct({}),
			run: () =>
				spend({
					reason: "r",
					answered: "m",
					input: 1,
					output: 0,
				} as unknown as StepCost),
		});
		const exit = await Effect.runPromise(
			Effect.exit(runService(bad, {}, ADA, memoryStore())),
		);
		expect(String(Exit.isFailure(exit) ? exit.cause : "")).toContain(
			"spend: its cost has no model; next: give model, reason and answered as strings and input and output as numbers, as StepCost holds them",
		);
	});
});

describe("a gateway replaced by a test's double", () => {
	it("without a double, the real gateway runs on every runner", async () => {
		const store = memoryStore();
		reached = 0;
		await Effect.runPromise(runService(search, { query: "q" }, ADA, store));
		await Effect.runPromise(run(searching, "Probe.searching:real", store));
		await Effect.runPromise(
			run(
				asking(
					"Probe.real",
					[agentTool(search, undefined, { approval: false })],
					{ query: "q" },
				),
				"Probe.real:1",
				store,
			),
		);
		expect(reached).toBe(3);
	});

	it("replaced, the double runs instead on every runner: runService, a step's inStep and an agent's tool", async () => {
		const store = memoryStore();
		reached = 0;
		const outside = await Effect.runPromise(
			runService(search, { query: "q" }, ADA, store).pipe(
				replaceGateway(embed, scripted),
			),
		);
		expect(outside.vector).toEqual([0, 0]);
		await Effect.runPromise(
			run(searching, "Probe.searching:double", store).pipe(
				replaceGateway(embed, scripted),
			),
		);
		const [done] = await completed(store, "Probe.searching:double", "search");
		expect(done?.payload.result).toEqual({ query: "refunds", vector: [0, 0] });
		expect(done?.payload.cost).toMatchObject({
			model: "scripted-embedding",
			input: 0,
		});
		const answer = await Effect.runPromise(
			run(
				asking(
					"Probe.double",
					[agentTool(search, undefined, { approval: false })],
					{ query: "q" },
				),
				"Probe.double:1",
				store,
			).pipe(replaceGateway(embed, scripted)),
		);
		expect(answer).toMatchObject({
			type: "tool_called",
			output: { vector: [0, 0] },
		});
		expect(reached).toBe(0);
	});

	it("reaches a step whose effect waits before its call, run in a fiber of its own under its timeout", async () => {
		const store = memoryStore();
		reached = 0;
		const waits = service({
			name: "waits",
			description: "Waits, then embeds a query.",
			input: Schema.Struct({ query: Schema.String }),
			run: ({ query }) =>
				Effect.sleep("5 millis").pipe(
					Effect.andThen(embed([query])),
					Effect.map(({ vectors }) => vectors[0]),
				),
		});
		const waiting = flow(
			"Probe.waits",
			() =>
				step("waits", inStep(waits, { query: "q" }), { timeout: "1 minute" }),
			{ version: "1", input: Schema.Struct({}) },
		);
		const answer = await Effect.runPromise(
			run(waiting, "Probe.waits:1", store).pipe(
				replaceGateway(embed, scripted),
			),
		);
		expect(answer).toEqual([0, 0]);
		expect(reached).toBe(0);
	});

	it("holds only for the effect it is provided around: after it, and in a run beside it, the real gateway runs", async () => {
		const store = memoryStore();
		reached = 0;
		const [doubled, real] = await Effect.runPromise(
			Effect.all(
				[
					runService(search, { query: "q" }, ADA, store).pipe(
						Effect.delay("1 millis"),
						replaceGateway(embed, scripted),
					),
					runService(search, { query: "q" }, ADA, store).pipe(
						Effect.delay("1 millis"),
					),
				],
				{ concurrency: 2 },
			),
		);
		expect(doubled.vector).toEqual([0, 0]);
		expect(real.vector).toEqual([1, 0]);
		const after = await Effect.runPromise(
			runService(search, { query: "q" }, ADA, store),
		);
		expect(after.vector).toEqual([1, 0]);
		expect(reached).toBe(2);
	});

	it("is told apart from another gateway of the same shape; an inner replacement wins over an outer", async () => {
		const both = service({
			name: "both",
			description: "Embeds through both gateways.",
			input: Schema.Struct({}),
			run: () =>
				Effect.all([embed(["x"]), embedAgain(["x"])]).pipe(
					Effect.map(([one, two]) => [one.vectors[0], two.vectors[0]]),
				),
		});
		const once = await Effect.runPromise(
			runService(both, {}, ADA, memoryStore()).pipe(
				replaceGateway(embed, scripted),
			),
		);
		expect(once).toEqual([
			[0, 0],
			[0, 1],
		]);
		const nested = await Effect.runPromise(
			runService(both, {}, ADA, memoryStore()).pipe(
				replaceGateway(embed, (values) =>
					Effect.succeed({
						vectors: values.map(() => [9, 9]),
						usage: { model: "inner", input: 0, output: 0 },
					}),
				),
				replaceGateway(embed, scripted),
				replaceGateway(embedAgain, scripted),
			),
		);
		expect(nested).toEqual([
			[9, 9],
			[0, 0],
		]);
	});

	it("a double that calls the gateway it replaces reaches the gateway as written, once", async () => {
		reached = 0;
		let spied = 0;
		const answer = await Effect.runPromise(
			runService(search, { query: "q" }, ADA, memoryStore()).pipe(
				replaceGateway(embed, (values) => {
					spied += 1;
					return embed(values);
				}),
				Effect.timeoutOption("1 second"),
			),
		);
		expect(Option.getOrUndefined(answer)?.vector).toEqual([1, 0]);
		expect([spied, reached]).toEqual([1, 1]);
	});

	it("dies on a function no gateway marked, naming it", async () => {
		const words =
			"replaceGateway: the function it was given is no gateway; next: replace a function marked gateway(…), as the service imports it";
		const plain = (values: ReadonlyArray<string>) => scripted(values);
		const exit = await Effect.runPromise(
			Effect.exit(Effect.void.pipe(replaceGateway(plain, scripted))),
		);
		expect(String(Exit.isFailure(exit) ? exit.cause : "")).toContain(words);
		const loaded = repository((id: string) =>
			Effect.map(JournalStore, () => id),
		);
		const marked = await Effect.runPromise(
			Effect.exit(
				Effect.void.pipe(replaceGateway(loaded as never, scripted as never)),
			),
		);
		expect(String(Exit.isFailure(marked) ? marked.cause : "")).toContain(words);
	});
});
