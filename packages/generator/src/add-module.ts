import { existsSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { place } from "@psytogen/mapper";
import { readTemplates, substitute, templateDirectory } from "./templates.js";
import {
	by,
	checkAnchors,
	type InsertOutcome,
	insertAtAnchor,
	type KeyReader,
	linesOf,
	type PlannedInsertion,
	readerOf,
	shownOf,
	type WriteResult,
	wantedOf,
	writeTree,
} from "./write.js";

export type Formatting = {
	formatted?: boolean | undefined;
};

export const UNFORMATTED = "; run pnpm install first and the name is taken";

export const DECLARATION = place("declaration");

export const SOURCE = place("source");

export const COMPOSER = place("composer");

export const SERVER = place("server");

export function hasServer(root: string): boolean {
	return existsSync(join(root, ...SERVER.split("/")));
}

export function serverProblem(root: string, add: string): string | undefined {
	return hasServer(root)
		? undefined
		: `${add} is refused, nothing written: this project has no server and keeps no journal (no ${SERVER}); its one host is the command runner`;
}

const APP_ROUTER = "appRouter";

export const MODULES = place("modules");

export function modulesOf(root: string): string[] {
	const modules = join(root, ...MODULES.split("/"));
	return existsSync(modules)
		? readdirSync(modules, { withFileTypes: true })
				.filter((entry) => entry.isDirectory())
				.map((entry) => entry.name)
				.sort()
		: [];
}

export function needsModule(
	root: string,
	command: string,
	module: string,
): void {
	if (!existsSync(join(root, DECLARATION))) {
		throw new Error(
			`${command} needs ${DECLARATION} under the root, as psytogen new writes it`,
		);
	}
	const moduleFile = `${MODULES}/${module}/module.ts`;
	if (!existsSync(join(root, ...moduleFile.split("/")))) {
		throw new Error(
			`the module "${module}" is not in this project: no ${moduleFile} (add it with psytogen add module ${module})`,
		);
	}
}

export type Insertion = {
	file: string;
	anchor: string;
	line: string;
	outcome: InsertOutcome;
};

export type AddModuleResult = WriteResult & { insertions: Insertion[] };

export type AddModuleOptions = Formatting & {
	name: string;
};

const TRPC_RESERVED = ["then", "call", "apply"];

export function routerKey(name: string): string {
	return `${name.slice(0, 1).toLowerCase()}${name.slice(1)}`;
}

export const MODULE_NAME_MAX = 16;

export function moduleNameProblem(
	name: string,
	formatting: Formatting = {},
): string | undefined {
	if (!/^[A-Z][A-Za-z0-9]*$/.test(name)) {
		return `the module name "${name}" must start with an upper-case letter and hold only letters and digits`;
	}
	if (formatting.formatted !== true && name.length > MODULE_NAME_MAX) {
		return `the module name "${name}" is longer than ${MODULE_NAME_MAX} characters: its entity's decide.ts would pass the project's 80 columns, which its lint refuses${UNFORMATTED}`;
	}
	if (name === "App") {
		return `the module name "App" is refused: its router would be appRouter, the composer's own export`;
	}
	const key = routerKey(name);
	if (TRPC_RESERVED.includes(key)) {
		return `the module name "${name}" is refused: its key "${key}" is one tRPC's router() refuses (${TRPC_RESERVED.join(", ")})`;
	}
	return undefined;
}

export function moduleLines(name: string): {
	modulePath: string;
	key: string;
	routerImport: string;
} {
	const key = routerKey(name);
	return {
		modulePath: `"${MODULES}/${name}",`,
		key: `${key}: ${key}Router,`,
		routerImport: `import { moduleRouter as ${key}Router } from "../../modules/${name}/router.ts";`,
	};
}

export function moduleFiles(
	name: string,
	formatting: Formatting = {},
): Record<string, string> {
	const problem = moduleNameProblem(name, formatting);
	if (problem !== undefined) throw new Error(problem);
	const files: Record<string, string> = {};
	for (const [path, text] of Object.entries(
		readTemplates(templateDirectory("module")),
	)) {
		files[`${MODULES}/${name}/${path}`] = substitute(text, { Name: name });
	}
	return files;
}

export const MODULE_MARK = "module-tables";

export function markedByAddModule(text: string): boolean {
	return (
		linesOf(text).filter((line) => line.trim() === `// psytogen:${MODULE_MARK}`)
			.length === 1
	);
}

export function ruleLacking(
	reader: KeyReader,
	name: string,
	asked: string,
): string | undefined {
	const rules = `${MODULES}/${name}/rule.ts`;
	const there = [`${MODULES}/${name}/module.ts`, rules].some(
		(file) => reader.text(file) !== undefined,
	);
	return there && !reader.has(rules, "rules", by.declared(asked))
		? `the module ${name} is there, and this command did not write it (no ${asked} in ${rules}): give that module another name, or remove it if it holds nothing of yours`
		: undefined;
}

export function composerKeyTaken(
	reader: KeyReader,
	name: string,
): string | undefined {
	const key = routerKey(name);
	const declared = `${MODULES}/${name}/module.ts`;
	return reader.text(declared) === undefined &&
		reader.has(COMPOSER, "routers", by.property(key, APP_ROUTER))
		? `its key "${key}" is already in ${COMPOSER}, and there is no ${declared}; add module did not write it`
		: undefined;
}

export function moduleInsertions(name: string): PlannedInsertion[] {
	const lines = moduleLines(name);
	const key = routerKey(name);
	const routerKeyed = by.property(key, APP_ROUTER);
	return [
		{
			file: DECLARATION,
			anchor: "modulePaths",
			lines: [lines.modulePath],
			key: by.element(`${MODULES}/${name}`),
		},
		{
			file: COMPOSER,
			anchor: "routers",
			lines: [lines.key],
			key: routerKeyed,
		},
		{
			file: COMPOSER,
			anchor: "router-imports",
			lines: [lines.routerImport],
			key: by.imported([`${key}Router`], `../../modules/${name}/router.ts`),
			usedBy: [{ anchor: "routers", key: routerKeyed }],
		},
	];
}

export function addModule(
	root: string,
	options: AddModuleOptions,
): AddModuleResult {
	const { name } = options;
	const problem = moduleNameProblem(name, options);
	if (problem !== undefined) throw new Error(problem);
	const at = (path: string) => join(root, ...path.split("/"));
	if (!existsSync(at(DECLARATION))) {
		throw new Error(
			`add module needs ${DECLARATION} under the root, as psytogen new writes it`,
		);
	}
	const files = moduleFiles(name, options);
	const server = hasServer(root);
	if (!server) delete files[`${MODULES}/${name}/router.ts`];
	const declared = `${MODULES}/${name}/module.ts`;
	const reader = readerOf("add module", root);
	const held = reader.text(declared);
	if (held !== undefined && !markedByAddModule(held)) {
		throw new Error(
			`the module "${name}" is refused: ${declared} is there, and add module did not write it`,
		);
	}
	const taken = composerKeyTaken(reader, name);
	if (taken !== undefined) {
		throw new Error(`the module name "${name}" is refused: ${taken}`);
	}
	const planned = wantedOf(
		reader,
		moduleInsertions(name).filter((each) => server || each.file !== COMPOSER),
	);
	checkAnchors("add module", root, files, planned);
	const result = writeTree(root, files);
	const insertions: Insertion[] = planned.map((i) => {
		const { lines, ...shown } = shownOf(i);
		return {
			...shown,
			line: (typeof lines === "string" ? lines : lines[0]) as string,
			outcome: insertAtAnchor(at(i.file), i.anchor, i.lines, i.key),
		};
	});
	return { ...result, insertions };
}
