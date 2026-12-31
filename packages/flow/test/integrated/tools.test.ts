import { Effect, Exit, Schema } from "effect";
import pg from "pg";
import { describe, expect, test } from "vitest";
import type { AskAnswer, ModelReply, Store } from "../../src/index.js";
import {
	ask,
	flow,
	offer,
	postgresStore,
	rates,
	replay,
	routed,
	runFlow,
	scriptedModel,
	tool,
	unavailable,
} from "../../src/index.js";
import { flatRate } from "../../src/rate.ts";
import { withTestDatabase } from "../database.ts";
import { loopFlow, meteredFlow, supportFlow } from "../fixtures/flows/tools.ts";

const FLOW = "f:support-1";
const input = { orderId: "o1" };

const onPostgres = (
	use: (store: Store, url: string) => Effect.Effect<void, unknown>,
) =>
	withTestDatabase((url) =>
		Effect.runPromise(
			Effect.scoped(
				Effect.gen(function* () {
					const store = yield* postgresStore(url);
					yield* store.setup;
					yield* use(store, url);
				}),
			),
		),
	);

const toolsOf = () => {
	const runs = { lookup: 0, refund: 0 };
	const lookup = tool({
		name: "lookup",
		description: "Look an order up",
		input: Schema.Struct({ orderId: Schema.String }),
		run: ({ orderId }) =>
			Effect.sync(() => {
				runs.lookup += 1;
				return { order: orderId, status: "shipped" };
			}),
	});
	const refund = tool({
		name: "refund",
		description: "Refund an order",
		input: Schema.Struct({
			orderId: Schema.String,
			amount: Schema.Finite.check(Schema.isGreaterThan(0)),
		}),
		run: ({ amount }) =>
			Effect.sync(() => {
				runs.refund += 1;
				return { refunded: amount };
			}),
	});
	return { runs, lookup, refund };
};

const killing = (inner: Store, at: string, when: "before" | "after"): Store => {
	let armed = true;
	return {
		...inner,
		append: (writes) => {
			const hit =
				armed &&
				writes.some((write) =>
					write.facts.some(
						(fact) =>
							(fact.type === "step_completed" && fact.step === at) ||
							fact.type === at,
					),
				);
			if (!armed) return Effect.die(new Error("killed"));
			if (!hit) return inner.append(writes);
			armed = false;
			return when === "before"
				? Effect.die(new Error(`killed before ${at} lands`))
				: Effect.flatMap(inner.append(writes), () =>
						Effect.die(new Error(`killed after ${at} lands`)),
					);
		},
	};
};

interface Kill {
	readonly at: string;
	readonly when: "before" | "after";
}

const scenario = (
	store: Store,
	id: string,
	script: ReadonlyArray<ModelReply>,
	kill?: Kill,
) =>
	Effect.gen(function* () {
		const { runs, lookup } = toolsOf();
		const model = scriptedModel(script);
		const definition = supportFlow({ model, tools: [lookup] });
		const first = yield* Effect.exit(
			runFlow(definition, {
				store: kill ? killing(store, kill.at, kill.when) : store,
				id,
				input,
				worker: "w1",
			}),
		);
		if (Exit.isFailure(first)) {
			yield* runFlow(definition, { store, id, input, worker: "w2" });
		}
		const rows = yield* store.load(id);
		const live = {
			model: model.calls.length,
			lookup: runs.lookup,
			refund: runs.refund,
		};
		const replayed = yield* replay(definition, { store, id });
		const afterReplay = {
			model: model.calls.length,
			lookup: runs.lookup,
			refund: runs.refund,
		};
		return { first, rows, live, replayed, afterReplay };
	});

const choose: ModelReply = { tool: { name: "lookup", input } };

const CHOSEN_JOURNAL = [
	"flow_started",
	"step_started",
	"step_completed triage",
	"step_started",
	"step_completed triage/lookup",
	"flow_completed",
];

const CHOSEN_KILLED_IN = (step: "triage" | "triage/lookup") =>
	CHOSEN_JOURNAL.flatMap((row, i) =>
		row === "step_started" && CHOSEN_JOURNAL[i + 1] === `step_completed ${step}`
			? [row, row]
			: [row],
	);

