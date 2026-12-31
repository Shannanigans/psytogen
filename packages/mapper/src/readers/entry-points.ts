import { existsSync, readFileSync, statSync } from "node:fs";
import { join, posix } from "node:path";
import {
	compareText,
	exportTarget,
	isUnder,
	normalisePath,
	type Tree,
	tsconfigOf,
} from "../tree.js";
import type { EntryPoint } from "../vocabulary.js";
import type { UnreadText } from "./prisma.js";
import {
	type AnyNode,
	identifierName,
	isNode,
	parse,
	type Source,
	stringValue,
} from "./syntax.js";
import type { ReaderUnit, UnitInput, UnitReading } from "./unit.js";

const SCRIPT = /\.(ts|tsx|js)$/;

const OTHER_FORM = /\.(mjs|cjs|mts|cts|jsx)$/;

function inside(dir: string, name: string): string {
	return dir === "" ? name : `${dir}/${name}`;
}

function specifierOf(name: string, key: string): string {
	return key === "." ? name : `${name}/${key.slice(2)}`;
}

function outsideRoot(path: string): boolean {
	return path === ".." || path.startsWith("../") || path.startsWith("/");
}

function joined(...parts: string[]): string {
	return normalisePath(posix.normalize(posix.join(...parts)));
}

function entriesOf(exports: unknown): [string, unknown][] {
	const subpaths =
		typeof exports === "object" &&
		exports !== null &&
		!Array.isArray(exports) &&
		Object.keys(exports).some((k) => k.startsWith("."));
	const entries: [string, unknown][] = subpaths
		? Object.entries(exports as Record<string, unknown>)
		: [[".", exports]];
	return entries
		.filter(([key]) => key.startsWith("."))
		.sort(([a], [b]) => compareText(a, b));
}

function scriptFile(
	target: string,
	files: ReadonlySet<string>,
): string | undefined {
	if (files.has(target)) return target;
	const stem = target.endsWith(".d.ts")
		? target.slice(0, -".d.ts".length)
		: target.endsWith(".js")
			? target.slice(0, -".js".length)
			: undefined;
	if (stem === undefined) return undefined;
	return [`${stem}.ts`, `${stem}.tsx`].find((c) => files.has(c));
}

function relativeFile(
	from: string,
	specifier: string,
	files: ReadonlySet<string>,
): string | undefined {
	const target = joined(posix.dirname(from), specifier);
	if (target === "" || outsideRoot(target)) return undefined;
	const candidates = [target];
	if (target.endsWith(".js")) {
		const stem = target.slice(0, -".js".length);
		candidates.push(`${stem}.ts`, `${stem}.tsx`);
	}
	candidates.push(
		`${target}.ts`,
		`${target}.tsx`,
		`${target}/index.ts`,
		`${target}/index.tsx`,
	);
	return candidates.find((c) => files.has(c));
}

function firstLine(source: Source, node: AnyNode): string {
	return (
		source.text.slice(node.start, node.end).split(/\r?\n/)[0] ?? ""
	).trimEnd();
}

function exportName(node: unknown): string | undefined {
	return identifierName(node) ?? stringValue(node);
}

function declaredName(id: unknown): string | undefined {
	let n = id;
	while (isNode(n) && n.type === "TSQualifiedName") {
		n = (n as unknown as { left: unknown }).left;
	}
	return identifierName(n);
}

const ANOTHER_PACKAGE =
	"another package's names; export this package's own, declared here or with export { … } from \"./<file>.js\"";

const isRelative = (spec: string) =>
	spec.startsWith("./") || spec.startsWith("../");

function localNames(source: Source): {
	types: Set<string>;
	imported: Map<string, string>;
} {
	const types = new Set<string>();
	const imported = new Map<string, string>();
	for (const s of source.program.body) {
		const d = s.type === "ExportNamedDeclaration" ? s.declaration : s;
		if (
			d?.type === "TSTypeAliasDeclaration" ||
			d?.type === "TSInterfaceDeclaration"
		) {
			types.add(d.id.name);
		}
		if (s.type !== "ImportDeclaration") continue;
		const spec = s.source.value;
		for (const sp of s.specifiers) {
			const local = sp.local.name;
			const name =
				sp.type === "ImportDefaultSpecifier"
					? "default"
					: sp.type === "ImportSpecifier"
						? (exportName(sp.imported) ?? local)
						: undefined;
			imported.set(
				local,
				!isRelative(spec)
					? `${local} is imported here: ${ANOTHER_PACKAGE}`
					: `${local} is imported here; write export { ${
							name === undefined
								? "…"
								: name === local
									? local
									: `${name} as ${local}`
						} } from "${spec}"`,
			);
			if (sp.type !== "ImportSpecifier") {
				if (s.importKind === "type") types.add(sp.local.name);
				continue;
			}
			if (s.importKind === "type" || sp.importKind === "type") {
				types.add(sp.local.name);
			}
		}
	}
	return { types, imported };
}

