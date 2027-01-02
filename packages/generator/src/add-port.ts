import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { MODELS_MODULE, modelsAdapter } from "./add-models-adapter.js";
import {
	type Formatting,
	MODULES,
	moduleNameProblem,
	needsModule,
} from "./add-module.js";
import { definerNameProblem } from "./add-service.js";
import { ENV_FILE } from "./new-project.js";
import { roleConstant } from "./roles.js";
import { fit, importLines } from "./templates.js";
import { type Variable, withVariables } from "./variables.js";
import {
	by,
	checkAnchors,
	type InsertOutcome,
	insertAtAnchor,
	type PlannedInsertion,
	readerOf,
	type WriteResult,
	wantedOf,
	writeTree,
} from "./write.js";

export type AddPortOptions = Formatting & { module: string; name: string };

export type AddAdapterOptions = Formatting & {
	module: string;
	port: string;
	name: string;
};

export type AddPortResult = WriteResult & {
	insertions: {
		file: string;
		anchor: string;
		lines: readonly string[];
		outcome: InsertOutcome;
	}[];
	byHand?: string[];
};

export type AdapterPlan = {
	needs: readonly { file: string; says: string }[];
	files: (held: string) => Record<string, string>;
	insertions: PlannedInsertion[];
	byHand?: string[];
	variables?: readonly Variable[];
};

export const FIRST_ADAPTER = "development";

export function portPath(module: string, name: string): string {
	return `${MODULES}/${module}/ports/${name}.ts`;
}

export function portGatewayPath(module: string, name: string): string {
	return `${MODULES}/${module}/gateways/${name}.ts`;
}

export function adapterIn(at: string, port: string, name: string): string {
	return `${at}/adapters/${port}/${name}/index.ts`;
}

export function adapterPath(
	module: string,
	port: string,
	name: string,
): string {
	return adapterIn(`${MODULES}/${module}`, port, name);
}

export function portVariable(module: string, port: string): string {
	return `${roleConstant(`${module.charAt(0).toLowerCase()}${module.slice(1)}`)}_${roleConstant(port)}`;
}

const capitalised = (name: string) =>
	`${name.charAt(0).toUpperCase()}${name.slice(1)}`;

const text = (lines: readonly string[]) => `${lines.join("\n")}\n`;

export function portText(name: string): string {
	const Name = capitalised(name);
	return text([
		'import { port } from "@psytogen/flow";',
		'import { Effect } from "effect";',
		"",
		`export interface ${Name} {`,
		"\treadonly send: (id: string) => Effect.Effect<{ readonly id: string }>;",
		"}",
		"",
		`const contract = (adapter: ${Name}) =>`,
		"\tEffect.gen(function* () {",
		'\t\tconst { id } = yield* adapter.send("contract");',
		'\t\tif (id !== "contract") {',
		'\t\t\treturn yield* Effect.die(new Error("send answered another id"));',
		"\t\t}",
		"\t});",
		"",
		...fit(`export const ${name}Port = port("${name}", contract);`, [
			`export const ${name}Port = port(`,
			`\t"${name}",`,
			"\tcontract,",
			");",
		]),
	]);
}

export function adapterText(port: string, name: string): string {
	const send = "send: (id) => Effect.succeed({ id }),";
	const opened = `export const ${name} = adapter(${port}Port, "${name}", () => ({`;
	const made = fit(opened, [
		`export const ${name} = adapter(`,
		`\t${port}Port,`,
		`\t"${name}",`,
		"\t() => ({",
		`\t\t${send}`,
		"\t}),",
		");",
	]);
	return text([
		'import { adapter } from "@psytogen/flow";',
		'import { Effect } from "effect";',
		...importLines([`${port}Port`], `../../../ports/${port}.ts`),
		"",
		...(made.length === 1 ? [opened, `\t${send}`, "}));"] : made),
	]);
}

function blankText(port: string, name: string): string {
	const Name = capitalised(port);
	return text([
		'import { adapter } from "@psytogen/flow";',
		...fit(
			`import { type ${Name}, ${port}Port } from "../../../ports/${port}.ts";`,
			[
				"import {",
				`\ttype ${Name},`,
				`\t${port}Port,`,
				`} from "../../../ports/${port}.ts";`,
			],
		),
		"",
		`// Answer each member of ${Name}: pnpm typecheck names those missing.`,
		...fit(
			`export const ${name} = adapter(${port}Port, "${name}", (): ${Name} => ({}));`,
			[
				`export const ${name} = adapter(`,
				`\t${port}Port,`,
				`\t"${name}",`,
				`\t(): ${Name} => ({}),`,
				");",
			],
		),
	]);
}

