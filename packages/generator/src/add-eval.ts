import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { evalFile as evalFileOf, READ_FIELDS } from "@psytogen/mapper";
import { type FlowInsertion, flowNameProblem } from "./add-flow.js";
import {
	DECLARATION,
	type Formatting,
	MODULES,
	moduleNameProblem,
} from "./add-module.js";
import { olderFormProblem } from "./add-surface.js";
import { BRIEFING_ANCHOR, briefingNamed, briefingPath } from "./new-project.js";
import { readTemplates, substitute, templateDirectory } from "./templates.js";
import {
	by,
	checkAnchors,
	fieldsDiffer,
	insertAtAnchor,
	propertiesOf,
	reactsTo,
	readerOf,
	sortImports,
	Unparsable,
	type WriteResult,
	waitsOf,
	writeTree,
} from "./write.js";

export const EVALS_CONFIG = "vitest.evals.config.ts";

export type AddEvalOptions = Formatting & {
	module: string;
	flow: string;
};

export type AddEvalResult = WriteResult & {
	insertions: FlowInsertion[];
	byHand: string[];
};

export type FlowRead = {
	readonly unfilled?: readonly string[] | undefined;
	readonly reacts?: string | undefined;
	readonly answered?: readonly string[] | undefined;
	readonly paused?: boolean | undefined;
};

function pausedIn(text: string, path: string): boolean | undefined {
	try {
		return propertiesOf(text, path, "Deps")?.some(
			(each) => each.name === "pause",
		);
	} catch (error) {
		if (error instanceof Unparsable) return undefined;
		throw error;
	}
}

export function flowRead(text: string, path: string, flow: string): FlowRead {
	try {
		const properties = propertiesOf(text, path, "Input");
		const waits = waitsOf(text, path);
		const kinds = reactsTo(text, path);
		if (kinds === undefined) {
			throw new Error(
				`the eval "${flow}" is refused: ${path} is a reaction whose kinds are not read; list them in the options of its one call of flow, on: ["<kind>", …]`,
			);
		}
		const [reacts] = kinds;
		return {
			unfilled:
				properties === undefined || reacts !== undefined
					? undefined
					: properties.some((each) => each.name === "id")
						? properties
								.filter((each) => each.name !== "id" && !each.optional)
								.map((each) => each.name)
						: ["id"],
			reacts,
			answered: waits
				?.filter((each) => each.name !== "retry" && each.answer !== "flow")
				.map((each) => each.name),
		};
	} catch (error) {
		if (error instanceof Unparsable) return {};
		throw error;
	}
}

const NO_PERSON = [
	"// `pnpm evals` and never accepts. The flow waits for no person, so the person",
	"// answers nothing; the judge is a scripted model until a model is given. Another point or change",
	"// is another key of `points` or `changes`; another case is another",
	"// `cases/<case>.history.json`, written by `psytogen history <flow id> --out`.",
];

const A_PERSON = [
	"// `pnpm evals` and never accepts. The person answers nothing as written: a wait of the flow",
	"// that a person answers is sent its signal in `record` and given its answer in",
	"// `scriptedPerson`. The judge is a scripted model until a model is given. Another point or change",
	"// is another key of `points` or `changes`; another case is another",
	"// `cases/<case>.history.json`, written by `psytogen history <flow id> --out`.",
];

const RECORD =
	"/** The flow's own run on the memory store, its wait a millisecond; then its history. */";

const INPUT = "\t\t\tinput: { id: ENTITY },";
const INPUT_TO_STATE = "\t\t\tinput: input(),";

const FLOW = "const FLOW_ID = flowOn(NAME, ENTITY);";
const STORE = "\t\tconst store = memoryStore();";

const TO_STATE = [
	"/**",
	" * The input the recorded run starts the flow with, to be stated: the flow's",
	" * `Input` asks more than an id, and `psytogen add eval` fills none of it.",
	" * Write it where `record` calls this function, and delete the function.",
	" */",
	"const input = (): never => {",
	"\tthrow new Error(",
	'\t\t"{{flow}}.eval.ts states no input: write the one its recorded run starts {{Module}}.{{flow}} with, in place of input()",',
	"\t);",
	"};",
	"",
];

