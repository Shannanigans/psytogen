import { Effect, Schema } from "effect";
import pg from "pg";
import { describe, expect, test } from "vitest";
import {
	ask,
	condition,
	ddl,
	type Flow,
	factVersions,
	flow,
	missingCounts,
	offer,
	postgresStore,
	readCondition,
	readFactVersions,
	requiredTables,
	runFlow,
	runWorker,
	scriptedModel,
	started,
	startFlow,
	step,
	type WorkerEvent,
	waitFor,
} from "../../src/index.js";
import { withTestDatabase } from "../database.ts";

const done = flow(
	"Order.fulfil",
	() => step("prepare", Effect.succeed({ result: "ready" })),
	{ version: "1", input: Schema.Struct({}) },
);

const probe = async (url: string) => {
	const client = new pg.Client({ connectionString: url });
	await client.connect();
	try {
		const table = await client.query<{ present: boolean }>(
			"SELECT to_regclass('facts') IS NOT NULL AS present",
		);
		const present = table.rows[0]?.present === true;
		const rows = present
			? Number(
					(await client.query<{ n: string }>("SELECT count(*) AS n FROM facts"))
						.rows[0]?.n,
				)
			: 0;
		const clock = await client.query<{ t: Date }>(
			"SELECT clock_timestamp() AS t",
		);
		return { present, rows, clock: clock.rows[0]?.t.getTime() ?? 0 };
	} finally {
		await client.end();
	}
};

describe("condition on postgresStore", () => {
	test("every instance of the named flows, open or ended, in start order; none of another name; at from the database's clock; nothing written", async () => {
		await withTestDatabase(async (url) => {
			await Effect.runPromise(
				Effect.scoped(
					Effect.gen(function* () {
						const store = yield* postgresStore(url);
						yield* store.setup;
						yield* startFlow(store, {
							flow: done,
							id: "Order.fulfil:1",
							input: {},
						});
						yield* startFlow(store, {
							flow: flow("Order.ship", () => Effect.void, {
								version: "1",
								input: Schema.Struct({}),
							}),
							id: "Order.ship:1",
							input: {},
						});
						yield* startFlow(store, {
							flow: done,
							id: "Order.fulfil:2",
							input: {},
						});
						yield* startFlow(store, {
							flow: flow("Order.approve", () => Effect.void, {
								version: "1",
								input: Schema.Struct({}),
							}),
							id: "Order.approve:1",
							input: {},
						});
						yield* runFlow(done, {
							store,
							id: "Order.fulfil:1",
							input: {},
							worker: "w0",
						});
					}),
				),
			);
			const before = await probe(url);
			const read = await Effect.runPromise(
				Effect.scoped(
					Effect.gen(function* () {
						const store = yield* postgresStore(url);
						return yield* condition(store, ["Order.fulfil", "Order.approve"]);
					}),
				),
			);
			const after = await probe(url);
			expect(read.flows.map((c) => [c.id, c.flow, c.state])).toEqual([
				["Order.fulfil:1", "Order.fulfil", "completed"],
				["Order.fulfil:2", "Order.fulfil", "open"],
				["Order.approve:1", "Order.approve", "open"],
			]);
			expect(read.flows[0]?.worker).toBe("w0");
			const at = Date.parse(read.at);
			expect(read.at).toBe(new Date(at).toISOString());
			expect(Math.abs(after.clock - at)).toBeLessThan(1000);
			expect(after.rows).toBe(before.rows);

			const other = await readCondition(url, ["Order.ship"]);
			expect(other.flows.map((c) => c.id)).toEqual(["Order.ship:1"]);
			expect(await readCondition(url, ["Order.none"])).toMatchObject({
				flows: [],
			});
			expect((await probe(url)).rows).toBe(before.rows);
		});
	});

	test("readCondition never creates the table: on a database without one it fails, and there is still none", async () => {
		await withTestDatabase(async (url) => {
			expect((await probe(url)).present).toBe(false);
			await expect(readCondition(url, ["Order.fulfil"])).rejects.toThrow(
				/instances/,
			);
			expect((await probe(url)).present).toBe(false);
		});
	});

	test("factVersions and readFactVersions: the facts table, made by ddl and seeded by hand, counted by kind then version; nothing written", async () => {
		await withTestDatabase(async (url) => {
			const client = new pg.Client({ connectionString: url });
			await client.connect();
			try {
				for (const statement of ddl(requiredTables.facts)) {
					await client.query(statement);
				}
				const seed: ReadonlyArray<[string, string, number, number]> = [
					["Order-1", "OrderCreated", 1, 1],
					["Order-2", "OrderCreated", 1, 1],
					["Order-3", "OrderCreated", 1, 2],
					["Order-1", "OrderShipped", 2, 1],
					["Order.fulfil:Order-1", "flow_started", 1, 1],
				];
				for (const [entity, kind, seq, version] of seed) {
					await client.query(
						"INSERT INTO facts (entity_id, seq, kind, payload, version) VALUES ($1, $2, $3, $4, $5)",
						[entity, seq, kind, JSON.stringify({ type: kind }), version],
					);
				}
			} finally {
				await client.end();
			}
			const before = await probe(url);
			const counted = await Effect.runPromise(
				Effect.scoped(Effect.flatMap(postgresStore(url), factVersions)),
			);
			const expected = [
				{ kind: "OrderCreated", version: 1, count: 2 },
				{ kind: "OrderCreated", version: 2, count: 1 },
				{ kind: "OrderShipped", version: 1, count: 1 },
				{ kind: "flow_started", version: 1, count: 1 },
			];
			expect(
				[...counted].sort(
					(a, b) =>
						(a.kind < b.kind ? -1 : a.kind > b.kind ? 1 : 0) ||
						a.version - b.version,
				),
			).toEqual(expected);
			const read = await readFactVersions(url);
			expect(
				[...read].sort(
					(a, b) =>
						(a.kind < b.kind ? -1 : a.kind > b.kind ? 1 : 0) ||
						a.version - b.version,
				),
			).toEqual(expected);
			const after = await probe(url);
			expect(after.rows).toBe(before.rows);
			expect(after.rows).toBe(5);
		});
	});
});