const unformatted = (code: string) => code.replace(/[\s;,"'()]/g, "");

export function adapterFiles(
	{ module, port, name }: AddAdapterOptions,
	held: string,
): Record<string, string> {
	const file = adapterPath(module, port, name);
	return {
		[file]:
			unformatted(held) === unformatted(portText(port))
				? adapterText(port, name)
				: blankText(port, name),
		[file.replace(/\.ts$/, ".test.ts")]: adapterTestText(port, name),
	};
}

export function adapterInsertions({
	module,
	port,
	name,
}: AddAdapterOptions): PlannedInsertion[] {
	const file = portGatewayPath(module, port);
	const from = `../adapters/${port}/${name}/index.ts`;
	const listed = { anchor: "adapters", key: by.property(name) };
	return [
		{
			file,
			anchor: "imports",
			lines: importLines([name], from),
			key: by.imported([name], from),
			usedBy: [listed],
		},
		{ file, ...listed, lines: [`${name},`] },
	];
}

export function adapterTestText(port: string, name: string): string {
	return text([
		'import { Effect } from "effect";',
		'import { test } from "vitest";',
		...importLines([`${port}Port`], `../../../ports/${port}.ts`),
		`import { ${name} } from "./index.ts";`,
		"",
		`test("the adapter holds its port's contract", async () => {`,
		...fit(`\tawait Effect.runPromise(${port}Port.contract(${name}.make()));`, [
			"\tawait Effect.runPromise(",
			`\t\t${port}Port.contract(${name}.make()),`,
			"\t);",
		]),
		"});",
	]);
}

export function portReaches(name: string): string {
	return `the ${name} port's adapters`;
}

export function portGatewayText(module: string, name: string): string {
	const variable = portVariable(module, name);
	return text([
		'import { bind, gateway } from "@psytogen/flow";',
		...importLines([variable], "../../../providers/env/env.ts"),
		...importLines(
			[FIRST_ADAPTER],
			`../adapters/${name}/${FIRST_ADAPTER}/index.ts`,
		),
		...importLines([`${name}Port`], `../ports/${name}.ts`),
		"",
		"// psytogen:imports",
		"",
		"const bound = bind(",
		`\t${name}Port,`,
		"\t{",
		`\t\t${FIRST_ADAPTER},`,
		"\t\t// psytogen:adapters",
		"\t},",
		`\t${variable},`,
		");",
		"",
		`export const ${name} = gateway(bound.send, {`,
		"\tsends: true,",
		`\treaches: ${JSON.stringify(portReaches(name))},`,
		"});",
	]);
}

function portVariableEntry(module: string, name: string): Variable {
	const variable = portVariable(module, name);
	return {
		name: variable,
		lines: [
			`# The adapter answering the port ${module}.${name}; unset, ${FIRST_ADAPTER} under NODE_ENV=development.`,
			`# ${variable}=`,
		],
	};
}

export function portOptionsProblem(
	options: AddPortOptions,
): string | undefined {
	return (
		moduleNameProblem(options.module, options) ??
		definerNameProblem("port", options.name, options)
	);
}

export function adapterOptionsProblem(
	options: AddAdapterOptions,
): string | undefined {
	const { name, port } = options;
	return (
		portOptionsProblem({ ...options, name: port }) ??
		definerNameProblem("adapter", name, options) ??
		(name === port || name === `${port}Port`
			? `the adapter name "${name}" is refused: the port's files bind it`
			: undefined)
	);
}

function written(
	command: string,
	root: string,
	files: Record<string, string>,
	planned: PlannedInsertion[],
): AddPortResult {
	const wanted = wantedOf(readerOf(command, root, files), planned);
	checkAnchors(command, root, files, wanted);
	const result = writeTree(root, files);
	const insertions = wanted.map((insertion) => ({
		file: insertion.file,
		anchor: insertion.anchor,
		lines:
			typeof insertion.lines === "string" ? [insertion.lines] : insertion.lines,
		outcome: insertAtAnchor(
			join(root, ...insertion.file.split("/")),
			insertion.anchor,
			insertion.lines,
			insertion.key,
		),
	}));
	return { ...result, insertions };
}

export function addPort(root: string, options: AddPortOptions): AddPortResult {
	const problem = portOptionsProblem(options);
	if (problem !== undefined) throw new Error(problem);
	const { module, name } = options;
	needsModule(root, "add port", module);
	const variable = portVariable(module, name);
	const files = {
		[portPath(module, name)]: portText(name),
		[adapterPath(module, name, FIRST_ADAPTER)]: adapterText(
			name,
			FIRST_ADAPTER,
		),
		[adapterPath(module, name, FIRST_ADAPTER).replace(/\.ts$/, ".test.ts")]:
			adapterTestText(name, FIRST_ADAPTER),
		[portGatewayPath(module, name)]: portGatewayText(module, name),
	};
	const result = written("add port", root, files, [
		{
			file: ENV_FILE,
			anchor: "config",
			lines: [
				...fit(
					`export const ${variable} = Config.String("${variable}").pipe(`,
					[
						`export const ${variable} = Config.String(`,
						`\t"${variable}",`,
						").pipe(",
					],
				),
				`\tinDevelopment(Config.succeed("${FIRST_ADAPTER}")),`,
				");",
			],
			key: by.declared(variable),
		},
	]);
	return withVariables(root, result, [portVariableEntry(module, name)]);
}

function moduleAdapter(options: AddAdapterOptions): AdapterPlan {
	const { module, port } = options;
	const says = `(add it with psytogen add port ${module}.${port})`;
	return {
		needs: [portPath(module, port), portGatewayPath(module, port)].map(
			(file) => ({ file, says }),
		),
		files: (held) => adapterFiles(options, held),
		insertions: adapterInsertions(options),
	};
}

export function addAdapter(
	root: string,
	options: AddAdapterOptions,
): AddPortResult {
	const problem = adapterOptionsProblem(options);
	if (problem !== undefined) throw new Error(problem);
	const { module, port } = options;
	const ofModels = module === MODELS_MODULE;
	if (!ofModels) needsModule(root, "add adapter", module);
	const plan = ofModels ? modelsAdapter(root, options) : moduleAdapter(options);
	const [held = ""] = plan.needs.map(({ file, says }) => {
		const path = join(root, ...file.split("/"));
		if (existsSync(path)) return readFileSync(path, "utf8");
		throw new Error(
			`the port "${module}.${port}" is not in this project: no ${file} ${says}`,
		);
	});
	const result = written(
		"add adapter",
		root,
		plan.files(held),
		plan.insertions,
	);
	return withVariables(
		root,
		plan.byHand === undefined ? result : { ...result, byHand: plan.byHand },
		plan.variables ?? [],
	);
}