function replaced(
	text: string,
	lines: readonly string[],
	by: readonly string[],
): string {
	const parts = text.split(`\n${lines.join("\n")}\n`);
	if (parts.length !== 2) {
		throw new Error(
			`the eval template does not hold, once, the lines add eval rewrites: ${lines[0]}`,
		);
	}
	return parts.join(`\n${by.join("\n")}\n`);
}

const PAUSED: readonly (readonly [readonly string[], readonly string[]])[] = [
	[
		[
			"/** Where the history is cut: after the flow's start; and from it to the `pause` wait. */",
			"export const points = {",
			'\t"after-start": {},',
			'\t"until-pause": { until: "pause" },',
		],
		[
			"/** Where the history is cut: after the flow's start. */",
			"export const points = {",
			'\t"after-start": {},',
		],
	],
	[
		[
			"/** The flow under each change, a flow of the same name: as recorded, and its wait longer. */",
			"export const changes = {",
			"\tnone: () => definition(testDeps()),",
			'\t"pause-2ms": () => definition(testDeps({ pause: "2 millis" })),',
		],
		[
			"/** The flow under each change, a flow of the same name: as recorded. */",
			"export const changes = {",
			"\tnone: () => definition(testDeps()),",
		],
	],
	[
		[RECORD],
		["/** The flow's own run on the memory store; then its history. */"],
	],
];

function fitted(text: string, read: FlowRead): string {
	let out = text;
	if (read.answered === undefined || read.answered.length > 0) {
		out = replaced(out, NO_PERSON, A_PERSON);
	}
	if (read.unfilled !== undefined && read.unfilled.length > 0) {
		out = replaced(out, [RECORD], [...TO_STATE, RECORD]);
		out = replaced(out, [INPUT], [INPUT_TO_STATE]);
	}
	if (read.reacts !== undefined) {
		out = replaced(
			out,
			[FLOW],
			[`const KIND = ${JSON.stringify(read.reacts)};`, FLOW],
		);
		out = replaced(
			out,
			[STORE],
			[
				STORE,
				"\t\tyield* store.append([{ entityId: ENTITY, facts: [{ type: KIND }] }]);",
			],
		);
		out = replaced(
			out,
			[INPUT],
			["\t\t\tinput: { entityId: ENTITY, seq: 1, kind: KIND },"],
		);
	}
	if (read.paused === false || read.reacts !== undefined) {
		for (const [from, to] of PAUSED) out = replaced(out, from, to);
	}
	return out;
}

export function evalFiles(
	module: string,
	flow: string,
	agentType = false,
	read: FlowRead = { unfilled: [], answered: [] },
): Record<string, string> {
	const templates = readTemplates(templateDirectory("eval"));
	const path = evalFileOf(`${MODULES}/${module}`, flow);
	return {
		[path]: agentType
			? sortImports(
					substitute(
						readTemplates(templateDirectory("agent-type"))[
							"eval/eval.ts"
						] as string,
						{ Module: module, flow },
					),
				)
			: substitute(fitted(templates["eval.ts"] as string, read), {
					Module: module,
					flow,
				}),
		[`${MODULES}/${module}/evals.ts`]: templates["evals.ts"] as string,
	};
}

function listed(names: readonly string[]): string {
	return names.length < 2
		? names.join("")
		: `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`;
}

function fitLines(evalFile: string, file: string, read: FlowRead): string[] {
	const { unfilled = [], answered = [] } = read;
	const asks =
		unfilled.length === 1 && unfilled[0] === "id"
			? "states no id"
			: `requires ${listed(unfilled)} beside id`;
	const one = answered.length === 1;
	return [
		...(unfilled.length > 0
			? [
					`by hand: ${evalFile} states no input for its recorded run: the Input of ${file} ${asks}, which add eval does not fill; write the input in place of input() there; pnpm evals fails, saying so, until then`,
				]
			: []),
		...(answered.length > 0
			? [
					`by hand: ${evalFile} answers no person: ${file} lists ${one ? "the wait" : "the waits"} ${listed(answered)}, which a person answers; send ${one ? "its signal" : "their signals"} in the file's record and give scriptedPerson ${one ? "its answer" : "their answers"}; pnpm evals stops at the first such wait its run reaches until then`,
				]
			: []),
	];
}