describe("what exists on each cell, on postgresStore", () => {
	interface Conversation {
		readonly agent: string;
		readonly delegate?: string;
		readonly parent?: string;
	}
	const P = "Order.triage:c-1";
	const K = `${P}~1`;
	const triage: Flow<Conversation, unknown, unknown> = flow(
		"Order.triage",
		(input) =>
			Effect.gen(function* () {
				yield* step(
					"configure",
					Effect.succeed({
						result: input.agent,
						reads: [`Agent:${input.agent}`],
					}),
				);
				if (input.parent !== undefined) {
					return yield* step("report", Effect.succeed({ result: "told" }));
				}
				const delegate = input.delegate;
				if (delegate !== undefined) {
					yield* step(
						"delegate",
						Effect.gen(function* () {
							yield* started(triage, K, { agent: delegate, parent: P });
							return {
								result: K,
								reads: [`Agent:${input.delegate}`],
							};
						}),
						{ key: 1 },
					);
				}
				return yield* waitFor("message");
			}),
		{
			version: "1",
			input: Schema.Struct({
				agent: Schema.String,
				delegate: Schema.optional(Schema.String),
				parent: Schema.optional(Schema.String),
			}),
			waits: { message: { answer: "flow", payload: Schema.Unknown } },
		},
	);

	test("an agent type's parent and its delegation's child: the parent's cell under its agent with its stages and no parent, the child's naming the parent's step delegate-1 and its own agent, retired by admin-2 after it ran; each agent's journal read on the database; nothing written", async () => {
		await withTestDatabase(async (url) => {
			await Effect.runPromise(
				Effect.scoped(
					Effect.gen(function* () {
						const store = yield* postgresStore(url);
						yield* store.setup;
						yield* store.append([
							{
								entityId: "Agent:sup",
								facts: [{ type: "AgentConfigured", id: "sup", by: "admin-1" }],
							},
						]);
						yield* store.append([
							{
								entityId: "Agent:billing",
								facts: [
									{ type: "AgentConfigured", id: "billing", by: "admin-1" },
								],
							},
						]);
						const input = { agent: "sup", delegate: "billing" };
						yield* startFlow(store, {
							flow: triage,
							id: P,
							input,
						});
						yield* Effect.exit(
							runFlow(triage, { store, id: P, input, worker: "w0" }),
						);
						yield* runFlow(triage, {
							store,
							id: K,
							input: { agent: "billing", parent: P },
							worker: "w0",
						});
						yield* store.append([
							{
								entityId: "Agent:billing",
								facts: [{ type: "AgentRetired", by: "admin-2" }],
							},
						]);
					}),
				),
			);
			const before = await probe(url);
			const read = await readCondition(url, ["Order.triage"]);
			expect((await probe(url)).rows).toBe(before.rows);
			const cell = (id: string) => read.flows.find((c) => c.id === id);
			expect(read.flows.map((c) => c.id)).toEqual([P, K]);
			expect(cell(P)).toMatchObject({
				state: "waiting",
				stages: ["configure", "delegate-1"],
				entity: {
					id: "Agent:sup",
					facts: 1,
					last: { seq: 1, kind: "AgentConfigured", by: "admin-1" },
				},
			});
			expect(cell(P)?.parent).toBeUndefined();
			expect(cell(K)).toMatchObject({
				state: "completed",
				stages: ["configure", "report"],
				parent: { id: P, step: "delegate-1" },
				entity: {
					id: "Agent:billing",
					facts: 2,
					last: { seq: 2, kind: "AgentRetired", by: "admin-2" },
				},
			});
			expect(cell(K)?.entity?.last?.at).toBe(
				new Date(Date.parse(cell(K)?.entity?.last?.at ?? "")).toISOString(),
			);
		});
	});
});

