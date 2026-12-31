import { createHash } from "node:crypto";
import { Cause, Duration, Effect, Exit, Fiber, Schema } from "effect";
import { TestClock } from "effect/testing";
import { describe, expect, it } from "vitest";
import { person, sentBy } from "../test/fixtures/callers.ts";
import { cellOf } from "../test/fixtures/cells.ts";
import { loopFlow, supportFlow } from "../test/fixtures/flows/tools.ts";
import { instantIn, withoutInstants } from "../test/fixtures/spent.ts";
import { NO_STEP_TIMEOUT, STEP_TIMEOUT } from "./constants.js";
import type { Caller } from "./door.js";
import { FlowContext, stage } from "./door.js";
import { recordHistory } from "./eval.js";
import type { Flow, StepCost } from "./flow.js";
import {
	DefinitionDiffers,
	flow,
	replay,
	runFlow,
	StepTimedOut,
	signal,
	started,
	step,
	VersionDiffers,
	waitFor,
} from "./flow.js";
import { requestAt, userParty } from "./id.js";
import { memoryStore } from "./memory.js";
import { answerRequest } from "./messages.js";
import { migrate, migration, type Opening } from "./migration.js";
import type { Model, ModelReply, ModelRequest } from "./model.js";
import { routed, SCRIPTED_USAGE, scriptedModel } from "./model.js";
import { flatRate, rates } from "./rate.js";
import { REQUEST_WAIT } from "./request.js";
import { startFlow } from "./runner.js";
import type { Fixed } from "./separators.js";
import { runService, service } from "./service.js";
import type { Fact, Store } from "./store.js";
import type { AnyTool, AskAnswer, AskRequest, CallAnswer } from "./tool.js";
import {
	Answered,
	answered,
	ask,
	askUntil,
	fromLine,
	offer,
	priced,
	runGranted,
	shortLine,
	toMcp,
	tool,
	unavailable,
} from "./tool.js";
import { traceOf } from "./trace.js";

const run = <A, E>(effect: Effect.Effect<A, E, Caller>) =>
	Effect.runPromise(effect.pipe(sentBy()));

const userText = (request: ModelRequest | undefined): string | undefined => {
	const [only, ...rest] = request?.messages ?? [];
	return rest.length === 0 && only?.role === "user" ? only.text : undefined;
};

const refusedTurn = (refused: {
	readonly name: string;
	readonly input: unknown;
	readonly id: string;
	readonly reason: string;
	readonly next: string;
}) => [
	{
		role: "model",
		parts: [
			{
				type: "call",
				id: refused.id,
				name: refused.name,
				input: refused.input,
			},
		],
	},
	{
		role: "tool",
		results: [
			{
				id: refused.id,
				name: refused.name,
				output: { refused: refused.reason, next: refused.next },
			},
		],
	},
];

const FLOW = "f:support-1";
const input = { orderId: "o1" };

