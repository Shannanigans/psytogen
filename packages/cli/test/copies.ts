import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { parseSync } from "oxc-parser";

type Statement = ReturnType<typeof parseSync>["program"]["body"][number];

export interface Copy {
	name: string;
	text: string;
	files: string[];
}

export interface Own {
	name: string | RegExp;
	at: RegExp;
	why: string;
}

export const LINES = 3;

export const CEILING: Readonly<Record<string, number>> = {
	"afterAll()": 4,
};

export const OWN: readonly Own[] = [
	...[
		"Loaded",
		"Held",
		"fold",
		"next",
		"load",
		"ownerOf",
		"append",
		"watch",
	].map((name) => ({
		name,
		at: /^backend\/src\/modules\/[^/]+\/repository\.ts$/,
		why: "each module's repository, the one place its entity's facts are read and staged, typed by its own facts and state: alike only while the module reads its entity as add entity writes it",
	})),
	{
		name: /^[A-Z][A-Z0-9_]*_REFUSED$/,
		at: /^backend\/src\/modules\/[^/]+\/rule\.ts$/,
		why: "each module's words for a caller one of its rules refuses (following its flows, rebuilding its read models, a role its services ask), beside that rule, the one place to change them: alike only while two modules refuse alike",
	},
	{
		name: "rebuild",
		at: /^backend\/src\/modules\/[^/]+\/services\/rebuild\.ts$/,
		why: "each module's service rebuilding its own read models, asking its own rule and calling its own registration's rebuildOf: alike only while two modules rebuild as add read-model writes it",
	},
	{
		name: "COMMANDS",
		at: /^backend\/src\/modules\/[^/]+\/commands\/index\.ts$/,
		why: "each module's own commands, the one list add command and add read-model insert into: alike only while two modules hold the rebuild command alone",
	},
	{
		name: "rebuildOf",
		at: /^backend\/src\/modules\/[^/]+\/registration\.ts$/,
		why: "each module's repository function over its own read models' rebuild entries, whose deletes are its own: alike only while two modules rebuild as add read-model writes it",
	},
	...["Deps", "deps", "testDeps"].map((name) => ({
		name,
		at: /^backend\/src\/modules\/[^/]+\/deps\.ts$/,
		why: "each module's dependencies its flows are handed, the module's own to add to: alike only while two modules' flows need no more than add flow gives them",
	})),
	{
		name: "upcast",
		at: /^backend\/src\/modules\/[^/]+\/facts\.ts$/,
		why: "each module's steps reading its own facts' older versions, keyed by its own fact types: alike only while none of its facts has changed shape",
	},
	{
		name: "row",
		at: /^backend\/src\/modules\/[^/]+\/readModels\/[^/]+\.ts$/,
		why: "each read model's one place its table's columns are mapped, typed by its own table's model: alike only while the table holds the three columns every read model is born with",
	},
	{
		name: "judge",
		at: /^backend\/src\/modules\/[^/]+\/evals\/[^/]+\/[^/]+\.eval\.ts$/,
		why: "each eval's judge, under its own rubric: a scripted model until the engineer gives that eval a model",
	},
	{
		name: "clientLoader",
		at: /^clients\/[^/]+\/src\/pages\/[^/]+\.tsx$/,
		why: "a page rendered in the browser says so by this export of its own module, where React Router and the map's reader of pages read it",
	},
	{
		name: "HydrateFallback",
		at: /^clients\/[^/]+\/src\/pages\/[^/]+\.tsx$/,
		why: "what a page's server HTML shows until the browser renders it, an export of the page's own module, where React Router reads it",
	},
];

const HERE = "packages/cli/test/copies.ts";

const isSource = (name: string) =>
	/\.tsx?$/.test(name) && !/\.(?:test\.tsx?|d\.ts)$/.test(name);

function sourcesUnder(dir: string): string[] {
	const out: string[] = [];
	for (const entry of readdirSync(dir, { withFileTypes: true })) {
		const path = join(dir, entry.name);
		if (entry.isDirectory()) {
			if (entry.name !== "node_modules") out.push(...sourcesUnder(path));
		} else if (entry.isFile() && isSource(entry.name)) {
			out.push(path);
		}
	}
	return out;
}

function nameOf(statement: Statement): string {
	switch (statement.type) {
		case "ExportNamedDeclaration":
			return statement.declaration === null
				? "export { … }"
				: nameOf(statement.declaration);
		case "ExportDefaultDeclaration":
			return "default";
		case "VariableDeclaration": {
			const id = statement.declarations[0]?.id;
			return id?.type === "Identifier" ? id.name : "VariableDeclaration";
		}
		case "FunctionDeclaration":
		case "ClassDeclaration":
		case "TSInterfaceDeclaration":
		case "TSTypeAliasDeclaration":
		case "TSEnumDeclaration":
			return statement.id?.name ?? statement.type;
		case "ExpressionStatement": {
			const call = statement.expression;
			return call.type === "CallExpression" && call.callee.type === "Identifier"
				? `${call.callee.name}()`
				: statement.type;
		}
		default:
			return statement.type;
	}
}