const POINTS: ReadonlyArray<{
	readonly label: string;
	readonly kill: Kill;
	readonly script: ReadonlyArray<ModelReply>;
	readonly model: number;
	readonly lookup: number;
	readonly journal: ReadonlyArray<string>;
}> = [
	{
		label: "kill before the choice lands",
		kill: { at: "triage", when: "before" },
		script: [choose, choose],
		model: 2,
		lookup: 1,
		journal: CHOSEN_KILLED_IN("triage"),
	},
	{
		label: "kill after the choice lands",
		kill: { at: "triage", when: "after" },
		script: [choose],
		model: 1,
		lookup: 1,
		journal: CHOSEN_JOURNAL,
	},
	{
		label: "kill before the run lands (the accepted window)",
		kill: { at: "triage/lookup", when: "before" },
		script: [choose],
		model: 1,
		lookup: 2,
		journal: CHOSEN_KILLED_IN("triage/lookup"),
	},
	{
		label: "kill after the run lands",
		kill: { at: "triage/lookup", when: "after" },
		script: [choose],
		model: 1,
		lookup: 1,
		journal: CHOSEN_JOURNAL,
	},
	{
		label: "kill before flow_completed lands",
		kill: { at: "flow_completed", when: "before" },
		script: [choose],
		model: 1,
		lookup: 1,
		journal: CHOSEN_JOURNAL,
	},
];

describe("a chosen tool runs once across a kill, on postgresStore", () => {
	for (const point of POINTS) {
		test(`${point.label}: model ${point.model}, lookup ${point.lookup}, one fact per step, replayed with no call`, () =>
			onPostgres((store) =>
				Effect.gen(function* () {
					const got = yield* scenario(store, FLOW, point.script, point.kill);
					expect(Exit.isFailure(got.first)).toBe(true);
					expect(got.live).toEqual({
						model: point.model,
						lookup: point.lookup,
						refund: 0,
					});
					expect(
						got.rows.map((row) =>
							row.kind === "step_completed"
								? `${row.kind} ${String(row.payload.step)}`
								: row.kind,
						),
					).toEqual(point.journal);
					expect(got.replayed.divergence).toBeUndefined();
					expect(got.afterReplay).toEqual(got.live);
				}),
			));
	}
});

describe("every answer is readable from the rows alone", () => {
	test("model_answered, tool_chosen, tool_called and tool_refused by set and by schema, each refusal with its next, from payload->'result'", () =>
		onPostgres((store, url) =>
			Effect.gen(function* () {
				const flows: ReadonlyArray<readonly [string, ModelReply]> = [
					["f:1-text", { text: "nothing to do" }],
					["f:2-chosen", choose],
					[
						"f:3-not-offered",
						{ tool: { name: "refund", input: { orderId: "o1", amount: 5 } } },
					],
					["f:4-schema", { tool: { name: "lookup", input: { orderId: 7 } } }],
				];
				for (const [id, reply] of flows) {
					const got = yield* scenario(store, id, [reply]);
					expect(Exit.isSuccess(got.first)).toBe(true);
					expect(got.replayed.divergence).toBeUndefined();
					expect(got.afterReplay).toEqual(got.live);
				}
				const rows = yield* Effect.promise(async () => {
					const client = new pg.Client({ connectionString: url });
					await client.connect();
					try {
						return (
							await client.query(
								`SELECT entity_id, kind, payload->>'step' AS step,
									payload->'result'->>'type' AS type,
									payload->'result'->>'name' AS name,
									payload->'result'->>'reason' AS reason,
									payload->'result'->>'next' AS next,
									payload->'result'->>'text' AS text,
									payload->'result'->'input' AS input,
									payload->'result'->'output' AS output
								FROM facts WHERE kind = 'step_completed' ORDER BY entity_id, seq`,
							)
						).rows;
					} finally {
						await client.end();
					}
				});
				expect(rows).toEqual([
					{
						entity_id: "f:1-text",
						kind: "step_completed",
						step: "triage",
						type: "model_answered",
						name: null,
						reason: null,
						next: null,
						text: "nothing to do",
						input: null,
						output: null,
					},
					{
						entity_id: "f:2-chosen",
						kind: "step_completed",
						step: "triage",
						type: "tool_chosen",
						name: "lookup",
						reason: null,
						next: null,
						text: null,
						input: { orderId: "o1" },
						output: null,
					},
					{
						entity_id: "f:2-chosen",
						kind: "step_completed",
						step: "triage/lookup",
						type: "tool_called",
						name: "lookup",
						reason: null,
						next: null,
						text: null,
						input: { orderId: "o1" },
						output: { order: "o1", status: "shipped" },
					},
					{
						entity_id: "f:3-not-offered",
						kind: "step_completed",
						step: "triage",
						type: "tool_refused",
						name: "refund",
						reason: "not offered",
						next: "offered: lookup, describe",
						text: null,
						input: { orderId: "o1", amount: 5 },
						output: null,
					},
					{
						entity_id: "f:4-schema",
						kind: "step_completed",
						step: "triage",
						type: "tool_refused",
						name: "lookup",
						reason: 'Expected string\n  at ["orderId"]',
						next: 'call describe with {"name":"lookup"} for its schema',
						text: null,
						input: { orderId: 7 },
						output: null,
					},
				]);
			}),
		));
});