type Names = {
	values: Set<string>;
	types: Set<string>;
	exports: Set<string>;
	seen: Set<string>;
};

class Reader {
	readonly unresolved: UnreadText[] = [];
	readonly sources = new Map<string, Source>();

	constructor(
		readonly root: string,
		readonly files: ReadonlySet<string>,
	) {}

	source(file: string): Source {
		const cached = this.sources.get(file);
		if (cached !== undefined) return cached;
		const source = parse(this.root, file);
		this.sources.set(file, source);
		return source;
	}

	unread(file: string, text: string): void {
		this.unresolved.push({ file, text });
	}

	names(file: string, into: Names, allTypes: boolean, followed: boolean): void {
		if (into.seen.has(file)) return;
		into.seen.add(file);
		const source = this.source(file);
		const here = localNames(source);
		const add = (name: string, type: boolean, from: string | undefined) => {
			if (followed && name === "default") return;
			(type || allTypes ? into.types : into.values).add(name);
			if (from !== undefined) into.exports.add(from);
		};
		const cannot = (node: AnyNode) =>
			this.unread(
				file,
				`an export the reader cannot name: ${firstLine(source, node)}`,
			);
		const unexported = (node: AnyNode, why: string) =>
			this.unread(
				file,
				`what ${firstLine(source, node).replace(/;$/, "")} exports is not read: ${why}`,
			);
		const fromOf = (node: AnyNode, spec: string): string | undefined => {
			if (!isRelative(spec)) {
				unexported(node, ANOTHER_PACKAGE);
				return undefined;
			}
			const target = relativeFile(file, spec, this.files);
			if (target === undefined) {
				this.unread(
					file,
					`export { … } from "${spec}" names no file the tree reads`,
				);
			}
			return target;
		};
		for (const s of source.program.body) {
			switch (s.type) {
				case "ExportNamedDeclaration": {
					const d = s.declaration;
					if (d !== null) {
						if (
							d.type === "TSTypeAliasDeclaration" ||
							d.type === "TSInterfaceDeclaration"
						) {
							add(d.id.name, true, file);
						} else if (d.type === "VariableDeclaration") {
							for (const v of d.declarations) {
								const name = identifierName(v.id);
								if (name === undefined) cannot(s);
								else add(name, false, file);
							}
						} else {
							const name =
								d.type === "TSModuleDeclaration" && d.kind === "global"
									? undefined
									: declaredName((d as { id?: unknown }).id);
							if (name === undefined) cannot(s);
							else add(name, false, file);
						}
						break;
					}
					const from = s.source === null ? file : fromOf(s, s.source.value);
					for (const sp of s.specifiers) {
						const name = exportName(sp.exported);
						if (name === undefined) {
							cannot(s);
							continue;
						}
						const local = exportName(sp.local);
						const typed =
							s.exportKind === "type" ||
							sp.exportKind === "type" ||
							(s.source === null &&
								local !== undefined &&
								here.types.has(local));
						const imported =
							s.source === null && local !== undefined
								? here.imported.get(local)
								: undefined;
						if (imported !== undefined) unexported(s, imported);
						add(name, typed, imported === undefined ? from : undefined);
					}
					break;
				}
				case "ExportAllDeclaration": {
					const typed = s.exportKind === "type";
					const spec = s.source.value;
					if (s.exported !== null) {
						const name = exportName(s.exported);
						if (name === undefined) cannot(s);
						else {
							unexported(
								s,
								isRelative(spec)
									? `write export { … } from "${spec}"`
									: ANOTHER_PACKAGE,
							);
							add(name, typed, undefined);
						}
						break;
					}
					if (!isRelative(spec)) {
						this.unread(
							file,
							`the names of export * from "${spec}" are not read: ${firstLine(source, s)}`,
						);
						break;
					}
					const target = relativeFile(file, spec, this.files);
					if (target === undefined) {
						this.unread(
							file,
							`export * from "${spec}" names no file the tree reads`,
						);
						break;
					}
					this.names(target, into, allTypes || typed, true);
					break;
				}
				case "ExportDefaultDeclaration":
					add("default", s.declaration.type === "TSInterfaceDeclaration", file);
					break;
				case "TSExportAssignment":
				case "TSNamespaceExportDeclaration":
					cannot(s);
					break;
				default:
					break;
			}
		}
	}
}

type TargetFile = { file: string; script: boolean } | { unread: string };

type EntryRead = { manifestFile: string; key: string; packed: boolean } & (
	| { name: string; file: string; script: true; runs: boolean }
	| { name: string; file: string; script: false }
	| { unread: string }
);

