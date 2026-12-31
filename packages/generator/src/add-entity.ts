import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import {
	type Formatting,
	MODULES,
	markedByAddModule,
	moduleNameProblem,
	needsModule,
} from "./add-module.js";
import { factsInsertions, registrationFile } from "./registration.js";
import { ASK, HOOKS } from "./roles.js";
import { readTemplates, substitute, templateDirectory } from "./templates.js";
import {
	by,
	checkAnchors,
	exportsOf,
	exportsUnread,
	type InsertOutcome,
	insertAtAnchor,
	joinedImports,
	literalsOf,
	type PlannedInsertion,
	readerOf,
	type Served,
	shownOf,
	Unparsable,
	type WriteResult,
	wantedOf,
	writeTree,
} from "./write.js";

export type AddEntityOptions = Formatting & {
	name: string;
};

export type AddEntityResult = WriteResult & {
	insertions: {
		file: string;
		anchor: string;
		lines: readonly string[];
		outcome: InsertOutcome;
	}[];
};

export function hasEntity(
	root: string,
	name: string,
	pending: Readonly<Record<string, string>> = {},
): boolean {
	const path = `${MODULES}/${name}/entities.ts`;
	return (
		existsSync(join(root, ...path.split("/"))) || Object.hasOwn(pending, path)
	);
}

export function needsEntity(
	root: string,
	command: string,
	name: string,
	pending: Readonly<Record<string, string>> = {},
): void {
	const directory = `${MODULES}/${name}`;
	const module = `${directory}/module.ts`;
	const held =
		existsSync(join(root, ...module.split("/"))) ||
		Object.hasOwn(pending, module);
	if (held && !hasEntity(root, name, pending)) {
		throw new Error(
			`${command} is refused, nothing written: the module "${name}" has no entity, which ${command} needs: no ${directory}/entities.ts (add it with psytogen add entity ${name})`,
		);
	}
}

export function entityFiles(name: string): Record<string, string> {
	const files = registrationFile(name);
	for (const [path, text] of Object.entries(
		readTemplates(templateDirectory("entity")),
	)) {
		files[`${MODULES}/${name}/${path}`] = substitute(text, { Name: name });
	}
	return files;
}

const CREATE_RULE = "mayCreate";

function createLines(name: string, auth: boolean): string[] {
	return [
		"",
		`export const ${CREATE_RULE} = rule(anyone);`,
		"",
		"export const CREATE_REFUSED = {",
		`\treason: (id: string) => \`${name} \${id}: you may not create it\`,`,
		`\tnext: "${auth ? "sign in as someone who may" : ASK}",`,
		"};",
	];
}

export function createRuleInsertions(
	name: string,
	held: string | undefined,
	auth: boolean,
): PlannedInsertion[] {
	const file = `${MODULES}/${name}/rule.ts`;
	const asked: Served = { anchor: "rules", key: by.declared(CREATE_RULE) };
	return [
		...joinedImports(
			file,
			held,
			"rule-imports",
			["anyone", "rule"].map((word) => [word, [asked]] as const),
			"@psytogen/flow",
		),
		{ file, ...asked, lines: createLines(name, auth) },
	];
}

export function addEntity(
	root: string,
	options: AddEntityOptions,
): AddEntityResult {
	const { name } = options;
	const problem = moduleNameProblem(name, options);
	if (problem !== undefined) throw new Error(problem);
	const at = (path: string) => join(root, ...path.split("/"));
	needsModule(root, "add entity", name);
	const declared = `${MODULES}/${name}/module.ts`;
	const reader = readerOf("add entity", root);
	if (!markedByAddModule(reader.text(declared) ?? "")) {
		throw new Error(
			`add entity is refused, nothing written: ${declared} is there, and add module did not write it`,
		);
	}
	const files = entityFiles(name);
	if (hasEntity(root, name)) {
		return {
			written: [],
			skipped: Object.keys(files)
				.filter((path) => existsSync(at(path)))
				.sort(),
			insertions: [],
		};
	}
	const rules = `${MODULES}/${name}/rule.ts`;
	const planned = wantedOf(reader, [
		...createRuleInsertions(name, reader.text(rules), existsSync(at(HOOKS))),
		...factsInsertions(name),
	]);
	checkAnchors("add entity", root, files, planned);
	const result = writeTree(root, files);
	return {
		...result,
		insertions: planned.map((insertion) => {
			const shown = shownOf(insertion);
			return {
				file: shown.file,
				anchor: shown.anchor,
				lines: typeof shown.lines === "string" ? [shown.lines] : shown.lines,
				outcome: insertAtAnchor(
					at(insertion.file),
					insertion.anchor,
					insertion.lines,
					insertion.key,
				),
			};
		}),
	};
}

export function samplesOf(name: string): string {
	return `${MODULES}/${name}/samples.ts`;
}

export function samplesFile(name: string): Record<string, string> {
	const text = readTemplates(templateDirectory("entity"))["samples.ts"];
	return { [samplesOf(name)]: substitute(text as string, { Name: name }) };
}

export function takesCreate(root: string, name: string): boolean | undefined {
	const path = `${MODULES}/${name}/decide.ts`;
	const at = join(root, ...path.split("/"));
	if (!existsSync(at)) return undefined;
	try {
		return literalsOf(
			readFileSync(at, "utf8"),
			path,
			"Command",
			"type",
		)?.includes("create");
	} catch (error) {
		if (error instanceof Unparsable) return undefined;
		throw error;
	}
}

export function givesCreate(root: string, name: string): boolean | undefined {
	const path = samplesOf(name);
	const at = join(root, ...path.split("/"));
	if (!existsSync(at)) return undefined;
	try {
		const text = readFileSync(at, "utf8");
		if (exportsOf(text, path).includes("sampleCreate")) return true;
		return exportsUnread(text, path) ? undefined : false;
	} catch (error) {
		if (error instanceof Unparsable) return undefined;
		throw error;
	}
}

export function samplesFor(
	root: string,
	command: string,
	name: string,
	held: boolean,
): { files: Record<string, string>; byHand: string[] } {
	if (held) return { files: {}, byHand: [] };
	if (takesCreate(root, name) !== false) {
		return { files: samplesFile(name), byHand: [] };
	}
	return {
		files: {},
		byHand: [
			`by hand: ${samplesOf(name)} is not written: ${MODULES}/${name}/decide.ts takes no create command, which the samples ${command} writes send; the tests it wrote read sampleFacts from that file, so write the module's samples before pnpm typecheck (for a corpus's module, psytogen add corpus ${name} again writes its own)`,
		],
	};
}
