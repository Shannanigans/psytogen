import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

export const LINE_WIDTH = 80;
export const TAB_WIDTH = 2;

export const TEMPLATE_KEYS = [
	"name",
	"packageManager",
	"mapper",
	"cli",
	"database",
	"port",
	"flow",
	"runtime",
	"effect",
] as const;

export type TemplateKey = (typeof TEMPLATE_KEYS)[number];

export const MODULE_TEMPLATE_KEYS = ["Name"] as const;

export type ModuleTemplateKey = (typeof MODULE_TEMPLATE_KEYS)[number];

export const FLOW_TEMPLATE_KEYS = [
	"Module",
	"flow",
	"retryAnswer",
	"on",
	"kind",
	"entity",
] as const;

export type FlowTemplateKey = (typeof FLOW_TEMPLATE_KEYS)[number];

export const READ_MODEL_TEMPLATE_KEYS = [
	"Module",
	"name",
	"Name",
	"Entity",
	"table",
] as const;

export type ReadModelTemplateKey = (typeof READ_MODEL_TEMPLATE_KEYS)[number];

export const PAGE_TEMPLATE_KEYS = [
	"name",
	"Name",
	"key",
	"Entity",
	"flow",
	"paths",
	"access",
	"policy",
] as const;

export type PageTemplateKey = (typeof PAGE_TEMPLATE_KEYS)[number];

export const SEO_TEMPLATE_KEYS = ["Module", "key", "name"] as const;

export type SeoTemplateKey = (typeof SEO_TEMPLATE_KEYS)[number];

export const COMMAND_TEMPLATE_KEYS = [
	"key",
	"name",
	"service",
	"alias",
] as const;

export type CommandTemplateKey = (typeof COMMAND_TEMPLATE_KEYS)[number];

export const CORPUS_TEMPLATE_KEYS = [
	"Module",
	"key",
	"readModel",
	"index",
	"chunk",
	"dims",
	"retryAnswer",
	"roleOf",
	"read",
	"write",
] as const;

export type CorpusTemplateKey = (typeof CORPUS_TEMPLATE_KEYS)[number];

export type TemplateValues = Record<TemplateKey, string>;

export type TemplateSet =
	| "project"
	| "auth"
	| "no-server"
	| "module"
	| "entity"
	| "mcp"
	| "surface"
	| "flow"
	| "flow-provider"
	| "eval"
	| "migration"
	| "read-model"
	| "seo"
	| "command"
	| "command-provider"
	| "provisioning"
	| "agent"
	| "agent-type"
	| "memory"
	| "models"
	| "corpus"
	| "table"
	| "files"
	| "files-sent"
	| "policies"
	| "gdpr"
	| "deploy"
	| "deploy-module"
	| "deploy-railway"
	| "backup"
	| `clients/${string}`;

export function templateDirectory(set: TemplateSet): string {
	return join(import.meta.dirname, "..", "templates", set);
}

function compare(a: string, b: string): number {
	return a < b ? -1 : a > b ? 1 : 0;
}

export function readTemplates(directory: string): Record<string, string> {
	const found: [string, string][] = [];
	const walk = (prefix: string): void => {
		const entries = readdirSync(join(directory, prefix), {
			withFileTypes: true,
		});
		for (const entry of entries) {
			const path = prefix === "" ? entry.name : `${prefix}/${entry.name}`;
			if (entry.name.includes("{{")) {
				throw new Error(`template ${path}: a file name holds a placeholder`);
			}
			if (entry.isDirectory()) walk(path);
			else found.push([path, readFileSync(join(directory, path), "utf8")]);
		}
	};
	walk("");
	found.sort((a, b) => compare(a[0], b[0]));
	return Object.fromEntries(found);
}

export function substitute(
	text: string,
	values: Readonly<Record<string, string>>,
): string {
	return text.replace(/\{\{([^}]*)\}\}/g, (_, key: string) => {
		const value = Object.hasOwn(values, key) ? values[key] : undefined;
		if (value === undefined) throw new Error(`unknown placeholder {{${key}}}`);
		return JSON.stringify(value).slice(1, -1);
	});
}

function nameStatements(
	name: string,
): readonly { line: string; broken: readonly string[] }[] {
	return [
		{
			line: `export const service = { name: "${name}", path: "backend" };`,
			broken: [
				"export const service = {",
				`\tname: "${name}",`,
				'\tpath: "backend",',
				"};",
			],
		},
		{
			line: `process.stdout.write(\`${name} server listening on \${address}\\n\`);`,
			broken: [
				"process.stdout.write(",
				`\t\`${name} server listening on \${address}\\n\`,`,
				");",
			],
		},
		{
			line: `export const SITE_NAME = "${name}";`,
			broken: ["export const SITE_NAME =", `\t"${name}";`],
		},
	];
}

export const fit = (
	line: string,
	broken: readonly string[],
): readonly string[] =>
	line.replaceAll("\t", " ".repeat(TAB_WIDTH)).length > LINE_WIDTH
		? broken
		: [line];

export const tablesLines = (names: readonly string[]): readonly string[] =>
	fit(`\ttables: [${names.map((name) => `"${name}"`).join(", ")}],`, [
		"\ttables: [",
		...names.map((name) => `\t\t"${name}",`),
		"\t],",
	]);

export function importLines(names: readonly string[], from: string): string[] {
	const line = `import { ${names.join(", ")} } from "${from}";`;
	return names.length === 1
		? [line]
		: [
				...fit(line, [
					"import {",
					...names.map((name) => `\t${name},`),
					`} from "${from}";`,
				]),
			];
}

export function fittedLines(
	text: string,
	statements: readonly { line: string; broken: readonly string[] }[],
): string {
	const columns = (line: string) =>
		line.replaceAll("\t", " ".repeat(TAB_WIDTH)).length;
	const wide = statements.filter(({ line }) => columns(line) > LINE_WIDTH);
	if (wide.length === 0) return text;
	return text
		.split("\n")
		.flatMap((each) => wide.find(({ line }) => line === each)?.broken ?? [each])
		.join("\n");
}

export function fitted(text: string, name: string): string {
	return fittedLines(text, nameStatements(name));
}