function* entriesRead(
	root: string,
	tree: Tree,
	files: ReadonlySet<string>,
): Generator<EntryRead> {
	for (const pkg of tree.packages ?? []) {
		const manifestFile = inside(pkg.dir, "package.json");
		const at = join(root, pkg.dir, "package.json");
		if (!existsSync(at)) continue;
		const json: unknown = JSON.parse(readFileSync(at, "utf8"));
		if (typeof json !== "object" || json === null || !("exports" in json)) {
			continue;
		}
		const { exports, files: packs } = json as {
			exports: unknown;
			files?: unknown;
		};
		const packed = Array.isArray(packs) && packs.length > 0;
		let config: { outDir?: string; rootDir?: string } | undefined;
		const tsconfig = () => {
			config ??= tsconfigOf(root, pkg.dir);
			return config;
		};
		const fileOf = (raw: string): TargetFile => {
			const target = joined(pkg.dir, raw);
			if (OTHER_FORM.test(target)) {
				return { unread: `: ${raw} is a module form the reader does not read` };
			}
			if (!SCRIPT.test(target)) {
				const onDisk = join(root, target);
				return outsideRoot(target) ||
					!existsSync(onDisk) ||
					!statSync(onDisk).isFile()
					? { unread: `: ${raw} is no file` }
					: { file: target, script: false };
			}
			const file = scriptFile(target, files);
			if (file !== undefined) return { file, script: true };
			const { outDir, rootDir } = tsconfig();
			const out = outDir === undefined ? undefined : joined(pkg.dir, outDir);
			if (out !== undefined && target !== out && isUnder(target, out)) {
				if (rootDir === undefined) {
					return {
						unread: `: ${raw} lies under outDir ${outDir}, but tsconfig.json states no rootDir`,
					};
				}
				const rest = out === "" ? target : target.slice(out.length + 1);
				const mapped = scriptFile(joined(pkg.dir, rootDir, rest), files);
				if (mapped !== undefined) return { file: mapped, script: true };
			}
			return { unread: `: ${raw} names no file the tree reads` };
		};
		const runs = (entry: unknown, file: string): boolean => {
			if (typeof entry === "string") return true;
			if (typeof entry !== "object" || entry === null || Array.isArray(entry)) {
				return false;
			}
			const conditions = Object.entries(entry);
			const read = ([k, v]: [string, unknown]) =>
				(k === "types" || k === "import" || k === "default") &&
				typeof v === "string";
			if (!conditions.every(read)) return false;
			const picked = conditions.find(([k]) => k !== "types");
			if (picked === undefined) return false;
			const found = fileOf(picked[1] as string);
			return "file" in found && found.script && found.file === file;
		};
		for (const [key, entry] of entriesOf(exports)) {
			if (entry === null) continue;
			const unread = (text: string): EntryRead => ({
				manifestFile,
				key,
				packed,
				unread: text,
			});
			if (key.includes("*")) {
				yield unread(" is a subpath pattern, not read");
				continue;
			}
			const raw = exportTarget(entry);
			if (raw === undefined) {
				yield unread(
					" gives no target the tree reads (types, import, default)",
				);
				continue;
			}
			const name = specifierOf(pkg.name, key);
			const found = fileOf(raw);
			if ("unread" in found) {
				yield unread(found.unread);
			} else if (found.script) {
				yield {
					manifestFile,
					key,
					packed,
					name,
					file: found.file,
					script: true,
					runs: runs(entry, found.file),
				};
			} else {
				yield {
					manifestFile,
					key,
					packed,
					name,
					file: found.file,
					script: false,
				};
			}
		}
	}
}

export function entryFiles(
	root: string,
	tree: Tree,
): ReadonlyMap<string, string> {
	const files = new Set(tree.files.map((f) => f.path));
	const out = new Map<string, string>();
	for (const entry of entriesRead(root, tree, files)) {
		if ("unread" in entry || !entry.script || !entry.runs) continue;
		out.set(entry.name, entry.file);
	}
	return out;
}

export function readEntryPoints(input: UnitInput): UnitReading {
	const { root, tree } = input;
	const reader = new Reader(root, new Set(tree.files.map((f) => f.path)));
	const points: EntryPoint[] = [];
	for (const entry of entriesRead(root, tree, reader.files)) {
		if ("unread" in entry) {
			reader.unread(
				entry.manifestFile,
				`exports "${entry.key}"${entry.unread}`,
			);
			continue;
		}
		const names: Names = {
			values: new Set(),
			types: new Set(),
			exports: new Set(),
			seen: new Set(),
		};
		if (entry.script) reader.names(entry.file, names, false, false);
		else names.exports.add(entry.file);
		points.push({
			kind: "entrypoint",
			name: entry.name,
			file: entry.file,
			values: [...names.values].sort(compareText),
			types: [...names.types].sort(compareText),
			...(names.exports.size === 0
				? {}
				: { exports: [...names.exports].sort(compareText) }),
			...(entry.packed ? { packed: true as const } : {}),
		});
	}
	points.sort((a, b) => compareText(a.name, b.name));
	return {
		reading: {
			sightings: [],
			sessions: false,
			tables: [],
			pages: [],
			unresolved: reader.unresolved,
			writes: [],
			...(points.length === 0 ? {} : { entryPoints: points }),
		},
		scope: { clients: [] },
	};
}

export const entryPoints: ReaderUnit = {
	name: "entry-points",
	read: readEntryPoints,
};