function statementsOf(file: string): Map<string, string> {
	const source = readFileSync(file, "utf8");
	const { program, comments } = parseSync(file, source);
	const out = new Map<string, string>();
	for (const statement of program.body) {
		if (
			statement.type === "ImportDeclaration" ||
			statement.type === "ExportAllDeclaration" ||
			(statement.type === "ExportNamedDeclaration" && statement.source !== null)
		)
			continue;
		const node =
			statement.type === "ExportNamedDeclaration" &&
			statement.declaration !== null
				? statement.declaration
				: statement;
		let text = "";
		let at = node.start;
		for (const comment of comments) {
			if (comment.start < node.start || comment.end > node.end) continue;
			text += source.slice(at, comment.start);
			at = comment.end;
		}
		text += source.slice(at, node.end);
		const lines = text.split("\n").filter((line) => line.trim() !== "");
		if (lines.length < LINES) continue;
		out.set(text.replace(/\s+/g, " ").trim(), nameOf(statement));
	}
	return out;
}

export function copiesIn(roots: readonly string[]): Copy[] {
	const merged = new Map<string, Copy>();
	for (const root of roots) {
		const clients = statSync(join(root, "clients"), {
			throwIfNoEntry: false,
		})?.isDirectory()
			? readdirSync(join(root, "clients")).sort()
			: [];
		const groups =
			clients.length === 0
				? [["backend/src"]]
				: clients.map((name) => ["backend/src", `clients/${name}/src`]);
		for (const group of groups) {
			const held = new Map<string, Copy>();
			for (const service of group) {
				const dir = join(root, service);
				if (!statSync(dir, { throwIfNoEntry: false })?.isDirectory()) continue;
				for (const file of sourcesUnder(dir)) {
					const path = relative(root, file);
					for (const [text, name] of statementsOf(file)) {
						const copy = held.get(text) ?? { name, text, files: [] };
						copy.files.push(path);
						held.set(text, copy);
					}
				}
			}
			for (const [text, copy] of held) {
				if (copy.files.length < 2) continue;
				const into = merged.get(text) ?? { ...copy, files: [] };
				into.files = [...new Set([...into.files, ...copy.files])].sort();
				merged.set(text, into);
			}
		}
	}
	return [...merged.values()].sort(
		(a, b) => a.name.localeCompare(b.name) || a.text.localeCompare(b.text),
	);
}

export function copyProblems(
	copies: readonly Copy[],
	ceiling: Readonly<Record<string, number>> = CEILING,
	own: readonly Own[] = OWN,
): string[] {
	const counted = new Map<string, { files: string[]; beside: string[] }>();
	const placed = new Set<Own>();
	for (const copy of copies) {
		const theirs = own.find((each) =>
			typeof each.name === "string"
				? each.name === copy.name
				: each.name.test(copy.name),
		);
		const at =
			theirs === undefined
				? []
				: copy.files.filter((file) => theirs.at.test(file));
		if (theirs !== undefined && at.length > 0) placed.add(theirs);
		const files = copy.files.filter((file) => !at.includes(file));
		if (files.length === 0) continue;
		const was = counted.get(copy.name) ?? { files: [], beside: [] };
		counted.set(copy.name, {
			files: [...was.files, ...files],
			beside: [...was.beside, ...at],
		});
	}
	const problems: string[] = [];
	const names = [...new Set([...counted.keys(), ...Object.keys(ceiling)])];
	for (const name of names.sort((a, b) => a.localeCompare(b))) {
		const { files, beside } = counted.get(name) ?? { files: [], beside: [] };
		const where = `${files.join(", ")}${beside.length === 0 ? "" : `, beside its places' own in ${beside.join(", ")}`}`;
		const most = ceiling[name] ?? 0;
		if (files.length > most) {
			problems.push(
				most === 0
					? `a new copy: ${name}, the same text in ${where}. Write it once, where each file that uses it may import it, and import it from there; or, if each of its places writes its own on purpose, name it in OWN in ${HERE} with the reason.`
					: `${name}: the same text in ${files.length} files, at most ${most}: ${where}. Import it from where it lives; never copy it.`,
			);
		} else if (files.length < most) {
			problems.push(
				files.length === 0
					? `${name}: no longer copied; remove its line from CEILING in ${HERE}.`
					: `${name}: the same text in ${files.length} files, its ceiling ${most}; lower it to ${files.length} in CEILING in ${HERE}.`,
			);
		}
	}
	for (const each of own) {
		if (!placed.has(each))
			problems.push(
				`${each.name}: named in OWN, but none of its places holds a copy of it; remove its entry from OWN in ${HERE}.`,
			);
	}
	return problems;
}