describe("the calls recorded with a missing count, on postgresStore", () => {
	test("three asks run by runWorker, one usage with no input, one negative, one sane: missingCounts answers the first ask's alone, count 1, and the worker told one count-missing, for that step; nothing written by the reading", async () => {
		await withTestDatabase(async (url) => {
			const model = scriptedModel(
				[
					{ text: "a", usage: { model: "m-2", input: Number.NaN, output: 5 } },
					{ text: "b", usage: { model: "m-2", input: -5, output: 2 } },
					{ text: "c", usage: { model: "m-2", input: 3, output: 2 } },
				],
				{ id: "m" },
			);
			const three = offer(
				flow(
					"A.three",
					() =>
						Effect.gen(function* () {
							for (const name of ["first", "second", "third"] as const) {
								yield* ask(name, model, { prompt: name, tools: [] });
							}
						}),
					{ version: "1", input: Schema.Struct({}) },
				),
				[],
			);
			const events: WorkerEvent[] = [];
			const read = await Effect.runPromise(
				Effect.scoped(
					Effect.gen(function* () {
						const store = yield* postgresStore(url);
						yield* store.setup;
						yield* runWorker({
							store,
							worker: "w0",
							flows: [three],
							start: [{ flow: three, id: "A.three:1", input: {} }],
							untilIdle: true,
							interval: "50 millis",
							onEvent: (event) => events.push(event),
						});
						const facts = yield* store.load("A.three:1");
						const before = (yield* store.load("A.three:1")).length;
						const counted = yield* missingCounts(store);
						const after = (yield* store.load("A.three:1")).length;
						return { facts, before, after, counted };
					}),
				),
			);
			expect(read.facts.map((fact) => fact.kind)).toContain("flow_completed");
			const first = read.facts.find(
				(fact) =>
					fact.kind === "step_completed" && fact.payload.step === "first",
			);
			expect(first?.payload.cost).toStrictEqual({
				model: "m",
				reason: "the one model given",
				answered: "m-2",
				at: expect.any(String),
				input: 0,
				output: 5,
				clamped: { input: null, output: 5 },
			});
			expect(read.counted).toStrictEqual({
				calls: [
					{
						flow: "A.three:1",
						step: "first",
						seq: first?.seq,
						model: "m",
						answered: "m-2",
						missing: ["input"],
						answer: "model_answered",
					},
				],
				count: 1,
			});
			expect(read.after).toBe(read.before);
			expect(events.filter((event) => event.type === "count-missing")).toEqual([
				{
					type: "count-missing",
					id: "A.three:1",
					step: "first",
					model: "m",
					missing: ["input"],
				},
			]);
		});
	}, 60_000);
});
