import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, describe, expect, test } from "vitest";
import type { FlowSighting } from "../reading.js";
import { describeStep, type ReadDependency, type Step } from "../steps.js";
import { readFlows, readProjectLimits } from "./flows.js";
import type { Reading } from "./shapes.js";
import { parse } from "./syntax.js";

const roots: string[] = [];
afterEach(() => {
	for (const each of roots.splice(0))
		rmSync(each, { recursive: true, force: true });
});

const lines = (...each: string[]) => each.join("\n");
const ORDER = "backend/src/modules/Order";
const X = `${ORDER}/flows/x.ts`;
const INPUT = "export const Input = Schema.Struct({ id: Schema.String });";
const TOOLS_FILE = `${ORDER}/flows/x.tools.ts`;
const LIMITS = "backend/src/modules/Journal/limits.ts";

const BASE: Record<string, string> = {
	[`${ORDER}/services/get.ts`]: "export const get = 1;",
	[`${ORDER}/services/pay.ts`]: "export const pay = 1;",
	"backend/src/modules/Auth/repository.ts": "export const roleOf = 1;",
	[LIMITS]:
		"export const FLOWS = {} as const;\nexport const MAX_ASK_FILE_BYTES = 1;",
	"backend/src/providers/models/names.ts":
		'export const MODEL_NAMES = ["fast", "deep"] as const;',
	[`${ORDER}/flows/x.tools.ts`]: lines(
		'import { agentTool, tool } from "@psytogen/flow";',
		'import { roleOf } from "../../Auth/repository.ts";',
		'import { pay } from "../services/pay.ts";',
		'export const note = tool({ name: "note", approval: false });',
		"export const TOOLS = [agentTool(pay, roleOf, { approval: true }), note];",
	),
};

const flowOf = (body: string) =>
	lines(
		'import { askUntil, continueAs, flow, guard, inStep, offer, pause, routed, started, step, wait } from "@psytogen/flow";',
		'import { Effect, Schema } from "effect";',
		'import { roleOf } from "../../Auth/repository.ts";',
		'import { get } from "../services/get.ts";',
		'import { TOOLS } from "./x.tools.ts";',
		'export const NAME = "Order.x";',
		INPUT,
		"const Note = Schema.Struct({ text: Schema.String });",
		"export const definition = (deps: Deps) => {",
		'  const model = routed({ models: deps.models, rule: () => ({ model: "fast", reason: "r" }) });',
		"  return offer(",
		"    flow(",
		"      NAME,",
		"      (input: Input, { waitFor }) =>",
		"        Effect.gen(function* () {",
		body,
		"        }),",
		'      { version: "1", input: Input, waits: { approve: { answer: "anyone", payload: Note }, more: { answer: "starter" } } },',
		"    ),",
		"    TOOLS,",
		"  );",
		"};",
	);

function project(files: Record<string, string>): string {
	const root = mkdtempSync(join(tmpdir(), "psytogen-flows-"));
	roots.push(root);
	for (const [path, text] of Object.entries({ ...BASE, ...files })) {
		mkdirSync(dirname(join(root, path)), { recursive: true });
		writeFileSync(join(root, path), `${text}\n`);
	}
	return root;
}

function read(files: Record<string, string>, modules?: readonly string[]) {
	const root = project(files);
	const reading = { unresolved: [] } as unknown as Reading;
	const at = (name: string, file: string, tables: string[]) => ({
		name,
		file,
		writes: [],
		reads: tables.map((table) => ({ table, file })),
	});
	const flows = readFlows(root, "backend/src", reading, (f) => parse(root, f), {
		services: [
			{
				...at("get", `${ORDER}/services/get.ts`, ["orders"]),
				services: [],
				gateways: [],
			},
			{
				...at("pay", `${ORDER}/services/pay.ts`, []),
				services: [],
				gateways: [],
			},
		],
		repositories: [
			at("roleOf", "backend/src/modules/Auth/repository.ts", ["user"]),
		],
		...(modules === undefined ? {} : { modules }),
	});
	return { flows, lines: reading.unresolved };
}

function drawn(steps: readonly Step<ReadDependency>[], depth = 0): string[] {
	const pad = "  ".repeat(depth);
	return steps.flatMap((s) => [
		`${pad}${s.kind === "service" ? `service ${s.name} · ${s.text}` : describeStep(s)}`,
		...("steps" in s && s.steps !== undefined ? drawn(s.steps, depth + 1) : []),
		...(s.kind === "branch" && s.else !== undefined
			? [`${pad}else`, ...drawn(s.else, depth + 1)]
			: []),
	]);
}

const CASES: [string, string, string[]][] = [
	[
		"a step running a service for the role reader, with options; the answer",
		'const a = yield* step("a", inStep(get, { id: input.id }, roleOf), { attempts: 1 });\nreturn a;',
		[
			"step a · { attempts: 1 }",
			"  service get · inStep(get, { id: input.id }, roleOf)",
			"answer a",
		],
	],
	[
		"a step saying whose its result is, a service's, a value's and an ask's, on the step and out of the call's text",
		'yield* step("a", inStep(get, { id: input.id }, roleOf, { whose: "starter" }));\nyield* step("b", Effect.succeed({ result: 1, whose: input.by }));\nyield* askUntil("c", model, { whose: "starter", turns: 2 });',
		[
			"step a · personal, of the starter",
			"  service get · inStep(get, { id: input.id }, roleOf)",
			"step b · personal, of the person in input.by",
			"  answer { result: 1 }",
			'ask c · askUntil("c", model, { turns: 2 }) · personal, of the starter',
		],
	],
	[
		"a step answering a value and one of code of its own, no return",
		'yield* step("b", Effect.succeed(1));\nyield* step("c", deps.run(input.id));',
		["step b", "  answer 1", "step c", "  inline deps.run(input.id)"],
	],
	[
		"a timer, a wait with another cause and a guard",
		'yield* wait("pause", deps.pause);\nconst m = yield* waitFor("approve", { or: ["more"] });\nyield* guard("approve", Effect.succeed(pause("why")));\nreturn m;',
		[
			'timer pause · wait("pause", deps.pause)',
			'wait approve · waitFor("approve", { or: ["more"] })',
			'guard approve · guard("approve", Effect.succeed(pause("why")))',
			"answer m",
		],
	],
	[
		"a loop, a branch in it, a step and a timer with a key",
		`for (const id of input.ids) {\n  if (id !== "") yield* step("get", inStep(get, { id }), { key: id });\n  yield* wait("rest", "1 hour", { key: id });\n}\nreturn 0;`,
		[
			"each const id of input.ids",
			'  if id !== ""',
			"    step get-* · { key: id }",
			"      service get · inStep(get, { id })",
			'  timer rest-* · wait("rest", "1 hour", { key: id })',
			"answer 0",
		],
	],
	[
		"an ask in turns, a branch with its else",
		`const asked = yield* askUntil("turn", model, { key: input.n, tools: TOOLS, turns: 3 });\nif (asked.answers.length === 0) { return null; } else { yield* step("after", Effect.succeed(1)); }\nreturn asked;`,
		[
			`ask turn-* · askUntil("turn", model, { key: input.n, tools: TOOLS, turns: 3 })`,
			"if asked.answers.length === 0",
			"  answer null",
			"else",
			"  step after",
			"    answer 1",
			"answer asked",
		],
	],
	[
		"an ask in turns stating its shape, a const of its file made by Schema.Struct",
		'const asked = yield* askUntil("triage", model, { tools: TOOLS, turns: 2, shape: Note });\nreturn asked;',
		[
			'ask triage · askUntil("triage", model, { tools: TOOLS, turns: 2, shape: Note }) · shape Note Schema.Struct({ text: Schema.String })',
			"answer asked",
		],
	],
	[
		"a failure a pipe handles, and a ternary holding a step",
		'yield* step("try", inStep(get, { id: input.id })).pipe(Effect.catchTag("StepFailed", () => Effect.succeed(undefined)));\nconst v = input.n > 0 ? yield* step("p", Effect.succeed(1)) : 0;\nreturn v;',
		[
			"step try",
			"  service get · inStep(get, { id: input.id })",
			"if try fails StepFailed",
			"  value undefined",
			"if input.n > 0",
			"  step p",
			"    answer 1",
			"answer v",
		],
	],
	[
		"a closing step running continueAs, the flow it continues as named",
		'yield* step("close", continueAs(input));',
		["step close", "  continue Order.x · continueAs(input)"],
	],
];

