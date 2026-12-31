import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import type { ObjectExpression, Program } from "oxc-parser";
import { parseSync } from "oxc-parser";
import { PLACES, placeUnder } from "./layout.js";
import type { Manifest } from "./manifest.js";
import type { UnreadText } from "./readers/prisma.js";
import {
	asObject,
	exportedConstants,
	identifierName,
	isNode,
	keyName,
	stringValue,
	unwrap,
} from "./readers/syntax.js";
import { compareText } from "./text.js";
import { normalisePath } from "./tree.js";

export type FactEvolutionRead = {
	module: string;
	file: string;
	versions: Record<string, number>;
	upcast: string[];
};

export type RecordedVersion = { kind: string; version: number };

export type FactEvolutionSighting = {
	modules: FactEvolutionRead[];
	recorded: RecordedVersion[];
	unread: UnreadText[];
};

const FACTS_FILE = PLACES.facts.path;

const STEP = /^(.+)@([1-9][0-9]*)$/;

const NOT_VERSIONS = "versions is not an object literal of whole numbers";
const NOT_UPCAST = 'upcast is not an object literal keyed "<kind>@<from>"';
const NOT_PARSED = "facts.ts does not parse";
const NOT_THROUGH_EXPORT_ALL =
	"versions and upcast may come through export * from …, which is not read";
const NOT_A_HISTORY =
	"a history not read: not { facts: [{ kind, version? }, …] }";

function firstLine(text: string, node: { start: number; end: number }): string {
	return (text.slice(node.start, node.end).split("\n")[0] ?? "").trimEnd();
}

function isFile(root: string, path: string): boolean {
	const at = join(root, path);
	try {
		return existsSync(at) && statSync(at).isFile();
	} catch {
		return false;
	}
}

function isWhole(value: unknown): value is number {
	return typeof value === "number" && Number.isInteger(value) && value >= 1;
}

function wholeLiteral(node: unknown): number | undefined {
	const n = unwrap(node);
	if (!isNode(n) || n.type !== "Literal") return undefined;
	const value = (n as unknown as { value: unknown }).value;
	return isWhole(value) ? value : undefined;
}

function readVersions(o: ObjectExpression): Record<string, number> | undefined {
	const out: Record<string, number> = {};
	for (const p of o.properties) {
		if (p.type !== "Property" || p.kind !== "init" || p.method) {
			return undefined;
		}
		const key = keyName(p);
		const version = wholeLiteral(p.value);
		if (key === undefined || version === undefined) return undefined;
		out[key] = version;
	}
	return out;
}

function readUpcast(o: ObjectExpression): string[] | undefined {
	const keys = new Set<string>();
	for (const p of o.properties) {
		if (p.type !== "Property" || p.kind !== "init") return undefined;
		const key = keyName(p);
		if (key === undefined || !STEP.test(key)) return undefined;
		keys.add(key);
	}
	return [...keys].sort(compareText);
}

function boundNames(pattern: unknown): string[] {
	const name = identifierName(pattern);
	if (name !== undefined) return [name];
	if (!isNode(pattern)) return [];
	const p = pattern as unknown as {
		type: string;
		properties?: unknown[];
		elements?: unknown[];
		value?: unknown;
		left?: unknown;
		argument?: unknown;
	};
	switch (p.type) {
		case "ObjectPattern":
			return (p.properties ?? []).flatMap((x) =>
				isNode(x) && x.type === "RestElement"
					? boundNames((x as unknown as { argument: unknown }).argument)
					: boundNames((x as { value?: unknown }).value),
			);
		case "ArrayPattern":
			return (p.elements ?? []).flatMap(boundNames);
		case "AssignmentPattern":
			return boundNames(p.left);
		case "RestElement":
			return boundNames(p.argument);
		default:
			return [];
	}
}

function otherExports(program: Program): Set<string> {
	const names = new Set<string>();
	for (const statement of program.body) {
		if (statement.type === "ExportAllDeclaration") {
			if (statement.exportKind === "type" || statement.exported === null) {
				continue;
			}
			const name =
				identifierName(statement.exported) ?? stringValue(statement.exported);
			if (name !== undefined) names.add(name);
			continue;
		}
		if (statement.type !== "ExportNamedDeclaration") continue;
		const declaration = statement.declaration;
		if (declaration?.type === "VariableDeclaration") {
			for (const d of declaration.declarations) {
				const name = identifierName(d.id);
				if (
					declaration.kind !== "const" ||
					declaration.declare === true ||
					name === undefined ||
					!isNode(d.init)
				) {
					for (const bound of boundNames(d.id)) names.add(bound);
				}
			}
		} else if (
			declaration?.type === "FunctionDeclaration" ||
			declaration?.type === "ClassDeclaration" ||
			declaration?.type === "TSEnumDeclaration"
		) {
			const name = identifierName(declaration.id);
			if (name !== undefined) names.add(name);
		}
		if (statement.exportKind === "type") continue;
		for (const s of statement.specifiers) {
			if (s.exportKind === "type") continue;
			const name = identifierName(s.exported) ?? stringValue(s.exported);
			if (name !== undefined) names.add(name);
		}
	}
	return names;
}