describe("describe, then the tool, and an unavailable answer, read from the rows alone", () => {
	test("triage/describe records lookup's MCP entry, act runs lookup; count/stock records tool_unavailable with its next; each replayed with no call", () =>
		onPostgres((store, url) =>
			Effect.gen(function* () {
				const described = yield* scenario(store, "f:5-describe", [
					{ tool: { name: "describe", input: { name: "lookup" } } },
					choose,
				]);
				expect(Exit.isSuccess(described.first)).toBe(true);
				expect(described.live).toEqual({ model: 2, lookup: 1, refund: 0 });
				expect(described.replayed.divergence).toBeUndefined();
				expect(described.afterReplay).toEqual(described.live);

				let stocked = 0;
				const stock = tool({
					name: "stock",
					description: "Count an item in the warehouse.",
					input: Schema.Struct({ item: Schema.String }),
					run: () =>
						Effect.sync(() => {
							stocked += 1;
							return unavailable(
								"the warehouse is closed",
								"call lookup for the order's status instead",
							);
						}),
				});
				const { lookup } = toolsOf();
				const model = scriptedModel([
					{ tool: { name: "stock", input: { item: "kettle" } } },
					{ text: "closed; try later" },
				]);
				const definition = offer(
					flow(
						"stock",
						() =>
							Effect.gen(function* () {
								const first = yield* ask("count", model, {
									prompt: "count kettles",
									tools: [stock, lookup],
								});
								return yield* ask("then", model, {
									prompt: `count kettles\n\n${JSON.stringify(first)}`,
									tools: [stock, lookup],
								});
							}),
						{ version: "1", input: Schema.Undefined },
					),
					[stock, lookup],
				);
				yield* runFlow(definition, {
					store,
					id: "f:6-unavailable",
					input: undefined,
					worker: "w1",
				});
				const replayed = yield* replay(definition, {
					store,
					id: "f:6-unavailable",
				});
				expect(replayed.divergence).toBeUndefined();
				expect({ model: model.calls.length, stocked }).toEqual({
					model: 2,
					stocked: 1,
				});
				expect(model.calls[1]?.tools).toEqual(model.calls[0]?.tools);

				const rows = yield* Effect.promise(async () => {
					const client = new pg.Client({ connectionString: url });
					await client.connect();
					try {
						return (
							await client.query(
								`SELECT entity_id, payload->>'step' AS step,
									payload->'result'->>'type' AS type,
									payload->'result'->>'name' AS name,
									payload->'result'->>'reason' AS reason,
									payload->'result'->>'next' AS next,
									payload->'result'->'output' AS output
								FROM facts WHERE kind = 'step_completed' ORDER BY entity_id, seq`,
							)
						).rows;
					} finally {
						await client.end();
					}
				});
				const row = (
					entity_id: string,
					step: string,
					type: string,
					name: string | null,
					rest: {
						readonly reason?: string;
						readonly next?: string;
						readonly output?: unknown;
					} = {},
				) => ({
					entity_id,
					step,
					type,
					name,
					reason: rest.reason ?? null,
					next: rest.next ?? null,
					output: rest.output ?? null,
				});
				expect(rows).toEqual([
					row("f:5-describe", "triage", "tool_chosen", "describe"),
					row("f:5-describe", "triage/describe", "tool_called", "describe", {
						output: {
							name: "lookup",
							description: "Look an order up",
							inputSchema: {
								type: "object",
								properties: { orderId: { type: "string" } },
								required: ["orderId"],
								additionalProperties: true,
							},
						},
					}),
					row("f:5-describe", "act", "tool_chosen", "lookup"),
					row("f:5-describe", "act/lookup", "tool_called", "lookup", {
						output: { order: "o1", status: "shipped" },
					}),
					row("f:6-unavailable", "count", "tool_chosen", "stock"),
					row("f:6-unavailable", "count/stock", "tool_unavailable", "stock", {
						reason: "the warehouse is closed",
						next: "call lookup for the order's status instead",
					}),
					row("f:6-unavailable", "then", "model_answered", null),
				]);
			}),
		));
});