describe("a flow in the one form, drawn as its body runs", () => {
	test.each(CASES)("%s", (_what, body, expected) => {
		const { flows, lines } = read({ [X]: flowOf(body) });
		expect(lines).toEqual([]);
		expect(drawn(flows[0]?.steps ?? [])).toEqual(expected);
	});

	test.each([
		`step(\`get-\${input.id}\`, inStep(get, { id: input.id }))`,
		"step(input.id, inStep(get, { id: input.id }))",
		`wait(\`rest \${input.n}\`, deps.pause)`,
		`askUntil(\`turn-\${input.n}\`, model, { tools: TOOLS, turns: 3 })`,
	])("a name built as the body runs, %s: one line, no step read", (call) => {
		const { flows, lines } = read({ [X]: flowOf(`yield* ${call};`) });
		expect(lines).toEqual([
			{ file: X, text: `Order.x: ${call.split(/[(,]/)[1]}`, form: "flow" },
		]);
		expect(flows[0]?.steps).toBeUndefined();
	});

	test.each([
		"THEIRS",
		'{ ["whose"]: undefined }',
		"{ ...THEIRS }",
		"{ whose: undefined, cost: 1 }",
		"{ who: undefined }",
	])(
		"a step saying whose its result is by %s: one line, no step read",
		(said) => {
			const call = `inStep(get, { id: input.id }, roleOf, ${said})`;
			const { flows, lines } = read({
				[X]: flowOf(`yield* step("a", ${call});`),
			});
			expect(lines).toEqual([
				{ file: X, text: `Order.x: ${call}`, form: "flow" },
			]);
			expect(flows[0]?.steps).toBeUndefined();
		},
	);

	test.each([
		['step("a", inStep(get, { id: input.id }), HOW)', "HOW"],
		['step("a", inStep(get, { id: input.id }), { ...HOW })', "{ ...HOW }"],
		['wait("a", "1 hour", { ["key"]: input.id })', '{ ["key"]: input.id }'],
		[
			'askUntil("a", model, { ...HOW, tools: TOOLS, turns: 3 })',
			"{ ...HOW, tools: TOOLS, turns: 3 }",
		],
	])(
		"a key that options not written in place may hold, %s: one line, no step read",
		(call, said) => {
			const { flows, lines } = read({
				[X]: `const HOW = { key: 1 };\n${flowOf(`yield* ${call};`)}`,
			});
			expect(lines).toEqual([
				{ file: X, text: `Order.x: ${said}`, form: "flow" },
			]);
			expect(flows[0]?.steps).toBeUndefined();
		},
	);

	test.each([
		["askUntil", 'askUntil("c", model, SAID)', "SAID"],
		["value", 'step("c", Effect.succeed({ ...SAID }))', "{ ...SAID }"],
	])(
		"a step's %s whose is a const's: one line, no step read",
		(_what, call, said) => {
			const { flows, lines } = read({
				[X]: `const SAID = { result: 1, whose: "starter" };\n${flowOf(`yield* ${call};`)}`,
			});
			expect(lines).toEqual([
				{ file: X, text: `Order.x: ${said}`, form: "flow" },
			]);
			expect(flows[0]?.steps).toBeUndefined();
		},
	);

	test("what an input and a payload mark, whose it is where no field says, and their texts without the marks; a mark in a const of its own or another file's one line", () => {
		const marked = flowOf('yield* step("b", Effect.succeed(1));')
			.replace(
				"Schema.Struct({ id: Schema.String })",
				"Schema.Struct({ id: Schema.String, said: Schema.optional(personal(Schema.String)), lines: Schema.Array(Schema.Struct({ text: personal(Schema.String), n: Schema.Int })) })",
			)
			.replace(
				"Schema.Struct({ text: Schema.String })",
				"personal(Schema.Struct({ text: Schema.String }))",
			);
		const { flows, lines } = read({
			[X]: `import { personal } from "@psytogen/flow/personal";\nimport { Told } from "../told.ts";\nconst Said = personal(Schema.String);\n${marked.replace('more: { answer: "starter" }', 'more: { answer: "starter", payload: Told }')}`,
			[`${ORDER}/told.ts`]:
				'import { personal } from "@psytogen/flow/personal";\nexport const Told = personal(Schema.String);',
		});
		expect(lines).toEqual([
			{
				file: X,
				text: 'more: { answer: "starter", payload: Told }',
				form: "mark",
			},
			{ file: X, text: "Said = personal(Schema.String)", form: "mark" },
		]);
		expect(flows[0]).toMatchObject({
			input: {
				id: "Schema.String",
				said: "Schema.optional(Schema.String)",
				lines:
					"Schema.Array(Schema.Struct({ text: Schema.String, n: Schema.Int }))",
			},
			marks: {
				said: { mark: "personal", whose: { of: "starter" } },
				"lines[].text": { mark: "personal", whose: { of: "starter" } },
			},
			waits: {
				approve: {
					payload: "Schema.Struct({ text: Schema.String })",
					marks: { "*": { mark: "personal", whose: { of: "sender" } } },
				},
			},
		});
	});

	test("a flow's may, drawn first as what runs before each step, its service and role reader read as a step's", () => {
		const { flows, lines } = read({
			[X]: flowOf('yield* step("b", Effect.succeed(1));').replace(
				'{ version: "1", input: Input, waits:',
				'{ version: "1", input: Input, may: (input) => inStep(get, { id: input.id }, roleOf), waits:',
			),
		});
		expect(lines).toEqual([]);
		expect(drawn(flows[0]?.steps ?? [])).toEqual([
			"step may · before each step",
			"  service get · inStep(get, { id: input.id }, roleOf)",
			"step b",
			"  answer 1",
		]);
		expect(flows[0]?.reads).toEqual(["orders", "user"]);
	});
});