function readModule(
	root: string,
	module: string,
	file: string,
): FactEvolutionRead | UnreadText | undefined {
	const text = readFileSync(join(root, file), "utf8");
	const parsed = parseSync(file, text);
	if (parsed.errors.length > 0) return { file, text: NOT_PARSED };
	const consts = exportedConstants(parsed.program);
	const other = otherExports(parsed.program);
	const constOf = (name: string) =>
		other.has(name)
			? undefined
			: consts.find((c) => c.name === name && isNode(c.init));
	const versionsConst = constOf("versions");
	const upcastConst = constOf("upcast");
	if (
		versionsConst === undefined &&
		upcastConst === undefined &&
		!other.has("versions") &&
		!other.has("upcast")
	) {
		return parsed.program.body.some(
			(statement) =>
				statement.type === "ExportAllDeclaration" &&
				statement.exportKind !== "type" &&
				statement.exported === null,
		)
			? { file, text: NOT_THROUGH_EXPORT_ALL }
			: undefined;
	}
	const otherForm = (name: string): UnreadText => ({
		file,
		text: `${name} is exported, but not as an exported const of an object literal`,
	});
	if (other.has("versions")) return otherForm("versions");
	let versions: Record<string, number> = {};
	if (versionsConst !== undefined) {
		const o = asObject(versionsConst.init);
		const read = o === undefined ? undefined : readVersions(o);
		if (read === undefined) {
			const at = versionsConst.init as { start: number; end: number };
			return {
				file,
				text: `${NOT_VERSIONS}: versions = ${firstLine(text, at)}`,
			};
		}
		versions = read;
	}
	if (other.has("upcast")) return otherForm("upcast");
	let upcast: string[] = [];
	if (upcastConst !== undefined) {
		const o = asObject(upcastConst.init);
		const read = o === undefined ? undefined : readUpcast(o);
		if (read === undefined) {
			const at = upcastConst.init as { start: number; end: number };
			return { file, text: `${NOT_UPCAST}: upcast = ${firstLine(text, at)}` };
		}
		upcast = read;
	}
	return { module, file, versions, upcast };
}

function historyFiles(root: string, service: string): string[] {
	const dir = normalisePath(service);
	return [
		placeUnder("source", "service"),
		placeUnder("tests", "service"),
	].flatMap((sub) => {
		const base = dir === "" ? sub : `${dir}/${sub}`;
		const at = join(root, base);
		if (!existsSync(at)) return [];
		return readdirSync(at, { recursive: true })
			.map((path) => `${base}/${String(path).split("\\").join("/")}`)
			.filter((path) => path.endsWith(".history.json") && isFile(root, path))
			.sort(compareText);
	});
}

function readHistory(
	root: string,
	file: string,
): RecordedVersion[] | undefined {
	let held: unknown;
	try {
		held = JSON.parse(readFileSync(join(root, file), "utf8"));
	} catch {
		return undefined;
	}
	if (typeof held !== "object" || held === null || Array.isArray(held)) {
		return undefined;
	}
	const facts = (held as { facts?: unknown }).facts;
	if (!Array.isArray(facts)) return undefined;
	const out: RecordedVersion[] = [];
	for (const fact of facts) {
		if (typeof fact !== "object" || fact === null) return undefined;
		const { kind, version = 1 } = fact as { kind?: unknown; version?: unknown };
		if (typeof kind !== "string" || !isWhole(version)) return undefined;
		out.push({ kind, version });
	}
	return out;
}

export function sightFactEvolution(
	root: string,
	manifest: Manifest,
	service: string,
): FactEvolutionSighting {
	const modules: FactEvolutionRead[] = [];
	const unread: UnreadText[] = [];
	const sorted = [...manifest.modules].sort(
		(a, b) =>
			compareText(normalisePath(a.path), normalisePath(b.path)) ||
			compareText(a.name, b.name),
	);
	for (const m of sorted) {
		const dir = normalisePath(m.path);
		const file = dir === "" ? FACTS_FILE : `${dir}/${FACTS_FILE}`;
		if (!isFile(root, file)) continue;
		const read = readModule(root, m.name, file);
		if (read === undefined) continue;
		if ("text" in read) unread.push(read);
		else modules.push(read);
	}
	const recorded: RecordedVersion[] = [];
	if (modules.length > 0) {
		for (const file of historyFiles(root, service)) {
			const facts = readHistory(root, file);
			if (facts === undefined) unread.push({ file, text: NOT_A_HISTORY });
			else recorded.push(...facts);
		}
	}
	return { modules, recorded, unread };
}

export type VersionsTable = {
	modules: {
		module: string;
		file: string;
		kinds: {
			kind: string;
			current: number;
			versions: { version: number; count: number; unreadable?: true }[];
		}[];
	}[];
};

export function currentVersion(read: FactEvolutionRead, kind: string): number {
	return read.versions[kind] ?? 1;
}

export function unreadableAt(
	read: FactEvolutionRead,
	kind: string,
	version: number,
): boolean {
	const current = currentVersion(read, kind);
	if (!isWhole(version) || version > current) return true;
	for (let from = version; from < current; from += 1) {
		if (!read.upcast.includes(`${kind}@${from}`)) return true;
	}
	return false;
}