export function evalDeclaration(module: string, flow: string): string[] {
	return [
		`export const ${flow}Eval = defineEval({`,
		`\tname: "${flow}",`,
		`\tmodule: "${module}",`,
		`\tflow: "${module}.${flow}",`,
		"});",
	];
}

export function evalBullet(): string[] {
	return [
		"- Evals: each in `backend/src/modules/<Module>/evals/<flow>/`, written by `psytogen add eval",
		"  <Module>.<flow>` and declared in the module's `evals.ts`. `pnpm evals [<name>]` runs them,",
		"  only when asked; `pnpm psytogen eval <Module>.<flow> --accept` writes the result, `<flow>.json`,",
		"  to review and commit. CI never accepts.",
		"  Detail: `pnpm psytogen project-evals --help`.",
	];
}

export function addEval(root: string, options: AddEvalOptions): AddEvalResult {
	const { module, flow } = options;
	const problem =
		moduleNameProblem(module, options) ?? flowNameProblem(flow, options);
	if (problem !== undefined) throw new Error(problem);
	const at = (path: string) => join(root, ...path.split("/"));
	if (!existsSync(at(DECLARATION))) {
		throw new Error(
			`add eval needs ${DECLARATION} under the root, as psytogen new writes it`,
		);
	}
	const directory = `${MODULES}/${module}`;
	if (!existsSync(at(`${directory}/module.ts`))) {
		throw new Error(
			`the module "${module}" is not in this project: no ${directory}/module.ts (add it with psytogen add module ${module})`,
		);
	}
	const file = `${directory}/flows/${flow}.ts`;
	if (!existsSync(at(file))) {
		throw new Error(
			`the flow "${flow}" is not in module ${module}: no ${file} (add it with psytogen add flow ${module}.${flow})`,
		);
	}

	const moduleEvals = `${directory}/evals.ts`;
	const declaration = evalDeclaration(module, flow);
	const identifier = `${flow}Eval`;
	const evalFile = evalFileOf(directory, flow);
	const found = readerOf("add eval", root).declaration(moduleEvals, identifier);
	if (found !== undefined) {
		const why = !existsSync(at(evalFile))
			? `${moduleEvals} already holds ${identifier}, and there is no ${evalFile}; add eval did not write it`
			: (olderFormProblem(
					moduleEvals,
					identifier,
					READ_FIELDS.eval.filter((field) => found.fields.has(field)),
				) ?? fieldsDiffer(moduleEvals, found, { name: flow, module }));
		if (why !== undefined) {
			throw new Error(`the eval "${flow}" is refused: ${why}`);
		}
	}

	const agentType = existsSync(at(`${directory}/flows/${flow}.tools.ts`));
	const deps = `${directory}/deps.ts`;
	const read: FlowRead =
		agentType || existsSync(at(evalFile))
			? { unfilled: [], answered: [] }
			: {
					...flowRead(readFileSync(at(file), "utf8"), file, flow),
					paused: existsSync(at(deps))
						? pausedIn(readFileSync(at(deps), "utf8"), deps)
						: undefined,
				};
	const byHand = fitLines(evalFile, file, read);
	const config = readTemplates(templateDirectory("project"))[
		EVALS_CONFIG
	] as string;
	const files = {
		...evalFiles(module, flow, agentType, read),
		[EVALS_CONFIG]: config,
	};
	const briefing = briefingPath(root);
	const insertions = [
		{
			file: briefing ?? briefingNamed(root),
			anchor: BRIEFING_ANCHOR,
			lines: evalBullet(),
		},
	];
	const key = by.declared(identifier);
	checkAnchors("add eval", root, files, [
		...(briefing === undefined ? [] : insertions),
		{ file: moduleEvals, anchor: "evals", lines: declaration, key },
	]);
	const result = writeTree(root, files);
	return {
		...result,
		insertions: [
			...insertions.map((insertion) => ({
				...insertion,
				outcome:
					briefing === undefined
						? "absent"
						: insertAtAnchor(
								at(insertion.file),
								BRIEFING_ANCHOR,
								insertion.lines,
							),
			})),
			{
				file: moduleEvals,
				anchor: "evals",
				lines: declaration,
				outcome: insertAtAnchor(at(moduleEvals), "evals", declaration, key),
			},
		],
		byHand,
	};
}