describe("cost and routing on the step, on postgresStore", () => {
	const said = (text: string, model = "scripted") => ({
		text,
		usage: { model, input: 10, output: 5 },
	});
	const COST = {
		model: "scripted",
		reason: "the one model given",
		answered: "scripted",
		at: expect.any(String),
		input: 10,
		output: 5,
		credits: 25,
	};

	const stepRows = (url: string, id: string) =>
		Effect.promise(async () => {
			const client = new pg.Client({ connectionString: url });
			await client.connect();
			try {
				return (
					await client.query(
						`SELECT payload->>'step' AS step, payload ? 'cost' AS has_cost,
							payload->'cost' AS cost, payload->'result' AS result,
							payload->'cost'->>'model' AS model, payload->'cost'->>'reason' AS reason
						FROM facts WHERE entity_id = $1 AND kind = 'step_completed' ORDER BY seq`,
						[id],
					)
				).rows;
			} finally {
				await client.end();
			}
		});

	test("a budget refuses the third ask across a kill after first lands: 2 calls, replayed with no call", () =>
		onPostgres((store, url) =>
			Effect.gen(function* () {
				const id = "f:metered-budget";
				const model = scriptedModel([said("one"), said("two"), said("three")]);
				const definition = meteredFlow({
					model,
					rates: rates({
						scripted: flatRate({ input: 1_000_000, output: 3_000_000 }),
					}),
					budget: 50,
				});
				const first = yield* Effect.exit(
					runFlow(definition, {
						store: killing(store, "first", "after"),
						id,
						input: {},
						worker: "w1",
					}),
				);
				expect(Exit.isFailure(first)).toBe(true);
				yield* runFlow(definition, { store, id, input: {}, worker: "w2" });
				expect(model.calls).toHaveLength(2);
				const refused = {
					type: "ask_refused",
					reason: "budget",
					spent: 50,
					budget: 50,
					next: "the flow has spent 50 of its budget of 50 credits; next: end the flow, or run it under a larger budget",
				};
				const rows = yield* stepRows(url, id);
				expect(
					rows.map((row) => ({
						step: row.step,
						has_cost: row.has_cost,
						cost: row.cost,
					})),
				).toEqual([
					{ step: "first", has_cost: true, cost: COST },
					{ step: "second", has_cost: true, cost: COST },
					{ step: "third", has_cost: false, cost: null },
				]);
				expect(rows[2]?.result).toEqual(refused);
				const all = yield* store.load(id);
				expect(all.at(-1)?.kind).toBe("flow_completed");
				const replayed = yield* replay(definition, { store, id });
				expect(replayed.divergence).toBeUndefined();
				expect(model.calls).toHaveLength(2);
			}),
		));

	test("a routed flow's spend across two models is one number from the rows alone, each choice and its reason on its row", () =>
		onPostgres((store, url) =>
			Effect.gen(function* () {
				const id = "f:metered-routed";
				const cheap = scriptedModel(
					[said("c1", "cheap"), said("c2", "cheap")],
					{
						id: "cheap",
					},
				);
				const strong = scriptedModel([said("s1", "strong")], { id: "strong" });
				const model = routed({
					models: { cheap, strong },
					rule: ({ hint }) =>
						hint.plan === "pro"
							? { model: "strong", reason: "plan pro: the strong model" }
							: { model: "cheap", reason: "plan free: the cheap model" },
				});
				const definition = meteredFlow({
					model,
					rates: rates({
						cheap: flatRate({ input: 1_000_000, output: 3_000_000 }),
						strong: flatRate({ input: 2_000_000, output: 6_000_000 }),
					}),
				});
				const input = {
					plans: { first: "free", second: "pro", third: "free" },
				};
				yield* runFlow(definition, { store, id, input, worker: "w1" });
				const TOTAL = 100;
				const [sum] = yield* Effect.promise(async () => {
					const client = new pg.Client({ connectionString: url });
					await client.connect();
					try {
						return (
							await client.query(
								`SELECT sum((payload->'cost'->>'credits')::numeric) AS credits
								FROM facts WHERE entity_id = $1 AND kind = 'step_completed'`,
								[id],
							)
						).rows;
					} finally {
						await client.end();
					}
				});
				expect(sum).toEqual({ credits: String(TOTAL) });
				const rows = yield* stepRows(url, id);
				expect(
					rows.map((row) => ({
						step: row.step,
						model: row.model,
						reason: row.reason,
					})),
				).toEqual([
					{
						step: "first",
						model: "cheap",
						reason: "plan free: the cheap model",
					},
					{
						step: "second",
						model: "strong",
						reason: "plan pro: the strong model",
					},
					{
						step: "third",
						model: "cheap",
						reason: "plan free: the cheap model",
					},
				]);
				expect(cheap.calls).toHaveLength(2);
				expect(strong.calls).toHaveLength(1);
				const replayed = yield* replay(definition, { store, id });
				expect(replayed.divergence).toBeUndefined();
			}),
		));
});