describe("a flow is read at the flows/<name>.ts of a declared module, wherever the module sits", () => {
	const FEATURES = "backend/src/features";
	const moved = (files: Record<string, string>) =>
		Object.fromEntries(
			Object.entries({ ...BASE, ...files }).map(([path, text]) => [
				path.replace("backend/src/modules", FEATURES),
				text,
			]),
		);
	const flow = flowOf('yield* step("b", Effect.succeed(1));');
	const at = (file: string) => `${FEATURES}/Order/flows/${file}`;

	test("a module declared at features/Order: its flow read; not declared, or the file's name holding a dot, one line, drawn by name", () => {
		const files = moved({ [X]: flow, [`${ORDER}/flows/x.v2.ts`]: flow });
		const declared = read(files, [`${FEATURES}/Order`, `${FEATURES}/Auth`]);
		expect(declared.flows.map((f) => [f.file, drawn(f.steps ?? [])])).toEqual([
			[at("x.ts"), ["step b", "  answer 1"]],
			[at("x.v2.ts"), []],
		]);
		expect(declared.lines).toEqual([
			{ file: at("x.v2.ts"), text: "Order.x: flow(", form: "flow" },
		]);
		const undeclared = read(files, ["backend/src/modules/Order"]);
		expect(undeclared.lines).toEqual(
			["x.ts", "x.v2.ts"].map((file) => ({
				file: at(file),
				text: "Order.x: flow(",
				form: "flow",
			})),
		);
	});
});

describe("a flow's facts, read from its definition alone", () => {
	test("its version, its waits and what opens them, its asks, its offers and their marks, what it starts, its models, and its reads joined from the services and role readers it runs", () => {
		const { flows, lines: said } = read({
			[X]: flowOf(
				lines(
					'const r = yield* step("get", inStep(get, { id: input.id }, roleOf));',
					'yield* waitFor("approve", { or: ["more"] });',
					'yield* askUntil("ask", model, { tools: TOOLS, turns: 3 });',
					'yield* step("spawn", Effect.succeed(started(definition(deps), "c", {})));',
					'yield* step("close", continueAs(input));',
					"return r;",
				),
			),
		});
		expect(said).toEqual([]);
		const { steps: _, ...facts } = flows[0] as FlowSighting;
		expect(facts).toEqual({
			name: "Order.x",
			file: X,
			version: "1",
			input: { id: "Schema.String" },
			waits: {
				approve: {
					answer: "anyone",
					payload: "Schema.Struct({ text: Schema.String })",
				},
				more: { answer: "starter" },
			},
			opens: ["approve", "more"],
			asks: [{ name: "ask", turns: 3 }],
			offers: [
				"note",
				{ name: "pay", file: `${ORDER}/services/pay.ts`, approval: true },
			],
			starts: ["Order.x"],
			models: ["deep", "fast"],
			reads: ["orders", "user"],
		});
	});

	test("a tool within gatedTool is offered as what it holds", () => {
		const { flows, lines: said } = read({
			[TOOLS_FILE]: lines(
				'import { agentTool } from "@psytogen/flow";',
				'import { gatedTool } from "@psytogen/runtime";',
				'import { roleOf } from "../../Auth/repository.ts";',
				'import { pay } from "../services/pay.ts";',
				"export const TOOLS = [gatedTool(agentTool(pay, roleOf, { approval: true }))];",
			),
			[X]: flowOf('return yield* askUntil("ask", model, { tools: TOOLS });'),
		});
		expect(said).toEqual([]);
		expect(flows[0]?.offers).toEqual([
			{ name: "pay", file: `${ORDER}/services/pay.ts`, approval: true },
		]);
	});
});