const toolsOf = () => {
	const runs = { lookup: 0, refund: 0, stock: 0 };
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
	const stock = tool({
		name: "stock",
		description:
			"Count an item in the warehouse. Answers unavailable while the warehouse is closed.",
		input: Schema.Struct({ item: Schema.String }),
		run: () =>
			Effect.sync(() => {
				runs.stock += 1;
				return unavailable(
					"the warehouse is closed",
					"call lookup for the order's status instead",
				);
			}),
	});
	return { runs, lookup, refund, stock };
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

const TO_BOB: AskRequest = (call) =>
	Effect.succeed({
		for: userParty("ada"),
		may: [userParty("bob")],
		notify: [userParty("bob")],
		why: call.said ?? "",
	});

const grant = (store: Store, request: string) =>
	Effect.runPromise(
		runService(
			service({
				name: "grant",
				description: "Grants a request put to the signed-in person.",
				input: Schema.Struct({ request: Schema.String }),
				run: ({ request }) => answerRequest(request, { granted: true }),
			}),
			{ request },
			person("bob"),
			store,
		),
	);

const requestedIn = (answer: AskAnswer): string | undefined => {
	const calls: ReadonlyArray<AskAnswer | CallAnswer> =
		answer.type === "tools_called" ? answer.calls : [answer];
	const requested = calls.find((call) => call.type === "tool_requested");
	return requested?.type === "tool_requested" ? requested.request : undefined;
};

const granting = <const N>(
	name: string,
	at: Fixed<N>,
	model: Model,
	held: ReadonlyArray<AnyTool>,
) =>
	offer(
		flow(
			name,
			() =>
				Effect.gen(function* () {
					const answer = yield* ask(at, model, {
						prompt: "p",
						tools: held,
						request: TO_BOB,
					});
					const request = requestedIn(answer);
					if (request === undefined) return { answer };
					yield* waitFor(REQUEST_WAIT);
					const ran = yield* runGranted("granted", request, { tools: held });
					return { answer, ran };
				}),
			{
				version: "1",
				input: Schema.Struct({}),
				waits: {
					[REQUEST_WAIT]: {
						answer: "flow",
						payload: Schema.Struct({
							request: Schema.String,
							granted: Schema.Boolean,
						}),
					},
				},
			},
		),
		held,
	);

interface Kill {
	readonly at: string;
	readonly when: "before" | "after";
}

const scenario = async (script: ReadonlyArray<ModelReply>, kill?: Kill) => {
	const { runs, lookup } = toolsOf();
	const model = scriptedModel(script);
	const definition = supportFlow({ model, tools: [lookup] });
	const store = memoryStore();
	const first = await Effect.runPromise(
		Effect.exit(
			runFlow(definition, {
				store: kill ? killing(store, kill.at, kill.when) : store,
				id: FLOW,
				input,
				worker: "w1",
			}),
		),
	);
	const result = Exit.isSuccess(first)
		? first.value
		: await run(runFlow(definition, { store, id: FLOW, input, worker: "w2" }));
	const rows = await run(store.load(FLOW));
	const live = {
		model: model.calls.length,
		lookup: runs.lookup,
		refund: runs.refund,
	};
	const replayed = await run(replay(definition, { store, id: FLOW }));
	const afterReplay = {
		model: model.calls.length,
		lookup: runs.lookup,
		refund: runs.refund,
	};
	return { first, result, rows, live, replayed, afterReplay, model };
};

const journal = (rows: ReadonlyArray<Fact>) =>
	rows.map((row) =>
		row.kind === "step_completed"
			? { kind: row.kind, step: row.payload.step, result: row.payload.result }
			: { kind: row.kind },
	);

const choose: ModelReply = { tool: { name: "lookup", input } };

const chosen = { type: "tool_chosen", name: "lookup", input };
const called = {
	type: "tool_called",
	name: "lookup",
	input,
	output: { order: "o1", status: "shipped" },
};
const chosenAt = (ask: string) => ({ ...chosen, id: `${ask}/lookup` });
const calledAt = (ask: string) => ({ ...called, id: `${ask}/lookup` });
const CHOSEN_JOURNAL = [
	{ kind: "flow_started" },
	{ kind: "step_started" },
	{ kind: "step_completed", step: "triage", result: chosenAt("triage") },
	{ kind: "step_started" },
	{
		kind: "step_completed",
		step: "triage/lookup",
		result: calledAt("triage"),
	},
	{ kind: "flow_completed" },
];

const CHOSEN_KILLED_IN = (step: "triage" | "triage/lookup") =>
	CHOSEN_JOURNAL.flatMap((row, i) =>
		row.kind === "step_started" &&
		CHOSEN_JOURNAL[i + 1]?.kind === "step_completed" &&
		CHOSEN_JOURNAL[i + 1]?.step === step
			? [row, row]
			: [row],
	);

const DESCRIBE_DESCRIPTION =
	'Gives one offered tool\'s full description and input schema, by its name. Call it as {"name": "<tool>"} before calling a tool whose input you do not know.';
const DESCRIBE_LINE = {
	name: "describe",
	description:
		"Gives one offered tool's full description and input schema, by its name.",
};

const SHOWN = {
	messages: [{ role: "user", text: "help with order o1" }],
	tools: [{ name: "lookup", description: "Look an order up" }, DESCRIBE_LINE],
};

const LOOKUP_ENTRY = {
	name: "lookup",
	description: "Look an order up",
	inputSchema: {
		type: "object",
		properties: { orderId: { type: "string" } },
		required: ["orderId"],
		additionalProperties: true,
	},
};

const OFFERED_NEXT = "offered: lookup, describe";

describe("a chosen tool runs once, across a kill at each of five points", () => {
	const points: ReadonlyArray<{
		readonly label: string;
		readonly kill: Kill | undefined;
		readonly script: ReadonlyArray<ModelReply>;
		readonly model: number;
		readonly lookup: number;
		readonly journal: ReadonlyArray<unknown>;
	}> = [
		{
			label: "no kill",
			kill: undefined,
			script: [choose],
			model: 1,
			lookup: 1,
			journal: CHOSEN_JOURNAL,
		},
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
	for (const point of points) {
		it(`${point.label}: model ${point.model}, lookup ${point.lookup}, one fact per step, replayed with no call`, async () => {
			const got = await scenario(point.script, point.kill);
			expect(Exit.isSuccess(got.first)).toBe(point.kill === undefined);
			expect(got.live).toEqual({
				model: point.model,
				lookup: point.lookup,
				refund: 0,
			});
			expect(journal(got.rows)).toEqual(point.journal);
			expect(got.result).toEqual(calledAt("triage"));
			expect(got.model.calls).toEqual(point.script.map(() => SHOWN));
			expect(got.replayed.divergence).toBeUndefined();
			expect(got.afterReplay).toEqual(got.live);
		});
	}
});

describe("the model's answer, and the refusals with their next", () => {
	it("a text answer is model_answered and runs nothing", async () => {
		const got = await scenario([{ text: "nothing to do" }]);
		const answered = { type: "model_answered", text: "nothing to do" };
		expect(journal(got.rows)).toEqual([
			{ kind: "flow_started" },
			{ kind: "step_started" },
			{ kind: "step_completed", step: "triage", result: answered },
			{ kind: "flow_completed" },
		]);
		expect(got.result).toEqual(answered);
		expect(got.live).toEqual({ model: 1, lookup: 0, refund: 0 });
		expect(got.replayed.divergence).toBeUndefined();
		expect(got.afterReplay).toEqual(got.live);
	});

	it("a tool the flow does not offer (refund) is refused, not offered, its next the offered names, and runs nothing", async () => {
		const got = await scenario([
			{ tool: { name: "refund", input: { orderId: "o1", amount: 5 } } },
		]);
		const refused = {
			type: "tool_refused",
			name: "refund",
			reason: "not offered",
			next: OFFERED_NEXT,
			input: { orderId: "o1", amount: 5 },
			id: "triage/refund",
		};
		expect(journal(got.rows)).toEqual([
			{ kind: "flow_started" },
			{ kind: "step_started" },
			{ kind: "step_completed", step: "triage", result: refused },
			{ kind: "flow_completed" },
		]);
		expect(got.result).toEqual(refused);
		expect(got.live).toEqual({ model: 1, lookup: 0, refund: 0 });
		expect(got.model.calls).toEqual([SHOWN]);
		expect(got.replayed.divergence).toBeUndefined();
		expect(got.afterReplay).toEqual(got.live);
	});

	it("a tool nobody named (delete) is refused, not offered, its next the offered names", async () => {
		const got = await scenario([{ tool: { name: "delete", input: {} } }]);
		const refused = {
			type: "tool_refused",
			name: "delete",
			reason: "not offered",
			next: OFFERED_NEXT,
			input: {},
			id: "triage/delete",
		};
		expect(journal(got.rows)).toEqual([
			{ kind: "flow_started" },
			{ kind: "step_started" },
			{ kind: "step_completed", step: "triage", result: refused },
			{ kind: "flow_completed" },
		]);
		expect(got.live).toEqual({ model: 1, lookup: 0, refund: 0 });
		expect(got.replayed.divergence).toBeUndefined();
	});

	it("an input that fails its schema is refused with the schema's message, its next to call describe, and runs nothing", async () => {
		const got = await scenario([
			{ tool: { name: "lookup", input: { orderId: 7 } } },
		]);
		const refused = {
			type: "tool_refused",
			name: "lookup",
			reason: 'Expected string\n  at ["orderId"]',
			next: 'call describe with {"name":"lookup"} for its schema',
			input: { orderId: 7 },
			id: "triage/lookup",
		};
		expect(journal(got.rows)).toEqual([
			{ kind: "flow_started" },
			{ kind: "step_started" },
			{ kind: "step_completed", step: "triage", result: refused },
			{ kind: "flow_completed" },
		]);
		expect(got.result).toEqual(refused);
		expect(got.live).toEqual({ model: 1, lookup: 0, refund: 0 });
		expect(got.replayed.divergence).toBeUndefined();
		expect(got.afterReplay).toEqual(got.live);
	});

	it("an ask in a flow never offered anything shows no tool and refuses every choice, its next saying none is offered", async () => {
		const { runs } = toolsOf();
		const model = scriptedModel([choose]);
		const bare = flow(
			"bare",
			() => ask("triage", model, { prompt: "p", tools: [] }),
			{ version: "1", input: Schema.Undefined },
		);
		const store = memoryStore();
		const result = await run(
			runFlow(bare, { store, id: FLOW, input: undefined, worker: "w1" }),
		);
		expect(result).toEqual({
			type: "tool_refused",
			name: "lookup",
			reason: "not offered",
			next: "offered: (none)",
			input: { orderId: "o1" },
			id: "triage/lookup",
		});
		expect(model.calls).toEqual([
			{ messages: [{ role: "user", text: "p" }], tools: [] },
		]);
		expect(runs.lookup).toBe(0);
	});
});

describe("names first, details on demand", () => {
	it("the short line is the description's first sentence, else its first line, else the whole, never cut at a length", () => {
		expect(
			shortLine("Look an order up. Give its id; the status comes back."),
		).toBe("Look an order up.");
		expect(shortLine("Is it shipped? Ask the carrier.")).toBe("Is it shipped?");
		expect(shortLine("Stop!")).toBe("Stop!");
		expect(shortLine("Version 1.2 of the order\nsecond line.")).toBe(
			"Version 1.2 of the order\nsecond line.",
		);
		expect(shortLine("Version 1.2 of the order\nsecond line")).toBe(
			"Version 1.2 of the order",
		);
		expect(shortLine("Look an order up")).toBe("Look an order up");
		const long = `${"word ".repeat(200)}ends here.`;
		expect(shortLine(long)).toBe(long);
	});

	it("the request lists names and short lines, the full description and schema absent", async () => {
		const { stock } = toolsOf();
		const model = scriptedModel([{ text: "ok" }]);
		const definition = offer(
			flow(
				"shown",
				() => ask("triage", model, { prompt: "p", tools: [stock] }),
				{ version: "1", input: Schema.Undefined },
			),
			[stock],
		);
		await run(
			runFlow(definition, {
				store: memoryStore(),
				id: FLOW,
				input: undefined,
				worker: "w1",
			}),
		);
		expect(model.calls).toEqual([
			{
				messages: [{ role: "user", text: "p" }],
				tools: [
					{ name: "stock", description: "Count an item in the warehouse." },
					DESCRIBE_LINE,
				],
			},
		]);
		for (const listed of model.calls[0]?.tools ?? []) {
			expect(Object.keys(listed)).toEqual(["name", "description"]);
		}
	});

	it("describe answers one tool's MCP entry through the next ask, which chooses the tool: once each, replayed with no call", async () => {
		const got = await scenario([
			{ tool: { name: "describe", input: { name: "lookup" } } },
			choose,
		]);
		const described = {
			type: "tool_called",
			name: "describe",
			input: { name: "lookup" },
			output: LOOKUP_ENTRY,
			id: "triage/describe",
		};
		expect(journal(got.rows)).toEqual([
			{ kind: "flow_started" },
			{ kind: "step_started" },
			{
				kind: "step_completed",
				step: "triage",
				result: {
					type: "tool_chosen",
					name: "describe",
					input: { name: "lookup" },
					id: "triage/describe",
				},
			},
			{ kind: "step_started" },
			{ kind: "step_completed", step: "triage/describe", result: described },
			{ kind: "step_started" },
			{ kind: "step_completed", step: "act", result: chosenAt("act") },
			{ kind: "step_started" },
			{ kind: "step_completed", step: "act/lookup", result: calledAt("act") },
			{ kind: "flow_completed" },
		]);
		expect(got.result).toEqual(calledAt("act"));
		expect(got.live).toEqual({ model: 2, lookup: 1, refund: 0 });
		expect(got.model.calls).toEqual([
			SHOWN,
			{
				messages: [
					{
						role: "user",
						text: `help with order o1\n\ndescribe answered: ${JSON.stringify(LOOKUP_ENTRY)}`,
					},
				],
				tools: SHOWN.tools,
			},
		]);
		expect(got.replayed.divergence).toBeUndefined();
		expect(got.afterReplay).toEqual(got.live);
	});

	it("describe of a name not offered is refused in the choice step, its next the offered names", async () => {
		const got = await scenario([
			{ tool: { name: "describe", input: { name: "refund" } } },
		]);
		const refused = {
			type: "tool_refused",
			name: "describe",
			reason: 'no tool named "refund" is offered',
			next: OFFERED_NEXT,
			input: { name: "refund" },
			id: "triage/describe",
		};
		expect(journal(got.rows)).toEqual([
			{ kind: "flow_started" },
			{ kind: "step_started" },
			{ kind: "step_completed", step: "triage", result: refused },
			{ kind: "flow_completed" },
		]);
		expect(got.result).toEqual(refused);
		expect(got.replayed.divergence).toBeUndefined();
	});

	it("describe given an input failing its schema is refused, its next to call describe for describe's own schema", async () => {
		const got = await scenario([
			{ tool: { name: "describe", input: { name: 7 } } },
		]);
		expect(got.result).toEqual({
			type: "tool_refused",
			name: "describe",
			reason: 'Expected string\n  at ["name"]',
			next: 'call describe with {"name":"describe"} for its schema',
			input: { name: 7 },
			id: "triage/describe",
		});
	});

	it("describe describes itself, its entry under the limit", async () => {
		const got = await scenario([
			{ tool: { name: "describe", input: { name: "describe" } } },
			{ text: "done" },
		]);
		const entry = {
			name: "describe",
			description: DESCRIBE_DESCRIPTION,
			inputSchema: {
				type: "object",
				properties: { name: { type: "string" } },
				required: ["name"],
				additionalProperties: true,
			},
		};
		const step = journal(got.rows).find(
			(row) => "step" in row && row.step === "triage/describe",
		);
		expect(step).toEqual({
			kind: "step_completed",
			step: "triage/describe",
			result: {
				type: "tool_called",
				name: "describe",
				input: { name: "describe" },
				output: entry,
				id: "triage/describe",
			},
		});
		expect(JSON.stringify(entry).length).toBeLessThan(4000);
	});
});

describe("a tool that cannot run now answers unavailable", () => {
	it("is recorded as tool_unavailable with its reason and next, and the tool is still offered on the next ask", async () => {
		const { runs, lookup, stock } = toolsOf();
		const model = scriptedModel([
			{ tool: { name: "stock", input: { item: "kettle" } } },
			choose,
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
		const store = memoryStore();
		const result = await run(
			runFlow(definition, { store, id: FLOW, input: undefined, worker: "w1" }),
		);
		const answered = {
			type: "tool_unavailable",
			name: "stock",
			reason: "the warehouse is closed",
			next: "call lookup for the order's status instead",
			id: "count/stock",
		};
		const rows = await run(store.load(FLOW));
		expect(journal(rows)).toEqual([
			{ kind: "flow_started" },
			{ kind: "step_started" },
			{
				kind: "step_completed",
				step: "count",
				result: {
					type: "tool_chosen",
					name: "stock",
					input: { item: "kettle" },
					id: "count/stock",
				},
			},
			{ kind: "step_started" },
			{ kind: "step_completed", step: "count/stock", result: answered },
			{ kind: "step_started" },
			{ kind: "step_completed", step: "then", result: chosenAt("then") },
			{ kind: "step_started" },
			{ kind: "step_completed", step: "then/lookup", result: calledAt("then") },
			{ kind: "flow_completed" },
		]);
		expect(result).toEqual(calledAt("then"));
		const listing = [
			{ name: "stock", description: "Count an item in the warehouse." },
			{ name: "lookup", description: "Look an order up" },
			DESCRIBE_LINE,
		];
		expect(model.calls.map((call) => call.tools)).toEqual([listing, listing]);
		expect(userText(model.calls[1])).toBe(
			`count kettles\n\n${JSON.stringify({ ...answered, input: { item: "kettle" } })}`,
		);
		expect(runs).toEqual({ lookup: 1, refund: 0, stock: 1 });
		const replayed = await run(replay(definition, { store, id: FLOW }));
		expect(replayed.divergence).toBeUndefined();
		expect(runs).toEqual({ lookup: 1, refund: 0, stock: 1 });
	});

	it("dies on an empty next", () => {
		expect(() => unavailable("the warehouse is closed", "")).toThrow(
			"unavailable: its next is empty; next: say what the model should do instead",
		);
	});
});

describe("the offered set never changes between asks", () => {
	it("two asks of one flow, given the set in different orders, list the same tools in offer's order", async () => {
		const { lookup, refund } = toolsOf();
		const model = scriptedModel([{ text: "a" }, { text: "b" }]);
		const definition = offer(
			flow(
				"twice",
				() =>
					Effect.gen(function* () {
						yield* ask("one", model, { prompt: "p", tools: [lookup, refund] });
						return yield* ask("two", model, {
							prompt: "p",
							tools: [refund, lookup],
						});
					}),
				{ version: "1", input: Schema.Undefined },
			),
			[lookup, refund],
		);
		await run(
			runFlow(definition, {
				store: memoryStore(),
				id: FLOW,
				input: undefined,
				worker: "w1",
			}),
		);
		const listing = [
			{ name: "lookup", description: "Look an order up" },
			{ name: "refund", description: "Refund an order" },
			DESCRIBE_LINE,
		];
		expect(model.calls).toEqual([
			{ messages: [{ role: "user", text: "p" }], tools: listing },
			{ messages: [{ role: "user", text: "p" }], tools: listing },
		]);
	});

	it("an ask holding other tools than the offered set dies, naming both", async () => {
		const { lookup, refund } = toolsOf();
		const model = scriptedModel([{ text: "a" }]);
		const definition = offer(
			flow(
				"subset",
				() => ask("triage", model, { prompt: "p", tools: [lookup] }),
				{ version: "1", input: Schema.Undefined },
			),
			[lookup, refund],
		);
		const exit = await Effect.runPromise(
			Effect.exit(
				runFlow(definition, {
					store: memoryStore(),
					id: FLOW,
					input: undefined,
					worker: "w1",
				}),
			),
		);
		expect(Exit.isFailure(exit)).toBe(true);
		expect(String(Exit.isFailure(exit) && exit.cause)).toContain(
			"ask triage: its tools (lookup) are not the flow's offered set (lookup, refund); next: give the ask the tools given to offer",
		);
		expect(model.calls).toEqual([]);
	});

	it("a second offer on a flow already offered is refused at definition, naming the flow", () => {
		const { lookup, refund } = toolsOf();
		const once = offer(
			flow("support", () => Effect.void, { version: "1", input: Schema.Null }),
			[lookup],
		);
		expect(() => offer(once, [refund])).toThrow(
			"offer support: the flow is already offered its tools (lookup); next: give every tool to its one offer",
		);
	});

	it("an offered tool of its own named describe is refused", () => {
		const own = tool({
			name: "describe",
			description: "Describe",
			input: Schema.Struct({ text: Schema.String }),
			run: () => Effect.succeed("mine"),
		});
		expect(() =>
			offer(
				flow("own", () => Effect.void, { version: "1", input: Schema.Null }),
				[own],
			),
		).toThrow(
			"offer own: describe is the package's tool, offered to every flow; next: give your tool another name",
		);
	});
});

describe("each tool's description and schema under 4000 characters", () => {
	const sized = (size: number) => {
		const base = JSON.stringify(
			toMcp([
				{
					name: "big",
					description: "",
					input: Schema.Struct({ id: Schema.String }),
					run: () => Effect.void,
				},
			])[0],
		).length;
		return {
			name: "big",
			description: "a".repeat(size - base),
			input: Schema.Struct({ id: Schema.String }),
			run: () => Effect.void,
		};
	};

	it("3999 characters is accepted", () => {
		const accepted = tool(sized(3999));
		expect(JSON.stringify(toMcp([accepted])[0]).length).toBe(3999);
	});

	it("4000 characters is refused at tool(), with the count", () => {
		expect(() => tool(sized(4000))).toThrow(
			"tool big: its description and schema are 4000 characters as MCP lists them, and must be under 4000; next: shorten its description or its input",
		);
	});

	it("4321 characters is refused with its own count", () => {
		expect(() => tool(sized(4321))).toThrow(
			"tool big: its description and schema are 4321 characters as MCP lists them",
		);
	});
});

describe("a journal of the earlier shape still replays", () => {
	it("a refusal recorded with no next, and a chosen tool's run, replay with no divergence and no call", async () => {
		const { runs, lookup } = toolsOf();
		const model = scriptedModel([]);
		const definition = supportFlow({ model, tools: [lookup] });
		const store = memoryStore();
		const e6Refused = {
			type: "tool_refused",
			name: "refund",
			reason: "not offered",
		};
		const started = {
			type: "flow_started",
			flow: "support",
			input,
			version: "1",
		};
		const completed = (step: string, result: unknown) => ({
			type: "step_completed",
			step,
			result,
			worker: "w1",
			entities: [],
		});
		await run(
			store.append([
				{
					entityId: "f:e6-refused",
					after: 0,
					facts: [
						started,
						completed("triage", e6Refused),
						{ type: "flow_completed", result: e6Refused },
					],
				},
				{
					entityId: "f:e6-chosen",
					after: 0,
					facts: [
						started,
						completed("triage", chosen),
						completed("triage/lookup", called),
						{ type: "flow_completed", result: called },
					],
				},
			]),
		);
		for (const id of ["f:e6-refused", "f:e6-chosen"]) {
			const replayed = await run(replay(definition, { store, id }));
			expect(replayed.divergence).toBeUndefined();
		}
		expect(model.calls).toEqual([]);
		expect(runs.lookup).toBe(0);
	});
});

describe("toMcp lists exactly the offered set", () => {
	it("is deep-equal to the hand-written list, $defs included", () => {
		const { lookup } = toolsOf();
		const Addr = Schema.Struct({ city: Schema.String }).annotate({
			identifier: "Addr",
		});
		const ship = tool({
			name: "ship",
			description: "Ship an order",
			input: Schema.Struct({ from: Addr, to: Addr }),
			run: () => Effect.succeed("shipped"),
		});
		const offered = supportFlow({
			model: scriptedModel([]),
			tools: [lookup, ship],
		});
		expect(toMcp(offered.tools)).toEqual([
			{
				name: "lookup",
				description: "Look an order up",
				inputSchema: {
					type: "object",
					properties: { orderId: { type: "string" } },
					required: ["orderId"],
					additionalProperties: true,
				},
			},
			{
				name: "ship",
				description: "Ship an order",
				inputSchema: {
					type: "object",
					properties: {
						from: { $ref: "#/$defs/Addr" },
						to: { $ref: "#/$defs/Addr" },
					},
					required: ["from", "to"],
					additionalProperties: true,
					$defs: {
						Addr: {
							type: "object",
							properties: { city: { type: "string" } },
							required: ["city"],
							additionalProperties: true,
						},
					},
				},
			},
		]);
	});

	it("a tool with no argument declares, its input an object with no properties", () => {
		const ping = tool({
			name: "ping",
			description: "Ping the service",
			input: Schema.Struct({}),
			run: () => Effect.succeed("pong"),
		});
		expect(toMcp([ping])).toEqual([
			{
				name: "ping",
				description: "Ping the service",
				inputSchema: {
					type: "object",
					properties: {},
					additionalProperties: true,
				},
			},
		]);
	});

	it("a refund's number is a plain number with its bound", () => {
		const { refund } = toolsOf();
		expect(toMcp([refund])).toEqual([
			{
				name: "refund",
				description: "Refund an order",
				inputSchema: {
					type: "object",
					properties: {
						orderId: { type: "string" },
						amount: { type: "number", exclusiveMinimum: 0 },
					},
					required: ["orderId", "amount"],
					additionalProperties: true,
				},
			},
		]);
	});
});

describe("what dies at definition", () => {
	it("a tool whose input is not an object", () => {
		expect(() =>
			tool({
				name: "echo",
				description: "Echo",
				input: Schema.String,
				run: (text) => Effect.succeed(text),
			}),
		).toThrow('tool echo: its input must describe an object, not "string"');
	});

	it("two tools of one name in an offered set", () => {
		const { lookup } = toolsOf();
		const again = toolsOf().lookup;
		expect(() =>
			offer(
				flow("twice", () => Effect.void, { version: "1", input: Schema.Null }),
				[lookup, again],
			),
		).toThrow("offer twice: two tools named lookup");
	});

	it("a scripted model asked past the end of its script", async () => {
		const model = scriptedModel([{ text: "one" }]);
		const request: ModelRequest = {
			messages: [{ role: "user", text: "p" }],
			tools: [],
		};
		expect(await run(model.call(request))).toEqual({
			text: "one",
			usage: { model: "scripted", input: 0, output: 0 },
		});
		const second = await Effect.runPromise(Effect.exit(model.call(request)));
		expect(Exit.isFailure(second)).toBe(true);
		expect(String(Exit.isFailure(second) && second.cause)).toContain(
			"scriptedModel: call 2 is past the end of a script of 1",
		);
		expect(model.calls).toEqual([request, request]);
	});
});

describe("askUntil: the agent loop", () => {
	const LOOP = "f:loop-1";
	const BASE = "help with order o1";
	const toolRan = (answer: AskAnswer) =>
		answer.type === "tool_called" && answer.name !== "describe";
	const callEmpty: ModelReply = { tool: { name: "lookup", input: {} } };
	const callDescribe: ModelReply = {
		tool: { name: "describe", input: { name: "lookup" } },
	};
	const REFUSED = {
		type: "tool_refused",
		name: "lookup",
		reason: 'Missing key\n  at ["orderId"]',
		next: 'call describe with {"name":"lookup"} for its schema',
		input: {},
		id: "turn-1/lookup",
	};
	const REFUSED_MESSAGES = refusedTurn(REFUSED);
	const DESCRIBED = {
		type: "tool_called",
		name: "describe",
		input: { name: "lookup" },
		output: LOOKUP_ENTRY,
		id: "turn-2/describe",
	};
	const DESCRIBED_MESSAGES = [
		{
			role: "model",
			parts: [
				{
					type: "call",
					id: "turn-2/describe",
					name: "describe",
					input: { name: "lookup" },
				},
			],
		},
		{
			role: "tool",
			results: [
				{ id: "turn-2/describe", name: "describe", output: LOOKUP_ENTRY },
			],
		},
	];

	it("a call refused by its schema, then describe, then the call: ended until in three turns, lookup run once, each prompt carrying the earlier turns, replayed with no call", async () => {
		const { runs, lookup } = toolsOf();
		const model = scriptedModel([callEmpty, callDescribe, choose]);
		const definition = loopFlow({
			model,
			tools: [lookup],
			turns: 4,
			until: toolRan,
		});
		const store = memoryStore();
		const result = await run(
			runFlow(definition, { store, id: LOOP, input, worker: "w1" }),
		);
		expect(result).toEqual({
			answers: [REFUSED, DESCRIBED, calledAt("turn-3")],
			ended: "until",
		});
		expect(runs.lookup).toBe(1);
		expect(model.calls.map((call) => call.messages)).toEqual([
			[{ role: "user", text: BASE }],
			[{ role: "user", text: BASE }, ...REFUSED_MESSAGES],
			[
				{ role: "user", text: BASE },
				...REFUSED_MESSAGES,
				...DESCRIBED_MESSAGES,
			],
		]);
		expect(model.calls.map((call) => call.tools)).toEqual([
			SHOWN.tools,
			SHOWN.tools,
			SHOWN.tools,
		]);
		const rows = await run(store.load(LOOP));
		expect(
			journal(rows)
				.filter((row) => row.kind === "step_completed")
				.map((row) => ("step" in row ? row.step : undefined)),
		).toEqual([
			"turn-1",
			"turn-2",
			"turn-2/describe",
			"turn-3",
			"turn-3/lookup",
		]);
		const replayed = await run(replay(definition, { store, id: LOOP }));
		expect(replayed.divergence).toBeUndefined();
		expect(model.calls).toHaveLength(3);
		expect(runs.lookup).toBe(1);
	});

	it("the default stop: lookup called at turn 1, a text at turn 2; ended until, the second prompt carrying the tool's output", async () => {
		const { runs, lookup } = toolsOf();
		const model = scriptedModel([choose, { text: "shipped" }]);
		const result = await run(
			runFlow(loopFlow({ model, tools: [lookup], turns: 4 }), {
				store: memoryStore(),
				id: LOOP,
				input,
				worker: "w1",
			}),
		);
		expect(result).toEqual({
			answers: [
				calledAt("turn-1"),
				{ type: "model_answered", text: "shipped" },
			],
			ended: "until",
		});
		expect(model.calls[1]?.messages).toEqual([
			{ role: "user", text: BASE },
			{
				role: "model",
				parts: [{ type: "call", id: "turn-1/lookup", name: "lookup", input }],
			},
			{
				role: "tool",
				results: [
					{
						id: "turn-1/lookup",
						name: "lookup",
						output: { order: "o1", status: "shipped" },
					},
				],
			},
		]);
		expect(runs.lookup).toBe(1);
	});

	it("the turn limit: refused twice under turns 2; ended turns, exactly two calls", async () => {
		const { runs, lookup } = toolsOf();
		const refund: ModelReply = {
			tool: { name: "refund", input: { orderId: "o1", amount: 5 } },
		};
		const model = scriptedModel([refund, refund]);
		const result = await run(
			runFlow(loopFlow({ model, tools: [lookup], turns: 2 }), {
				store: memoryStore(),
				id: LOOP,
				input,
				worker: "w1",
			}),
		);
		const refusedAt = (turn: string) => ({
			type: "tool_refused",
			name: "refund",
			reason: "not offered",
			next: OFFERED_NEXT,
			input: { orderId: "o1", amount: 5 },
			id: `${turn}/refund`,
		});
		expect(result).toEqual({
			answers: [refusedAt("turn-1"), refusedAt("turn-2")],
			ended: "turns",
		});
		expect(model.calls).toHaveLength(2);
		expect(model.calls[1]?.messages).toEqual([
			{ role: "user", text: BASE },
			...refusedTurn(refusedAt("turn-1")),
		]);
		expect(runs).toEqual({ lookup: 0, refund: 0, stock: 0 });
	});

	it("a budget refusal ends it: one answer, ask_refused budget, ended refused, no call", async () => {
		const { lookup } = toolsOf();
		const model = scriptedModel([{ text: "never" }]);
		const definition = priced(loopFlow({ model, tools: [lookup], turns: 4 }), {
			rates: rates({ scripted: flatRate({ input: 1, output: 1 }) }),
			budget: 0,
		});
		const result = await run(
			runFlow(definition, {
				store: memoryStore(),
				id: LOOP,
				input,
				worker: "w1",
			}),
		);
		expect(result).toEqual({
			answers: [
				{
					type: "ask_refused",
					reason: "budget",
					spent: 0,
					budget: 0,
					next: "the flow has spent 0 of its budget of 0 credits; next: end the flow, or run it under a larger budget",
				},
			],
			ended: "refused",
		});
		expect(model.calls).toEqual([]);
	});

	it("unavailable continues: stock unavailable at turn 1, a text at turn 2, the second prompt carrying its reason and next", async () => {
		const { runs, lookup, stock } = toolsOf();
		const model = scriptedModel([
			{ tool: { name: "stock", input: { item: "kettle" } } },
			{ text: "closed" },
		]);
		const result = await run(
			runFlow(loopFlow({ model, tools: [lookup, stock], turns: 4 }), {
				store: memoryStore(),
				id: LOOP,
				input,
				worker: "w1",
			}),
		);
		expect(result).toEqual({
			answers: [
				{
					type: "tool_unavailable",
					name: "stock",
					reason: "the warehouse is closed",
					next: "call lookup for the order's status instead",
					id: "turn-1/stock",
					input: { item: "kettle" },
				},
				{ type: "model_answered", text: "closed" },
			],
			ended: "until",
		});
		expect(model.calls[1]?.messages).toEqual([
			{ role: "user", text: BASE },
			{
				role: "model",
				parts: [
					{
						type: "call",
						id: "turn-1/stock",
						name: "stock",
						input: { item: "kettle" },
					},
				],
			},
			{
				role: "tool",
				results: [
					{
						id: "turn-1/stock",
						name: "stock",
						output: {
							unavailable: "the warehouse is closed",
							next: "call lookup for the order's status instead",
						},
					},
				],
			},
		]);
		expect(runs.stock).toBe(1);
	});

	it("a run cut between turns resumes on another worker at turn 2, its prompt from the recorded answer, never asking turn 1 again", async () => {
		const { runs, lookup } = toolsOf();
		let calls = 0;
		const hanging: Model = {
			id: "hanging",
			call: () =>
				Effect.suspend(() => {
					calls += 1;
					return calls === 1
						? Effect.succeed({ ...callEmpty, usage: SCRIPTED_USAGE })
						: Effect.never;
				}),
		};
		const store = memoryStore();
		const cut = await Effect.runPromise(
			Effect.exit(
				Effect.timeout(
					runFlow(
						loopFlow({
							model: hanging,
							tools: [lookup],
							turns: 4,
							until: toolRan,
						}),
						{ store, id: LOOP, input, worker: "w1" },
					),
					"40 millis",
				),
			),
		);
		expect(Exit.isFailure(cut)).toBe(true);
		expect(calls).toBe(2);
		const model = scriptedModel([callDescribe, choose]);
		const result = await run(
			runFlow(loopFlow({ model, tools: [lookup], turns: 4, until: toolRan }), {
				store,
				id: LOOP,
				input,
				worker: "w2",
			}),
		);
		expect(model.calls).toHaveLength(2);
		expect(model.calls[0]?.messages).toEqual([
			{ role: "user", text: BASE },
			...REFUSED_MESSAGES,
		]);
		const rows = await run(store.load(LOOP));
		const named = (kind: string, step: string) =>
			rows.filter((row) => row.kind === kind && row.payload.step === step);
		expect(named("step_completed", "turn-1")).toHaveLength(1);
		expect(named("step_started", "turn-1")).toHaveLength(1);
		expect(named("step_started", "turn-2")).toHaveLength(2);
		expect(result).toEqual({
			answers: [REFUSED, DESCRIBED, calledAt("turn-3")],
			ended: "until",
		});
		expect(runs.lookup).toBe(1);
	});

	for (const turns of [0, 1.5]) {
		it(`turns ${turns} dies naming the loop, flow_started alone recorded`, async () => {
			const { lookup } = toolsOf();
			const model = scriptedModel([]);
			const store = memoryStore();
			const exit = await Effect.runPromise(
				Effect.exit(
					runFlow(loopFlow({ model, tools: [lookup], turns }), {
						store,
						id: LOOP,
						input,
						worker: "w1",
					}),
				),
			);
			expect(Exit.isFailure(exit)).toBe(true);
			expect(String(Exit.isFailure(exit) && exit.cause)).toContain(
				`askUntil turn: turns must be a whole number of at least 1, not ${turns}; next: say the most it may take`,
			);
			const rows = await run(store.load(LOOP));
			expect(rows.map((row) => row.kind)).toEqual(["flow_started"]);
			expect(model.calls).toEqual([]);
		});
	}
});

describe("a flow started from a page", () => {
	const PAGE = "f:page-1";
	const FROM = {
		page: "/orders/:id",
		entity: "o1",
		tools: ["refund", "nothere"],
	};
	const REFUND_LINE = { name: "refund", description: "Refund an order" };
	const LOOKUP_LINE = { name: "lookup", description: "Look an order up" };
	const CUT = [REFUND_LINE, DESCRIBE_LINE];
	const WHOLE = [LOOKUP_LINE, REFUND_LINE, DESCRIBE_LINE];

	const pageFlow = (model: Model, tools: ReturnType<typeof toolsOf>) =>
		offer(
			flow(
				"page",
				() =>
					Effect.gen(function* () {
						const { from } = yield* FlowContext;
						const prompt =
							from === undefined ? "help" : `${fromLine(from)}\n\nhelp`;
						const held = [tools.lookup, tools.refund];
						const one = yield* ask("one", model, { prompt, tools: held });
						const two = yield* ask("two", model, { prompt, tools: held });
						return { one, two, from: from ?? null };
					}),
				{ version: "1", input: Schema.Struct({}) },
			),
			[tools.lookup, tools.refund],
		);

	it("started from a page naming refund and an unknown name, both asks list refund, describe, in offer's order; replayed with no call", async () => {
		const tools = toolsOf();
		const model = scriptedModel([{ text: "a" }, { text: "b" }]);
		const store = memoryStore();
		expect(
			await run(
				startFlow(store, {
					flow: pageFlow(model, tools),
					id: PAGE,
					input: {},
					from: FROM,
				}),
			),
		).toBe(true);
		const result = await run(
			runFlow(pageFlow(model, tools), {
				store,
				id: PAGE,
				input: {} as never,
				worker: "w1",
			}),
		);
		expect(model.calls.map((call) => call.tools)).toEqual([CUT, CUT]);
		expect(userText(model.calls[0])).toBe(
			"The person is looking at /orders/:id, entity o1.\n\nhelp",
		);
		expect(result.from).toEqual(FROM);
		expect(
			await run(replay(pageFlow(model, tools), { store, id: PAGE })),
		).toEqual({ id: PAGE, divergence: undefined });
		expect(model.calls).toHaveLength(2);
	});

	it("without from, the whole set and no line", async () => {
		const tools = toolsOf();
		const model = scriptedModel([{ text: "a" }, { text: "b" }]);
		const store = memoryStore();
		await run(
			startFlow(store, { flow: pageFlow(model, tools), id: PAGE, input: {} }),
		);
		const result = await run(
			runFlow(pageFlow(model, tools), {
				store,
				id: PAGE,
				input: {} as never,
				worker: "w1",
			}),
		);
		expect(model.calls.map((call) => call.tools)).toEqual([WHOLE, WHOLE]);
		expect(userText(model.calls[0])).toBe("help");
		expect(result.from).toBeNull();
	});

	it("tools: [] is the whole set; runFlow's from on a new id is recorded", async () => {
		const tools = toolsOf();
		const model = scriptedModel([{ text: "a" }, { text: "b" }]);
		const store = memoryStore();
		await run(
			runFlow(pageFlow(model, tools), {
				store,
				id: PAGE,
				input: {} as never,
				worker: "w1",
				from: { page: "/", tools: [] },
			}),
		);
		const rows = await run(store.load(PAGE));
		expect(rows[0]?.payload.from).toEqual({ page: "/", tools: [] });
		expect(model.calls.map((call) => call.tools)).toEqual([WHOLE, WHOLE]);
		expect(userText(model.calls[0])).toBe(
			"The person is looking at /.\n\nhelp",
		);
	});

	it("a tool the flow offers and the page does not is refused, not offered, its next the cut", async () => {
		const tools = toolsOf();
		const model = scriptedModel([
			{ tool: { name: "lookup", input } },
			{ tool: { name: "describe", input: { name: "lookup" } } },
		]);
		const store = memoryStore();
		await run(
			startFlow(store, {
				flow: pageFlow(model, tools),
				id: PAGE,
				input: {},
				from: FROM,
			}),
		);
		const result = await run(
			runFlow(pageFlow(model, tools), {
				store,
				id: PAGE,
				input: {} as never,
				worker: "w1",
			}),
		);
		expect(result.one).toEqual({
			type: "tool_refused",
			name: "lookup",
			reason: "not offered",
			next: "offered: refund, describe",
			input,
			id: "one/lookup",
		});
		expect(result.two).toEqual({
			type: "tool_refused",
			name: "describe",
			reason: 'no tool named "lookup" is offered',
			next: "offered: refund, describe",
			input: { name: "lookup" },
			id: "two/describe",
		});
		expect(tools.runs.lookup).toBe(0);
	});

	it("cut between the asks and resumed with another from given, the recorded cut holds", async () => {
		const tools = toolsOf();
		let calls = 0;
		const seen: Array<unknown> = [];
		const hanging: Model = {
			id: "hanging",
			call: (request) =>
				Effect.suspend(() => {
					calls += 1;
					seen.push(request.tools);
					return calls === 1
						? Effect.succeed({ text: "a", usage: SCRIPTED_USAGE })
						: Effect.never;
				}),
		};
		const store = memoryStore();
		await run(
			startFlow(store, {
				flow: pageFlow(hanging, tools),
				id: PAGE,
				input: {},
				from: FROM,
			}),
		);
		const cut = await Effect.runPromise(
			Effect.exit(
				Effect.timeout(
					runFlow(pageFlow(hanging, tools), {
						store,
						id: PAGE,
						input: {} as never,
						worker: "w1",
					}),
					"40 millis",
				),
			),
		);
		expect(Exit.isFailure(cut)).toBe(true);
		expect(seen).toEqual([CUT, CUT]);
		const refund = { orderId: "o1", amount: 5 };
		const model = scriptedModel([{ tool: { name: "refund", input: refund } }]);
		const result = await run(
			runFlow(pageFlow(model, tools), {
				store,
				id: PAGE,
				input: {} as never,
				worker: "w2",
				from: { page: "/other", tools: ["lookup"] },
			}),
		);
		expect(model.calls.map((call) => call.tools)).toEqual([CUT]);
		expect(result.two).toEqual({
			type: "tool_called",
			name: "refund",
			input: refund,
			output: { refunded: 5 },
			id: "two/refund",
		});
		expect(result.from).toEqual(FROM);
		expect(tools.runs.refund).toBe(1);
		expect(
			await run(replay(pageFlow(model, tools), { store, id: PAGE })),
		).toEqual({ id: PAGE, divergence: undefined });
	});

	it("fromLine names the page, and the entity when given, never the tools", () => {
		expect(fromLine(FROM)).toBe(
			"The person is looking at /orders/:id, entity o1.",
		);
		expect(fromLine({ page: "/" })).toBe("The person is looking at /.");
	});
});

describe("a flow's asks cut on the server, beside the page", () => {
	const CUT_ID = "f:cut-1";
	const REFUND_LINE = { name: "refund", description: "Refund an order" };
	const LOOKUP_LINE = { name: "lookup", description: "Look an order up" };
	const WHOLE = [LOOKUP_LINE, REFUND_LINE, DESCRIBE_LINE];
	const ALONE = [DESCRIBE_LINE];
	const refund = { orderId: "o1", amount: 5 };

	const cutFlow = (model: Model, tools: ReturnType<typeof toolsOf>) =>
		offer(
			flow(
				"page",
				() =>
					Effect.gen(function* () {
						const held = [tools.lookup, tools.refund];
						const one = yield* ask("one", model, {
							prompt: "help",
							tools: held,
						});
						const two = yield* ask("two", model, {
							prompt: "help",
							tools: held,
						});
						return { one, two };
					}),
				{ version: "1", input: Schema.Struct({}) },
			),
			[tools.lookup, tools.refund],
		);

	const listedOn = async (
		store: Store,
		options: { cut?: ReadonlyArray<string> } = {},
	) => {
		const model = scriptedModel([{ text: "a" }, { text: "b" }]);
		await run(
			runFlow(cutFlow(model, toolsOf()), {
				store,
				id: CUT_ID,
				input: {} as never,
				worker: "w1",
				...options,
			}),
		);
		return model.calls.map((call) => call.tools);
	};

	it("the server's cut ['lookup'] and the client's ['refund']: describe alone, refund refused and never run; a cut name not offered changes nothing; a cut inside from is not read", async () => {
		const tools = toolsOf();
		const model = scriptedModel([
			{ tool: { name: "refund", input: refund } },
			{ tool: { name: "describe", input: { name: "refund" } } },
		]);
		const store = memoryStore();
		const from = { page: "/orders/:id", tools: ["refund"] };
		await run(
			startFlow(store, {
				flow: cutFlow(model, tools),
				id: CUT_ID,
				input: {},
				from,
				cut: ["lookup"],
			}),
		);
		const result = await run(
			runFlow(cutFlow(model, tools), {
				store,
				id: CUT_ID,
				input: {} as never,
				worker: "w1",
			}),
		);
		expect(model.calls.map((call) => call.tools)).toEqual([ALONE, ALONE]);
		expect(result.one).toEqual({
			type: "tool_refused",
			name: "refund",
			reason: "not offered",
			next: "offered: describe",
			input: refund,
			id: "one/refund",
		});
		expect(result.two).toEqual({
			type: "tool_refused",
			name: "describe",
			reason: 'no tool named "refund" is offered',
			next: "offered: describe",
			input: { name: "refund" },
			id: "two/describe",
		});
		expect(tools.runs.refund).toBe(0);
		expect(JSON.stringify((await run(store.load(CUT_ID)))[0]?.payload)).toBe(
			'{"type":"flow_started","flow":"page","input":{},"version":"1","from":{"page":"/orders/:id","tools":["refund"]},"cut":["lookup"]}',
		);
		const wide = memoryStore();
		await run(
			startFlow(wide, {
				flow: cutFlow(model, toolsOf()),
				id: CUT_ID,
				input: {},
				cut: ["lookup", "nothere", "describe"],
			}),
		);
		expect(await listedOn(wide)).toEqual([
			[LOOKUP_LINE, DESCRIBE_LINE],
			[LOOKUP_LINE, DESCRIBE_LINE],
		]);
		const inside = memoryStore();
		const smuggled = { page: "/", tools: ["refund"], cut: ["lookup"] };
		await run(
			startFlow(inside, {
				flow: cutFlow(model, toolsOf()),
				id: CUT_ID,
				input: {},
				from: smuggled,
			}),
		);
		expect(await listedOn(inside)).toEqual([
			[REFUND_LINE, DESCRIBE_LINE],
			[REFUND_LINE, DESCRIBE_LINE],
		]);
		expect(
			Object.hasOwn((await run(inside.load(CUT_ID)))[0]?.payload ?? {}, "cut"),
		).toBe(false);
	});

	it("a recorded cut [] offers describe alone, with the page's names and without; runFlow's cut on a new id is recorded; a malformed cut narrows to describe alone", async () => {
		for (const tools of [["refund"], []]) {
			const store = memoryStore();
			await run(
				startFlow(store, {
					flow: cutFlow(scriptedModel([]), toolsOf()),
					id: CUT_ID,
					input: {},
					from: { page: "/", tools },
					cut: [],
				}),
			);
			expect(await listedOn(store)).toEqual([ALONE, ALONE]);
		}
		const fresh = memoryStore();
		expect(await listedOn(fresh, { cut: [] })).toEqual([ALONE, ALONE]);
		expect(JSON.stringify((await run(fresh.load(CUT_ID)))[0]?.payload)).toBe(
			'{"type":"flow_started","flow":"page","input":{},"version":"1","cut":[]}',
		);
		for (const cut of ["lookup", null, { lookup: true }]) {
			const store = memoryStore();
			await run(
				store.append([
					{
						entityId: CUT_ID,
						facts: [
							{
								type: "flow_started",
								flow: "page",
								input: {},
								version: "1",
								cut,
							},
						],
						after: 0,
					},
				]),
			);
			expect(await listedOn(store), JSON.stringify(cut)).toEqual([
				ALONE,
				ALONE,
			]);
		}
	});

	it("no cut: from.tools [] still lists every tool, and the first fact, byte for byte, holds from and no cut, by startFlow and by runFlow, cut undefined spelled out or not", async () => {
		const from = { page: "/", tools: [] };
		const TODAY =
			'{"type":"flow_started","flow":"page","input":{},"version":"1","from":{"page":"/","tools":[]}}';
		const starts: ReadonlyArray<(store: Store) => Promise<unknown>> = [
			(store) =>
				run(
					startFlow(store, {
						flow: cutFlow(scriptedModel([]), toolsOf()),
						id: CUT_ID,
						input: {},
						from,
					}),
				),
			(store) =>
				run(
					startFlow(store, {
						flow: cutFlow(scriptedModel([]), toolsOf()),
						id: CUT_ID,
						input: {},
						from,
						cut: undefined,
					}),
				),
		];
		for (const start of starts) {
			const store = memoryStore();
			await start(store);
			expect(await listedOn(store)).toEqual([WHOLE, WHOLE]);
			expect(JSON.stringify((await run(store.load(CUT_ID)))[0]?.payload)).toBe(
				TODAY,
			);
		}
		for (const options of [{}, { cut: undefined }]) {
			const store = memoryStore();
			const model = scriptedModel([{ text: "a" }, { text: "b" }]);
			await run(
				runFlow(cutFlow(model, toolsOf()), {
					store,
					id: CUT_ID,
					input: {} as never,
					worker: "w1",
					from,
					...options,
				}),
			);
			expect(model.calls.map((call) => call.tools)).toEqual([WHOLE, WHOLE]);
			expect(JSON.stringify((await run(store.load(CUT_ID)))[0]?.payload)).toBe(
				TODAY,
			);
		}
	});

	it("cut between the asks and resumed by another worker given another cut and another from, the recorded cut holds; replayed clean with no call; the replay reads the recorded cut", async () => {
		const tools = toolsOf();
		let calls = 0;
		const seen: Array<unknown> = [];
		const hanging: Model = {
			id: "hanging",
			call: (request) =>
				Effect.suspend(() => {
					calls += 1;
					seen.push(request.tools);
					return calls === 1
						? Effect.succeed({ text: "a", usage: SCRIPTED_USAGE })
						: Effect.never;
				}),
		};
		const store = memoryStore();
		await run(
			startFlow(store, {
				flow: cutFlow(hanging, tools),
				id: CUT_ID,
				input: {},
				cut: ["refund"],
			}),
		);
		const narrowed = [REFUND_LINE, DESCRIBE_LINE];
		const cut = await Effect.runPromise(
			Effect.exit(
				Effect.timeout(
					runFlow(cutFlow(hanging, tools), {
						store,
						id: CUT_ID,
						input: {} as never,
						worker: "w1",
					}),
					"40 millis",
				),
			),
		);
		expect(Exit.isFailure(cut)).toBe(true);
		expect(seen).toEqual([narrowed, narrowed]);
		const model = scriptedModel([{ tool: { name: "refund", input: refund } }]);
		const result = await run(
			runFlow(cutFlow(model, tools), {
				store,
				id: CUT_ID,
				input: {} as never,
				worker: "w2",
				from: { page: "/other", tools: ["lookup"] },
				cut: ["lookup", "refund"],
			}),
		);
		expect(model.calls.map((call) => call.tools)).toEqual([narrowed]);
		expect(result.two).toEqual({
			type: "tool_called",
			name: "refund",
			input: refund,
			output: { refunded: 5 },
			id: "two/refund",
		});
		expect(tools.runs.refund).toBe(1);
		expect(
			await run(replay(cutFlow(model, tools), { store, id: CUT_ID })),
		).toEqual({ id: CUT_ID, divergence: undefined });
		expect(model.calls).toHaveLength(1);
		const rows = await run(store.load(CUT_ID));
		const edited = async (upTo: number) => {
			const copy = memoryStore();
			await run(
				copy.append([
					{
						entityId: CUT_ID,
						facts: rows
							.slice(0, upTo)
							.map((row, i) =>
								i === 0 ? { ...row.payload, cut: ["lookup"] } : row.payload,
							),
						after: 0,
					},
				]),
			);
			return copy;
		};
		expect(
			await run(
				replay(cutFlow(model, tools), {
					store: await edited(rows.length),
					id: CUT_ID,
				}),
			),
		).toEqual({ id: CUT_ID, divergence: undefined });
		const choice = rows.findIndex(
			(row) => row.kind === "step_completed" && row.payload.step === "two",
		);
		expect(
			await run(
				replay(cutFlow(model, tools), {
					store: await edited(choice + 1),
					id: CUT_ID,
				}),
			),
		).toEqual({
			id: CUT_ID,
			divergence:
				"the body failed: the definition no longer honours a recorded choice (two: refund, not offered); next: run the definition the choice was recorded under, then signal retry",
		});
		expect(model.calls).toHaveLength(1);
		expect(tools.runs.refund).toBe(1);
	});

	it("a child a parent's step starts with started(…, { cut: ['lookup'] }) lists lookup and describe alone at both asks, cut its own key; with no cut, the whole set and startFlow's bytes, then parent", async () => {
		const startedOn = async (options: { cut?: ReadonlyArray<string> }) => {
			const store = memoryStore();
			const child = cutFlow(scriptedModel([]), toolsOf());
			const parent = flow(
				"parent",
				() =>
					step(
						"spawn",
						Effect.gen(function* () {
							yield* started(child, CUT_ID, {}, options);
							return { result: CUT_ID };
						}),
					),
				{ version: "1", input: Schema.Undefined },
			);
			await run(
				runFlow(parent, {
					store,
					id: "parent:cut",
					input: undefined,
					worker: "w0",
				}),
			);
			return store;
		};
		const first = async (store: Store) =>
			JSON.stringify((await run(store.load(CUT_ID)))[0]?.payload);
		const cut = await startedOn({ cut: ["lookup"] });
		expect(await first(cut)).toBe(
			'{"type":"flow_started","flow":"page","input":{},"version":"1","cut":["lookup"],"parent":"parent:cut"}',
		);
		expect(await listedOn(cut)).toEqual([
			[LOOKUP_LINE, DESCRIBE_LINE],
			[LOOKUP_LINE, DESCRIBE_LINE],
		]);
		const whole = await startedOn({});
		const bare = memoryStore();
		await run(
			startFlow(bare, {
				flow: cutFlow(scriptedModel([]), toolsOf()),
				id: CUT_ID,
				input: {},
			}),
		);
		expect(await first(whole)).toBe(
			JSON.stringify({
				...(await run(bare.load(CUT_ID)))[0]?.payload,
				parent: "parent:cut",
			}),
		);
		expect(await first(whole)).toBe(
			'{"type":"flow_started","flow":"page","input":{},"version":"1","parent":"parent:cut"}',
		);
		expect(await listedOn(whole)).toEqual([WHOLE, WHOLE]);
	});
});

describe("an offered flow keeps its version", () => {
	it("offer keeps the flow's version: a start through runFlow, or through startFlow given the offered version, records it; a run of another version fails VersionDiffers, writing nothing; priced keeps it; a flow declaring version 1 offered keeps it (a flow with none cannot be made)", async () => {
		const NAME = "P.offered";
		const waits = {
			go: { answer: "anyone" as const, payload: Schema.Unknown },
		};
		const body = () =>
			Effect.gen(function* () {
				const a = yield* step("A", Effect.succeed({ result: "a" }));
				yield* waitFor("go");
				return a;
			});
		const two = offer(
			flow(NAME, body, {
				waits,
				version: "2",
				input: Schema.Null,
			}),
			[],
		);
		const one = offer(
			flow(NAME, body, {
				waits,
				version: "1",
				input: Schema.Null,
			}),
			[],
		);
		expect(two.version).toBe("2");
		const store = memoryStore();
		const id = `${NAME}:1`;
		const runOf = (definition: typeof two) =>
			run(
				Effect.result(
					runFlow(definition, { store, id, input: null as never, worker: "w" }),
				),
			);
		expect(await runOf(two)).toMatchObject({
			_tag: "Failure",
			failure: { _tag: "Waiting" },
		});
		const started = {
			type: "flow_started",
			flow: NAME,
			input: null,
			version: "2",
		};
		expect((await run(store.load(id)))[0]?.payload).toEqual(started);
		await run(
			startFlow(store, {
				flow: two,
				id: `${NAME}:2`,
				input: null,
			}),
		);
		expect((await run(store.load(`${NAME}:2`)))[0]?.payload).toEqual(started);
		await run(signal(store, two, id, "go", null));
		const before = await run(store.load(id));
		const resumed = await runOf(one);
		const failure = resumed._tag === "Failure" ? resumed.failure : undefined;
		expect(failure).toBeInstanceOf(VersionDiffers);
		expect(failure).toMatchObject({ id, recorded: "2", running: "1" });
		expect(await run(store.load(id))).toEqual(before);
		expect(await runOf(two)).toMatchObject({ _tag: "Success", success: "a" });
		const rated = priced(
			offer(
				flow(NAME, body, {
					waits,
					version: "2",
					input: Schema.Null,
				}),
				[],
			),
			{
				rates: rates({ scripted: flatRate({ input: 1, output: 1 }) }),
			},
		);
		expect(rated.version).toBe("2");
		expect(
			offer(
				flow(NAME, body, {
					version: "1",
					input: Schema.Null,
					waits,
				}),
				[],
			).version,
		).toBe("1");
	});

	it("offer and priced keep a flow's moves, so an offered and priced version 2 moves an instance version 1 recorded into its next segment at 2", async () => {
		const NAME = "P.moving";
		const waits = {
			go: { answer: "anyone" as const, payload: Schema.Unknown },
		};
		const body = (input: { readonly carried: unknown }) =>
			Effect.gen(function* () {
				yield* waitFor("go");
				return input;
			});
		const migrations = {
			"1": migration({
				transform: (opening: Opening<unknown>) => ({
					...opening,
					input: { carried: opening.input },
				}),
			}),
		};
		const offered = offer(
			flow(NAME, body, {
				waits,
				version: "2",
				input: Schema.Struct({ carried: Schema.Unknown }),
				migrations,
			}),
			[],
		);
		const rated = priced(offered, {
			rates: rates({ scripted: flatRate({ input: 1, output: 1 }) }),
		});
		expect(Object.keys(offered.migrations ?? {})).toEqual(["1"]);
		expect(rated.migrations).toBe(offered.migrations);
		const store = memoryStore();
		const id = `${NAME}:1`;
		await run(
			startFlow(store, {
				flow: flow(NAME, () => waitFor("go"), {
					waits,
					version: "1",
					input: Schema.Struct({ n: Schema.Number }),
				}),
				id,
				input: { n: 1 },
			}),
		);
		expect(await run(migrate(store, rated, id, { apply: true }))).toMatchObject(
			{
				next: `${id}#2`,
				applied: true,
			},
		);
		expect((await run(store.load(`${id}#2`)))[0]?.payload).toMatchObject({
			flow: NAME,
			input: { carried: { n: 1 } },
			version: "2",
		});
	});
});

describe("a tool that needs a person's approval", () => {
	const APPROVE_ID = "f:approve-1";
	const order = { orderId: "o1", amount: 5 };
	const chooseRefund: ModelReply = { tool: { name: "refund", input: order } };
	const CHOSEN = (ask: string) => ({
		type: "tool_chosen",
		name: "refund",
		input: order,
		id: `${ask}/refund`,
		approval: true,
	});
	const markedOf = () => {
		const tools = toolsOf();
		return { ...tools, refund: tool({ ...tools.refund, approval: true }) };
	};
	const approveFlow = (model: Model, tools: ReturnType<typeof toolsOf>) => {
		const held = [tools.lookup, tools.refund];
		return offer(
			flow(
				"approve",
				() =>
					ask("act", model, {
						prompt: "refund o1",
						tools: held,
						request: TO_BOB,
					}),
				{ version: "1", input: Schema.Struct({}) },
			),
			held,
		);
	};
	const payloads = (rows: ReadonlyArray<Fact>) =>
		rows.map((row) => ({ kind: row.kind, payload: row.payload }));

	it("a marked tool's choice is recorded as tool_chosen, and its run step act/refund opens a request in place of running it, answering tool_requested; the model is shown what it is shown unmarked; the replay is clean; tool() refuses an approval other than true or false", async () => {
		const tools = markedOf();
		const model = scriptedModel([chooseRefund]);
		const store = memoryStore();
		const definition = approveFlow(model, tools);
		const result = await run(
			runFlow(definition, { store, id: APPROVE_ID, input: {}, worker: "w1" }),
		);
		const requested = {
			type: "tool_requested",
			name: "refund",
			input: order,
			id: "act/refund",
			request: requestAt(APPROVE_ID, "act/refund"),
			notified: ["user:bob"],
		};
		expect(result).toEqual(requested);
		expect(tools.runs.refund).toBe(0);
		expect(journal(await run(store.load(APPROVE_ID)))).toEqual([
			{ kind: "flow_started" },
			{ kind: "step_started" },
			{ kind: "step_completed", step: "act", result: CHOSEN("act") },
			{ kind: "step_started" },
			{ kind: "step_completed", step: "act/refund", result: requested },
			{ kind: "flow_completed" },
		]);
		const unmarked = scriptedModel([{ text: "done" }]);
		await run(
			runFlow(approveFlow(unmarked, toolsOf()), {
				store: memoryStore(),
				id: APPROVE_ID,
				input: {},
				worker: "w1",
			}),
		);
		expect(model.calls).toEqual(unmarked.calls);
		expect(await run(replay(definition, { store, id: APPROVE_ID }))).toEqual({
			id: APPROVE_ID,
			divergence: undefined,
		});
		expect([model.calls.length, tools.runs.refund]).toEqual([1, 0]);
		expect(tool({ ...toolsOf().refund, approval: false }).approval).toBe(false);
		expect(() =>
			tool({ ...toolsOf().refund, approval: "yes" as unknown as boolean }),
		).toThrow(
			'tool refund: its approval must be true, false or absent, not "yes"; next: true for a person to approve each call, false to write on its own, or none',
		);
	});

	it("false recorded, its write landing whatever the definition says; tool() refuses another value", async () => {
		const writing = (approval: boolean | undefined) =>
			tool({
				name: "write",
				description: "Writes a note.",
				input: Schema.Struct({ id: Schema.String }),
				...(approval === undefined ? {} : { approval }),
				run: ({ id }) =>
					Effect.gen(function* () {
						yield* stage({
							entityId: `Note:${id}`,
							facts: [{ type: "Noted" }],
							after: 0,
						});
						return { id };
					}),
			});
		const marked = writing(false);
		const offered = [marked];
		const asking = (tools: ReadonlyArray<typeof marked>) =>
			offer(
				flow(
					"Probe.false",
					() =>
						ask(
							"a",
							scriptedModel([{ tool: { name: "write", input: { id: "n" } } }]),
							{ prompt: "p", tools },
						),
					{ version: "1", input: Schema.Struct({}) },
				),
				tools,
			);
		const store = memoryStore();
		const id = "Probe.false:1";
		let armed = true;
		const killed: Store = {
			...store,
			append: (batch, options) => {
				const hit =
					armed &&
					batch.some((write) =>
						write.facts.some(
							(fact) =>
								fact.type === "step_completed" && fact.step === "a/write",
						),
					);
				if (!hit) return store.append(batch, options);
				armed = false;
				return Effect.die(new Error("killed before a/write lands"));
			},
		};
		const first = await Effect.runPromise(
			Effect.exit(
				runFlow(asking(offered), {
					store: killed,
					id,
					input: {},
					worker: "w",
				}),
			),
		);
		expect(Exit.isFailure(first)).toBe(true);
		expect(await run(store.load("Note:n"))).toEqual([]);
		const choice = (await run(store.load(id))).find(
			(row) => row.kind === "step_completed" && row.payload.step === "a",
		);
		expect(choice?.payload.result).toMatchObject({
			type: "tool_chosen",
			approval: false,
		});
		const plain = writing(undefined);
		expect(plain.approval).toBeUndefined();
		expect(
			await run(
				runFlow(asking([plain]), { store, id, input: {}, worker: "w2" }),
			),
		).toMatchObject({ type: "tool_called", output: { id: "n" } });
		expect(await run(store.load("Note:n"))).toHaveLength(1);
		expect(() =>
			tool({ ...marked, approval: "yes" as unknown as boolean }),
		).toThrow(
			'tool write: its approval must be true, false or absent, not "yes"; next: true for a person to approve each call, false to write on its own, or none',
		);
	});

	it("an unmarked tool's journal, held here fact by fact and byte for byte: kinds, steps, results, workers, entities, cost", async () => {
		const { rows } = await scenario([choose]);
		const AT = instantIn(rows);
		const TODAY = [
			{
				kind: "flow_started",
				payload: { type: "flow_started", flow: "support", input, version: "1" },
			},
			{
				kind: "step_started",
				payload: { type: "step_started", step: "triage", worker: "w1" },
			},
			{
				kind: "step_completed",
				payload: {
					type: "step_completed",
					step: "triage",
					result: chosenAt("triage"),
					worker: "w1",
					entities: [],
					cost: {
						model: "scripted",
						reason: "the one model given",
						answered: "scripted",
						at: AT,
						input: SCRIPTED_USAGE.input,
						output: SCRIPTED_USAGE.output,
					},
				},
			},
			{
				kind: "step_started",
				payload: { type: "step_started", step: "triage/lookup", worker: "w1" },
			},
			{
				kind: "step_completed",
				payload: {
					type: "step_completed",
					step: "triage/lookup",
					result: calledAt("triage"),
					worker: "w1",
					entities: [],
				},
			},
			{
				kind: "flow_completed",
				payload: {
					type: "flow_completed",
					result: calledAt("triage"),
					worker: "w1",
				},
			},
		];
		expect(payloads(rows)).toEqual(TODAY);
		expect(payloads(rows).map((fact) => JSON.stringify(fact))).toEqual(
			TODAY.map((fact) => JSON.stringify(fact)),
		);
	});
});

describe("the request: instructions and messages", () => {
	it("an ask's instructions and its prompt as one user message reach the model, on every turn of askUntil and to a routed rule; none given, no instructions key", async () => {
		const model = scriptedModel([
			{ text: "a" },
			{ text: "b" },
			{ text: "c" },
			{ text: "d" },
		]);
		const ruled: Array<unknown> = [];
		const chooser = routed({
			models: { scripted: model },
			rule: (request) => {
				ruled.push(request);
				return { model: "scripted", reason: "the test's" };
			},
		});
		const definition = flow(
			"instructed",
			() =>
				Effect.gen(function* () {
					yield* askUntil("loop", model, {
						instructions: "Be brief.",
						prompt: "p",
						tools: [],
						turns: 2,
						until: () => false,
					});
					yield* ask("kind", chooser, {
						instructions: "Be kind.",
						prompt: "q",
						tools: [],
					});
					yield* ask("plain", chooser, {
						instructions: undefined,
						prompt: "r",
						tools: [],
					});
				}),
			{ version: "1", input: Schema.Undefined },
		);
		await run(
			runFlow(definition, {
				store: memoryStore(),
				id: FLOW,
				input: undefined,
				worker: "w1",
			}),
		);
		const user = (text: string) => [{ role: "user", text }];
		expect(model.calls).toEqual([
			{ instructions: "Be brief.", messages: user("p"), tools: [] },
			{
				instructions: "Be brief.",
				messages: [
					...user("p"),
					{ role: "model", parts: [{ type: "text", text: "a" }] },
				],
				tools: [],
			},
			{ instructions: "Be kind.", messages: user("q"), tools: [] },
			{ messages: user("r"), tools: [] },
		]);
		expect(Object.keys(model.calls[3] ?? {})).toEqual(["messages", "tools"]);
		expect(ruled).toEqual([
			{
				ask: "kind",
				instructions: "Be kind.",
				messages: user("q"),
				tools: [],
				hint: {},
			},
			{ ask: "plain", messages: user("r"), tools: [], hint: {} },
		]);
		expect(Object.keys(ruled[1] ?? {}).sort()).toEqual([
			"ask",
			"hint",
			"messages",
			"tools",
		]);
	});
});

describe("several calls in one reply", () => {
	const lookups = (
		...calls: ReadonlyArray<readonly [string, string | undefined]>
	): ModelReply => ({
		tools: calls.map(([orderId, id]) => ({
			name: "lookup",
			input: { orderId },
			...(id === undefined ? {} : { id }),
		})),
	});
	const lookedUp = (orderId: string, id: string) => ({
		type: "tool_called",
		name: "lookup",
		input: { orderId },
		output: { order: orderId, status: "shipped" },
		id,
	});
	const stepsOf = (rows: ReadonlyArray<Fact>) =>
		rows
			.filter((row) => row.kind === "step_completed")
			.map((row) => row.payload.step);

	it("two calls of one reply run as <ask>/<tool>#1 and #2 in the reply's order, each recorded with its call's id; the steps are named by position, never by the provider's ids", async () => {
		for (const [a, b] of [
			["fc-7a", "fc-7b"],
			["zz-1", "zz-2"],
		] as const) {
			const got = await scenario([lookups(["o2", a], ["o1", b])]);
			expect(stepsOf(got.rows)).toEqual([
				"triage",
				"triage/lookup#1",
				"triage/lookup#2",
			]);
			expect(JSON.stringify(got.rows[2]?.payload.result)).toBe(
				`{"type":"tools_chosen","calls":[{"name":"lookup","input":{"orderId":"o2"},"id":"${a}"},{"name":"lookup","input":{"orderId":"o1"},"id":"${b}"}]}`,
			);
			expect(got.rows[4]?.payload.result).toEqual(lookedUp("o2", a));
			expect(JSON.stringify(got.rows[6]?.payload.result)).toBe(
				`{"type":"tool_called","name":"lookup","input":{"orderId":"o1"},"output":{"order":"o1","status":"shipped"},"id":"${b}"}`,
			);
			expect(got.result).toEqual({
				type: "tools_called",
				calls: [lookedUp("o2", a), lookedUp("o1", b)],
			});
			expect(got.live).toEqual({ model: 1, lookup: 2, refund: 0 });
			expect(got.replayed.divergence).toBeUndefined();
			expect(got.afterReplay).toEqual(got.live);
		}
	});

	it("among several calls, a call not offered and one failing its schema are recorded with their reasons and next and never run; the others run at their own positions; a reply all of whose calls are refused runs nothing", async () => {
		const got = await scenario([
			{
				tools: [
					{ name: "lookup", input: { orderId: "o1" }, id: "c1" },
					{ name: "refund", input: { orderId: "o1", amount: 5 }, id: "c2" },
					{ name: "lookup", input: { orderId: 7 }, id: "c3" },
					{ name: "lookup", input: { orderId: "o2" } },
				],
			},
		]);
		const notOffered = { reason: "not offered", next: OFFERED_NEXT };
		const badSchema = {
			reason: 'Expected string\n  at ["orderId"]',
			next: 'call describe with {"name":"lookup"} for its schema',
		};
		expect(got.rows[2]?.payload.result).toEqual({
			type: "tools_chosen",
			calls: [
				{ name: "lookup", input: { orderId: "o1" }, id: "c1" },
				{
					name: "refund",
					input: { orderId: "o1", amount: 5 },
					id: "c2",
					refused: notOffered.reason,
					next: notOffered.next,
				},
				{
					name: "lookup",
					input: { orderId: 7 },
					id: "c3",
					refused: badSchema.reason,
					next: badSchema.next,
				},
				{ name: "lookup", input: { orderId: "o2" }, id: "triage/lookup#4" },
			],
		});
		expect(stepsOf(got.rows)).toEqual([
			"triage",
			"triage/lookup#1",
			"triage/lookup#4",
		]);
		expect(got.result).toEqual({
			type: "tools_called",
			calls: [
				lookedUp("o1", "c1"),
				{
					type: "tool_refused",
					name: "refund",
					...notOffered,
					input: { orderId: "o1", amount: 5 },
					id: "c2",
				},
				{
					type: "tool_refused",
					name: "lookup",
					...badSchema,
					input: { orderId: 7 },
					id: "c3",
				},
				lookedUp("o2", "triage/lookup#4"),
			],
		});
		expect(got.live).toEqual({ model: 1, lookup: 2, refund: 0 });
		expect(got.replayed.divergence).toBeUndefined();
		expect(got.afterReplay).toEqual(got.live);
		const none = await scenario([
			{
				tools: [
					{ name: "refund", input: { orderId: "o1", amount: 5 }, id: "d1" },
					{ name: "delete", input: {}, id: "d2" },
				],
			},
		]);
		expect(stepsOf(none.rows)).toEqual(["triage"]);
		expect(none.result).toEqual({
			type: "tools_called",
			calls: [
				{
					type: "tool_refused",
					name: "refund",
					...notOffered,
					input: { orderId: "o1", amount: 5 },
					id: "d1",
				},
				{
					type: "tool_refused",
					name: "delete",
					...notOffered,
					input: {},
					id: "d2",
				},
			],
		});
		expect(none.live).toEqual({ model: 1, lookup: 0, refund: 0 });
	});

	it("two calls with no ids are given <ask>/<tool>#<k>; a kill after the first run lands resumes at the second, the first never run again; the replay by position is clean, with no call and no run", async () => {
		const got = await scenario(
			[lookups(["o1", undefined], ["o2", undefined])],
			{
				at: "triage/lookup#1",
				when: "after",
			},
		);
		expect(Exit.isSuccess(got.first)).toBe(false);
		expect(journal(got.rows)).toEqual([
			{ kind: "flow_started" },
			{ kind: "step_started" },
			{
				kind: "step_completed",
				step: "triage",
				result: {
					type: "tools_chosen",
					calls: [
						{ name: "lookup", input: { orderId: "o1" }, id: "triage/lookup#1" },
						{ name: "lookup", input: { orderId: "o2" }, id: "triage/lookup#2" },
					],
				},
			},
			{ kind: "step_started" },
			{
				kind: "step_completed",
				step: "triage/lookup#1",
				result: lookedUp("o1", "triage/lookup#1"),
			},
			{ kind: "step_started" },
			{
				kind: "step_completed",
				step: "triage/lookup#2",
				result: lookedUp("o2", "triage/lookup#2"),
			},
			{ kind: "flow_completed" },
		]);
		expect(got.live).toEqual({ model: 1, lookup: 2, refund: 0 });
		expect(got.replayed.divergence).toBeUndefined();
		expect(got.afterReplay).toEqual(got.live);
	});

	it("askUntil's next request holds, for a turn of three calls, one model message of every call with its id and provider in the reply's order, refused calls included, then one tool message of every result by id", async () => {
		const { runs, lookup, stock } = toolsOf();
		const signed = { google: { thoughtSignature: "SIG-1" } };
		const model = scriptedModel([
			{
				tools: [
					{ name: "lookup", input, id: "c1", provider: signed },
					{ name: "stock", input: { item: "kettle" }, id: "c2" },
					{ name: "refund", input: { orderId: "o1", amount: 5 }, id: "c3" },
				],
			},
			{ text: "o1 has shipped" },
		]);
		const result = await run(
			runFlow(loopFlow({ model, tools: [lookup, stock], turns: 3 }), {
				store: memoryStore(),
				id: "f:loop-13",
				input,
				worker: "w1",
			}),
		);
		const unavailableOf = {
			unavailable: "the warehouse is closed",
			next: "call lookup for the order's status instead",
		};
		const refusedOf = {
			refused: "not offered",
			next: "offered: lookup, stock, describe",
		};
		expect(model.calls[1]?.messages).toEqual([
			{ role: "user", text: "help with order o1" },
			{
				role: "model",
				parts: [
					{
						type: "call",
						id: "c1",
						name: "lookup",
						input,
						provider: signed,
					},
					{ type: "call", id: "c2", name: "stock", input: { item: "kettle" } },
					{
						type: "call",
						id: "c3",
						name: "refund",
						input: { orderId: "o1", amount: 5 },
					},
				],
			},
			{
				role: "tool",
				results: [
					{
						id: "c1",
						name: "lookup",
						output: { order: "o1", status: "shipped" },
					},
					{ id: "c2", name: "stock", output: unavailableOf },
					{ id: "c3", name: "refund", output: refusedOf },
				],
			},
		]);
		expect(result.answers[0]).toEqual({
			type: "tools_called",
			calls: [
				{ ...called, id: "c1", provider: signed },
				{
					type: "tool_unavailable",
					name: "stock",
					reason: unavailableOf.unavailable,
					next: unavailableOf.next,
					id: "c2",
					input: { item: "kettle" },
				},
				{
					type: "tool_refused",
					name: "refund",
					reason: refusedOf.refused,
					next: refusedOf.next,
					input: { orderId: "o1", amount: 5 },
					id: "c3",
				},
			],
		});
		expect(runs).toEqual({ lookup: 1, refund: 0, stock: 1 });
	});

	it("a call of several naming a marked tool and refused by its schema opens no request: the others run at once as <ask>/<tool>#<k>, nobody asked", async () => {
		const plain = toolsOf();
		const tools = {
			...plain,
			refund: tool({ ...plain.refund, approval: true }),
		};
		const held = [tools.lookup, tools.refund];
		const asked: Array<string> = [];
		const definition = offer(
			flow(
				"approve",
				() =>
					ask(
						"act",
						scriptedModel([
							{
								tools: [
									{ name: "lookup", input, id: "m1" },
									{ name: "refund", input: { orderId: "o1" }, id: "m2" },
								],
							},
						]),
						{
							prompt: "refund o1",
							tools: held,
							request: (call) => {
								asked.push(call.name);
								return TO_BOB(call);
							},
						},
					),
				{ version: "1", input: Schema.Struct({}) },
			),
			held,
		);
		const store = memoryStore();
		const result = await run(
			runFlow(definition, {
				store,
				id: "f:approve-15",
				input: {},
				worker: "w1",
			}),
		);
		expect(result).toEqual({
			type: "tools_called",
			calls: [
				{ ...called, id: "m1" },
				{
					type: "tool_refused",
					name: "refund",
					reason: 'Missing key\n  at ["amount"]',
					next: 'call describe with {"name":"refund"} for its schema',
					input: { orderId: "o1" },
					id: "m2",
				},
			],
		});
		expect(stepsOf(await run(store.load("f:approve-15")))).toEqual([
			"act",
			"act/lookup#1",
		]);
		expect(asked).toEqual([]);
		expect(tools.runs).toEqual({ lookup: 1, refund: 0, stock: 0 });
	});
});

describe("full schemas beside names first", () => {
	const FULL_ID = "f:full-1";
	const STOCK_DESCRIPTION =
		"Count an item in the warehouse. Answers unavailable while the warehouse is closed.";

	const fullFlow = (
		model: Model,
		tools: ReturnType<typeof toolsOf>,
		options?: Parameters<typeof offer>[2],
	) => {
		const held = [tools.lookup, tools.refund, tools.stock];
		return offer(
			flow("full", () => ask("triage", model, { prompt: "p", tools: held }), {
				version: "1",
				input: Schema.Undefined,
			}),
			held,
			options,
		);
	};

	it("a full listing carries each tool's toMcp entry, its whole description and its JSON Schema, and no describe, which is refused as not offered; the page's names and the cut narrow it, cut [] listing nothing; the definition keeps its listing; offer refuses another listing", async () => {
		const tools = toolsOf();
		const model = scriptedModel([
			{ tool: { name: "describe", input: { name: "lookup" } } },
		]);
		const definition = fullFlow(model, tools, { listing: "full" });
		expect(definition.listing).toBe("full");
		const result = await run(
			runFlow(definition, {
				store: memoryStore(),
				id: FULL_ID,
				input: undefined,
				worker: "w1",
			}),
		);
		const FULL = toMcp([tools.lookup, tools.refund, tools.stock]);
		expect(model.calls).toEqual([
			{ messages: [{ role: "user", text: "p" }], tools: FULL },
		]);
		const listed = model.calls[0]?.tools ?? [];
		expect(listed.map((each) => each.name)).toEqual([
			"lookup",
			"refund",
			"stock",
		]);
		expect(listed[0]).toEqual(LOOKUP_ENTRY);
		expect(listed[2]?.description).toBe(STOCK_DESCRIPTION);
		for (const each of listed) {
			expect(Object.keys(each)).toEqual(["name", "description", "inputSchema"]);
		}
		expect(result).toEqual({
			type: "tool_refused",
			name: "describe",
			reason: "not offered",
			next: "offered: lookup, refund, stock",
			input: { name: "lookup" },
			id: "triage/describe",
		});
		expect(tools.runs).toEqual({ lookup: 0, refund: 0, stock: 0 });
		const listedUnder = async (options: {
			readonly from?: { readonly page: string; readonly tools: Array<string> };
			readonly cut?: ReadonlyArray<string>;
		}) => {
			const asked = scriptedModel([{ text: "ok" }]);
			await run(
				runFlow(fullFlow(asked, tools, { listing: "full" }), {
					store: memoryStore(),
					id: FULL_ID,
					input: undefined,
					worker: "w1",
					...options,
				}),
			);
			return asked.calls.map((call) => call.tools);
		};
		expect(
			await listedUnder({
				from: { page: "/", tools: ["stock", "refund"] },
				cut: ["lookup", "stock"],
			}),
		).toEqual([toMcp([tools.stock])]);
		expect(await listedUnder({ cut: [] })).toEqual([[]]);
		expect(await listedUnder({})).toEqual([FULL]);
		const bare = scriptedModel([{ text: "ok" }]);
		await run(
			runFlow(
				offer(
					flow("bare", () => ask("triage", bare, { prompt: "p", tools: [] }), {
						version: "1",
						input: Schema.Undefined,
					}),
					[],
					{ listing: "full" },
				),
				{ store: memoryStore(), id: FULL_ID, input: undefined, worker: "w1" },
			),
		);
		expect(bare.calls).toEqual([
			{ messages: [{ role: "user", text: "p" }], tools: [] },
		]);
		expect(() =>
			offer(
				flow("full", () => Effect.void, { version: "1", input: Schema.Null }),
				[],
				{
					listing: "Full" as never,
				},
			),
		).toThrow(
			'offer full: its listing must be "names" or "full", not "Full"; next: leave it out to list names first, or give "full"',
		);
	});

	it("unset, the listing is names first: one request, byte for byte, from offer(flow, tools) and from the same given {}, { listing: undefined } or { listing: 'names' }; a schema refusal's next still names describe; no listing key unless one is given; offer(flow, []) still lists describe alone", async () => {
		const TODAY =
			'{"messages":[{"role":"user","text":"p"}],"tools":[{"name":"lookup","description":"Look an order up"},{"name":"refund","description":"Refund an order"},{"name":"stock","description":"Count an item in the warehouse."},{"name":"describe","description":"Gives one offered tool\'s full description and input schema, by its name."}]}';
		const REFUSED =
			'{"type":"tool_refused","name":"lookup","reason":"Expected string\\n  at [\\"orderId\\"]","next":"call describe with {\\"name\\":\\"lookup\\"} for its schema","input":{"orderId":7},"id":"triage/lookup"}';
		const forms: ReadonlyArray<Parameters<typeof offer>[2] | "none"> = [
			"none",
			{},
			{ listing: undefined },
			{ listing: "names" },
		];
		const journals: Array<string> = [];
		for (const form of forms) {
			const tools = toolsOf();
			const model = scriptedModel([
				{ tool: { name: "lookup", input: { orderId: 7 } } },
			]);
			const definition =
				form === "none" ? fullFlow(model, tools) : fullFlow(model, tools, form);
			if (form === "none" || form?.listing === undefined) {
				expect("listing" in definition).toBe(false);
			}
			const store = memoryStore();
			const result = await run(
				runFlow(definition, {
					store,
					id: FULL_ID,
					input: undefined,
					worker: "w1",
				}),
			);
			expect(model.calls.map((call) => JSON.stringify(call))).toEqual([TODAY]);
			expect(JSON.stringify(result)).toBe(REFUSED);
			expect(tools.runs).toEqual({ lookup: 0, refund: 0, stock: 0 });
			journals.push(
				withoutInstants(
					JSON.stringify(
						(await run(store.load(FULL_ID))).map((fact) => fact.payload),
					),
				),
			);
		}
		expect(new Set(journals).size).toBe(1);
		const empty = scriptedModel([{ text: "ok" }]);
		await run(
			runFlow(
				offer(
					flow(
						"empty",
						() => ask("triage", empty, { prompt: "p", tools: [] }),
						{ version: "1", input: Schema.Undefined },
					),
					[],
				),
				{ store: memoryStore(), id: FULL_ID, input: undefined, worker: "w1" },
			),
		);
		expect(empty.calls.map((call) => JSON.stringify(call))).toEqual([
			'{"messages":[{"role":"user","text":"p"}],"tools":[{"name":"describe","description":"Gives one offered tool\'s full description and input schema, by its name."}]}',
		]);
	});

	it("a choice against a full listing is decoded as before: a bad input refused with the schema's message and a next naming the listed schema, never run, alone and among several; a good input run once; the replay clean with no call and no run", async () => {
		const tools = toolsOf();
		const model = scriptedModel([
			{ tool: { name: "refund", input: { orderId: 7, amount: 5 } } },
			{
				tools: [
					{ name: "lookup", input: { orderId: 7 } },
					{ name: "lookup", input: { orderId: "o1" } },
				],
			},
			{ tool: { name: "refund", input: { orderId: "o1", amount: 5 } } },
		]);
		const held = [tools.lookup, tools.refund, tools.stock];
		const definition = offer(
			flow(
				"full",
				() =>
					Effect.gen(function* () {
						const one = yield* ask("one", model, { prompt: "p", tools: held });
						const two = yield* ask("two", model, { prompt: "p", tools: held });
						const three = yield* ask("three", model, {
							prompt: "p",
							tools: held,
						});
						return { one, two, three };
					}),
				{ version: "1", input: Schema.Undefined },
			),
			held,
			{ listing: "full" },
		);
		const store = memoryStore();
		const result = await run(
			runFlow(definition, {
				store,
				id: FULL_ID,
				input: undefined,
				worker: "w1",
			}),
		);
		const reason = 'Expected string\n  at ["orderId"]';
		expect(result).toEqual({
			one: {
				type: "tool_refused",
				name: "refund",
				reason,
				next: "call refund again with an input its listed schema admits",
				input: { orderId: 7, amount: 5 },
				id: "one/refund",
			},
			two: {
				type: "tools_called",
				calls: [
					{
						type: "tool_refused",
						name: "lookup",
						reason,
						next: "call lookup again with an input its listed schema admits",
						input: { orderId: 7 },
						id: "two/lookup#1",
					},
					{
						type: "tool_called",
						name: "lookup",
						input: { orderId: "o1" },
						output: { order: "o1", status: "shipped" },
						id: "two/lookup#2",
					},
				],
			},
			three: {
				type: "tool_called",
				name: "refund",
				input: { orderId: "o1", amount: 5 },
				output: { refunded: 5 },
				id: "three/refund",
			},
		});
		const rows = await run(store.load(FULL_ID));
		expect(
			rows.flatMap((row) =>
				row.kind === "step_completed" ? [row.payload.step] : [],
			),
		).toEqual(["one", "two", "two/lookup#2", "three", "three/refund"]);
		expect(tools.runs).toEqual({ lookup: 1, refund: 1, stock: 0 });
		expect(model.calls).toHaveLength(3);
		for (const call of model.calls) {
			expect(call.tools).toEqual(
				toMcp([tools.lookup, tools.refund, tools.stock]),
			);
		}
		const replayed = await run(replay(definition, { store, id: FULL_ID }));
		expect(replayed.divergence).toBeUndefined();
		expect(model.calls).toHaveLength(3);
		expect(tools.runs).toEqual({ lookup: 1, refund: 1, stock: 0 });
	});
});

describe("the journal records what happened", () => {
	const order = { orderId: "o1", amount: 5 };
	const chooseRefund: ModelReply = { tool: { name: "refund", input: order } };
	const marking = (...marked: ReadonlyArray<"lookup" | "refund">) => {
		const tools = toolsOf();
		return {
			...tools,
			lookup: marked.includes("lookup")
				? tool({ ...tools.lookup, approval: true })
				: tools.lookup,
			refund: marked.includes("refund")
				? tool({ ...tools.refund, approval: true })
				: tools.refund,
		};
	};
	const requesting = (model: Model, held: ReadonlyArray<AnyTool>) =>
		granting("requesting", "act", model, held);
	const kindsOf = async (store: Store, id: string) =>
		(await run(store.load(id))).map((row) => row.kind);
	const exitOf = <A, E>(
		definition: Flow<object, A, E>,
		store: Store,
		id: string,
		worker = "w1",
	) =>
		Effect.runPromise(
			Effect.exit(runFlow(definition, { store, id, input: {}, worker })),
		);
	const failureOf = (exit: Exit.Exit<unknown, unknown>): unknown =>
		Exit.isFailure(exit) ? Cause.squash(exit.cause) : undefined;
	const resultOf = (rows: ReadonlyArray<Fact>, name: string) =>
		rows.find(
			(row) => row.kind === "step_completed" && row.payload.step === name,
		)?.payload.result;
	const stepNames = (rows: ReadonlyArray<Fact>) =>
		rows
			.filter((row) => row.kind === "step_completed")
			.map((row) => row.payload.step);
	const differs = (ask: string, name: string, reason: string) =>
		`the definition no longer honours a recorded choice (${ask}: ${name}, ${reason}); next: run the definition the choice was recorded under, then signal retry`;
	const REFUND_CALLED = {
		type: "tool_called",
		name: "refund",
		input: order,
		output: { refunded: 5 },
		id: "act/refund",
	};

	it("the mark is recorded on the choice and the record honoured both ways: a marked refund's tool_chosen records approval: true, last; cut before its run and resumed under the mark removed, its run step opens the request, refund never run, the replay clean, and given no request there the resume dies DefinitionDiffers, reason no request, while a run step that recorded its request answers from its fact; the reverse, a mark added under a choice recorded without one, runs refund once, ask answering tool_called and no request opened", async () => {
		const id = "f:journal-1";
		const store = memoryStore();
		const marked = marking("refund");
		await exitOf(
			requesting(scriptedModel([chooseRefund]), [marked.lookup, marked.refund]),
			killing(store, "act", "after"),
			id,
		);
		expect(JSON.stringify(resultOf(await run(store.load(id)), "act"))).toBe(
			'{"type":"tool_chosen","name":"refund","input":{"orderId":"o1","amount":5},"id":"act/refund","approval":true}',
		);
		const plain = toolsOf();
		const unasked = offer(
			flow(
				"requesting",
				() =>
					ask("act", scriptedModel([]), {
						prompt: "p",
						tools: [plain.lookup, plain.refund],
					}),
				{ version: "1", input: Schema.Struct({}) },
			),
			[plain.lookup, plain.refund],
		);
		const unrequested = failureOf(await exitOf(unasked, store, id, "w2"));
		expect(unrequested).toBeInstanceOf(DefinitionDiffers);
		expect(unrequested).toMatchObject({
			step: "act",
			tool: "refund",
			reason: "no request",
		});
		const unmarked = requesting(scriptedModel([]), [
			plain.lookup,
			plain.refund,
		]);
		expect(failureOf(await exitOf(unmarked, store, id, "w2"))).toMatchObject({
			_tag: "Waiting",
			name: REQUEST_WAIT,
		});
		expect([marked.runs.refund, plain.runs.refund]).toEqual([0, 0]);
		expect(stepNames(await run(store.load(id)))).toEqual(["act", "act/refund"]);
		expect(await kindsOf(store, requestAt(id, "act/refund"))).toEqual([
			"request_opened",
			"request_notified",
		]);
		expect(await run(replay(unmarked, { store, id }))).toEqual({
			id,
			divergence: undefined,
		});
		expect(plain.runs.refund).toBe(0);
		const opened = memoryStore();
		const oid = "f:journal-1o";
		await exitOf(
			requesting(scriptedModel([chooseRefund]), [marked.lookup, marked.refund]),
			killing(opened, "act/refund", "after"),
			oid,
		);
		const replayed = await exitOf(unasked, opened, oid, "w2");
		expect(Exit.isSuccess(replayed) && replayed.value).toMatchObject({
			type: "tool_requested",
			request: requestAt(oid, "act/refund"),
		});
		expect([marked.runs.refund, plain.runs.refund]).toEqual([0, 0]);

		const reverse = memoryStore();
		const rid = "f:journal-1r";
		const before = toolsOf();
		const cut = await exitOf(
			requesting(scriptedModel([chooseRefund]), [before.lookup, before.refund]),
			killing(reverse, "act", "after"),
			rid,
		);
		expect(Exit.isFailure(cut)).toBe(true);
		expect(before.runs.refund).toBe(0);
		expect(JSON.stringify(resultOf(await run(reverse.load(rid)), "act"))).toBe(
			'{"type":"tool_chosen","name":"refund","input":{"orderId":"o1","amount":5},"id":"act/refund"}',
		);
		const added = marking("refund");
		const resumed = await exitOf(
			requesting(scriptedModel([]), [added.lookup, added.refund]),
			reverse,
			rid,
			"w2",
		);
		expect(Exit.isSuccess(resumed) && resumed.value).toEqual({
			answer: REFUND_CALLED,
		});
		expect(added.runs.refund).toBe(1);
		const after = await run(reverse.load(rid));
		expect(stepNames(after)).toEqual(["act", "act/refund"]);
		expect(after.map((row) => row.kind)).not.toContain("wait_started");
		expect(await kindsOf(reverse, requestAt(rid, "act/refund"))).toEqual([]);
	});

	it("a tools_chosen of a marked refund and an unmarked lookup records approval: true on the refund call alone; cut before its runs and resumed under the marks swapped, and under both removed, the record decides each call: lookup runs, refund's request is opened", async () => {
		const both: ModelReply = {
			tools: [
				{ name: "lookup", input, id: "k1" },
				{ name: "refund", input: order, id: "k2" },
			],
		};
		const recorded = async (id: string) => {
			const store = memoryStore();
			const marked = marking("refund");
			await exitOf(
				requesting(scriptedModel([both]), [marked.lookup, marked.refund]),
				killing(store, "act", "after"),
				id,
			);
			return { store, marked };
		};
		const first = await recorded("f:journal-1b");
		expect(
			JSON.stringify(
				resultOf(await run(first.store.load("f:journal-1b")), "act"),
			),
		).toBe(
			'{"type":"tools_chosen","calls":[{"name":"lookup","input":{"orderId":"o1"},"id":"k1"},{"name":"refund","input":{"orderId":"o1","amount":5},"id":"k2","approval":true}]}',
		);
		expect(first.marked.runs).toEqual({ lookup: 0, refund: 0, stock: 0 });
		for (const [label, tools] of [
			["swapped", marking("lookup")],
			["removed", toolsOf()],
		] as const) {
			const id = `f:journal-1b-${label}`;
			const { store } = await recorded(id);
			const exit = await exitOf(
				requesting(scriptedModel([]), [tools.lookup, tools.refund]),
				store,
				id,
				"w2",
			);
			expect(failureOf(exit), label).toMatchObject({
				_tag: "Waiting",
				name: REQUEST_WAIT,
			});
			expect(tools.runs, label).toEqual({ lookup: 1, refund: 0, stock: 0 });
			expect(stepNames(await run(store.load(id))), label).toEqual([
				"act",
				"act/lookup#1",
				"act/refund#2",
			]);
			expect(
				await kindsOf(store, requestAt(id, "act/refund#2")),
				label,
			).toEqual(["request_opened", "request_notified"]);
		}
	});

	it("the listing is recorded on the first fact and honoured: listing full writes flow_started.listing full after the cut, and the second ask, resumed under a names-first definition, lists in full, the replay clean; names first, given or not, writes no listing key; a journal begun names first, its describe chosen and cut before its run, resumed under a full definition, runs describe and lists names first, the replay clean", async () => {
		const tools = toolsOf();
		const held = [tools.lookup, tools.refund, tools.stock];
		const listed = (model: Model, options?: Parameters<typeof offer>[2]) =>
			offer(
				flow(
					"listed",
					() =>
						Effect.gen(function* () {
							const one = yield* ask("one", model, {
								prompt: "p",
								tools: held,
							});
							yield* waitFor("go");
							const two = yield* ask("two", model, {
								prompt: "q",
								tools: held,
							});
							return { one, two };
						}),
					{
						version: "1",
						input: Schema.Struct({}),
						waits: { go: { answer: "anyone", payload: Schema.Unknown } },
					},
				),
				held,
				options,
			);
		const FULL = toMcp(held);
		const NAMES = [
			{ name: "lookup", description: "Look an order up" },
			{ name: "refund", description: "Refund an order" },
			{ name: "stock", description: "Count an item in the warehouse." },
			DESCRIBE_LINE,
		];
		const id = "f:journal-2";
		const store = memoryStore();
		const first = scriptedModel([{ text: "a" }]);
		const opened = await Effect.runPromise(
			Effect.exit(
				runFlow(listed(first, { listing: "full" }), {
					store,
					id,
					input: {},
					worker: "w1",
					cut: ["lookup", "refund", "stock"],
				}),
			),
		);
		expect(failureOf(opened)).toMatchObject({ _tag: "Waiting", name: "go" });
		expect(JSON.stringify((await run(store.load(id)))[0]?.payload)).toBe(
			'{"type":"flow_started","flow":"listed","input":{},"version":"1","cut":["lookup","refund","stock"],"listing":"full"}',
		);
		expect(first.calls.map((call) => call.tools)).toEqual([FULL]);
		const namesFirst = listed(scriptedModel([{ text: "b" }]));
		await run(signal(store, namesFirst, id, "go", null));
		const second = scriptedModel([{ text: "b" }]);
		const result = await run(
			runFlow(listed(second), { store, id, input: {}, worker: "w2" }),
		);
		expect(result).toEqual({
			one: { type: "model_answered", text: "a" },
			two: { type: "model_answered", text: "b" },
		});
		expect(second.calls.map((call) => call.tools)).toEqual([FULL]);
		expect(await run(replay(namesFirst, { store, id }))).toEqual({
			id,
			divergence: undefined,
		});
		for (const options of [undefined, { listing: "names" } as const]) {
			const plain = memoryStore();
			await Effect.runPromise(
				Effect.exit(
					runFlow(listed(scriptedModel([{ text: "a" }]), options), {
						store: plain,
						id,
						input: {},
						worker: "w1",
					}),
				),
			);
			expect(JSON.stringify((await run(plain.load(id)))[0]?.payload)).toBe(
				'{"type":"flow_started","flow":"listed","input":{},"version":"1"}',
			);
		}

		const pid = "f:journal-2p";
		const p2 = memoryStore();
		const describer = scriptedModel([
			{ tool: { name: "describe", input: { name: "lookup" } } },
		]);
		const killed = await Effect.runPromise(
			Effect.exit(
				runFlow(listed(describer), {
					store: killing(p2, "one", "after"),
					id: pid,
					input: {},
					worker: "w1",
				}),
			),
		);
		expect(Exit.isFailure(killed)).toBe(true);
		expect("listing" in ((await run(p2.load(pid)))[0]?.payload ?? {})).toBe(
			false,
		);
		const later = scriptedModel([{ text: "b" }]);
		const full = listed(later, { listing: "full" });
		const waiting = await Effect.runPromise(
			Effect.exit(
				runFlow(full, { store: p2, id: pid, input: {}, worker: "w2" }),
			),
		);
		expect(failureOf(waiting)).toMatchObject({ _tag: "Waiting", name: "go" });
		expect(resultOf(await run(p2.load(pid)), "one/describe")).toEqual({
			type: "tool_called",
			name: "describe",
			input: { name: "lookup" },
			output: LOOKUP_ENTRY,
			id: "one/describe",
		});
		await run(signal(p2, full, pid, "go", null));
		await run(runFlow(full, { store: p2, id: pid, input: {}, worker: "w2" }));
		expect(describer.calls.map((call) => call.tools)).toEqual([NAMES]);
		expect(later.calls.map((call) => call.tools)).toEqual([NAMES]);
		expect(await run(replay(full, { store: p2, id: pid }))).toEqual({
			id: pid,
			divergence: undefined,
		});
		expect(later.calls).toHaveLength(1);
	});

	it("a recorded choice the definition no longer honours dies DefinitionDiffers { step, tool, reason }, its message naming them: refund no longer offered, through ask's lone choice, through a tools_chosen's calls and through runGranted's granted call; its recorded input refused by the tool's schema now, inside the run step, its step_started left open", async () => {
		const tools = toolsOf();
		const asking = (model: Model, held: ReadonlyArray<AnyTool>) =>
			offer(
				flow(
					"deployed",
					() => ask("act", model, { prompt: "refund o1", tools: held }),
					{ version: "1", input: Schema.Struct({}) },
				),
				held,
			);
		const cutAfterChoice = async (id: string, reply: ModelReply) => {
			const store = memoryStore();
			await exitOf(
				asking(scriptedModel([reply]), [tools.lookup, tools.refund]),
				killing(store, "act", "after"),
				id,
			);
			return store;
		};
		const expectDiffers = (
			failure: unknown,
			name: string,
			reason: "not offered" | "input refused",
		) => {
			expect(failure).toMatchObject({
				_tag: "DefinitionDiffers",
				step: "act",
				tool: name,
				reason,
			});
			expect((failure as Error).message).toBe(differs("act", name, reason));
			expect(failure).toBeInstanceOf(DefinitionDiffers);
		};

		const lone = await cutAfterChoice("f:journal-3a1", chooseRefund);
		expectDiffers(
			failureOf(
				await exitOf(
					asking(scriptedModel([]), [tools.lookup]),
					lone,
					"f:journal-3a1",
				),
			),
			"refund",
			"not offered",
		);
		expect(tools.runs.refund).toBe(0);

		const several = await cutAfterChoice("f:journal-3a2", {
			tools: [
				{ name: "lookup", input, id: "k1" },
				{ name: "refund", input: order, id: "k2" },
			],
		});
		expectDiffers(
			failureOf(
				await exitOf(
					asking(scriptedModel([]), [tools.lookup]),
					several,
					"f:journal-3a2",
				),
			),
			"refund",
			"not offered",
		);
		expect(stepNames(await run(several.load("f:journal-3a2")))).toEqual([
			"act",
			"act/lookup#1",
		]);

		const marked = marking("refund");
		const granted = memoryStore();
		await exitOf(
			requesting(scriptedModel([chooseRefund]), [marked.lookup, marked.refund]),
			granted,
			"f:journal-3a3",
		);
		await grant(granted, requestAt("f:journal-3a3", "act/refund"));
		const removed = failureOf(
			await exitOf(
				requesting(scriptedModel([]), [marked.lookup]),
				granted,
				"f:journal-3a3",
			),
		);
		expect(removed).toMatchObject({
			_tag: "DefinitionDiffers",
			step: "granted/run",
			tool: "refund",
			reason: "not offered",
		});
		expect((removed as Error).message).toBe(
			differs("granted/run", "refund", "not offered"),
		);
		expect(removed).toBeInstanceOf(DefinitionDiffers);
		expect(marked.runs.refund).toBe(0);

		const strict = tool({
			...tools.refund,
			input: Schema.Struct({
				orderId: Schema.String,
				amount: Schema.Finite.check(Schema.isGreaterThan(10)),
			}),
		});
		const refusedInput = await cutAfterChoice("f:journal-3a4", chooseRefund);
		expectDiffers(
			failureOf(
				await exitOf(
					asking(scriptedModel([]), [tools.lookup, strict]),
					refusedInput,
					"f:journal-3a4",
				),
			),
			"refund",
			"input refused",
		);
		expect(
			(await run(refusedInput.load("f:journal-3a4"))).at(-1)?.payload,
		).toEqual({ type: "step_started", step: "act/refund", worker: "w1" });
		expect(tools.runs.refund).toBe(0);
	});

	it("a recorded choice whose run is recorded replays from its fact whatever the definition now offers: refund chosen and run, then a wait; refund removed from the offer; the resume answers the run from its fact and goes on, no hold, refund run once, the replay clean; the same choice with its run not recorded dies DefinitionDiffers not offered", async () => {
		const tools = toolsOf();
		const ranThenWaits = (model: Model, held: ReadonlyArray<AnyTool>) =>
			offer(
				flow(
					"ran",
					() =>
						Effect.gen(function* () {
							const answer = yield* ask("act", model, {
								prompt: "refund o1",
								tools: held,
							});
							yield* waitFor("go");
							return yield* step(
								"after",
								Effect.succeed({ result: answer.type }),
							);
						}),
					{
						version: "1",
						input: Schema.Struct({}),
						waits: { go: { answer: "anyone", payload: Schema.Unknown } },
					},
				),
				held,
			);
		const id = "f:journal-3c";
		const store = memoryStore();
		const waited = await exitOf(
			ranThenWaits(scriptedModel([chooseRefund]), [tools.lookup, tools.refund]),
			store,
			id,
		);
		expect(failureOf(waited)).toMatchObject({ _tag: "Waiting", name: "go" });
		expect(tools.runs.refund).toBe(1);
		const narrowed = ranThenWaits(scriptedModel([]), [tools.lookup]);
		await run(signal(store, narrowed, id, "go", null));
		const done = await exitOf(narrowed, store, id, "w2");
		expect(Exit.isSuccess(done) && done.value).toBe("tool_called");
		expect(tools.runs.refund).toBe(1);
		const rows = await run(store.load(id));
		expect(rows.map((row) => row.kind)).not.toContain("run_failed");
		expect(stepNames(rows)).toEqual(["act", "act/refund", "after"]);
		expect(await run(replay(narrowed, { store, id }))).toEqual({
			id,
			divergence: undefined,
		});

		const cid = "f:journal-3c2";
		const cut = memoryStore();
		await exitOf(
			ranThenWaits(scriptedModel([chooseRefund]), [tools.lookup, tools.refund]),
			killing(cut, "act", "after"),
			cid,
		);
		const failure = failureOf(await exitOf(narrowed, cut, cid, "w2"));
		expect(failure).toMatchObject({
			_tag: "DefinitionDiffers",
			step: "act",
			tool: "refund",
			reason: "not offered",
		});
		expect(failure).toBeInstanceOf(DefinitionDiffers);
		expect(tools.runs.refund).toBe(1);
	});
});

describe("a tool's run answers what it read and what it cost", () => {
	const SEARCH_ID = "f:search-1";
	const COST: StepCost = {
		model: "embedder",
		reason: "the query's embedding",
		answered: "embedder",
		input: 6,
		output: 0,
	};
	const documentOf = (query: string) =>
		query === "refunds" ? "Document-3" : "Document-7";
	const found = (query: string) => ({ sources: [`${documentOf(query)}#1`] });
	const readAndCost = (query: string): unknown =>
		answered(found(query), { reads: [documentOf(query)], cost: COST });
	const searchOf = (answer: (query: string) => unknown, marked = false) => {
		const runs = { search: 0 };
		const search = tool({
			name: "search",
			description: "Search the documents",
			input: Schema.Struct({ query: Schema.String }),
			run: ({ query }) =>
				Effect.sync(() => {
					runs.search += 1;
					return answer(query);
				}),
		});
		return {
			runs,
			search: marked ? tool({ ...search, approval: true }) : search,
		};
	};
	const searchFlow = (model: Model, tools: ReadonlyArray<AnyTool>) =>
		offer(
			flow(
				"search",
				() =>
					Effect.gen(function* () {
						const find = yield* ask("find", model, {
							prompt: "how is a refund made?",
							tools,
						});
						const respond = yield* ask("respond", model, {
							prompt: `answer from ${JSON.stringify(find)}`,
							tools,
						});
						return { find, respond };
					}),
				{ version: "1", input: Schema.Struct({}) },
			),
			tools,
		);
	const findOne: ModelReply = {
		tool: { name: "search", input: { query: "refunds" } },
	};
	const respond: ModelReply = { text: "within fourteen days" };
	const searched = async (
		answer: (query: string) => unknown,
		script: ReadonlyArray<ModelReply> = [findOne, respond],
	) => {
		const { runs, search } = searchOf(answer);
		const model = scriptedModel(script);
		const store = memoryStore();
		const definition = searchFlow(model, [search]);
		const result = await run(
			runFlow(definition, { store, id: SEARCH_ID, input: {}, worker: "w1" }),
		);
		const rows = await run(store.load(SEARCH_ID));
		return { runs, model, store, definition, result, rows };
	};
	const completedOf = (rows: ReadonlyArray<Fact>, name: string) =>
		rows.find(
			(row) => row.kind === "step_completed" && row.payload.step === name,
		)?.payload;
	const besideOf = (rows: ReadonlyArray<Fact>, name: string) => {
		const payload = completedOf(rows, name);
		return { reads: payload?.reads, cost: payload?.cost };
	};

	it("ask's lone call: find/search's step_completed is exactly the run's result, its worker, entities [], reads recorded once though given twice, and the cost as given, in that order; killed after it lands and resumed on another worker, search runs once; the replay is clean with no call and no run; answered(unavailable(…), …) records tool_unavailable with them", async () => {
		const { runs, search } = searchOf((query) =>
			answered(found(query), {
				reads: [documentOf(query), documentOf(query)],
				cost: COST,
			}),
		);
		const model = scriptedModel([findOne, respond]);
		const store = memoryStore();
		const definition = searchFlow(model, [search]);
		const first = await Effect.runPromise(
			Effect.exit(
				runFlow(definition, {
					store: killing(store, "find/search", "after"),
					id: SEARCH_ID,
					input: {},
					worker: "w1",
				}),
			),
		);
		expect(Exit.isFailure(first)).toBe(true);
		await run(
			runFlow(definition, { store, id: SEARCH_ID, input: {}, worker: "w2" }),
		);
		const rows = await run(store.load(SEARCH_ID));
		const payload = completedOf(rows, "find/search");
		expect(payload).toStrictEqual({
			type: "step_completed",
			step: "find/search",
			result: {
				type: "tool_called",
				name: "search",
				input: { query: "refunds" },
				output: { sources: ["Document-3#1"] },
				id: "find/search",
			},
			worker: "w1",
			entities: [],
			reads: ["Document-3"],
			cost: COST,
		});
		expect(Object.keys(payload ?? {})).toEqual([
			"type",
			"step",
			"result",
			"worker",
			"entities",
			"reads",
			"cost",
		]);
		expect([runs.search, model.calls.length]).toEqual([1, 2]);
		expect(await run(replay(definition, { store, id: SEARCH_ID }))).toEqual({
			id: SEARCH_ID,
			divergence: undefined,
		});
		expect([runs.search, model.calls.length]).toEqual([1, 2]);
		const closed = await searched(() =>
			answered(
				unavailable("the index is being rebuilt", "answer without sources"),
				{ reads: ["Document-3"], cost: COST },
			),
		);
		expect(completedOf(closed.rows, "find/search")).toStrictEqual({
			type: "step_completed",
			step: "find/search",
			result: {
				type: "tool_unavailable",
				name: "search",
				reason: "the index is being rebuilt",
				next: "answer without sources",
				id: "find/search",
			},
			worker: "w1",
			entities: [],
			reads: ["Document-3"],
			cost: COST,
		});
	});

	it("conditionsOf counts the run's model call: its three steps read 2 calls of 3 with a plain output, 3 of 3 with answered, and a cost's credits summed as given", async () => {
		const plain = await searched(found);
		expect((await cellOf(plain.store, SEARCH_ID)).cost).toStrictEqual({
			credits: 0,
			calls: 2,
			unpriced: 2,
		});
		const tooled = await searched(readAndCost);
		expect((await cellOf(tooled.store, SEARCH_ID)).cost).toStrictEqual({
			credits: 0,
			calls: 3,
			unpriced: 3,
		});
		const credited = await searched((query) =>
			answered(found(query), { cost: { ...COST, credits: 0.25 } }),
		);
		expect((await cellOf(credited.store, SEARCH_ID)).cost).toStrictEqual({
			credits: 0.25,
			calls: 3,
			unpriced: 2,
		});
	});

	it("traceOf draws the run's cost on the span step find/search beside its ask and tool; a plain run's span carries the first five attributes alone; a cost whose input is NaN is drawn psytogen.tokens.unknown with no psytogen.tokens.input", async () => {
		const spanOf = (rows: ReadonlyArray<Fact>) =>
			traceOf(SEARCH_ID, rows, undefined)?.spans.find(
				(each) => each.name === "step find/search",
			)?.attributes;
		const tooled = await searched(readAndCost);
		expect(spanOf(tooled.rows)).toStrictEqual({
			"psytogen.step": "find/search",
			"psytogen.worker": "w1",
			"psytogen.ask": "find",
			"psytogen.tool": "search",
			"psytogen.answer": "tool_called",
			"psytogen.model": "embedder",
			"psytogen.model.reason": "the query's embedding",
			"psytogen.model.answered": "embedder",
			"psytogen.tokens.input": 6,
			"psytogen.tokens.output": 0,
		});
		const plain = await searched(found);
		expect(spanOf(plain.rows)).toStrictEqual({
			"psytogen.step": "find/search",
			"psytogen.worker": "w1",
			"psytogen.ask": "find",
			"psytogen.tool": "search",
			"psytogen.answer": "tool_called",
		});
		const unknown = await searched((query) =>
			answered(found(query), { cost: { ...COST, input: Number.NaN } }),
		);
		expect(completedOf(unknown.rows, "find/search")?.cost).toStrictEqual({
			...COST,
			input: null,
		});
		const drawn = spanOf(unknown.rows);
		expect(drawn).toMatchObject({
			"psytogen.model": "embedder",
			"psytogen.tokens.output": 0,
			"psytogen.tokens.unknown": true,
		});
		expect(drawn).not.toHaveProperty("psytogen.tokens.input");
	});

	it("recordHistory loads Document-3, which the run step read, beside the flow's facts; a plain output's history holds the flow's alone", async () => {
		const entitiesOf = async (answer: (query: string) => unknown) => {
			const { search } = searchOf(answer);
			const store = memoryStore();
			await run(
				store.append([
					{
						entityId: "Document-3",
						facts: [{ type: "DocumentReceived", title: "Refunds" }],
					},
				]),
			);
			await run(
				runFlow(searchFlow(scriptedModel([findOne, respond]), [search]), {
					store,
					id: SEARCH_ID,
					input: {},
					worker: "w1",
				}),
			);
			const history = await run(recordHistory(store, SEARCH_ID));
			return [...new Set(history.facts.map((fact) => fact.entityId))];
		};
		expect(await entitiesOf(readAndCost)).toEqual([SEARCH_ID, "Document-3"]);
		expect(await entitiesOf(found)).toEqual([SEARCH_ID]);
	});

	it("answered with no reads and no cost records what a plain output does: the support flow's journal has the one sha256 held here whether lookup answers a plain output, answered(output) or answered(output, { reads: [] }); a plain output holding reads and cost keys keeps them in tool_called.output, the step holding neither", async () => {
		const TODAY =
			"d0265e151c853732a532a3d7a9fd40174d5dd0f88df201a622a11d8239de8111";
		const hashOf = async (lookup: AnyTool) => {
			const store = memoryStore();
			await run(
				runFlow(
					supportFlow({ model: scriptedModel([choose]), tools: [lookup] }),
					{ store, id: FLOW, input, worker: "w1" },
				),
			);
			const rows = await run(store.load(FLOW));
			const text = JSON.stringify(
				rows.map((row) => ({
					entityId: row.entityId,
					seq: row.seq,
					kind: row.kind,
					payload: row.payload,
					version: row.version,
				})),
			);
			return createHash("sha256").update(withoutInstants(text)).digest("hex");
		};
		const answering = (answer: (output: unknown) => unknown): AnyTool => {
			const { lookup } = toolsOf();
			return tool({
				...lookup,
				run: (given) => Effect.map(lookup.run(given), answer),
			}) as AnyTool;
		};
		expect(await hashOf(toolsOf().lookup as AnyTool)).toBe(TODAY);
		expect(await hashOf(answering((output) => answered(output)))).toBe(TODAY);
		expect(
			await hashOf(answering((output) => answered(output, { reads: [] }))),
		).toBe(TODAY);
		const lookalike = { sources: [], reads: ["Document-3"], cost: COST };
		const held = await searched(() => lookalike);
		expect(completedOf(held.rows, "find/search")).toStrictEqual({
			type: "step_completed",
			step: "find/search",
			result: {
				type: "tool_called",
				name: "search",
				input: { query: "refunds" },
				output: lookalike,
				id: "find/search",
			},
			worker: "w1",
			entities: [],
		});
	});

	it("the granted path: search marked approval and answering answered opens its request at find/search, runs nothing until it is granted, then run by runGranted records its reads and cost on its step", async () => {
		const { runs, search } = searchOf(readAndCost, true);
		const definition = granting("search", "find", scriptedModel([findOne]), [
			search,
		]);
		const store = memoryStore();
		const first = await Effect.runPromise(
			Effect.exit(
				runFlow(definition, { store, id: SEARCH_ID, input: {}, worker: "w1" }),
			),
		);
		expect(Exit.isFailure(first)).toBe(true);
		expect(runs.search).toBe(0);
		await grant(store, requestAt(SEARCH_ID, "find/search"));
		const result = await run(
			runFlow(definition, { store, id: SEARCH_ID, input: {}, worker: "w1" }),
		);
		expect(result).toMatchObject({
			ran: { type: "tool_called", output: { sources: ["Document-3#1"] } },
		});
		expect(runs.search).toBe(1);
		expect(
			besideOf(await run(store.load(SEARCH_ID)), "granted/run"),
		).toStrictEqual({ reads: ["Document-3"], cost: COST });
	});

	it("what answered refuses, each in its own words: a cost without each of its five fields, an empty model, an input that is no number, an empty reads entry, reads that are not a list, an output already answered; it gives an Answered", () => {
		const costNext =
			"next: give model, reason and answered as strings and input and output as numbers, as StepCost holds them";
		for (const key of ["model", "reason", "answered", "input", "output"]) {
			const rest = Object.fromEntries(
				Object.entries(COST).filter(([name]) => name !== key),
			);
			expect(() => answered({}, { cost: rest as unknown as StepCost })).toThrow(
				`answered: its cost has no ${key}; ${costNext}`,
			);
		}
		expect(() => answered({}, { cost: { ...COST, model: "" } })).toThrow(
			`answered: its cost has no model; ${costNext}`,
		);
		expect(() =>
			answered({}, { cost: { ...COST, input: "6" as unknown as number } }),
		).toThrow(`answered: its cost has no input; ${costNext}`);
		expect(() => answered({}, { reads: ["Document-3", ""] })).toThrow(
			'answered: its reads must be entity ids, each a non-empty string, not ["Document-3",""]; next: name each entity the run read by its id',
		);
		expect(() =>
			answered({}, { reads: "Document-3" as unknown as ReadonlyArray<string> }),
		).toThrow(
			'answered: its reads must be entity ids, each a non-empty string, not "Document-3"; next: name each entity the run read by its id',
		);
		expect(() => answered(answered({}))).toThrow(
			"answered: its output is already answered; next: answer the tool's output once",
		);
		expect(answered({}, { reads: ["Document-3"], cost: COST })).toBeInstanceOf(
			Answered,
		);
	});

	it("several calls: search twice and delete, not offered: find/search#1 and #2 each record their own reads and cost, delete has no step and its call is refused not offered; tools_called's calls hold no cost or reads; conditionsOf counts 4 calls; the replay is clean with no call and no run", async () => {
		const reply: ModelReply = {
			tools: [
				{ name: "search", input: { query: "refunds" } },
				{ name: "search", input: { query: "returns" } },
				{ name: "delete", input: {} },
			],
		};
		const several = await searched(readAndCost, [reply, respond]);
		expect(several.runs.search).toBe(2);
		expect(
			["find/search#1", "find/search#2"].map((name) =>
				besideOf(several.rows, name),
			),
		).toStrictEqual([
			{ reads: ["Document-3"], cost: COST },
			{ reads: ["Document-7"], cost: COST },
		]);
		expect(
			several.rows
				.filter((row) => row.kind === "step_completed")
				.map((row) => row.payload.step),
		).toEqual(["find", "find/search#1", "find/search#2", "respond"]);
		const chosen = completedOf(several.rows, "find")?.result as {
			readonly calls: ReadonlyArray<{ readonly refused?: string }>;
		};
		expect(chosen.calls.map((call) => call.refused)).toEqual([
			undefined,
			undefined,
			"not offered",
		]);
		const { find } = several.result;
		expect(find.type).toBe("tools_called");
		expect(
			(find.type === "tools_called" ? find.calls : []).map((call) => [
				Object.hasOwn(call, "cost"),
				Object.hasOwn(call, "reads"),
			]),
		).toEqual([
			[false, false],
			[false, false],
			[false, false],
		]);
		expect((await cellOf(several.store, SEARCH_ID)).cost).toStrictEqual({
			credits: 0,
			calls: 4,
			unpriced: 4,
		});
		expect(
			await run(
				replay(several.definition, { store: several.store, id: SEARCH_ID }),
			),
		).toEqual({ id: SEARCH_ID, divergence: undefined });
		expect([several.runs.search, several.model.calls.length]).toEqual([2, 2]);
	});
});

describe("an ask's model call is bounded", () => {
	const silent = () => {
		const calls = { n: 0 };
		const model: Model = {
			id: "silent",
			call: () =>
				Effect.suspend(() => {
					calls.n += 1;
					return Effect.never;
				}),
		};
		return { calls, model };
	};

	const underTestClock = (
		definition: Flow<object, unknown, unknown>,
		calls: { readonly n: number },
		moves: ReadonlyArray<Duration.Input>,
		options: { readonly stepTimeout?: Duration.Input } = {},
	) =>
		Effect.runPromise(
			Effect.gen(function* () {
				const fiber = yield* Effect.forkChild(
					runFlow(definition, {
						store: memoryStore(),
						id: `${definition.name}:1`,
						input: {},
						worker: "w1",
						...options,
					}),
				);
				for (let i = 0; i < 1000 && calls.n === 0; i += 1) {
					yield* Effect.yieldNow;
				}
				for (let i = 0; i < 10; i += 1) yield* Effect.yieldNow;
				const polled: Array<Exit.Exit<unknown, unknown> | undefined> = [];
				for (const move of moves) {
					yield* TestClock.adjust(move);
					for (let i = 0; i < 10; i += 1) yield* Effect.yieldNow;
					polled.push(fiber.pollUnsafe());
				}
				yield* Fiber.interrupt(fiber);
				return polled;
			}).pipe(Effect.provide(TestClock.layer())),
		);

	const defectOf = (exit: Exit.Exit<unknown, unknown> | undefined) =>
		exit !== undefined && Exit.isFailure(exit)
			? Cause.squash(exit.cause)
			: undefined;

	it("an ask given no timeout over a model that never answers takes its run's default, STEP_TIMEOUT by default: running at 9 minutes 59 seconds on the test clock, failed StepTimedOut { step: ask, after: STEP_TIMEOUT } once it has moved ten minutes", async () => {
		const { calls, model } = silent();
		const asking = offer(
			flow("A.silent", () => ask("ask", model, { prompt: "p", tools: [] }), {
				version: "1",
				input: Schema.Struct({}),
			}),
			[],
		);
		const [early, late] = await underTestClock(asking, calls, [
			"599 seconds",
			"1 second",
		]);
		expect(early).toBeUndefined();
		const error = defectOf(late);
		expect(error).toBeInstanceOf(StepTimedOut);
		expect(error).toMatchObject({
			flow: "A.silent",
			step: "ask",
			after: Duration.toMillis(STEP_TIMEOUT),
		});
		expect(Duration.toMillis(STEP_TIMEOUT)).toBe(600_000);
		expect(calls.n).toBe(1);
	});

	it("an ask's own timeout, and askUntil's passed to each turn's ask, replace the run's default", async () => {
		const one = silent();
		const asking = offer(
			flow(
				"A.short",
				() =>
					ask("ask", one.model, {
						prompt: "p",
						tools: [],
						timeout: "30 seconds",
					}),
				{ version: "1", input: Schema.Struct({}) },
			),
			[],
		);
		const [asked] = await underTestClock(asking, one.calls, ["30 seconds"]);
		expect(defectOf(asked)).toMatchObject({ step: "ask", after: 30_000 });
		const two = silent();
		const looping = offer(
			flow(
				"A.loop",
				() =>
					askUntil("turn", two.model, {
						prompt: "p",
						tools: [],
						turns: 2,
						timeout: "2 seconds",
					}),
				{ version: "1", input: Schema.Struct({}) },
			),
			[],
		);
		const [looped] = await underTestClock(looping, two.calls, ["2 seconds"]);
		expect(defectOf(looped)).toMatchObject({ step: "turn-1", after: 2000 });
	});

	it("a tool's run step takes the run's default: a chosen tool whose run never answers is running at 599 seconds, failed StepTimedOut { step: ask/slow, after: 600000 } once the clock has moved ten minutes", async () => {
		const calls = { n: 0 };
		const slow = tool({
			name: "slow",
			description: "Never answers",
			input: Schema.Struct({}),
			run: () =>
				Effect.suspend(() => {
					calls.n += 1;
					return Effect.never;
				}),
		});
		const model = scriptedModel([{ tool: { name: "slow", input: {} } }]);
		const asking = offer(
			flow("A.tool", () => ask("ask", model, { prompt: "p", tools: [slow] }), {
				version: "1",
				input: Schema.Struct({}),
			}),
			[slow],
		);
		const [early, late] = await underTestClock(asking, calls, [
			"599 seconds",
			"1 second",
		]);
		expect(calls.n).toBe(1);
		expect(early).toBeUndefined();
		expect(defectOf(late)).toBeInstanceOf(StepTimedOut);
		expect(defectOf(late)).toMatchObject({
			flow: "A.tool",
			step: "ask/slow",
			after: 600_000,
		});
	});

	it("an ask stating no timeout takes its run's stepTimeout: running at 119 seconds under a stepTimeout of 2 minutes, failed StepTimedOut { step: ask, after: 120000 } once the clock has moved two minutes; under NO_STEP_TIMEOUT an ask given timeout 30 seconds dies at thirty seconds, and one stating none is still running once the clock has moved eleven minutes", async () => {
		const one = silent();
		const asking = offer(
			flow(
				"A.project",
				() => ask("ask", one.model, { prompt: "p", tools: [] }),
				{ version: "1", input: Schema.Struct({}) },
			),
			[],
		);
		const [early, late] = await underTestClock(
			asking,
			one.calls,
			["119 seconds", "1 second"],
			{ stepTimeout: "2 minutes" },
		);
		expect(early).toBeUndefined();
		expect(defectOf(late)).toBeInstanceOf(StepTimedOut);
		expect(defectOf(late)).toMatchObject({
			flow: "A.project",
			step: "ask",
			after: 120_000,
		});
		const two = silent();
		const own = offer(
			flow(
				"A.own",
				() =>
					ask("ask", two.model, {
						prompt: "p",
						tools: [],
						timeout: "30 seconds",
					}),
				{ version: "1", input: Schema.Struct({}) },
			),
			[],
		);
		const [timed] = await underTestClock(own, two.calls, ["30 seconds"], {
			stepTimeout: NO_STEP_TIMEOUT,
		});
		expect(defectOf(timed)).toMatchObject({ step: "ask", after: 30_000 });
		const three = silent();
		const removed = offer(
			flow(
				"A.removed",
				() => ask("ask", three.model, { prompt: "p", tools: [] }),
				{ version: "1", input: Schema.Struct({}) },
			),
			[],
		);
		const [polled] = await underTestClock(
			removed,
			three.calls,
			["11 minutes"],
			{ stepTimeout: NO_STEP_TIMEOUT },
		);
		expect(polled).toBeUndefined();
		expect(three.calls.n).toBe(1);
	});
});

describe("the model adapter keeps what was paid for", () => {
	const SAID = {
		text: "Looking that up.",
		provider: { google: { thoughtSignature: "SIG-T" } },
	};
	const SIGNED = { google: { thoughtSignature: "SIG-C" } };

	it("a reply of one call with said records tool_chosen holding it after provider, returns tool_called holding it after the provider, its run step's own tool_called holding none; the replay is clean", async () => {
		const got = await scenario([
			{ tool: { name: "lookup", input, provider: SIGNED }, said: SAID },
		]);
		expect(JSON.stringify(got.rows[2]?.payload.result)).toBe(
			JSON.stringify({
				type: "tool_chosen",
				name: "lookup",
				input,
				id: "triage/lookup",
				provider: SIGNED,
				said: SAID,
			}),
		);
		expect(got.rows[4]?.payload.result).toStrictEqual(calledAt("triage"));
		expect(JSON.stringify(got.result)).toBe(
			JSON.stringify({ ...calledAt("triage"), provider: SIGNED, said: SAID }),
		);
		expect(got.live).toEqual({ model: 1, lookup: 1, refund: 0 });
		expect(got.replayed.divergence).toBeUndefined();
		expect(got.afterReplay).toEqual(got.live);
	});

	it("a reply of several calls with said records tools_chosen holding it after calls, never on a call, and returns tools_called holding it after calls", async () => {
		const got = await scenario([
			{
				tools: [
					{ name: "lookup", input: { orderId: "o1" }, id: "c1" },
					{ name: "lookup", input: { orderId: "o2" }, id: "c2" },
				],
				said: { text: "Looking both up." },
			},
		]);
		expect(JSON.stringify(got.rows[2]?.payload.result)).toBe(
			'{"type":"tools_chosen","calls":[{"name":"lookup","input":{"orderId":"o1"},"id":"c1"},{"name":"lookup","input":{"orderId":"o2"},"id":"c2"}],"said":{"text":"Looking both up."}}',
		);
		const ran = (orderId: string, id: string) => ({
			type: "tool_called",
			name: "lookup",
			input: { orderId },
			output: { order: orderId, status: "shipped" },
			id,
		});
		expect(JSON.stringify(got.result)).toBe(
			JSON.stringify({
				type: "tools_called",
				calls: [ran("o1", "c1"), ran("o2", "c2")],
				said: { text: "Looking both up." },
			}),
		);
		expect(got.replayed.divergence).toBeUndefined();
	});

	it("a lone refused call records said last on its tool_refused, returned as recorded", async () => {
		const got = await scenario([
			{
				tool: { name: "refund", input: { orderId: "o1", amount: 5 } },
				said: { text: "Refunding it." },
			},
		]);
		const refused = {
			type: "tool_refused",
			name: "refund",
			reason: "not offered",
			next: OFFERED_NEXT,
			input: { orderId: "o1", amount: 5 },
			id: "triage/refund",
			said: { text: "Refunding it." },
		};
		expect(JSON.stringify(got.rows[2]?.payload.result)).toBe(
			JSON.stringify(refused),
		);
		expect(got.result).toStrictEqual(refused);
		expect(got.live).toEqual({ model: 1, lookup: 0, refund: 0 });
	});

	it("a marked tool's choice records said before approval: true; its run step puts the said text to the person as why, and ask returns tool_requested holding said", async () => {
		const { runs, lookup, refund } = toolsOf();
		const marked = tool({ ...refund, approval: true });
		const model = scriptedModel([
			{
				tool: { name: "refund", input: { orderId: "o1", amount: 5 } },
				said: { text: "Refunding it." },
			},
		]);
		const definition = offer(
			flow(
				"A.approve",
				() =>
					ask("act", model, {
						prompt: "refund o1",
						tools: [lookup, marked],
						request: TO_BOB,
					}),
				{ version: "1", input: Schema.Struct({ orderId: Schema.String }) },
			),
			[lookup, marked],
		);
		const store = memoryStore();
		const result = await run(
			runFlow(definition, { store, id: "A.approve:1", input, worker: "w1" }),
		);
		const rows = await run(store.load("A.approve:1"));
		const choice = {
			type: "tool_chosen",
			name: "refund",
			input: { orderId: "o1", amount: 5 },
			id: "act/refund",
			said: { text: "Refunding it." },
			approval: true,
		};
		expect(JSON.stringify(rows[2]?.payload.result)).toBe(
			JSON.stringify(choice),
		);
		const request = requestAt("A.approve:1", "act/refund");
		expect(JSON.stringify(result)).toBe(
			JSON.stringify({
				type: "tool_requested",
				name: "refund",
				input: { orderId: "o1", amount: 5 },
				id: "act/refund",
				request,
				notified: ["user:bob"],
				said: { text: "Refunding it." },
			}),
		);
		expect((await run(store.load(request)))[0]?.payload).toMatchObject({
			opened: { why: "Refunding it." },
		});
		expect(runs.refund).toBe(0);
	});

	it("askUntil's next request opens that turn's model message with the said text, its provider kept, then the call, then the tool message; a lone refusal's said opens its turn as any call's", async () => {
		const { lookup } = toolsOf();
		const model = scriptedModel([
			{
				tool: { name: "lookup", input, id: "c1", provider: SIGNED },
				said: SAID,
			},
			{ text: "o1 has shipped" },
		]);
		const result = await run(
			runFlow(loopFlow({ model, tools: [lookup], turns: 3 }), {
				store: memoryStore(),
				id: "f:loop-said",
				input,
				worker: "w1",
			}),
		);
		expect(model.calls[1]?.messages).toStrictEqual([
			{ role: "user", text: "help with order o1" },
			{
				role: "model",
				parts: [
					{ type: "text", text: SAID.text, provider: SAID.provider },
					{ type: "call", id: "c1", name: "lookup", input, provider: SIGNED },
				],
			},
			{
				role: "tool",
				results: [
					{
						id: "c1",
						name: "lookup",
						output: { order: "o1", status: "shipped" },
					},
				],
			},
		]);
		expect(result.answers[0]).toStrictEqual({
			...called,
			id: "c1",
			provider: SIGNED,
			said: SAID,
		});
		const several = scriptedModel([
			{
				tools: [
					{ name: "lookup", input: { orderId: "o1" }, id: "c1" },
					{ name: "lookup", input: { orderId: "o2" }, id: "c2" },
				],
				said: { text: "Both." },
			},
			{ text: "done" },
		]);
		await run(
			runFlow(loopFlow({ model: several, tools: [lookup], turns: 3 }), {
				store: memoryStore(),
				id: "f:loop-said-2",
				input,
				worker: "w1",
			}),
		);
		expect(several.calls[1]?.messages[1]).toStrictEqual({
			role: "model",
			parts: [
				{ type: "text", text: "Both." },
				{ type: "call", id: "c1", name: "lookup", input: { orderId: "o1" } },
				{ type: "call", id: "c2", name: "lookup", input: { orderId: "o2" } },
			],
		});
		const refusing = scriptedModel([
			{
				tool: { name: "refund", input: { orderId: "o1", amount: 5 } },
				said: { text: "Refunding it." },
			},
			{ text: "done" },
		]);
		await run(
			runFlow(loopFlow({ model: refusing, tools: [lookup], turns: 3 }), {
				store: memoryStore(),
				id: "f:loop-said-3",
				input,
				worker: "w1",
			}),
		);
		expect(refusing.calls[1]?.messages).toStrictEqual([
			{ role: "user", text: "help with order o1" },
			{
				role: "model",
				parts: [
					{ type: "text", text: "Refunding it." },
					{
						type: "call",
						id: "turn-1/refund",
						name: "refund",
						input: { orderId: "o1", amount: 5 },
					},
				],
			},
			refusedTurn({
				name: "refund",
				input: { orderId: "o1", amount: 5 },
				id: "turn-1/refund",
				reason: "not offered",
				next: OFFERED_NEXT,
			})[1],
		]);
	});

	it("a reply without said records the tool_chosen and the tools_chosen it recorded before, byte for byte, a lone tool_refused its call's input and id after its next, and answers with no said key", async () => {
		const got = await scenario([choose]);
		expect(JSON.stringify(got.rows[2]?.payload.result)).toBe(
			'{"type":"tool_chosen","name":"lookup","input":{"orderId":"o1"},"id":"triage/lookup"}',
		);
		expect(Object.keys(got.result as object)).toEqual([
			"type",
			"name",
			"input",
			"output",
			"id",
		]);
		const refused = await scenario([
			{ tool: { name: "refund", input: { orderId: "o1", amount: 5 } } },
		]);
		expect(JSON.stringify(refused.rows[2]?.payload.result)).toBe(
			`{"type":"tool_refused","name":"refund","reason":"not offered","next":"${OFFERED_NEXT}","input":{"orderId":"o1","amount":5},"id":"triage/refund"}`,
		);
		const several = await scenario([
			{ tools: [{ name: "lookup", input, id: "c1" }] },
		]);
		expect(JSON.stringify(several.rows[2]?.payload.result)).toBe(
			'{"type":"tools_chosen","calls":[{"name":"lookup","input":{"orderId":"o1"},"id":"c1"}]}',
		);
		expect(Object.keys(several.result as object)).toEqual(["type", "calls"]);
	});

	it("a usage whose input is NaN is recorded input 0 with clamped.input null, no credits charged for it, and the flow completes", async () => {
		const model = scriptedModel(
			[{ text: "hello", usage: { model: "m", input: Number.NaN, output: 5 } }],
			{ id: "m" },
		);
		const store = memoryStore();
		await run(
			runFlow(
				priced(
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
					{
						rates: rates({
							m: flatRate({ input: 1_000_000, output: 1_000_000 }),
						}),
					},
				),
				{ store, id: "A.uncounted:1", input: {}, worker: "w1" },
			),
		);
		const rows = await run(store.load("A.uncounted:1"));
		expect(rows.map((row) => row.kind)).toContain("flow_completed");
		expect(
			rows.find((row) => row.kind === "step_completed")?.payload.cost,
		).toStrictEqual({
			model: "m",
			reason: "the one model given",
			answered: "m",
			at: expect.any(String),
			input: 0,
			output: 5,
			credits: 5,
			clamped: { input: null, output: 5 },
		});
	});

	it("an ask given temperature 0.2 and maxOutputTokens 512 hands its model, and a routed rule, a request holding both after instructions and before messages; given neither, or undefined, neither key; askUntil hands both to every turn", async () => {
		const model = scriptedModel([
			{ text: "a" },
			{ text: "b" },
			{ text: "c" },
			{ text: "d" },
			{ text: "e" },
		]);
		const ruled: Array<unknown> = [];
		const chooser = routed({
			models: { scripted: model },
			rule: (request) => {
				ruled.push(request);
				return { model: "scripted", reason: "the test's" };
			},
		});
		const definition = flow(
			"A.settings",
			() =>
				Effect.gen(function* () {
					yield* ask("set", chooser, {
						instructions: "Be brief.",
						prompt: "p",
						tools: [],
						temperature: 0.2,
						maxOutputTokens: 512,
					});
					yield* ask("unset", model, { prompt: "q", tools: [] });
					yield* ask("undefined", model, {
						prompt: "r",
						tools: [],
						temperature: undefined,
						maxOutputTokens: undefined,
					});
					yield* askUntil("loop", model, {
						prompt: "s",
						tools: [],
						turns: 2,
						until: () => false,
						temperature: 0,
						maxOutputTokens: 1,
					});
				}),
			{ version: "1", input: Schema.Struct({}) },
		);
		await run(
			runFlow(definition, {
				store: memoryStore(),
				id: "A.settings:1",
				input: {},
				worker: "w1",
			}),
		);
		expect(model.calls[0]).toStrictEqual({
			instructions: "Be brief.",
			temperature: 0.2,
			maxOutputTokens: 512,
			messages: [{ role: "user", text: "p" }],
			tools: [],
		});
		expect(Object.keys(model.calls[0] ?? {})).toEqual([
			"instructions",
			"temperature",
			"maxOutputTokens",
			"messages",
			"tools",
		]);
		expect(ruled[0]).toMatchObject({
			ask: "set",
			temperature: 0.2,
			maxOutputTokens: 512,
		});
		expect(Object.keys(model.calls[1] ?? {})).toEqual(["messages", "tools"]);
		expect(Object.keys(model.calls[2] ?? {})).toEqual(["messages", "tools"]);
		for (const turn of [model.calls[3], model.calls[4]]) {
			expect([turn?.temperature, turn?.maxOutputTokens]).toEqual([0, 1]);
		}
		expect(model.calls).toHaveLength(5);
	});

	const settingsCases: ReadonlyArray<
		readonly [Record<string, unknown>, string]
	> = [
		[
			{ temperature: -1 },
			"temperature must be a finite number of at least 0, not -1; next: give the sampling temperature, or leave it out for the provider's default",
		],
		[
			{ temperature: Number.NaN },
			"temperature must be a finite number of at least 0, not NaN; next: give the sampling temperature, or leave it out for the provider's default",
		],
		[
			{ temperature: Number.POSITIVE_INFINITY },
			"temperature must be a finite number of at least 0, not Infinity; next: give the sampling temperature, or leave it out for the provider's default",
		],
		[
			{ maxOutputTokens: 0 },
			"maxOutputTokens must be a whole number of at least 1, not 0; next: give the most tokens the reply may hold, or leave it out for the provider's default",
		],
		[
			{ maxOutputTokens: 1.5 },
			"maxOutputTokens must be a whole number of at least 1, not 1.5; next: give the most tokens the reply may hold, or leave it out for the provider's default",
		],
	];
	for (const [given, words] of settingsCases) {
		it(`ask and askUntil given ${Object.keys(given)[0]} ${String(Object.values(given)[0])} die before any step, naming the value`, async () => {
			for (const [label, body] of [
				[
					"ask one",
					(model: Model) =>
						Effect.asVoid(
							ask("one", model, { prompt: "p", tools: [], ...given }),
						),
				],
				[
					"askUntil loop",
					(model: Model) =>
						Effect.asVoid(
							askUntil("loop", model, {
								prompt: "p",
								tools: [],
								turns: 2,
								...given,
							}),
						),
				],
			] as const) {
				const model = scriptedModel([]);
				const store = memoryStore();
				const exit = await Effect.runPromise(
					Effect.exit(
						runFlow(
							flow("A.bad", () => body(model), {
								version: "1",
								input: Schema.Struct({}),
							}),
							{ store, id: "A.bad:1", input: {}, worker: "w1" },
						),
					),
				);
				expect(Exit.isFailure(exit)).toBe(true);
				expect(String(Exit.isFailure(exit) && exit.cause)).toContain(
					`${label}: ${words}`,
				);
				expect(
					(await run(store.load("A.bad:1"))).map((row) => row.kind),
				).toEqual(["flow_started"]);
				expect(model.calls).toEqual([]);
			}
		});
	}
});

describe("a call refused where the flow is now: an ask's refuse", () => {
	const HERE = "f:here-1";
	const order = { orderId: "o1", amount: 5 };
	const chooseRefund: ModelReply = {
		tool: { name: "refund", input: order, id: "call-refund" },
	};
	const OFF = {
		reason: "refund does not belong on the page /orders/:id",
		next: "tell the person refund belongs on /refunds/:id; ask them to go there",
	};
	const refundOff = (tool: string) => (tool === "refund" ? OFF : undefined);
	const hereFlow = (
		model: Model,
		tools: ReturnType<typeof toolsOf>,
		refuse: ((tool: string) => typeof OFF | undefined) | undefined,
		marked = false,
	) => {
		const refund = marked
			? tool({ ...tools.refund, approval: true })
			: tools.refund;
		const held = [tools.lookup, refund];
		return offer(
			flow(
				"here",
				() =>
					askUntil("loop", model, {
						prompt: "refund o1",
						tools: held,
						turns: 3,
						...(refuse === undefined ? {} : { refuse }),
						...(marked ? { request: TO_BOB } : {}),
					}),
				{ version: "1", input: Schema.Struct({}) },
			),
			held,
		);
	};
	const runHere = (definition: ReturnType<typeof hereFlow>, store: Store) =>
		run(runFlow(definition, { store, id: HERE, input: {}, worker: "w1" }));

	it("a lone call of a tool refuse answers for is recorded refused in the ask's step with its words, never run; the listing is the whole set; the next turn is shown the words; the replay asks nothing", async () => {
		const tools = toolsOf();
		const model = scriptedModel([chooseRefund, { text: "go to refunds" }]);
		const store = memoryStore();
		const asked: string[] = [];
		const definition = hereFlow(model, tools, (name) => {
			asked.push(name);
			return refundOff(name);
		});
		const result = await runHere(definition, store);
		expect(result).toMatchObject({ ended: "until" });
		expect(tools.runs.refund).toBe(0);
		expect(asked).toEqual(["refund"]);
		expect(journal(await run(store.load(HERE)))).toEqual([
			{ kind: "flow_started" },
			{ kind: "step_started" },
			{
				kind: "step_completed",
				step: "loop-1",
				result: {
					type: "tool_refused",
					name: "refund",
					...OFF,
					input: order,
					id: "call-refund",
				},
			},
			{ kind: "step_started" },
			{
				kind: "step_completed",
				step: "loop-2",
				result: { type: "model_answered", text: "go to refunds" },
			},
			{ kind: "flow_completed" },
		]);
		const listings = model.calls.map((call) =>
			call.tools.map((each) => each.name),
		);
		expect(listings).toEqual([
			["lookup", "refund", "describe"],
			["lookup", "refund", "describe"],
		]);
		expect(model.calls[1]?.messages).toEqual([
			{ role: "user", text: "refund o1" },
			...refusedTurn({
				name: "refund",
				...OFF,
				input: order,
				id: "call-refund",
			}),
		]);
		expect(
			await run(
				replay(
					hereFlow(model, tools, () => undefined),
					{ store, id: HERE },
				),
			),
		).toEqual({ id: HERE, divergence: undefined });
		expect(model.calls).toHaveLength(2);
		expect(asked).toEqual(["refund"]);
	});

	it("a tool refuse does not answer for runs as it runs with no refuse", async () => {
		const tools = toolsOf();
		const model = scriptedModel([choose, { text: "shipped" }]);
		const store = memoryStore();
		await runHere(hereFlow(model, tools, refundOff), store);
		expect(tools.runs.lookup).toBe(1);
		const plain = memoryStore();
		const again = scriptedModel([choose, { text: "shipped" }]);
		await runHere(hereFlow(again, toolsOf(), undefined), plain);
		const payloads = (rows: ReadonlyArray<Fact>) =>
			rows.map(({ kind, payload }) => ({
				kind,
				payload: withoutInstants(JSON.stringify(payload)),
			}));
		expect(payloads(await run(store.load(HERE)))).toEqual(
			payloads(await run(plain.load(HERE))),
		);
	});

	it("of several calls, the one refuse answers for is recorded refused with its words and paired with its call for the next turn; the other runs", async () => {
		const tools = toolsOf();
		const model = scriptedModel([
			{
				tools: [
					{ name: "lookup", input, id: "call-lookup" },
					{ name: "refund", input: order, id: "call-refund" },
				],
			},
			{ text: "done" },
		]);
		const store = memoryStore();
		await runHere(hereFlow(model, tools, refundOff), store);
		expect(tools.runs).toMatchObject({ lookup: 1, refund: 0 });
		const choice = (await run(store.load(HERE))).find(
			(row) => row.kind === "step_completed" && row.payload.step === "loop-1",
		)?.payload.result;
		expect(choice).toEqual({
			type: "tools_chosen",
			calls: [
				{ name: "lookup", input, id: "call-lookup" },
				{
					name: "refund",
					input: order,
					id: "call-refund",
					refused: OFF.reason,
					next: OFF.next,
				},
			],
		});
		expect(model.calls[1]?.messages.at(-1)).toEqual({
			role: "tool",
			results: [
				{
					id: "call-lookup",
					name: "lookup",
					output: { order: "o1", status: "shipped" },
				},
				{
					id: "call-refund",
					name: "refund",
					output: { refused: OFF.reason, next: OFF.next },
				},
			],
		});
	});

	it("a tool marked for approval that refuse answers for is refused, never put to a person: the loop goes on", async () => {
		const tools = toolsOf();
		const model = scriptedModel([chooseRefund, { text: "not here" }]);
		const store = memoryStore();
		const result = await runHere(
			hereFlow(model, tools, refundOff, true),
			store,
		);
		expect(result).toMatchObject({ ended: "until" });
		const choice = (await run(store.load(HERE))).find(
			(row) => row.kind === "step_completed" && row.payload.step === "loop-1",
		)?.payload.result;
		expect(choice).toEqual({
			type: "tool_refused",
			name: "refund",
			...OFF,
			input: order,
			id: "call-refund",
		});
		expect(await run(store.load(requestAt(HERE, "loop-1/refund")))).toEqual([]);
		const marked = scriptedModel([chooseRefund, { text: "asked" }]);
		expect(
			await runHere(
				hereFlow(marked, toolsOf(), undefined, true),
				memoryStore(),
			),
		).toMatchObject({
			ended: "until",
			answers: [{ type: "tool_requested" }, { type: "model_answered" }],
		});
	});

	it("describe is never asked about, and a call refuse answers for is refused before its input is decoded", async () => {
		const tools = toolsOf();
		const model = scriptedModel([
			{ tool: { name: "describe", input: { name: "refund" } } },
			{ tool: { name: "refund", input: {} } },
			{ text: "done" },
		]);
		const store = memoryStore();
		const asked: string[] = [];
		await runHere(
			hereFlow(model, tools, (name) => {
				asked.push(name);
				return OFF;
			}),
			store,
		);
		expect(asked).toEqual(["refund"]);
		const results = (await run(store.load(HERE)))
			.filter((row) => row.kind === "step_completed")
			.map((row) => row.payload.result);
		expect(results[0]).toMatchObject({ type: "tool_chosen", name: "describe" });
		expect(results).toContainEqual({
			type: "tool_refused",
			name: "refund",
			...OFF,
			input: {},
			id: "loop-2/refund",
		});
	});

	it("a refusal with an empty next dies, naming the tool", async () => {
		const model = scriptedModel([chooseRefund]);
		const exit = await Effect.runPromiseExit(
			runFlow(
				hereFlow(model, toolsOf(), () => ({ reason: "no", next: " " })),
				{ store: memoryStore(), id: HERE, input: {}, worker: "w1" },
			),
		);
		expect(Exit.isFailure(exit)).toBe(true);
		expect(
			String(Cause.squash((exit as Exit.Failure<never, never>).cause)),
		).toContain("refuse: its refusal of refund has no next");
	});
});