describe("the agent loop on postgresStore", () => {
	test("refused, describe, the call: ended until in three turns, the five steps' results read from the rows alone, replayed with no call", () =>
		onPostgres((store, url) =>
			Effect.gen(function* () {
				const id = "f:loop-1";
				const { runs, lookup } = toolsOf();
				const model = scriptedModel([
					{ tool: { name: "lookup", input: {} } },
					{ tool: { name: "describe", input: { name: "lookup" } } },
					choose,
				]);
				const definition = loopFlow({
					model,
					tools: [lookup],
					turns: 4,
					until: (answer: AskAnswer) =>
						answer.type === "tool_called" && answer.name !== "describe",
				});
				const result = yield* runFlow(definition, {
					store,
					id,
					input,
					worker: "w1",
				});
				expect(result.ended).toBe("until");
				expect(result.answers).toHaveLength(3);
				expect(model.calls).toHaveLength(3);
				expect(runs.lookup).toBe(1);
				const rows = yield* Effect.promise(async () => {
					const client = new pg.Client({ connectionString: url });
					await client.connect();
					try {
						return (
							await client.query(
								`SELECT payload->>'step' AS step, payload->'result' AS result
								FROM facts WHERE entity_id = $1 AND kind = 'step_completed' ORDER BY seq`,
								[id],
							)
						).rows;
					} finally {
						await client.end();
					}
				});
				const entry = {
					name: "lookup",
					description: "Look an order up",
					inputSchema: {
						type: "object",
						properties: { orderId: { type: "string" } },
						required: ["orderId"],
						additionalProperties: true,
					},
				};
				expect(rows).toEqual([
					{
						step: "turn-1",
						result: {
							type: "tool_refused",
							name: "lookup",
							reason: 'Missing key\n  at ["orderId"]',
							next: 'call describe with {"name":"lookup"} for its schema',
							input: {},
							id: "turn-1/lookup",
						},
					},
					{
						step: "turn-2",
						result: {
							type: "tool_chosen",
							name: "describe",
							input: { name: "lookup" },
							id: "turn-2/describe",
						},
					},
					{
						step: "turn-2/describe",
						result: {
							type: "tool_called",
							name: "describe",
							input: { name: "lookup" },
							output: entry,
							id: "turn-2/describe",
						},
					},
					{
						step: "turn-3",
						result: {
							type: "tool_chosen",
							name: "lookup",
							input,
							id: "turn-3/lookup",
						},
					},
					{
						step: "turn-3/lookup",
						result: {
							type: "tool_called",
							name: "lookup",
							input,
							output: { order: "o1", status: "shipped" },
							id: "turn-3/lookup",
						},
					},
				]);
				const replayed = yield* replay(definition, { store, id });
				expect(replayed.divergence).toBeUndefined();
				expect(model.calls).toHaveLength(3);
				expect(runs.lookup).toBe(1);
			}),
		));
});