describe("an agent type, one call of the run time's agentType", () => {
	const agentTypeOf = (
		answers: string,
		rest = "",
		acts = 'actsFor: "sender", ',
		models = "deps.models",
		limits = "{ ...FLOWS[NAME], MAX_ASK_FILE_BYTES }",
	) =>
		lines(
			'import { agentType } from "@psytogen/runtime";',
			'import { roleOf } from "../../Auth/repository.ts";',
			'import { FLOWS, MAX_ASK_FILE_BYTES } from "../../Journal/limits.ts";',
			'import { get } from "../services/get.ts";',
			'import { TOOLS } from "./x.tools.ts";',
			'export const NAME = "Order.x";',
			`export const definition = (deps: Deps, limits = ${limits}) =>`,
			`  agentType(NAME, { tools: TOOLS, models: ${models}, rates: RATES, limits, turns: 4, ${acts}answers: ${answers}, agent: { stateOf, talk: get, roleOf }, pages: deps.pages }${rest});`,
		);
	test("its waits and who answers each from answers, message and request answered flow, the loop's, its tools and access, its models, its one ask and its turns, itself as what it starts, its reads from its agent's service and role reader and its tools; its steps one ask", () => {
		const { flows, lines: said } = read({
			[X]: agentTypeOf(
				'{ end: "starter", reply: "flow", retry: "role:admin" }',
			),
		});
		expect(said).toEqual([]);
		const { steps, ...facts } = flows[0] as FlowSighting;
		expect(facts).toEqual({
			name: "Order.x",
			file: X,
			waits: {
				message: { answer: "flow" },
				request: { answer: "flow", notifies: 50 },
				renew: { answer: "flow" },
				end: { answer: "starter" },
				reply: { answer: "flow" },
				retry: { answer: "role:admin" },
			},
			asks: [{ name: "turn-*", turns: 4 }],
			offers: [
				{ name: "access", approval: true },
				"note",
				{ name: "pay", file: `${ORDER}/services/pay.ts`, approval: true },
			],
			starts: ["Order.x"],
			actsFor: "sender",
			rules: [],
			models: ["deep", "fast"],
			reads: ["orders", "user"],
		});
		expect(steps).toEqual([
			{
				kind: "ask",
				name: "turn-*",
				text: expect.stringMatching(/^agentType\(NAME, \{ tools: TOOLS, /),
				model: "deps.models",
				tools: "TOOLS",
			},
		]);
	});

	test("the models' fallback, by model, the names each fallback(…) in the project's MODELS gives, in order, on every flow that has models, an agent type's and a routing flow's, none on one that does not route; a name not written as a string one fallback line on models.ts, the flow still read", () => {
		const MODELS = "backend/src/providers/models/models.ts";
		const modelsOf = (fast: string) =>
			lines(
				'import { fallback } from "@psytogen/flow";',
				"export const MODELS: Readonly<Record<ModelName, Model<unknown>>> =",
				`  orDevelopment({ fast: ${fast}, deep: google(DEEP), spare: google(SPARE) });`,
			);
		const routing = flowOf('yield* step("b", Effect.succeed(1));');
		const plain = routing
			.replace(" routed,", "")
			.replace(/ {2}const model = routed[^\n]*\n/, "");
		const at = (flow: string, fast: string) =>
			read({ [X]: flow, [MODELS]: modelsOf(fast) });
		const chain = 'fallback(google(FAST), "spare", "deep")';
		for (const flow of [agentTypeOf('{ end: "starter" }'), routing]) {
			const chained = at(flow, chain);
			expect(chained.lines).toEqual([]);
			expect(chained.flows[0]?.fallback).toEqual({ fast: ["spare", "deep"] });
			expect(at(flow, "google(FAST)").flows[0]).not.toHaveProperty("fallback");
		}
		const unrouted = at(plain, chain).flows[0];
		expect([unrouted?.name, unrouted?.models, unrouted?.fallback]).toEqual([
			"Order.x",
			undefined,
			undefined,
		]);
		const named = at(routing, "fallback(google(FAST), DEEP)");
		expect([named.flows[0]?.models, named.flows[0]?.fallback]).toEqual([
			["deep", "fast"],
			undefined,
		]);
		expect(named.lines).toEqual([
			{ file: MODELS, text: "fallback(google(FAST), DEEP)", form: "fallback" },
		]);
	});

	test("models other than deps.models, caps other than its entry of FLOWS beside the bound on files, written over or without it: one line giving what it is handed, the agent type drawn by name, neither the project's models nor the entry", () => {
		for (const [models, limits, left] of [
			[
				"{ fast: deps.models.deep }",
				undefined,
				"models: { fast: deps.models.deep }",
			],
			["deps.models", "MINE", "limits = MINE"],
			[
				"deps.models",
				"{ ...FLOWS[NAME], MAX_ASK_FILE_BYTES, TURNS: 9 }",
				"limits = { ...FLOWS[NAME], MAX_ASK_FILE_BYTES, TURNS: 9 }",
			],
			["deps.models", "FLOWS[NAME]", "limits = FLOWS[NAME]"],
		] as const) {
			const { flows, lines: said } = read({
				[X]: agentTypeOf('{ end: "starter" }', "", undefined, models, limits),
			});
			expect(flows).toEqual([{ name: "Order.x", file: X }]);
			expect(said).toEqual([
				{ file: X, text: `Order.x: ${left}`, form: "flow" },
			]);
		}
	});

	test("an entry of FLOWS under a name no flow has: one line at limits.ts, its first line; none where a flow was not read, whose name may be it, an agent type outside flows/ among them, itself one line", () => {
		const renamed = {
			[LIMITS]: lines(
				"export const FLOWS = {",
				'\t"Order.x": { MOST_A_DAY: 1 },',
				'\t"Order.old": {',
				"\t\tMOST_A_DAY: 1,",
				"\t},",
				"} as const;",
				"export const MAX_ASK_FILE_BYTES = 1;",
			),
		};
		expect(
			read({ [X]: agentTypeOf('{ end: "starter" }'), ...renamed }).lines,
		).toEqual([{ file: LIMITS, text: '"Order.old": {', form: "caps" }]);
		expect(
			read({ [X]: agentTypeOf('{ end: "nobody" }'), ...renamed }).lines,
		).toEqual([{ file: X, text: 'Order.x: end: "nobody"', form: "flow" }]);
		const moved = `${ORDER}/x.ts`;
		expect(
			read({ [moved]: agentTypeOf('{ end: "starter" }'), ...renamed }),
		).toEqual({
			flows: [{ name: "Order.x", file: moved }],
			lines: [
				{
					file: moved,
					text: expect.stringMatching(/^Order\.x: agentType\(NAME, /),
					form: "flow",
				},
			],
		});
	});

	test("its caps, its entry of the journal's limits.ts FLOWS under its name, each a number or a string as written or a const of that file holding one, else its text; none where its entry is empty, or is not read, one line then: a spread in it or in its place, or a const", () => {
		const withEntry = (entry: string) =>
			read({
				[X]: agentTypeOf('{ end: "starter" }'),
				[LIMITS]: lines(
					"export const NONE = undefined;",
					"const DAY = 20;",
					"export const MAX_ASK_FILE_BYTES = 1;",
					`export const FLOWS = { ${entry} } as const;`,
				),
			});
		const { flows, lines: said } = withEntry(
			'"Order.x": { MOST_A_DAY: DAY, BUDGET: NONE, MESSAGE_WITHIN: "1 day", TURNS: 2 * 10 }',
		);
		expect(said).toEqual([]);
		expect(flows[0]?.limits).toEqual({
			MOST_A_DAY: 20,
			BUDGET: "NONE",
			MESSAGE_WITHIN: "1 day",
			TURNS: "2 * 10",
		});
		for (const [entry, form] of [
			['"Order.x": {}', []],
			['"Order.x": { ...BASE, TURNS: 1 }', ["caps"]],
			['"Order.x": BASE', ["caps"]],
			["...BASE", ["caps"]],
		] as const) {
			const read = withEntry(entry);
			expect(read.flows[0]).not.toHaveProperty("limits");
			expect(read.lines).toEqual(
				form.map((form) => ({ file: LIMITS, text: entry, form })),
			);
		}
	});

	test("the project's own caps: each export const of limits.ts but NONE, FLOWS, a function and one declared with no value, and app.ts's five, read as a flow's; a const naming a const that names it back as its text; none where neither file holds one", () => {
		const root = project({
			[LIMITS]: lines(
				"export const NONE = undefined;",
				'const HOUR = "1 hour";',
				'export const STEP_TIMEOUT = "10 minutes";',
				"export const MAX_SIGNAL_BYTES = 64 * 1024;",
				"export const ADDRESS_WINDOW = HOUR;",
				"export const ADDRESSES = NONE;",
				"const TURN = BACK, BACK = TURN;",
				"export const TURNS = TURN;",
				"export const FROM_PAGE = 200, FROM_ENTITY = 256;",
				"export const atMost = (most: number) => most;",
				"export declare const DECLARED: number;",
				'export const FLOWS = { "Order.x": { MOST_A_DAY: 1 } } as const;',
			),
			"backend/src/wiring/server/app.ts": lines(
				"export const MAX_PARAM_LENGTH = 5000;",
				"export const REQUEST_TIMEOUT = 120_000;",
				"export const ADDRESS_REQUESTS = 600;",
				"export const ACCOUNT_REQUESTS = 600;",
				'export const REQUEST_WINDOW = "1 minute";',
				"export const MOST_FOLLOWS = 50;",
				'export const FOLLOW_TIME = "5 minutes";',
				"export const OTHER = 1;",
			),
		});
		expect(readProjectLimits(root, "backend")).toEqual({
			STEP_TIMEOUT: "10 minutes",
			MAX_SIGNAL_BYTES: "64 * 1024",
			ADDRESS_WINDOW: "1 hour",
			ADDRESSES: "NONE",
			TURNS: "TURN",
			FROM_PAGE: 200,
			FROM_ENTITY: 256,
			MAX_PARAM_LENGTH: 5000,
			REQUEST_TIMEOUT: 120000,
			ADDRESS_REQUESTS: 600,
			ACCOUNT_REQUESTS: 600,
			REQUEST_WINDOW: "1 minute",
			MOST_FOLLOWS: 50,
			FOLLOW_TIME: "5 minutes",
		});
		expect(
			readProjectLimits(project({ [LIMITS]: "" }), "backend"),
		).toBeUndefined();
	});

	test("for whom its agents act, its actsFor written in place, sender or itself", () => {
		for (const acts of ["sender", "itself"] as const) {
			const { flows, lines: said } = read({
				[X]: agentTypeOf('{ end: "starter" }', "", `actsFor: "${acts}", `),
			});
			expect(said).toEqual([]);
			expect(flows[0]?.actsFor).toBe(acts);
		}
	});

	test("what its agents remember, its memory written in place: recall and trail a whole number or false, earlier a whole number; absent, none read; any other form one line, the agent type drawn by name", () => {
		const withMemory = (memory: string) =>
			read({
				[X]: agentTypeOf(
					'{ end: "starter" }',
					"",
					`actsFor: "sender", memory: ${memory}, `,
				),
			});
		for (const [memory, expected] of [
			[
				"{ recall: 3, earlier: 12, trail: 20, notes: false, dayOf, keep, summarise, note, search }",
				{ recall: 3, earlier: 12, trail: 20, notes: false },
			],
			[
				"{ recall: 3, earlier: 12, trail: 20, notes: false, dayOf, keep, summarise, note, search, meaning }",
				{ recall: 3, earlier: 12, trail: 20, notes: false, meaning: true },
			],
			[
				"{ recall: false, earlier: 12, trail: false, notes: false, dayOf, keep, summarise }",
				{ recall: false, earlier: 12, trail: false, notes: false },
			],
			[
				"{ recall: 3, earlier: 12, trail: 20, notes: 10, dayOf, keep, summarise }",
				{ recall: 3, earlier: 12, trail: 20, notes: 10 },
			],
		] as const) {
			const { flows, lines: said } = withMemory(memory);
			expect(said).toEqual([]);
			expect(flows[0]?.memory).toEqual(expected);
		}
		expect(
			read({ [X]: agentTypeOf('{ end: "starter" }') }).flows[0]?.memory,
		).toBeUndefined();
		for (const memory of [
			"MEMORY",
			"{ recall: 0, earlier: 12, trail: 20 }",
			"{ recall: 3, earlier: false, trail: 20 }",
			"{ recall: DAYS, earlier: 12, trail: 20, notes: false }",
			"{ recall: 3, earlier: 12, trail: 20 }",
			"{ recall: 3, earlier: 12, trail: 20, notes: true }",
		]) {
			const { flows, lines: said } = withMemory(memory);
			expect(said).toHaveLength(1);
			expect(flows[0]?.memory).toBeUndefined();
		}
	});

	test("a flow its module's registration.ts does not list, or whose module's registration the worker's list does not, is unlisted there; one both name is not, by a const of the file too, nor any where the server holds no such list", () => {
		const own = `${ORDER}/registration.ts`;
		const registrations = "backend/src/wiring/worker/registrations.ts";
		const x = flowOf("yield* wait('w', '1 day');");
		const importing = 'import { definition as orderX } from "./flows/x.ts";';
		const lists = lines(
			importing,
			"export const registration: Registration = { flows: [orderX(deps)] };",
		);
		const listed = lines(
			'import { registration as order } from "../../modules/Order/registration.ts";',
			"export const registrations = [order];",
		);
		const unlisted = (files: Record<string, string>) =>
			read({ [X]: x, ...files }).flows[0]?.unlisted;
		const missing = { by: own, list: "flows" };
		expect(unlisted({ [own]: lists, [registrations]: listed })).toBeUndefined();
		expect(
			unlisted({
				[own]: lines(
					importing,
					"const own = [orderX(deps)];",
					"export const registration = { flows: [...own] };",
				),
				[registrations]: listed,
			}),
		).toBeUndefined();
		expect(
			unlisted({
				[own]: lines(importing, "export const registration = { flows: [] };"),
				[registrations]: listed,
			}),
		).toEqual(missing);
		expect(unlisted({ [registrations]: listed })).toEqual(missing);
		expect(
			unlisted({
				[own]: lists,
				[registrations]: "export const registrations = [];",
			}),
		).toEqual({ by: registrations, list: "registrations" });
		expect(unlisted({})).toBeUndefined();
	});

	test("the versions it takes instances from, as add migration writes each, a flow's and an agent type's: with no transform (a dry run checks its input) or by a transform; none for an empty migrations; an entry in any other form one migration line and unread, the flow still read; migrations not an object written in place outside the flow's form", () => {
		const from = (
			body: string,
			imported = 'import { migration } from "@psytogen/flow";',
		) => lines(imported, `export const from1 = ${body};`);
		const FROM = `${ORDER}/flows/x.from-1.ts`;
		const imports = 'import { from1 } from "./x.from-1.ts";';
		const stating = (migrations: string) =>
			lines(
				imports,
				flowOf("yield* wait('w', '1 day');").replace(
					'version: "1",',
					`version: "2", migrations: ${migrations},`,
				),
			);
		const SAME = from("migration()");
		for (const [there, way] of [
			[SAME, "no-transform"],
			[
				from("migration({ snapshot: (old) => old.snapshot() })"),
				"no-transform",
			],
			[from("migration({ transform: (old) => old })"), "transform"],
		] as const) {
			for (const x of [
				stating('{ "1": from1 }'),
				lines(
					imports,
					agentTypeOf(
						'{ end: "starter" }',
						"",
						'actsFor: "sender", migrations: { "1": from1 }, ',
					),
				),
			]) {
				const { flows, lines: said } = read({ [X]: x, [FROM]: there });
				expect(said).toEqual([]);
				expect(flows[0]?.migrations).toEqual({ "1": way });
			}
		}
		const typed = (more: string, after = "") =>
			read({
				[X]: lines(
					imports,
					agentTypeOf(
						'{ end: "starter" }',
						"",
						`actsFor: "sender", ${more}`,
					).replace("pages: deps.pages", `pages: deps.pages${after}`),
				),
				[FROM]: SAME,
			}).flows[0]?.steps;
		expect(typed('migrations: { "1": from1 }, ')).toEqual(typed(""));
		expect(typed("", ', migrations: { "1": from1 }')).toEqual(typed(""));
		expect(
			read({ [X]: stating("{}"), [FROM]: SAME }).flows[0],
		).not.toHaveProperty("migrations");
		for (const [entry, there] of [
			['"1": migration()', SAME],
			['"0": from1', SAME],
			['"1": from1', from("migration({ ...SHARED })")],
			[
				'"1": from1',
				from("migration()", 'import { migration } from "./other.ts";'),
			],
		] as const) {
			const { flows, lines: said } = read({
				[X]: stating(`{ ${entry} }`),
				[FROM]: there,
			});
			expect(said).toEqual([{ file: X, text: entry, form: "migration" }]);
			expect(flows[0]?.version).toBe("2");
			expect(Object.values(flows[0]?.migrations ?? {})).toEqual(["unread"]);
		}
		for (const [written, left] of [
			["MIGRATIONS", "migrations: MIGRATIONS"],
			["{ ...MIGRATIONS }", "...MIGRATIONS"],
			['{ ["1"]: from1 }', '["1"]: from1'],
		] as const) {
			const { flows, lines: said } = read({
				[X]: stating(written),
				[FROM]: SAME,
			});
			expect(said).toEqual([
				{ file: X, text: `Order.x: ${left}`, form: "flow" },
			]);
			expect(flows).toEqual([{ name: "Order.x", file: X }]);
		}
	});

	test("who may answer: the keys of approversFrom(RULES, …)'s RULES, an object const its tools file exports, sorted; RULES its own const, an object with a spread or a computed key, no object, or approversFrom not the run time's, is one line, the agent type drawn by name", () => {
		const withRules = (rules: string, given = "RULES", from = "runtime") =>
			read({
				[`${ORDER}/flows/x.tools.ts`]: lines(
					BASE[`${ORDER}/flows/x.tools.ts`] as string,
					`export const RULES = ${rules};`,
				),
				[X]: lines(
					`import { approversFrom } from "@psytogen/${from}";`,
					'import { RULES } from "./x.tools.ts";',
					"const OWN = { pay: 1 };",
					agentTypeOf(
						'{ end: "starter" }',
						"",
						`actsFor: "sender", approvers: approversFrom(${given}, ROLES), `,
					),
				),
			});
		const { flows, lines: said } = withRules(
			'{ pay: PayRules.mayPay, "note": PayRules.mayNote }',
		);
		expect(said).toEqual([]);
		expect(flows[0]?.rules).toEqual(["note", "pay"]);
		for (const [rules, given, from, file, left] of [
			["{ pay: 1 }", "OWN", "runtime", X, "approversFrom(OWN, ROLES)"],
			["{ ...OTHER, pay: 1 }", "RULES", "runtime", TOOLS_FILE, "...OTHER"],
			["{ [KEY]: 1 }", "RULES", "runtime", TOOLS_FILE, "[KEY]: 1"],
			["[1]", "RULES", "runtime", X, "approversFrom(RULES, ROLES)"],
			["{ pay: 1 }", "RULES", "flow", X, "approversFrom(RULES, ROLES)"],
		] as const) {
			const { flows, lines: said } = withRules(rules, given, from);
			expect(flows).toEqual([{ name: "Order.x", file: X }]);
			expect(said).toEqual([{ file, text: `Order.x: ${left}`, form: "flow" }]);
		}
	});

	test("each tool's escalation path: escalation: ESCALATION, an object const its tools file exports, each path an array of strings written in place, sorted by tool; an empty object draws none; ESCALATION its own const, a rung not a string, a path not an array or a computed key is one line, the agent type drawn by name", () => {
		const withPaths = (paths: string, given = "ESCALATION") =>
			read({
				[`${ORDER}/flows/x.tools.ts`]: lines(
					BASE[`${ORDER}/flows/x.tools.ts`] as string,
					`export const ESCALATION: Escalation = ${paths};`,
				),
				[X]: lines(
					'import { ESCALATION } from "./x.tools.ts";',
					'const OWN = { pay: ["role:admin"] };',
					agentTypeOf(
						'{ end: "starter" }',
						"",
						`actsFor: "sender", escalation: ${given}, `,
					),
				),
			});
		const { flows, lines: said } = withPaths(
			'{ pay: ["role:support", "role:admin"], "note": ["user:u1"] }',
		);
		expect(said).toEqual([]);
		expect(flows[0]?.escalation).toEqual({
			note: ["user:u1"],
			pay: ["role:support", "role:admin"],
		});
		expect(withPaths("{}").flows[0]).not.toHaveProperty("escalation");
		for (const [paths, given, file, left] of [
			['{ pay: ["role:admin"] }', "OWN", X, "OWN"],
			["{ pay: [ADMIN] }", "ESCALATION", TOOLS_FILE, "pay: [ADMIN]"],
			['{ pay: "role:admin" }', "ESCALATION", TOOLS_FILE, 'pay: "role:admin"'],
			[
				'{ [KEY]: ["role:admin"] }',
				"ESCALATION",
				TOOLS_FILE,
				'[KEY]: ["role:admin"]',
			],
		] as const) {
			const { flows, lines: said } = withPaths(paths, given);
			expect(flows).toEqual([{ name: "Order.x", file: X }]);
			expect(said).toEqual([{ file, text: `Order.x: ${left}`, form: "flow" }]);
		}
	});

	test("a call it cannot read, an answer no wait takes, a second argument after the options, a spread among them, or an actsFor absent, another word or a const, not written in place, an answer to message, an alwaysOn, or an approvers other than approversFrom(<an object const>, …), is one line, the agent type drawn by name", () => {
		const whole = /^Order\.x: agentType\(NAME, \{ /;
		for (const [answers, rest, acts, left] of [
			['{ end: "nobody" }', "", undefined, 'Order.x: end: "nobody"'],
			['{ end: "starter" }', ", extra", undefined, whole],
			[
				'{ end: "starter" }',
				"",
				'actsFor: "sender", ...OVER, ',
				"Order.x: ...OVER",
			],
			['{ end: "starter" }', "", "", whole],
			[
				'{ end: "starter" }',
				"",
				'actsFor: "everyone", ',
				'Order.x: actsFor: "everyone"',
			],
			['{ end: "starter" }', "", "actsFor: ACTS, ", "Order.x: actsFor: ACTS"],
			[
				'{ message: "starter", end: "starter" }',
				"",
				undefined,
				'Order.x: message: "starter"',
			],
			[
				'{ message: "flow", end: "starter" }',
				"",
				undefined,
				'Order.x: message: "flow"',
			],
			[
				'{ end: "starter" }',
				"",
				'actsFor: "sender", alwaysOn: true, ',
				"Order.x: alwaysOn: true",
			],
			[
				'{ end: "starter" }',
				"",
				'actsFor: "sender", approvers: MINE, ',
				"Order.x: MINE",
			],
			[
				'{ end: "starter" }',
				"",
				'actsFor: "sender", approvers: agentType(TOOLS), ',
				"Order.x: agentType(TOOLS)",
			],
		] as const) {
			const { flows, lines: said } = read({
				[X]: `const ACTS = "itself";\n${agentTypeOf(answers, rest, acts)}`,
			});
			expect(flows).toEqual([{ name: "Order.x", file: X }]);
			const text =
				typeof left === "string" ? left : expect.stringMatching(left);
			expect(said).toEqual([{ file: X, text, form: "flow" }]);
		}
	});
});

describe("a flow's wait message, the messages sent to it as a party", () => {
	test("answered flow it is read as any wait; answered by anyone else, the flow is one line, drawn by name", () => {
		const listing = (answer: string) =>
			lines(
				'import { flow } from "@psytogen/flow";',
				'import { Effect, Schema } from "effect";',
				'export const NAME = "Order.x";',
				INPUT,
				`export const definition = () => flow(NAME, (_input: Input, { waitFor }) => Effect.gen(function* () { yield* waitFor("message"); }), { version: "1", input: Input, waits: { message: { answer: "${answer}" } } });`,
			);
		const taken = read({ [X]: listing("flow") });
		expect(taken.lines).toEqual([]);
		expect(taken.flows[0]?.waits).toEqual({ message: { answer: "flow" } });
		for (const answer of ["starter", "anyone", "signed-in", "role:admin"]) {
			const { flows, lines: said } = read({ [X]: listing(answer) });
			expect(flows).toEqual([{ name: "Order.x", file: X }]);
			expect(said).toEqual([
				{
					file: X,
					text: `Order.x: message: { answer: "${answer}" }`,
					form: "flow",
				},
			]);
		}
	});
});

describe("a flow outside the one form is one line giving what left it, drawn by name, unread", () => {
	test("a plain flow's caps, limits = FLOWS[NAME] in the form; another flow's entry, an agent type's caps, a value of its own or a parameter with no default are not", () => {
		const handed = (limits: string) =>
			read({
				[X]: lines(
					'import { FLOWS, MAX_ASK_FILE_BYTES } from "../../Journal/limits.ts";',
					flowOf("return 1;").replace(
						"(deps: Deps)",
						`(deps: Deps, ${limits})`,
					),
				),
			});
		expect(handed("limits: Limits = FLOWS[NAME]").lines).toEqual([]);
		for (const limits of [
			'limits = FLOWS["Order.y"]',
			"limits = { ...FLOWS[NAME], MAX_ASK_FILE_BYTES }",
			"limits = { BUDGET: 1 }",
			"limits: Limits",
		]) {
			const { flows, lines: said } = handed(limits);
			expect(flows).toEqual([{ name: "Order.x", file: X }]);
			expect(said).toEqual([
				{ file: X, text: `Order.x: ${limits}`, form: "flow" },
			]);
		}
	});

	test("an ask's shape in another form than a const of its file made by Schema.Struct of Schema's members alone: written in place, a schema of another kind, a struct naming another const, anything else", () => {
		for (const shape of [
			"Schema.Struct({ text: Schema.String })",
			"Text",
			"Nested",
			"TOOLS",
		]) {
			const { flows, lines: said } = read({
				[X]: flowOf(
					`yield* askUntil("triage", model, { tools: TOOLS, turns: 2, shape: ${shape} });`,
				).replace(
					"const Note =",
					"const Text = Schema.String;\nconst Nested = Schema.Struct({ text: Text });\nconst Note =",
				),
			});
			expect(flows).toEqual([{ name: "Order.x", file: X }]);
			expect(said).toEqual([
				{ file: X, text: `Order.x: ${shape}`, form: "flow" },
			]);
		}
	});

	const one = (name: string, run: string, tools = "TOOLS") =>
		lines(
			'import { flow, offer, step } from "@psytogen/flow";',
			'import { Effect, Schema } from "effect";',
			'import { note, TOOLS } from "./x.tools.ts";',
			`export const NAME = "Order.${name}";`,
			INPUT,
			'const twice = () => step("a", Effect.succeed(1));',
			'const body = (_input: Input) => Effect.gen(function* () { yield* step("a", Effect.succeed(1)); });',
			`export const definition = () => offer(flow(NAME, ${run}), ${tools});`,
		);
	const bare = (name: string, statements: string) =>
		lines(
			'import { ask, flow, step } from "@psytogen/flow";',
			'import { Effect, Schema } from "effect";',
			`export const NAME = "Order.${name}";`,
			INPUT,
			`export const definition = () => flow(NAME, (input: Input) => Effect.gen(function* () { ${statements} }), { version: "1", input: Input });`,
		);
	test("a helper that runs steps, a body that is a named function, tools as an inline array, waits listed in a variable, a wait through the engine's import, a flow outside flows/; an ask, yielded or in a step, a while or counted loop, a continue, a failure yielded and a step piped to anything but a catch, which the generator writes nowhere", () => {
		const { flows, lines: said } = read({
			[`${ORDER}/flows/asked.ts`]: bare(
				"asked",
				'yield* ask("a", deps.model, {});',
			),
			[`${ORDER}/flows/stepped.ts`]: bare(
				"stepped",
				'yield* step("a", ask("a", deps.model, {}));',
			),
			[`${ORDER}/flows/looped.ts`]: bare(
				"looped",
				'while (input.n > 0) yield* step("a", Effect.succeed(1));',
			),
			[`${ORDER}/flows/counted.ts`]: bare(
				"counted",
				'for (let n = 0; n < 2; n += 1) yield* step("a", Effect.succeed(1));',
			),
			[`${ORDER}/flows/jumped.ts`]: bare(
				"jumped",
				'for (const id of input.ids) { if (id === "") continue; yield* step("a", Effect.succeed(1)); }',
			),
			[`${ORDER}/flows/failed.ts`]: bare(
				"failed",
				'return yield* Effect.fail(new Error("no"));',
			),
			[`${ORDER}/flows/piped.ts`]: bare(
				"piped",
				'yield* step("a", Effect.succeed(1)).pipe(Effect.as(2));',
			),
			[`${ORDER}/flows/helper.ts`]: one(
				"helper",
				"(_input: Input) => Effect.gen(function* () { yield* twice(); }), { version: '1', input: Input }",
			),
			[`${ORDER}/flows/named.ts`]: one("named", "body"),
			[`${ORDER}/flows/listed.ts`]: one(
				"listed",
				'(_input: Input) => Effect.gen(function* () { yield* step("a", Effect.succeed(1)); }), { version: "1", input: Input, waits: WAITS }',
			),
			[`${ORDER}/flows/imported.ts`]: lines(
				'import { flow, waitFor } from "@psytogen/flow";',
				'import { Effect, Schema } from "effect";',
				'export const NAME = "Order.imported";',
				INPUT,
				'export const definition = () => flow(NAME, (_input: Input) => Effect.gen(function* () { yield* waitFor("go"); }), { version: "1", input: Input, waits: { go: { answer: "anyone" } } });',
			),
			[`${ORDER}/flows/inline.ts`]: one(
				"inline",
				'(_input: Input) => Effect.gen(function* () { yield* step("a", Effect.succeed(1)); }), { version: "1", input: Input }',
				"[note]",
			),
			[`${ORDER}/elsewhere.ts`]: lines(
				'import { flow } from "@psytogen/flow";',
				'export const definition = () => flow("Order.elsewhere", body);',
			),
		});
		const left = Object.entries({
			elsewhere: 'flow("Order.elsewhere", body)',
			"flows/asked": 'yield* ask("a", deps.model, {});',
			"flows/counted":
				'for (let n = 0; n < 2; n += 1) yield* step("a", Effect.succeed(1));',
			"flows/failed": 'return yield* Effect.fail(new Error("no"));',
			"flows/helper": "yield* twice();",
			"flows/imported": 'yield* waitFor("go");',
			"flows/inline": "[note]",
			"flows/jumped": "continue;",
			"flows/listed": "waits: WAITS",
			"flows/looped":
				'while (input.n > 0) yield* step("a", Effect.succeed(1));',
			"flows/named": "body",
			"flows/piped": 'yield* step("a", Effect.succeed(1)).pipe(Effect.as(2));',
			"flows/stepped": 'ask("a", deps.model, {})',
		}).map(([file, text]) => ({
			name: `Order.${file.replace("flows/", "")}`,
			file: `${ORDER}/${file}.ts`,
			text,
		}));
		expect(flows).toEqual(left.map(({ name, file }) => ({ name, file })));
		expect(said).toEqual(
			left.map(({ name, file, text }) => ({
				file,
				text: `${name}: ${text}`,
				form: "flow",
			})),
		);
	});

	test("a may in any other form than (input) => inStep(<service>, …, roleOf?): an effect of its own, a function named elsewhere, a body that is a block, a service not imported, one handed in through a spread; the same file with its may in the form, read", () => {
		const gated = (name: string, options: string, near = "") =>
			lines(
				'import { flow, inStep, step } from "@psytogen/flow";',
				'import { Effect, Schema } from "effect";',
				'import { get } from "../services/get.ts";',
				`export const NAME = "Order.${name}";`,
				INPUT,
				near,
				`export const definition = () => flow(NAME, (_input: Input) => Effect.gen(function* () { yield* step("a", Effect.succeed(1)); }), { version: "1", input: Input, ${options} });`,
			);
		const forms: Record<string, [string, string?]> = {
			effect: ["may: () => Effect.void"],
			named: ["may: gate", "const gate = () => Effect.void;"],
			block: ["may: () => { return inStep(get, {}); }"],
			local: ["may: () => inStep(local, {})", "const local = get;"],
			spread: ["...GATED", "const GATED = { may: () => Effect.void };"],
		};
		const { flows, lines: said } = read({
			...Object.fromEntries(
				Object.entries(forms).map(([name, [options, near]]) => [
					`${ORDER}/flows/${name}.ts`,
					gated(name, options, near),
				]),
			),
			[X]: gated("x", "may: () => inStep(get, {})"),
		});
		const files = Object.keys(forms)
			.sort()
			.map((name) => ({
				name: `Order.${name}`,
				file: `${ORDER}/flows/${name}.ts`,
			}));
		const inForm = flows.find((each) => each.name === "Order.x");
		expect(drawn(inForm?.steps ?? [])).toEqual([
			"step may · before each step",
			"  service get · inStep(get, {})",
			"step a",
			"  answer 1",
		]);
		expect(flows.filter((each) => each !== inForm)).toEqual(files);
		expect(said.map((line) => line.text)).toEqual([
			"Order.block: may: () => { return inStep(get, {}); }",
			"Order.effect: may: () => Effect.void",
			"Order.local: inStep(local, {})",
			"Order.named: may: gate",
			"Order.spread: ...GATED",
		]);
	});

	test("a version other than a non-empty string written in place, as add flow writes it: a const of the file, a template with a hole, an empty string", () => {
		const versioned = (name: string, version: string) =>
			lines(
				'import { flow, step } from "@psytogen/flow";',
				'import { Effect, Schema } from "effect";',
				'const VERSION = "1";',
				`export const NAME = "Order.${name}";`,
				INPUT,
				`export const definition = () => flow(NAME, (_input: Input) => Effect.gen(function* () { yield* step("a", Effect.succeed(1)); }), { version: ${version}, input: Input });`,
			);
		const forms: Record<string, string> = {
			constant: "VERSION",
			template: `\`\${VERSION}.1\``,
			empty: '""',
		};
		const { flows, lines: said } = read(
			Object.fromEntries(
				Object.entries(forms).map(([name, version]) => [
					`${ORDER}/flows/${name}.ts`,
					versioned(name, version),
				]),
			),
		);
		const files = Object.keys(forms)
			.sort()
			.map((name) => ({
				name: `Order.${name}`,
				file: `${ORDER}/flows/${name}.ts`,
			}));
		expect(flows).toEqual(files);
		expect(said.map((line) => line.text)).toEqual(
			Object.keys(forms)
				.sort()
				.map((name) => `Order.${name}: version: ${forms[name]}`),
		);
	});

	test("what it takes: each field of the file's Input with its schema's text, one that is the name of a const of its file or of another of the project written as that const's own text, a name inside a schema kept, two consts naming each other followed one step; Schema.Null; a reaction's ReactionInput", () => {
		const taking = (input: string, near: string, more = "") =>
			lines(
				'import { flow, ReactionInput } from "@psytogen/flow";',
				'import { Effect, Schema } from "effect";',
				'import { Scope as Reach } from "../scope.ts";',
				'import { Kept } from "a-package";',
				'export const NAME = "Order.x";',
				near,
				`export const definition = () => flow(NAME, (_input) => Effect.gen(function* () {}), { version: "1", input: ${input}${more} });`,
			);
		const said = (x: string) => {
			const { flows, lines: said } = read({
				[X]: x,
				[`${ORDER}/scope.ts`]: lines(
					'import { Schema } from "effect";',
					"export const Scope = Schema.Struct({ by: Schema.String });",
				),
			});
			expect(said).toEqual([]);
			return flows[0]?.input;
		};
		const input = said(
			taking(
				"Input",
				lines(
					"const Line = Schema.Struct({",
					"  sku: Schema.String, // the shop's",
					"  count: Schema.Number,",
					"});",
					"const Here = There;",
					"const There = Here;",
					"export const Input = Schema.Struct({",
					'  "ship to": Schema.optional(Line),',
					"  Reach,",
					"  line: Line,",
					"  here: Here,",
					"  kept: Kept,",
					"});",
				),
			),
		);
		expect(input).toEqual({
			"ship to": "Schema.optional(Line)",
			Reach: "Schema.Struct({ by: Schema.String })",
			line: "Schema.Struct({ sku: Schema.String, count: Schema.Number })",
			here: "There",
			kept: "Kept",
		});
		expect(said(taking("Input", INPUT))).toEqual({ id: "Schema.String" });
		expect(said(taking("Schema.Null", ""))).toBe("Schema.Null");
		expect(said(taking("ReactionInput", "", ', on: ["OrderPaid"]'))).toBe(
			"ReactionInput",
		);
	});

	test("no input stated, or one in another form than the file's Schema.Struct written whole: a schema written in place, a const that is no struct, a struct with a spread, one imported, and any but ReactionInput beside an on", () => {
		const forms: Record<string, [string, string, string]> = {
			beside: [INPUT, 'input: Input, on: ["OrderPaid"]', "input: Input"],
			imported: [
				'import { Input } from "../scope.ts";',
				"input: Input",
				"input: Input",
			],
			inline: [
				"",
				"input: Schema.Struct({ id: Schema.String })",
				"input: Schema.Struct({ id: Schema.String })",
			],
			none: ["", "waits: {}", "flow(…) states no input"],
			other: [
				"const Input = Schema.Struct({}).annotate({});",
				"input: Input",
				"Schema.Struct({}).annotate({})",
			],
			spread: [
				"const Input = Schema.Struct({ ...Base.fields });",
				"input: Input",
				"...Base.fields",
			],
		};
		const { flows, lines: said } = read({
			[`${ORDER}/scope.ts`]: INPUT,
			...Object.fromEntries(
				Object.entries(forms).map(([name, [near, options]]) => [
					`${ORDER}/flows/${name}.ts`,
					lines(
						'import { flow } from "@psytogen/flow";',
						'import { Effect, Schema } from "effect";',
						near,
						`export const NAME = "Order.${name}";`,
						`export const definition = () => flow(NAME, (_input) => Effect.gen(function* () {}), { version: "1", ${options} });`,
					),
				]),
			),
		});
		expect(flows).toEqual(
			Object.keys(forms).map((name) => ({
				name: `Order.${name}`,
				file: `${ORDER}/flows/${name}.ts`,
			})),
		);
		expect(said).toEqual(
			Object.entries(forms).map(([name, [, , text]]) => ({
				file: `${ORDER}/flows/${name}.ts`,
				text: `Order.${name}: ${text}`,
				form: "flow",
			})),
		);
	});

	test("a reaction's on, the kinds written in place as a list of strings, read in order; in any other form, a const, a spread, an empty list, an empty or repeated kind, the flow unread", () => {
		const reacting = (name: string, on: string) =>
			lines(
				'import { flow, ReactionInput, step } from "@psytogen/flow";',
				'import { Effect, Schema } from "effect";',
				'const KINDS = ["OrderCreated"];',
				`export const NAME = "Order.${name}";`,
				`export const definition = () => flow(NAME, (_input: ReactionInput) => Effect.gen(function* () { yield* step("a", Effect.succeed(1)); }), { version: "1", input: ReactionInput, on: ${on} });`,
			);
		const forms: Record<string, string> = {
			constant: "KINDS",
			spread: "[...KINDS]",
			empty: "[]",
			blank: '[""]',
			twice: '["OrderCreated", "OrderCreated"]',
		};
		const { flows, lines: said } = read({
			...Object.fromEntries(
				Object.entries(forms).map(([name, on]) => [
					`${ORDER}/flows/${name}.ts`,
					reacting(name, on),
				]),
			),
			[`${ORDER}/flows/read.ts`]: reacting(
				"read",
				'["OrderPaid", "message_received"]',
			),
		});
		const unread = Object.keys(forms)
			.sort()
			.map((name) => ({
				name: `Order.${name}`,
				file: `${ORDER}/flows/${name}.ts`,
			}));
		expect(flows.find((f) => f.name === "Order.read")?.on).toEqual([
			"OrderPaid",
			"message_received",
		]);
		expect(flows.filter((f) => f.name !== "Order.read")).toEqual(unread);
		expect(said.map((line) => line.text)).toEqual(
			Object.keys(forms)
				.sort()
				.map((name) => `Order.${name}: on: ${forms[name]}`),
		);
	});
});
