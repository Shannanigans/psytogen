import { approversWords, CUSTOM, isRung } from "./admits.js";
import type { PageOutsideBase } from "./client-base.js";
import { clientPages } from "./client-pages.js";
import { coverer } from "./cover.js";
import {
	type EvalSighting,
	evalDirectory,
	evalFile,
	evalResultFile,
} from "./eval-sighting.js";
import type { FactEvolutionSighting } from "./fact-evolution.js";
import { type FormName, optOutsOf, placeState } from "./forms.js";
import {
	PLACES,
	placeInModules,
	placeUnder,
	SERVICE_DECLARATION,
} from "./layout.js";
import type { Manifest } from "./manifest.js";
import { peopleOf } from "./marks.js";
import { purposeMissing } from "./platform.js";
import type { CommandSighting } from "./readers/command-registry.js";
import type { FactsRead } from "./readers/facts.js";
import type { PageSighting } from "./readers/pages/index.js";
import type { PortReading } from "./readers/port-calls.js";
import type {
	SchemaColumn,
	SchemaModel,
	UnreadText,
} from "./readers/prisma.js";
import type { TemplateSighting } from "./readers/templates.js";
import type {
	FlowSighting,
	GatewayOffer,
	HandlerReading,
	ReadRoute,
	ReadScope,
	RepositorySighting,
	ServiceOffer,
	ServiceSighting,
	Sighting,
	SqlRead,
	TableWrite,
	ToolSighting,
	Unlisted,
} from "./reading.js";
import {
	type RetentionsRead,
	refusedPeriods,
	streamKinds,
} from "./retentions.js";
import { everyStep, type ReadDependency, type Step } from "./steps.js";
import { projectionOf, readWaits, tableResolver } from "./supply.js";
import {
	compareText,
	isUnder,
	normalisePath,
	type Tree,
	type TreePackage,
} from "./tree.js";
import {
	AGENT_TYPE_ACCESS,
	type Binding,
	type DatabaseTaker,
	type ReadModel,
	type TableException,
	type TableExceptionOp,
	tableKind,
	type WaitAnswer,
	type WrittenCaller,
} from "./vocabulary.js";

export type { ReadScope, Sighting } from "./reading.js";

export type Deviation =
	| { kind: "unmanaged-file"; file: string }
	| {
			kind: "forbidden-import";
			file: string;
			specifier: string;
			fromLayer: string;
			toLayer: string;
	  }
	| {
			kind: "module-cycle";
			modules: string[];
			imports: ModuleImport[];
			file: string;
	  }
	| {
			kind: "undeclared-surface";
			name: string;
			binding: Binding;
			file: string;
	  }
	| {
			kind: "facts-mutated";
			table: string;
			op: TableWrite["op"];
			file: string;
	  }
	| ({ kind: "page-outside-base" } & PageOutsideBase)
	| { kind: "outside-the-form"; file: string; form: FormName; text: string }
	| {
			kind: "out-of-place";
			file: string;
			sighted: PlacedKind;
			name: string;
			place: string;
	  }
	| { kind: "opt-out-unused"; file: string }
	| {
			kind: "exception-unused";
			table: string;
			op: TableExceptionOp;
			file: string;
	  }
	| {
			kind: "surface-ambiguous";
			name: string;
			binding: Binding;
			file: string;
	  }
	| {
			kind: "kept-differs";
			readModel: string;
			table: string;
			op: Exclude<TableWrite["op"], "cascade">;
			file: string;
			way: "inline" | "after";
	  }
	| {
			kind: "rebuild-missing";
			readModel: string;
			file: string;
	  }
	| {
			kind: "undeclared-flow";
			name: string;
			file: string;
	  }
	| {
			kind: "flow-unlisted";
			name: string;
			by: string;
			list: Unlisted["list"];
			file: string;
	  }
	| {
			kind: "facts-unlisted";
			module: string;
			by: string;
			list: Unlisted["list"];
			file: string;
	  }
	| {
			kind: "wait-unlisted";
			flow: string;
			wait: string;
			file: string;
	  }
	| {
			kind: "wait-reserved";
			flow: string;
			wait: string;
			file: string;
	  }
	| {
			kind: "reaction-unowned";
			flow: string;
			fact: string;
			file: string;
	  }
	| {
			kind: "reaction-started";
			flow: string;
			started: string;
			file: string;
	  }
	| {
			kind: "wait-unanswerable";
			flow: string;
			wait: string;
			answer: WaitAnswer;
			file: string;
	  }
	| {
			kind: "page-tool-unknown";
			page: string;
			tool: string;
			file: string;
	  }
	| {
			kind: "page-call-unknown";
			page: string;
			surface: string;
			file: string;
	  }
	| {
			kind: "page-stream-undeclared";
			page: string;
			flow: string;
			file: string;
	  }
	| {
			kind: "undeclared-eval";
			name: string;
			file: string;
	  }
	| {
			kind: "eval-file-missing";
			eval: string;
			file: string;
	  }
	| {
			kind: "eval-flow-unknown";
			eval: string;
			flow: string;
			file: string;
	  }
	| {
			kind: "eval-cases-refused";
			eval: string;
			file: string;
			refused: string;
	  }
	| {
			kind: "surface-not-found";
			name: string;
			file: string;
	  }
	| {
			kind: "service-unoffered";
			name: string;
			file: string;
	  }
	| {
			kind: "offer-unknown";
			name: string;
			service: string;
			file: string;
	  }
	| {
			kind: "rule-unmatched";
			name: string;
			tool: string;
			admits?: string;
			file: string;
	  }
	| {
			kind: "rung-unreachable";
			name: string;
			tool: string;
			rung?: string;
			unoffered?: true;
			approvers?: string;
			service?: false;
			file: string;
	  }
	| {
			kind: "delivery-misnamed";
			gateway: string;
			delivery: string;
			file: string;
	  }
	| {
			kind: "webhook-misnamed";
			gateway: string;
			webhook: string;
			file: string;
	  }
	| {
			kind: "receive-unproven";
			name: string;
			service: string;
			route: string;
			file: string;
	  }
	| {
			kind: "send-undelivered";
			name: string;
			delivery: string;
			file: string;
	  }
	| {
			kind: "write-by-get";
			name: string;
			binding: "trpc" | "http";
			form: GetForm;
			service: string;
			file: string;
			sends?: true;
	  }
	| {
			kind: "flow-not-found";
			name: string;
			file: string;
	  }
	| {
			kind: "page-not-found";
			page: string;
			file: string;
	  }
	| {
			kind: "template-hole-unslotted";
			name: string;
			module: string;
			hole: string;
			file: string;
	  }
	| {
			kind: "table-not-found";
			name: string;
			file: string;
	  }
	| {
			kind: "table-unowned";
			table: string;
			file: string;
	  }
	| {
			kind: "table-owned-twice";
			table: string;
			modules: string[];
			file: string;
	  }
	| {
			kind: "relation-noted";
			table: string;
			to: string;
			file: string;
	  }
	| {
			kind: "purpose-missing";
			module: string;
			layer: string;
			file: string;
			blank: boolean;
	  }
	| {
			kind: "module-not-found";
			module: string;
			path: string;
			file: string;
	  }
	| {
			kind: "adapter-uncontracted";
			port: string;
			contract: string;
			adapter: string;
			module: string;
			file: string;
	  }
	| {
			kind: "table-shape-missing";
			table: string;
			column?: string;
			primaryKey?: true;
			unique?: string;
			index?: string;
			expected: string;
			found?: string;
			file: string;
	  }
	| {
			kind: "table-unheld";
			table: string;
			people: string[];
			file: string;
	  }
	| {
			kind: "retention-refused";
			name: string;
			why: string;
			file: string;
	  }
	| {
			kind: "upcaster-missing";
			module: string;
			fact: string;
			from: number;
			version: number;
			file: string;
	  }
	| {
			kind: "undeclared-page";
			page: string;
			file: string;
	  }
	| {
			kind: "write-outside-owner";
			table: string;
			op: Exclude<TableWrite["op"], "cascade">;
			module: string;
			owner: string;
			file: string;
	  }
	| {
			kind: "write-misplaced";
			table: string;
			op: Exclude<TableWrite["op"], "cascade">;
			file: string;
			projection?: string;
			facts?: true;
	  }
	| {
			kind: "write-at-once";
			table: string;
			op: Exclude<TableWrite["op"], "cascade">;
			file: string;
			repositories: string[];
	  }
	| {
			kind: "read-misplaced";
			table: string;
			file: string;
			facts?: true;
	  }
	| {
			kind: "surface-outside-module";
			name: string;
			binding: Binding;
			module: string;
			sightedIn: string;
			file: string;
	  }
	| {
			kind: "route-registered-twice";
			name: string;
			others: string[];
			file: string;
	  };

export type ModuleImport = { from: string; to: string; files: string[] };

export type FileImport = {
	file: string;
	module: string;
	target: string;
	into: string;
};

export type ClientImport = {
	file: string;
	client: string;
	target: string;
	into: string;
};

export type Unresolved = { file: string; specifier: string };

export type ImportIntoUnmanaged = {
	file: string;
	specifier: string;
	target: string;
	module: string | null;
};

export type ExcusedWrite = {
	table: string;
	op: TableExceptionOp;
	file: string;
	why: string;
};

export type ExcusedLine = { file: string; form: FormName; text: string };

export type UnwrittenReadModel = {
	readModel: string;
	module: string;
	tables: string[];
};

export type CheckReport = {
	deviations: Deviation[];
	unresolved: Unresolved[];
	undeclaredInUnmanaged: Sighting[];
	importsIntoUnmanaged: ImportIntoUnmanaged[];
	excused: ExcusedWrite[];
	excusedLines?: ExcusedLine[];
	unwritten: UnwrittenReadModel[];
	unaccepted?: UnacceptedEval[];
	unrecorded?: UnrecordedVersion[];
	accessUnread?: AccessUnread[];
	unmanagedWrites?: UnmanagedWrite[];
	callers?: WrittenCaller[];
	databaseTakers?: DatabaseTaker[];
	notRun?: string[];
};

export type CheckName =
	| "declared"
	| "files-covered"
	| "imports-legal"
	| "surfaces-declared"
	| "facts-not-mutated"
	| "read-models-kept"
	| "flows-declared"
	| "page-tools-resolved"
	| "page-streams-declared"
	| "evals-declared"
	| "templates-declared"
	| "ports-contracted";

export const CHECKS_OF_A_READER: readonly CheckName[] = [
	"surfaces-declared",
	"facts-not-mutated",
	"read-models-kept",
	"flows-declared",
	"page-tools-resolved",
	"templates-declared",
	"ports-contracted",
];

export type CheckVerdict = "holds" | "fails" | "notRun";

export function checkVerdict(
	report: CheckReport | undefined,
	check: CheckName,
	failing: boolean,
): CheckVerdict {
	if (report === undefined) return check === "declared" ? "holds" : "notRun";
	if (failing) return "fails";
	return report.notRun?.includes(check) === true ? "notRun" : "holds";
}

export type AccessUnread = {
	file: string;
	name: string;
	binding: Binding | "page";
	builder?: string;
};

export type UnmanagedWrite = {
	file: string;
	table: string;
	op: Exclude<TableWrite["op"], "cascade">;
};

export type UnrecordedVersion = {
	module: string;
	fact: string;
	version: number;
};

export type UnacceptedEval = {
	eval: string;
	module: string;
	file: string;
};

function normaliseRelative(path: string): string | undefined {
	const out: string[] = [];
	for (const segment of path.split("/")) {
		if (segment === "" || segment === ".") continue;
		if (segment === "..") {
			if (out.length === 0) return undefined;
			out.pop();
		} else out.push(segment);
	}
	return out.join("/");
}

function targetOf(from: string, specifier: string): string | undefined {
	const dir = from.includes("/") ? from.slice(0, from.lastIndexOf("/")) : "";
	return normaliseRelative(`${dir}/${specifier}`);
}

const SCRIPT_FORMS: readonly (readonly [string, readonly string[]])[] = [
	[".js", [".ts", ".tsx"]],
	[".jsx", [".tsx", ".ts"]],
	[".mjs", [".mts"]],
	[".cjs", [".cts"]],
];

function resolve(
	target: string | undefined,
	files: ReadonlySet<string>,
): string | undefined {
	if (target === undefined || target === "") return undefined;
	const candidates = [target];
	for (const [form, typed] of SCRIPT_FORMS) {
		if (!target.endsWith(form)) continue;
		const stem = target.slice(0, -form.length);
		candidates.push(...typed.map((extension) => `${stem}${extension}`));
	}
	candidates.push(
		`${target}.ts`,
		`${target}.tsx`,
		`${target}/index.ts`,
		`${target}/index.tsx`,
	);
	return candidates.find((c) => files.has(c));
}

function isRelative(specifier: string): boolean {
	return specifier.startsWith("./") || specifier.startsWith("../");
}

export function packageParts(specifier: string): {
	name: string;
	sub: string;
} {
	const segments = specifier.split("/");
	const n = specifier.startsWith("@") ? 2 : 1;
	return {
		name: segments.slice(0, n).join("/"),
		sub: segments.slice(n).join("/"),
	};
}

function patternTarget(
	subpath: string,
	patterns: TreePackage["patterns"],
): string | undefined {
	let best: { key: string; prefix: string; middle: string } | undefined;
	let target = "";
	for (const p of patterns) {
		const star = p.key.indexOf("*");
		const prefix = p.key.slice(0, star);
		const suffix = p.key.slice(star + 1);
		if (
			subpath.length < p.key.length ||
			!subpath.startsWith(prefix) ||
			!subpath.endsWith(suffix)
		) {
			continue;
		}
		if (
			best === undefined ||
			prefix.length > best.prefix.length ||
			(prefix.length === best.prefix.length && p.key.length > best.key.length)
		) {
			best = {
				key: p.key,
				prefix,
				middle: subpath.slice(prefix.length, subpath.length - suffix.length),
			};
			target = p.target;
		}
	}
	return best === undefined ? undefined : target.replace("*", best.middle);
}

function sourceOf(
	target: string | undefined,
	source: TreePackage["source"],
): string | undefined {
	if (target === undefined || source === undefined) return undefined;
	if (target === source.outDir || !isUnder(target, source.outDir)) {
		return undefined;
	}
	const rest = (
		source.outDir === "" ? target : target.slice(source.outDir.length + 1)
	).replace(/\.d\.ts$/, ".ts");
	return normaliseRelative(
		[source.rootDir, rest].filter((x) => x !== "").join("/"),
	);
}

function packageTargets(
	specifier: string,
	packages: ReadonlyMap<string, TreePackage>,
): (string | undefined)[] | undefined {
	const { name, sub } = packageParts(specifier);
	const p = packages.get(name);
	if (p === undefined) return undefined;
	const join = (...parts: string[]) =>
		normaliseRelative(parts.filter((x) => x !== "").join("/"));
	const subpath = sub === "" ? "." : `./${sub}`;
	const exact = p.exports[subpath];
	const pattern =
		exact === undefined ? patternTarget(subpath, p.patterns) : undefined;
	return [
		exact,
		pattern,
		sourceOf(exact ?? pattern, p.source),
		join(p.dir, sub),
		join(p.dir, "src", sub),
	];
}

type ImportRead = "skip" | { target: string | undefined };

function importReader(
	tree: Tree,
): (file: string, specifier: string) => ImportRead {
	const paths = new Set(tree.files.map((f) => f.path));
	const external = tree.external.map(normalisePath);
	const packages = new Map((tree.packages ?? []).map((p) => [p.name, p]));
	const isExternal = (written: string | undefined) =>
		written !== undefined &&
		written !== "" &&
		external.some((dir) => isUnder(written, dir));
	return (file, specifier) => {
		const tries = isRelative(specifier)
			? [targetOf(file, specifier)]
			: packageTargets(specifier, packages);
		if (tries === undefined || isExternal(tries[0])) return "skip";
		for (const written of tries) {
			const target = resolve(written, paths);
			if (target !== undefined) return { target };
		}
		return { target: undefined };
	};
}

const readersOf = new WeakMap<Tree, ReturnType<typeof importReader>>();

export function resolveImport(
	tree: Tree,
	from: string,
	specifier: string,
): string | undefined {
	let read = readersOf.get(tree);
	if (read === undefined) {
		read = importReader(tree);
		readersOf.set(tree, read);
	}
	const r = read(from, specifier);
	return r === "skip" ? undefined : r.target;
}

export function moduleImports(
	manifest: Manifest,
	tree: Tree,
): Record<string, string[]> {
	const found = new Map(
		manifest.modules.map((m) => [m.name, new Set<string>()] as const),
	);
	for (const edge of moduleImportsByFile(manifest, tree)) {
		found.get(edge.from)?.add(edge.to);
	}
	return Object.fromEntries(
		manifest.modules.map((m) => [
			m.name,
			[...(found.get(m.name) ?? [])].sort(compareText),
		]),
	);
}

export function moduleImportsByFile(
	manifest: Manifest,
	tree: Tree,
): ModuleImport[] {
	const found = new Map<string, ModuleImport>();
	for (const i of fileImportsAcross(manifest, tree)) {
		const key = `${i.module}\u0000${i.into}`;
		const edge = found.get(key) ?? { from: i.module, to: i.into, files: [] };
		if (!edge.files.includes(i.file)) edge.files.push(i.file);
		found.set(key, edge);
	}
	return [...found.values()]
		.map((e) => ({ ...e, files: [...e.files].sort(compareText) }))
		.sort((a, b) => compareText(a.from, b.from) || compareText(a.to, b.to));
}

export function fileImportsAcross(
	manifest: Manifest,
	tree: Tree,
): FileImport[] {
	const coverOf = coverer(manifest);
	const read = importReader(tree);
	const found: FileImport[] = [];
	for (const file of tree.files) {
		const from = coverOf(file.path);
		if (from?.by !== "module") continue;
		for (const specifier of file.imports) {
			const r = read(file.path, specifier);
			if (r === "skip" || r.target === undefined) continue;
			const to = coverOf(r.target);
			if (to?.by !== "module" || to.module === from.module) continue;
			found.push({
				file: file.path,
				module: from.module,
				target: r.target,
				into: to.module,
			});
		}
	}
	return found;
}

export function clientImportsAcross(
	manifest: Manifest,
	tree: Tree,
): ClientImport[] {
	const coverOf = coverer(manifest);
	const read = importReader(tree);
	const found: ClientImport[] = [];
	for (const file of tree.files) {
		const from = coverOf(file.path);
		if (from?.by !== "client") continue;
		for (const specifier of file.imports) {
			const r = read(file.path, specifier);
			if (r === "skip" || r.target === undefined) continue;
			const to = coverOf(r.target);
			if (to?.by !== "module") continue;
			found.push({
				file: file.path,
				client: from.client,
				target: r.target,
				into: to.module,
			});
		}
	}
	return found;
}

function checkModuleCycles(edges: readonly ModuleImport[]): Deviation[] {
	const next = new Map<string, string[]>();
	for (const e of edges) next.set(e.from, [...(next.get(e.from) ?? []), e.to]);
	const order = [...new Set(edges.flatMap((e) => [e.from, e.to]))].sort(
		compareText,
	);
	const index = new Map<string, number>();
	const low = new Map<string, number>();
	const stack: string[] = [];
	const onStack = new Set<string>();
	const sets: string[][] = [];
	const visit = (module: string): void => {
		index.set(module, index.size);
		low.set(module, index.get(module) ?? 0);
		stack.push(module);
		onStack.add(module);
		for (const to of next.get(module) ?? []) {
			if (!index.has(to)) {
				visit(to);
				low.set(module, Math.min(low.get(module) ?? 0, low.get(to) ?? 0));
			} else if (onStack.has(to)) {
				low.set(module, Math.min(low.get(module) ?? 0, index.get(to) ?? 0));
			}
		}
		if (low.get(module) !== index.get(module)) return;
		const set: string[] = [];
		let top: string | undefined;
		do {
			top = stack.pop();
			if (top === undefined) break;
			onStack.delete(top);
			set.push(top);
		} while (top !== module);
		if (set.length > 1) sets.push(set.sort(compareText));
	};
	for (const module of order) if (!index.has(module)) visit(module);
	return sets.flatMap((modules): Deviation[] => {
		const inside = new Set(modules);
		const imports = edges.filter((e) => inside.has(e.from) && inside.has(e.to));
		const file = imports[0]?.files[0];
		return file === undefined
			? []
			: [{ kind: "module-cycle", modules, imports, file }];
	});
}

export function unreadImports(manifest: Manifest, tree: Tree): UnreadText[] {
	const coverOf = coverer(manifest);
	const covered = tree.files.filter((file) => {
		const by = coverOf(file.path)?.by;
		return by === "module" || by === "client";
	});
	const lines: UnreadText[] = covered.flatMap((file) =>
		(file.unread ?? []).map((text) => ({
			file: file.path,
			text,
			form: "import",
		})),
	);
	for (const config of tree.aliased ?? []) {
		const dir = config.slice(0, Math.max(0, config.lastIndexOf("/")));
		if (!covered.some((file) => isUnder(file.path, dir))) continue;
		lines.push({
			file: config,
			text: "the layer rule cannot read a tsconfig paths alias",
			form: "import",
		});
	}
	return lines;
}

function deviationName(d: Deviation): string {
	switch (d.kind) {
		case "unmanaged-file":
		case "opt-out-unused":
			return "";
		case "forbidden-import":
			return d.specifier;
		case "module-cycle":
			return d.modules.join("\u0000");
		case "undeclared-surface":
		case "surface-ambiguous":
			return `${d.name}\u0000${d.binding}`;
		case "surface-not-found":
		case "table-not-found":
		case "service-unoffered":
		case "write-by-get":
			return d.name;
		case "delivery-misnamed":
		case "webhook-misnamed":
			return d.gateway;
		case "receive-unproven":
		case "offer-unknown":
			return `${d.name}\u0000${d.service}`;
		case "rule-unmatched":
			return `${d.name}\u0000${d.tool}`;
		case "rung-unreachable":
			return `${d.name}\u0000${d.tool}\u0000${d.rung ?? ""}`;
		case "send-undelivered":
			return `${d.name}\u0000${d.delivery}`;
		case "table-unowned":
		case "table-owned-twice":
		case "table-unheld":
			return d.table;
		case "retention-refused":
			return `${d.name}\u0000${d.why}`;
		case "relation-noted":
			return `${d.table}\u0000${d.to}`;
		case "facts-mutated":
		case "exception-unused":
			return `${d.table}\u0000${d.op}`;
		case "kept-differs":
			return `${d.readModel}\u0000${d.table}\u0000${d.op}\u0000${d.way}`;
		case "rebuild-missing":
			return d.readModel;
		case "undeclared-flow":
		case "flow-unlisted":
		case "flow-not-found":
			return d.name;
		case "wait-unlisted":
		case "wait-reserved":
		case "wait-unanswerable":
			return `${d.flow}\u0000${d.wait}`;
		case "reaction-unowned":
			return `${d.flow}\u0000${d.fact}`;
		case "reaction-started":
			return `${d.flow}\u0000${d.started}`;
		case "page-tool-unknown":
			return `${d.page}\u0000${d.tool}`;
		case "page-call-unknown":
			return `${d.page}\u0000${d.surface}`;
		case "page-stream-undeclared":
			return `${d.page}\u0000${d.flow}`;
		case "page-not-found":
			return d.page;
		case "module-not-found":
			return `${d.module}\u0000${d.path}`;
		case "purpose-missing":
			return d.module;
		case "undeclared-eval":
			return d.name;
		case "template-hole-unslotted":
			return `${d.module}\u0000${d.name}\u0000${d.hole}`;
		case "eval-file-missing":
		case "eval-flow-unknown":
		case "eval-cases-refused":
			return d.eval;
		case "adapter-uncontracted":
			return `${d.port}\u0000${d.module}\u0000${d.adapter}`;
		case "table-shape-missing":
			return `${d.table}\u0000${d.column ?? d.unique ?? d.index ?? ""}`;
		case "facts-unlisted":
			return d.module;
		case "upcaster-missing":
			return `${d.fact}\u0000${String(d.from).padStart(10, "0")}`;
		case "undeclared-page":
			return d.page;
		case "write-outside-owner":
			return `${d.table}\u0000${d.op}`;
		case "write-misplaced":
			return `${d.table}\u0000${d.op}\u0000${d.projection ?? ""}\u0000${d.facts === true}`;
		case "write-at-once":
			return `${d.table}\u0000${d.op}\u0000${d.repositories.join("\u0000")}`;
		case "read-misplaced":
			return `${d.table}\u0000${d.facts === true}`;
		case "surface-outside-module":
			return `${d.name}\u0000${d.binding}`;
		case "route-registered-twice":
			return d.name;
		case "page-outside-base":
			return `${d.client}\u0000${d.path}`;
		case "outside-the-form":
			return `${d.form}\u0000${d.text}`;
		case "out-of-place":
			return `${d.sighted}\u0000${d.name}\u0000${d.place}`;
	}
}

function compareDeviations(a: Deviation, b: Deviation): number {
	return (
		compareText(a.file, b.file) ||
		compareText(a.kind, b.kind) ||
		compareText(deviationName(a), deviationName(b))
	);
}

function compareSightings(a: Sighting, b: Sighting): number {
	return (
		compareText(a.file, b.file) ||
		compareText(a.name, b.name) ||
		compareText(a.binding, b.binding)
	);
}

function sortUnique<T>(items: T[], compare: (a: T, b: T) => number): T[] {
	const seen = new Set<string>();
	return [...items].sort(compare).filter((item) => {
		const key = JSON.stringify(item);
		if (seen.has(key)) return false;
		seen.add(key);
		return true;
	});
}

const RESERVED_WAIT = "retry";

export const MESSAGE_KIND = "message_received";

export type ModulePath = { path: string; directory: boolean };

export type CheckInputs = {
	manifest: Manifest;
	tree: Tree;
	lines?: readonly UnreadText[] | undefined;
	sightings: readonly Sighting[];
	routes?: readonly ReadRoute[] | undefined;
	outsideBase?: readonly PageOutsideBase[] | undefined;
	callers?: readonly WrittenCaller[] | undefined;
	databaseTakers?: readonly DatabaseTaker[] | undefined;
	writes?: readonly TableWrite[] | undefined;
	repositories?: readonly RepositorySighting[] | undefined;
	tableReads?: readonly SqlRead[] | undefined;
	flows?: readonly FlowSighting[] | undefined;
	facts?: readonly FactsRead[] | undefined;
	tools?: readonly ToolSighting[] | undefined;
	services?: readonly ServiceSighting[] | undefined;
	gateways?: readonly GatewayOffer[] | undefined;
	holdings?: string | undefined;
	retentions?: RetentionsRead | undefined;
	commands?: readonly CommandSighting[] | undefined;
	handlers?: readonly HandlerReading[] | undefined;
	pages?: readonly PageSighting[] | undefined;
	pageFiles?:
		| readonly { client: string; name: string; file: string }[]
		| undefined;
	evals?: readonly EvalSighting[] | undefined;
	sessions?: boolean | undefined;
	scope?: ReadScope | undefined;
	noReader?: boolean | undefined;
	modulePaths?: readonly ModulePath[] | undefined;
	templates?: readonly TemplateSighting[] | undefined;
	ports?: readonly PortReading[] | undefined;
	shape?: ShapeInput | undefined;
	models?: readonly SchemaModel[] | undefined;
	exceptionTables?: readonly string[] | undefined;
	schemaFile?: string | undefined;
	evolution?: FactEvolutionSighting | undefined;
};

export type RequiredShape = {
	readonly name: string;
	readonly columns: readonly {
		readonly name: string;
		readonly type: string;
		readonly nullable: boolean;
	}[];
	readonly primaryKey: readonly string[];
	readonly unique: readonly RequiredShapeKey[];
	readonly indexes: readonly RequiredShapeKey[];
};

type RequiredShapeKey = {
	readonly name: string;
	readonly columns: readonly string[];
};

export type ShapeInput = {
	file: string;
	required: readonly RequiredShape[];
	models?: readonly SchemaModel[] | undefined;
};

const DATA_TYPE: Readonly<Record<string, string>> = {
	text: "text",
	integer: "integer",
	bigint: "bigint",
	jsonb: "jsonb",
	timestamptz: "timestamp with time zone",
	boolean: "boolean",
};

const NATIVE_DATA_TYPE: Readonly<Record<string, string>> = {
	Text: "text",
	Integer: "integer",
	BigInt: "bigint",
	JsonB: "jsonb",
	Json: "json",
	Timestamptz: "timestamp with time zone",
	Timestamp: "timestamp without time zone",
	Boolean: "boolean",
	VarChar: "character varying",
	Char: "character",
	Uuid: "uuid",
	SmallInt: "smallint",
	Date: "date",
};

const SCALAR_DATA_TYPE: Readonly<Record<string, string>> = {
	String: "text",
	Int: "integer",
	BigInt: "bigint",
	Json: "jsonb",
	DateTime: "timestamp without time zone",
	Boolean: "boolean",
	Float: "double precision",
	Decimal: "numeric",
	Bytes: "bytea",
};

function dataType(column: SchemaColumn): string {
	if (column.list) return "ARRAY";
	return (
		(column.native === undefined
			? undefined
			: NATIVE_DATA_TYPE[column.native]) ??
		SCALAR_DATA_TYPE[column.type] ??
		column.type
	);
}

const keyText = (columns: readonly string[]): string =>
	`(${columns.join(", ")})`;

type ShapeMissing = Extract<Deviation, { kind: "table-shape-missing" }>;

function shapePieces(
	table: RequiredShape,
	model: SchemaModel | undefined,
	file: string,
): ShapeMissing[] {
	const piece = (
		at: Omit<ShapeMissing, "kind" | "table" | "file">,
	): ShapeMissing => ({
		kind: "table-shape-missing",
		table: table.name,
		...at,
		file,
	});
	if (model === undefined) return [piece({ expected: "the table" })];
	const out: ShapeMissing[] = [];
	const nullability = (nullable: boolean) =>
		nullable ? "nullable" : "NOT NULL";
	for (const column of table.columns) {
		const expected = DATA_TYPE[column.type] ?? column.type;
		const held = model.columns.find((c) => c.column === column.name);
		if (held === undefined) {
			out.push(piece({ column: column.name, expected }));
		} else if (dataType(held) !== expected) {
			out.push(piece({ column: column.name, expected, found: dataType(held) }));
		} else if (held.optional !== column.nullable) {
			out.push(
				piece({
					column: column.name,
					expected: nullability(column.nullable),
					found: nullability(held.optional),
				}),
			);
		}
	}
	const primary = model.primaryKey;
	if (
		primary === undefined ||
		keyText(primary.columns) !== keyText(table.primaryKey)
	) {
		out.push(
			piece({
				primaryKey: true,
				expected: keyText(table.primaryKey),
				...(primary === undefined ? {} : { found: keyText(primary.columns) }),
			}),
		);
	}
	type Held = { name: string; columns: readonly string[]; unique: boolean };
	const held: Held[] = [
		...(primary === undefined ? [] : [{ ...primary, unique: true }]),
		...model.unique.map((k) => ({ ...k, unique: true })),
		...model.indexes.map((k) => ({ ...k, unique: false })),
	];
	const heldText = (h: Held) =>
		`${keyText(h.columns)}${h.unique ? " unique" : ""}`;
	const keys = (required: readonly RequiredShapeKey[], unique: boolean) => {
		const serves = (h: Held, key: RequiredShapeKey) =>
			keyText(h.columns) === keyText(key.columns) && (h.unique || !unique);
		for (const key of required) {
			const named = held.find((h) => h.name === key.name);
			if (named !== undefined && serves(named, key)) continue;
			const like =
				named === undefined ? held.find((h) => serves(h, key)) : undefined;
			out.push(
				piece({
					...(unique ? { unique: key.name } : { index: key.name }),
					expected: `${keyText(key.columns)}${unique ? " unique" : ""}`,
					...(named !== undefined
						? { found: heldText(named) }
						: like !== undefined
							? { found: `${like.name} ${heldText(like)}` }
							: {}),
				}),
			);
		}
	};
	keys(table.unique, true);
	keys(table.indexes, false);
	return out;
}

export const routeKey = (name: string): string =>
	name.replace(/::|:[^/:.(-]+/g, (part) => (part === "::" ? part : ":"));

type CoverOf = ReturnType<typeof coverer>;

const ASSET_QUERY = /\?(raw|url|inline)$/;

const NOT_CODE = /\.(css|txt|json|svg|png|jpe?g|gif|webp|avif|ico|woff2?)$/;

function checkImports(
	manifest: Manifest,
	tree: Tree,
	coverOf: CoverOf,
): {
	deviations: Deviation[];
	unresolved: Unresolved[];
	importsIntoUnmanaged: ImportIntoUnmanaged[];
} {
	const readImport = importReader(tree);
	const mayImport = new Map(
		manifest.layers.map((l) => [l.name, new Set(l.mayImport)]),
	);
	const deviations: Deviation[] = [];
	const unresolved: Unresolved[] = [];
	const importsIntoUnmanaged: ImportIntoUnmanaged[] = [];

	for (const file of tree.files) {
		const from = coverOf(file.path);
		if (from === undefined) {
			deviations.push({ kind: "unmanaged-file", file: file.path });
		}
		for (const specifier of file.imports) {
			const client = from?.by === "client";
			if (client && ASSET_QUERY.test(specifier)) continue;
			const read = readImport(file.path, specifier);
			if (read === "skip") continue;
			const target = read.target;
			if (target === undefined) {
				if (client && isRelative(specifier) && NOT_CODE.test(specifier))
					continue;
				unresolved.push({ file: file.path, specifier });
				continue;
			}
			const to = coverOf(target);
			if (from === undefined || to === undefined) continue;
			if (from.by !== "module" && from.by !== "client") continue;
			if (to.by === "unmanaged") {
				importsIntoUnmanaged.push({
					file: file.path,
					specifier,
					target,
					module: to.module ?? null,
				});
				const toLayer = to.layer;
				if (toLayer === undefined || toLayer === from.layer) continue;
				if (mayImport.get(from.layer)?.has(toLayer) === true) continue;
				deviations.push({
					kind: "forbidden-import",
					file: file.path,
					specifier,
					fromLayer: from.layer,
					toLayer,
				});
				continue;
			}
			if (to.by !== "module" && to.by !== "client") continue;
			if (from.by === "client" && to.by === "client") continue;
			if (
				from.by === "module" &&
				to.by === "module" &&
				to.module === from.module
			)
				continue;
			if (to.layer === from.layer) continue;
			if (mayImport.get(from.layer)?.has(to.layer) === true) continue;
			deviations.push({
				kind: "forbidden-import",
				file: file.path,
				specifier,
				fromLayer: from.layer,
				toLayer: to.layer,
			});
		}
	}
	return { deviations, unresolved, importsIntoUnmanaged };
}

function checkSightings(
	manifest: Manifest,
	sightings: readonly Sighting[],
	sightedBindings: ReadonlyMap<string, ReadonlySet<Binding>>,
	coverOf: CoverOf,
): { deviations: Deviation[]; undeclaredInUnmanaged: Sighting[] } {
	const declaredByName = new Map(
		manifest.modules.flatMap((m) =>
			m.surfaces.map((s) => [s.name, s] as const),
		),
	);
	const deviations: Deviation[] = [];
	const undeclaredInUnmanaged: Sighting[] = [];

	for (const s of sightings) {
		const decl = declaredByName.get(s.name);
		const bindings = sightedBindings.get(s.name) ?? new Set<Binding>();
		if (decl !== undefined) {
			const cover = coverOf(normalisePath(s.file));
			if (cover?.by === "module" && cover.module !== decl.module) {
				deviations.push({
					kind: "surface-outside-module",
					name: s.name,
					binding: s.binding,
					module: decl.module,
					sightedIn: cover.module,
					file: s.file,
				});
			}
			if (bindings.size === 1) continue;
			deviations.push({
				kind: "surface-ambiguous",
				name: s.name,
				binding: s.binding,
				file: s.file,
			});
			continue;
		}
		const sighting: Sighting = {
			kind: "surface",
			name: s.name,
			binding: s.binding,
			file: s.file,
			...(s.shape === undefined ? {} : { shape: s.shape }),
			...(s.access === undefined ? {} : { access: s.access }),
			...(s.builder === undefined ? {} : { builder: s.builder }),
		};
		if (coverOf(normalisePath(s.file))?.by === "unmanaged") {
			undeclaredInUnmanaged.push(sighting);
		} else {
			deviations.push({
				kind: "undeclared-surface",
				name: s.name,
				binding: s.binding,
				file: s.file,
			});
		}
	}
	return { deviations, undeclaredInUnmanaged };
}

function checkForms(
	manifest: Manifest,
	lines: readonly UnreadText[],
): { deviations: Deviation[]; excusedLines: ExcusedLine[] } {
	const optOuts = optOutsOf(manifest);
	const outside: Deviation[] = [];
	const excusedLines: ExcusedLine[] = [];
	for (const line of lines) {
		if (line.form === undefined) continue;
		const at = { file: line.file, form: line.form, text: line.text };
		const place = placeState(line, optOuts);
		if (place === "outside-the-form")
			outside.push({ kind: "outside-the-form", ...at });
		else if (place === "opted-out") excusedLines.push(at);
	}
	const unused = optOuts
		.filter((o) => !excusedLines.some((l) => l.file === o.file))
		.map((o): Deviation => ({ kind: "opt-out-unused", file: o.file }));
	return { deviations: [...outside, ...unused], excusedLines };
}

function checkRoutes(
	sightings: readonly Sighting[],
	read: readonly ReadRoute[],
): Deviation[] {
	const routes = [
		...sightings.flatMap((s) =>
			s.binding === "http" ? [{ ...s, key: routeKey(s.name) }] : [],
		),
		...read.map((r) => ({ ...r, key: routeKey(r.name) })),
	];
	const byKey = new Map<string, ReadRoute[]>();
	for (const r of routes) byKey.set(r.key, [...(byKey.get(r.key) ?? []), r]);
	return [...byKey.values()].flatMap((group) =>
		group.flatMap((r, i): Deviation[] =>
			group.length < 2 || group.findIndex((x) => x.file === r.file) !== i
				? []
				: [
						{
							kind: "route-registered-twice",
							name: r.name,
							others: [
								...new Set(
									group.filter((x) => x.file !== r.file).map((x) => x.file),
								),
							].sort(compareText),
							file: r.file,
						},
					],
		),
	);
}

type Tables = {
	tableNames: Set<string>;
	tableOf: (name: string) => string;
	owners: Map<string, Set<string>> | undefined;
	readModels: ReadModel[];
	keeper: Map<string, ReadModel>;
	facts: Set<string>;
};

function tablesOf(
	inputs: Pick<CheckInputs, "manifest" | "models" | "shape" | "schemaFile">,
): Tables {
	const { manifest } = inputs;
	const schemaModels = inputs.models ?? inputs.shape?.models ?? [];
	const tableNames = new Set(schemaModels.map((m) => m.table));
	const tableOf = tableResolver(tableNames, schemaModels);

	const owners =
		inputs.models !== undefined && inputs.schemaFile !== undefined
			? new Map<string, Set<string>>()
			: undefined;
	for (const m of owners === undefined ? [] : manifest.modules) {
		for (const name of m.tables) {
			const table = tableOf(name);
			if (!tableNames.has(table)) continue;
			const set = owners?.get(table) ?? new Set<string>();
			set.add(m.name);
			owners?.set(table, set);
		}
	}
	const readModels = manifest.modules.flatMap((m) => m.readModels ?? []);
	const keeper = new Map(
		readModels.flatMap((r) => r.tables.map((t) => [tableOf(t), r] as const)),
	);
	const facts = new Set(
		manifest.stores.flatMap((s) =>
			s.tables
				.filter((t) => tableKind(t) === "facts")
				.map((t) => tableOf(t.name)),
		),
	);
	return { tableNames, tableOf, owners, readModels, keeper, facts };
}

function misplacedWrite(
	manifest: Manifest,
	w: TableWrite,
	table: string,
	facts: boolean,
	keeper: Map<string, ReadModel>,
	tableOf: (name: string) => string,
	repositories: readonly RepositorySighting[] | undefined,
): Deviation | undefined {
	if (w.op === "cascade") return undefined;
	const at = { table: w.table, op: w.op, file: w.file };
	const model = keeper.get(table);
	if (model !== undefined) {
		const projection = projectionOf(manifest, model);
		const placed =
			w.file === projection || (model.rebuild === w.file && w.op === "delete");
		return placed ? undefined : { kind: "write-misplaced", ...at, projection };
	}
	if (facts) return { kind: "write-misplaced", ...at, facts: true };
	const staged = w.staged === true;
	const matched = [
		...new Set(
			(repositories ?? [])
				.filter((entry) =>
					entry.writes.some(
						(write) =>
							"table" in write &&
							tableOf(write.table) === table &&
							write.op === w.op &&
							write.file === w.file &&
							(write.staged === true) === staged,
					),
				)
				.map((entry) => entry.name),
		),
	].sort(compareText);
	if (matched.length === 0) return { kind: "write-misplaced", ...at };
	return staged
		? undefined
		: { kind: "write-at-once", ...at, repositories: matched };
}

function checkWrites(
	manifest: Manifest,
	writes: readonly TableWrite[],
	{ tableOf, owners, keeper, facts }: Tables,
	coverOf: CoverOf,
	repositories: readonly RepositorySighting[] | undefined,
): {
	deviations: Deviation[];
	excused: ExcusedWrite[];
	unmanagedWrites: UnmanagedWrite[];
} {
	const deviations: Deviation[] = [];
	const exceptionsOf = new Map(
		manifest.stores.flatMap((s) =>
			s.tables
				.filter((t) => (t.exceptions ?? []).length > 0)
				.map((t) => [tableOf(t.name), t.exceptions ?? []] as const),
		),
	);
	const excused: ExcusedWrite[] = [];
	const unmanagedWrites: UnmanagedWrite[] = [];
	const used = new Set<TableException>();
	for (const w of writes) {
		const table = tableOf(w.table);
		const found: Deviation[] = [];
		if (facts.has(table) && w.op !== "create") {
			found.push({
				kind: "facts-mutated",
				table: w.table,
				op: w.op,
				file: w.file,
			});
		}
		if (w.op !== "cascade") {
			const cover = coverOf(normalisePath(w.file));
			const owning = owners?.get(table);
			if (cover?.by !== "module") {
				unmanagedWrites.push({ file: w.file, table: w.table, op: w.op });
			} else if (
				owning?.size === 1 &&
				!owning.has(cover.module) &&
				keeper.get(table)?.rebuild !== w.file
			) {
				found.push({
					kind: "write-outside-owner",
					table: w.table,
					op: w.op,
					module: cover.module,
					owner: [...owning][0] ?? "",
					file: w.file,
				});
			}
		}
		if (found.length === 0 && w.op !== "cascade" && owners !== undefined) {
			const cover = coverOf(normalisePath(w.file));
			if (cover?.by === "module") {
				const placed = misplacedWrite(
					manifest,
					w,
					table,
					facts.has(table),
					keeper,
					tableOf,
					repositories,
				);
				if (placed !== undefined) found.push(placed);
			}
		}
		if (found.length === 0) continue;
		const e = (exceptionsOf.get(table) ?? []).find(
			(x) => x.op === w.op && x.file === w.file,
		);
		if (e !== undefined) {
			used.add(e);
			excused.push({ table: w.table, op: e.op, file: e.file, why: e.why });
			continue;
		}
		deviations.push(...found);
	}
	for (const [table, exceptions] of exceptionsOf) {
		for (const e of exceptions) {
			if (used.has(e)) continue;
			deviations.push({
				kind: "exception-unused",
				table,
				op: e.op,
				file: e.file,
			});
		}
	}
	return { deviations, excused, unmanagedWrites };
}

function checkReads(
	manifest: Manifest,
	reads: readonly SqlRead[],
	{ tableOf, owners, readModels, facts }: Tables,
	coverOf: CoverOf,
	repositories: readonly RepositorySighting[] | undefined,
): Deviation[] {
	if (owners === undefined) return [];
	const projections = new Set(
		readModels.map((model) => projectionOf(manifest, model)),
	);
	const held = (table: string, file: string): boolean =>
		(repositories ?? []).some((entry) =>
			entry.reads.some(
				(read) =>
					"table" in read &&
					tableOf(read.table) === table &&
					read.file === file,
			),
		);
	return reads.flatMap((read): Deviation[] => {
		if (coverOf(normalisePath(read.file))?.by !== "module") return [];
		if (projections.has(read.file)) return [];
		const table = tableOf(read.table);
		const factsRead = facts.has(table);
		if (!factsRead && read.handed === true && held(table, read.file)) return [];
		return [
			{
				kind: "read-misplaced",
				table: read.table,
				file: read.file,
				...(factsRead ? { facts: true as const } : {}),
			},
		];
	});
}

function checkReadModels(
	tree: Tree,
	writes: readonly TableWrite[],
	{ tableOf, readModels, keeper }: Tables,
): Deviation[] {
	const paths = new Set(tree.files.map((f) => f.path));
	const deviations: Deviation[] = [];
	for (const w of writes) {
		if (w.op === "cascade") continue;
		const r = keeper.get(tableOf(w.table));
		if (r === undefined) continue;
		if (r.rebuild !== undefined && w.file === r.rebuild) continue;
		const way = w.inline === true ? "inline" : "after";
		if (r.kept.includes(way) || r.kept.includes("snapshot")) continue;
		deviations.push({
			kind: "kept-differs",
			readModel: r.name,
			table: w.table,
			op: w.op,
			file: w.file,
			way,
		});
	}
	for (const r of readModels) {
		if (r.rebuild === undefined || paths.has(r.rebuild)) continue;
		deviations.push({
			kind: "rebuild-missing",
			readModel: r.name,
			file: r.rebuild,
		});
	}
	return deviations;
}

function checkHoldings(
	file: string | undefined,
	manifest: Manifest,
): Deviation[] {
	if (file === undefined) return [];
	return manifest.stores.flatMap((store) =>
		store.tables.flatMap((t): Deviation[] => {
			const people = peopleOf(t.marks);
			return people.length === 0 || t.heldBy !== undefined || t.derived
				? []
				: [{ kind: "table-unheld", table: t.name, people, file }];
		}),
	);
}

function checkRetentions(
	read: RetentionsRead | undefined,
	manifest: Manifest,
): Deviation[] {
	if (read === undefined) return [];
	const kinds = streamKinds(manifest.modules);
	return refusedPeriods(read, kinds).map(
		({ kind, why }): Deviation => ({
			kind: "retention-refused",
			name: kind,
			why,
			file: read.file,
		}),
	);
}

function checkShape(shape: ShapeInput | undefined): Deviation[] {
	const deviations: Deviation[] = [];
	if (shape !== undefined) {
		const { file, required, models } = shape;
		for (const table of required) {
			const model =
				models?.find((m) => m.table === table.name) ??
				models?.find((m) => m.model === table.name);
			deviations.push(...shapePieces(table, model, file));
		}
	}
	return deviations;
}

function unwrittenReadModels(
	writes: readonly TableWrite[],
	{ tableOf, readModels }: Tables,
): UnwrittenReadModel[] {
	const written = new Set(
		writes.filter((w) => w.op !== "cascade").map((w) => tableOf(w.table)),
	);
	const unwritten: UnwrittenReadModel[] = [];
	for (const r of readModels) {
		if (
			!r.kept.some((k) => k === "inline" || k === "after" || k === "snapshot")
		) {
			continue;
		}
		if (r.tables.some((t) => written.has(tableOf(t)))) continue;
		unwritten.push({
			readModel: r.name,
			module: r.module,
			tables: [...r.tables],
		});
	}
	return unwritten;
}

function checkFlows(
	manifest: Manifest,
	flows: readonly FlowSighting[],
	sessions: boolean | undefined,
	coverOf: CoverOf,
	facts: readonly FactsRead[] | undefined,
): Deviation[] {
	const deviations: Deviation[] = [];
	const declaredFlows = new Map(
		manifest.modules.map(
			(m) => [m.name, new Set((m.flows ?? []).map((f) => f.name))] as const,
		),
	);
	for (const f of flows) {
		if (f.unlisted !== undefined)
			deviations.push({
				kind: "flow-unlisted",
				name: f.name,
				...f.unlisted,
				file: f.file,
			});
		const cover = coverOf(normalisePath(f.file));
		if (
			cover?.by === "module" &&
			declaredFlows.get(cover.module)?.has(f.name) === true
		) {
			continue;
		}
		deviations.push({ kind: "undeclared-flow", name: f.name, file: f.file });
	}

	const unlisted = new Set<string>();
	for (const f of flows) {
		if (f.waits === undefined || f.opens === undefined) continue;
		if (coverOf(normalisePath(f.file))?.by !== "module") continue;
		for (const wait of f.opens) {
			const reserved = wait === RESERVED_WAIT;
			if (!reserved && Object.hasOwn(f.waits, wait)) continue;
			const key = JSON.stringify([f.name, wait, f.file]);
			if (unlisted.has(key)) continue;
			unlisted.add(key);
			deviations.push({
				kind: reserved ? "wait-reserved" : "wait-unlisted",
				flow: f.name,
				wait,
				file: f.file,
			});
		}
	}

	const read = new Set(
		(facts ?? []).map((f) => `${f.module}\u0000${f.entity}`),
	);
	const whole =
		facts !== undefined &&
		manifest.modules.every((m) =>
			m.entities.every((e) => read.has(`${m.name}\u0000${e.name}`)),
		);
	if (whole) {
		const held = new Set(
			facts.flatMap((f) => f.facts.map((fact) => fact.name)),
		);
		for (const f of flows) {
			if (coverOf(normalisePath(f.file))?.by !== "module") continue;
			for (const fact of f.on ?? []) {
				if (fact === MESSAGE_KIND || held.has(fact)) continue;
				deviations.push({
					kind: "reaction-unowned",
					flow: f.name,
					fact,
					file: f.file,
				});
			}
		}
	}
	const reacting = new Set(
		flows.filter((f) => f.on !== undefined).map((f) => f.name),
	);
	for (const f of flows) {
		if (coverOf(normalisePath(f.file))?.by !== "module") continue;
		for (const started of f.starts ?? []) {
			if (started === f.name || !reacting.has(started)) continue;
			deviations.push({
				kind: "reaction-started",
				flow: f.name,
				started,
				file: f.file,
			});
		}
	}

	if (sessions === false) {
		for (const m of manifest.modules) {
			for (const f of m.flows ?? []) {
				const waits = readWaits(f, m, flows, coverOf) ?? {};
				for (const [wait, rule] of Object.entries(waits)) {
					if (rule.answer === "anyone" || rule.answer === "flow") continue;
					deviations.push({
						kind: "wait-unanswerable",
						flow: f.name,
						wait,
						answer: rule.answer,
						file: `${m.path}/flows.ts`,
					});
				}
			}
		}
	}
	return deviations;
}

function pageFileOf(
	pageFiles:
		| readonly { client: string; name: string; file: string }[]
		| undefined,
	manifest: Manifest,
	client: { name: string },
	page?: string,
): string {
	const found = (pageFiles ?? []).find(
		(p) => p.client === client.name && (page === undefined || p.name === page),
	);
	if (found !== undefined) return found.file;
	const service = normalisePath(manifest.service.path);
	return [service, placeUnder("pageDeclarations", "service")]
		.filter((p) => p !== "")
		.join("/");
}

function checkPageLists(
	manifest: Manifest,
	tools: readonly ToolSighting[] | undefined,
	pages: readonly PageSighting[] | undefined,
	declaredFlowNames: ReadonlySet<string>,
	coverOf: CoverOf,
	pageFiles: CheckInputs["pageFiles"],
): Deviation[] {
	const deviations: Deviation[] = [];
	const surfaces = new Set(
		manifest.modules.flatMap((m) => m.surfaces.map((s) => s.name)),
	);
	for (const p of pages ?? []) {
		for (const call of p.calls ?? []) {
			if (surfaces.has(call.surface)) continue;
			deviations.push({
				kind: "page-call-unknown",
				page: p.name,
				surface: call.surface,
				file: call.file,
			});
		}
	}
	const sightedTools = new Set(
		(tools ?? [])
			.filter((t) => coverOf(normalisePath(t.file))?.by === "module")
			.map((t) => t.name),
	);
	for (const c of tools === undefined ? [] : manifest.clients) {
		for (const p of c.pages) {
			for (const name of p.tools) {
				if (sightedTools.has(name)) continue;
				deviations.push({
					kind: "page-tool-unknown",
					page: p.name,
					tool: name,
					file: pageFileOf(pageFiles, manifest, c, p.name),
				});
			}
		}
	}

	for (const c of manifest.clients) {
		for (const p of c.pages) {
			for (const flow of p.streams ?? []) {
				if (declaredFlowNames.has(flow)) continue;
				deviations.push({
					kind: "page-stream-undeclared",
					page: p.name,
					flow,
					file: pageFileOf(pageFiles, manifest, c, p.name),
				});
			}
		}
	}
	return deviations;
}

function checkPurposes(manifest: Manifest): Deviation[] {
	return manifest.modules.filter(purposeMissing).map((m) => ({
		kind: "purpose-missing",
		module: m.name,
		layer: m.layer,
		file: `${normalisePath(m.path)}/${PLACES.moduleDeclaration.path}`,
		blank: m.purpose !== undefined,
	}));
}

function checkModulePaths(
	manifest: Manifest,
	modulePaths: readonly ModulePath[] | undefined,
	declaration: string,
): Deviation[] {
	const deviations: Deviation[] = [];
	for (const entry of modulePaths ?? []) {
		if (entry.directory) continue;
		const dir = normalisePath(entry.path);
		const module =
			manifest.modules.find((m) => normalisePath(m.path) === dir)?.name ??
			dir.split("/").at(-1) ??
			dir;
		deviations.push({
			kind: "module-not-found",
			module,
			path: entry.path,
			file: declaration,
		});
	}
	return deviations;
}

function checkTableNames(
	inputs: Pick<
		CheckInputs,
		"manifest" | "models" | "exceptionTables" | "schemaFile"
	>,
	{ tableNames, owners, keeper }: Tables,
	declaration: string,
): Deviation[] {
	const { manifest } = inputs;
	const deviations: Deviation[] = [];
	if (inputs.models !== undefined) {
		const known = new Set(inputs.models.flatMap((m) => [m.table, m.model]));
		const reported = new Set<string>();
		const look = (names: readonly string[], file: string) => {
			for (const name of names) {
				const key = JSON.stringify([name, file]);
				if (known.has(name) || reported.has(key)) continue;
				reported.add(key);
				deviations.push({ kind: "table-not-found", name, file });
			}
		};
		for (const m of manifest.modules) {
			const dir = normalisePath(m.path);
			const at = (name: string) => (dir === "" ? name : `${dir}/${name}`);
			look(m.tables, at(PLACES.moduleDeclaration.path));
			for (const e of m.entities) look(e.tables, at(PLACES.entities.path));
			for (const r of m.readModels ?? [])
				look(r.tables, at(PLACES.readModelDeclarations.path));
		}
		look(inputs.exceptionTables ?? [], declaration);
		const schemaFile = inputs.schemaFile;
		if (schemaFile !== undefined && owners !== undefined) {
			for (const table of tableNames) {
				const modules = [...(owners.get(table) ?? [])].sort(compareText);
				if (modules.length === 1) continue;
				deviations.push(
					modules.length === 0
						? { kind: "table-unowned", table, file: schemaFile }
						: { kind: "table-owned-twice", table, modules, file: schemaFile },
				);
			}
			for (const t of manifest.stores.flatMap((s) => s.tables)) {
				for (const r of t.relations) {
					if (r.held !== "column" || keeper.has(r.to)) continue;
					deviations.push({
						kind: "relation-noted",
						table: r.to,
						to: t.name,
						file: schemaFile,
					});
				}
			}
		}
	}
	return deviations;
}

function checkFound(
	manifest: Manifest,
	scope: ReadScope | undefined,
	sightedBindings: ReadonlyMap<string, ReadonlySet<Binding>>,
	flows: readonly FlowSighting[],
	pages: readonly PageSighting[] | undefined,
	coverOf: CoverOf,
	pageFiles: CheckInputs["pageFiles"],
): Deviation[] {
	const deviations: Deviation[] = [];
	if (scope !== undefined) {
		for (const m of manifest.modules) {
			const dir = normalisePath(m.path);
			const at = (name: string) => (dir === "" ? name : `${dir}/${name}`);
			for (const s of m.surfaces) {
				if (sightedBindings.has(s.name)) continue;
				deviations.push({
					kind: "surface-not-found",
					name: s.name,
					file: at(PLACES.surfaces.path),
				});
			}
			for (const f of m.flows ?? []) {
				const found = flows.some((x) => {
					if (x.name !== f.name) return false;
					const cover = coverOf(normalisePath(x.file));
					return cover?.by === "module" && cover.module === m.name;
				});
				if (found) continue;
				deviations.push({
					kind: "flow-not-found",
					name: f.name,
					file: at(PLACES.flowDeclarations.path),
				});
			}
		}
		const paired = clientPages(manifest.clients, {
			pages: pages ?? [],
			clients: scope.clients,
		});
		const looked = new Set(scope.clients.map(normalisePath));
		for (const { client: c, pages: each } of paired.clients) {
			if (!looked.has(normalisePath(c.path))) continue;
			const file = pageFileOf(pageFiles, manifest, c);
			for (const p of each) {
				if (p.status === "declared, not sighted")
					deviations.push({
						kind: "page-not-found",
						page: p.declared.name,
						file: pageFileOf(pageFiles, manifest, c, p.declared.name),
					});
				else if (p.status === "sighted, not declared")
					deviations.push({ kind: "undeclared-page", page: p.read.name, file });
			}
		}
	}
	return deviations;
}

const serviceKey = (s: ServiceOffer) =>
	`${normalisePath(s.file)}\u0000${s.name}`;

const offeredName = (coverOf: CoverOf, offer: ServiceOffer) => {
	const cover = coverOf(normalisePath(offer.file));
	return cover?.by === "module" ? `${cover.module}.${offer.name}` : offer.name;
};

function checkServices(
	services: readonly ServiceSighting[] | undefined,
	sightings: readonly Sighting[],
	coverOf: CoverOf,
): Deviation[] {
	const offered = new Set<string>([
		...sightings.flatMap((s) =>
			s.offers === undefined ? [] : [serviceKey(s.offers)],
		),
		...(services ?? []).flatMap((s) => s.services.map(serviceKey)),
	]);
	return (services ?? [])
		.filter(
			(s) =>
				coverOf(normalisePath(s.file))?.by === "module" &&
				(s.runs ?? []).length === 0 &&
				!offered.has(serviceKey(s)),
		)
		.map((s) => ({
			kind: "service-unoffered" as const,
			name: s.name,
			file: s.file,
		}));
}

function checkOffers(
	services: readonly ServiceSighting[] | undefined,
	flows: readonly FlowSighting[],
	coverOf: CoverOf,
): Deviation[] {
	if (services === undefined) return [];
	const defined = new Set(services.map(serviceKey));
	return flows.flatMap((f) =>
		(f.offers ?? []).flatMap((offer): Deviation[] => {
			if (
				typeof offer === "string" ||
				!("file" in offer) ||
				defined.has(serviceKey(offer))
			)
				return [];
			return [
				{
					kind: "offer-unknown",
					name: f.name,
					service: offeredName(coverOf, offer),
					file: f.file,
				},
			];
		}),
	);
}

function checkRules(
	services: readonly ServiceSighting[] | undefined,
	flows: readonly FlowSighting[],
	coverOf: CoverOf,
): Deviation[] {
	if (services === undefined) return [];
	const admits = new Map(services.map((s) => [serviceKey(s), s.admits]));
	return flows.flatMap((f): Deviation[] => {
		const rules = f.rules ?? [];
		const offers = f.offers ?? [];
		const offered = offers.map((o) => (typeof o === "string" ? o : o.name));
		const unoffered = rules
			.filter((r) => !offered.includes(r))
			.map(
				(tool): Deviation => ({
					kind: "rule-unmatched",
					name: f.name,
					tool,
					file: f.file,
				}),
			);
		const unnamed = offers.flatMap((o): Deviation[] => {
			if (typeof o === "string" || !("file" in o)) return [];
			const words = admits.get(serviceKey(o));
			if (words === undefined || !roleUnnamed(f.rules, o.name, words))
				return [];
			return [
				{
					kind: "rule-unmatched",
					name: f.name,
					tool: offeredName(coverOf, o),
					admits: words,
					file: f.file,
				},
			];
		});
		return [...unoffered, ...unnamed];
	});
}

const roleUnnamed = (
	rules: readonly string[] | undefined,
	tool: string,
	admits: string | undefined,
): boolean =>
	rules !== undefined &&
	!rules.includes(tool) &&
	admits?.split(" or ").some((w) => w.startsWith("role:")) === true;

function checkPaths(
	services: readonly ServiceSighting[] | undefined,
	flows: readonly FlowSighting[],
	coverOf: CoverOf,
): Deviation[] {
	if (services === undefined) return [];
	const admits = new Map(services.map((s) => [serviceKey(s), s.admits]));
	return flows.flatMap((f): Deviation[] => {
		const { actsFor, escalation } = f;
		if (actsFor === undefined || escalation === undefined) return [];
		const line = { kind: "rung-unreachable" as const, name: f.name };
		return Object.entries(escalation).flatMap(([name, path]): Deviation[] => {
			const offer =
				name === AGENT_TYPE_ACCESS
					? undefined
					: (f.offers ?? []).find(
							(o) => (typeof o === "string" ? o : o.name) === name,
						);
			if (offer === undefined)
				return [{ ...line, tool: name, unoffered: true, file: f.file }];
			const service =
				typeof offer !== "string" && "file" in offer ? offer : undefined;
			const tool = service ? offeredName(coverOf, service) : name;
			if (path.length === 0) return [{ ...line, tool, file: f.file }];
			const words = service && admits.get(serviceKey(service));
			const approvers = approversWords(
				words,
				(f.rules ?? []).includes(name),
				actsFor,
			);
			const judged = (
				service && roleUnnamed(f.rules, name, words)
					? approversWords(words, true, actsFor)
					: approvers
			).split(" or ");
			return path.flatMap((rung): Deviation[] => {
				if (!isRung(rung)) return [{ ...line, tool, rung, file: f.file }];
				const reached =
					judged.includes(CUSTOM) ||
					(rung.startsWith("role:")
						? judged.includes(rung)
						: judged.some((w) => w.startsWith("role:")));
				if (reached) return [];
				return [
					{
						...line,
						tool,
						rung,
						approvers,
						...(service ? {} : { service: false as const }),
						file: f.file,
					},
				];
			});
		});
	});
}

const PLACED = {
	service: "moduleService",
	gateway: "gateway",
	port: "port",
	adapter: "adapter",
} as const;

export type PlacedKind = keyof typeof PLACED;

function checkPlaces(
	manifest: Manifest,
	inputs: Pick<CheckInputs, "services" | "gateways" | "ports">,
	coverOf: CoverOf,
): Deviation[] {
	const paths = new Map(
		manifest.modules.map((m) => [m.name, normalisePath(m.path)]),
	);
	const sighted = [
		...(inputs.services ?? []).map((s) => ["service", s, {}] as const),
		...(inputs.gateways ?? []).map((g) => ["gateway", g, {}] as const),
		...(inputs.ports ?? []).flatMap((p) => [
			["port", p, {}] as const,
			...p.adapters.map((a) => ["adapter", a, { port: p.name }] as const),
		]),
	];
	return sighted.flatMap(([kind, { name, file }, names]): Deviation[] => {
		const at = normalisePath(file);
		const cover = coverOf(at);
		const path = cover?.by === "module" ? paths.get(cover.module) : undefined;
		if (path === undefined) return [];
		if (placeInModules(at, "", [path]) === PLACED[kind]) return [];
		const own = placeUnder(PLACED[kind], "module", { ...names, name });
		return [
			{
				kind: "out-of-place",
				file,
				sighted: kind,
				name,
				place: path === "" ? own : `${path}/${own}`,
			},
		];
	});
}

function checkDeliveries(
	gateways: readonly GatewayOffer[] | undefined,
	senders: readonly {
		name: string;
		file: string;
		steps?: readonly Step<ReadDependency>[] | undefined;
	}[],
	coverOf: CoverOf,
): Deviation[] {
	if (gateways === undefined) return [];
	const moduleOf = (file: string) => {
		const cover = coverOf(normalisePath(file));
		return cover?.by === "module" ? cover.module : undefined;
	};
	const deviations: Deviation[] = [];
	const named = new Set<string>();
	for (const g of gateways) {
		const module = moduleOf(g.file);
		if (g.delivery === undefined || module === undefined) continue;
		named.add(g.delivery.name);
		const gateway = `${module}.${g.name}`;
		if (g.delivery.name === gateway) continue;
		deviations.push({
			kind: "delivery-misnamed",
			gateway,
			delivery: g.delivery.name,
			file: g.file,
		});
	}
	for (const s of senders) {
		if (moduleOf(s.file) === undefined) continue;
		for (const step of everyStep(s.steps ?? [])) {
			if (step.kind !== "deliver" || named.has(step.name)) continue;
			deviations.push({
				kind: "send-undelivered",
				name: s.name,
				delivery: step.name,
				file: s.file,
			});
		}
	}
	return deviations;
}

function checkWebhooks(
	gateways: readonly GatewayOffer[] | undefined,
	sightings: readonly Sighting[],
	commands: readonly CommandSighting[],
	flows: readonly FlowSighting[],
	coverOf: CoverOf,
): Deviation[] {
	if (gateways === undefined) return [];
	const moduleOf = (file: string) => {
		const cover = coverOf(normalisePath(file));
		return cover?.by === "module" ? cover.module : undefined;
	};
	const deviations: Deviation[] = [];
	for (const g of gateways) {
		const module = moduleOf(g.file);
		if (g.webhook === undefined || module === undefined) continue;
		const gateway = `${module}.${g.name}`;
		if (g.webhook.name === gateway) continue;
		deviations.push({
			kind: "webhook-misnamed",
			gateway,
			webhook: g.webhook.name,
			file: g.file,
		});
	}
	const keyOf = (offer: { name: string; file: string }) =>
		`${normalisePath(offer.file)}\u0000${offer.name}`;
	const routes = new Map<string, string>();
	for (const s of sightings) {
		if (s.receives !== undefined && s.offers !== undefined) {
			routes.set(keyOf(s.offers), s.name);
		}
	}
	const others = [
		...sightings.filter((s) => s.receives === undefined),
		...commands,
		...flows.flatMap((f) =>
			(f.offers ?? []).flatMap((offers) =>
				typeof offers === "string" || !("file" in offers)
					? []
					: [{ ...f, offers }],
			),
		),
	];
	for (const s of others) {
		if (s.offers === undefined) continue;
		const route = routes.get(keyOf(s.offers));
		const module = moduleOf(s.offers.file);
		if (route === undefined || module === undefined) continue;
		deviations.push({
			kind: "receive-unproven",
			name: s.name,
			service: `${module}.${s.offers.name}`,
			route,
			file: s.file,
		});
	}
	return deviations;
}

export const GET_FORMS = ["query", "subscription", "GET", "HEAD"] as const;

export type GetForm = (typeof GET_FORMS)[number];

function getFormOf(s: Sighting): GetForm | undefined {
	const form =
		s.binding === "trpc"
			? s.shape?.split(" ")[0]
			: s.binding === "http"
				? s.name.split(" ")[0]
				: undefined;
	return GET_FORMS.find((f) => f === form);
}

function checkWritesByGet(
	sightings: readonly Sighting[],
	handlers: readonly HandlerReading[] | undefined,
	services: readonly ServiceSighting[] | undefined,
): Deviation[] {
	const deviations: Deviation[] = [];
	for (const s of sightings) {
		const form = getFormOf(s);
		const offer = s.offers;
		if (form === undefined || offer === undefined) continue;
		const entry = (handlers ?? []).find(
			(h) =>
				h.surface === s.name &&
				h.binding === s.binding &&
				normalisePath(h.file) === normalisePath(s.file),
		);
		if (entry === undefined) continue;
		const quiet = entry.writes.every((w) => "library" in w);
		const sending =
			quiet &&
			(services ?? []).some(
				(service) =>
					service.name === offer.name &&
					normalisePath(service.file) === normalisePath(offer.file) &&
					service.gateways.some((gateway) => gateway.sends === true),
			);
		if (quiet && !sending) continue;
		deviations.push({
			kind: "write-by-get",
			name: s.name,
			binding: s.binding as "trpc" | "http",
			form,
			service: offer.name,
			file: s.file,
			...(sending ? { sends: true as const } : {}),
		});
	}
	return deviations;
}

function accessUnreadOf(
	scope: ReadScope | undefined,
	sightings: readonly Sighting[],
	pages: readonly PageSighting[] | undefined,
): AccessUnread[] {
	const accessUnread: AccessUnread[] = [];
	if (scope !== undefined) {
		for (const s of sightings) {
			if (s.access !== undefined) continue;
			accessUnread.push({
				file: s.file,
				name: s.name,
				binding: s.binding,
				...(s.builder === undefined ? {} : { builder: s.builder }),
			});
		}
		for (const p of pages ?? []) {
			if (p.access !== undefined) continue;
			accessUnread.push({ file: p.client, name: p.name, binding: "page" });
		}
	}
	return accessUnread;
}

function checkEvals(
	manifest: Manifest,
	evals: readonly EvalSighting[] | undefined,
	declaredFlowNames: ReadonlySet<string>,
): { deviations: Deviation[]; unaccepted: UnacceptedEval[] } {
	const deviations: Deviation[] = [];
	const unaccepted: UnacceptedEval[] = [];
	for (const m of manifest.modules) {
		const dir = normalisePath(m.path);
		const declaration =
			dir === ""
				? PLACES.evalDeclarations.path
				: `${dir}/${PLACES.evalDeclarations.path}`;
		for (const e of m.evals ?? []) {
			if (!declaredFlowNames.has(e.flow)) {
				deviations.push({
					kind: "eval-flow-unknown",
					eval: e.name,
					flow: e.flow,
					file: declaration,
				});
			}
			if (evals === undefined) continue;
			const sighted = evals.find(
				(x) => x.module === m.name && x.name === e.name,
			);
			if (sighted === undefined) {
				deviations.push({
					kind: "eval-file-missing",
					eval: e.name,
					file: evalFile(dir, e.name),
				});
				continue;
			}
			if (sighted.refused !== undefined) {
				deviations.push({
					kind: "eval-cases-refused",
					eval: e.name,
					file: `${evalDirectory(dir, e.name)}/cases`,
					refused: sighted.refused,
				});
			}
			if (sighted.result === null) {
				unaccepted.push({
					eval: e.name,
					module: m.name,
					file: evalResultFile(dir, e.name),
				});
			}
		}
	}
	for (const x of evals ?? []) {
		const m = manifest.modules.find((y) => y.name === x.module);
		if ((m?.evals ?? []).some((e) => e.name === x.name)) continue;
		deviations.push({ kind: "undeclared-eval", name: x.name, file: x.file });
	}
	return { deviations, unaccepted };
}

function checkTemplates(
	templates: readonly TemplateSighting[] | undefined,
): Deviation[] {
	return (templates ?? []).flatMap((x) =>
		(x.holes ?? []).flatMap((hole): Deviation[] =>
			x.file === undefined || x.slots?.includes(hole)
				? []
				: [
						{
							kind: "template-hole-unslotted",
							name: x.name,
							module: x.module,
							hole,
							file: x.file,
						},
					],
		),
	);
}

function checkPorts(ports: readonly PortReading[] | undefined): Deviation[] {
	return (ports ?? []).flatMap((p) =>
		p.adapters.flatMap((a): Deviation[] =>
			a.runs.length > 0
				? []
				: [
						{
							kind: "adapter-uncontracted",
							port: p.name,
							contract: p.contract,
							adapter: a.name,
							module: a.module,
							file: a.file,
						},
					],
		),
	);
}

function checkEvolution(evolution: FactEvolutionSighting | undefined): {
	deviations: Deviation[];
	unrecorded: UnrecordedVersion[];
} {
	const deviations: Deviation[] = [];
	const unrecorded: UnrecordedVersion[] = [];
	const recorded = new Set(
		(evolution?.recorded ?? []).map((r) => `${r.kind}@${r.version}`),
	);
	for (const read of evolution?.modules ?? []) {
		for (const [fact, version] of Object.entries(read.versions)) {
			for (let from = 1; from < version; from += 1) {
				if (!read.upcast.includes(`${fact}@${from}`)) {
					deviations.push({
						kind: "upcaster-missing",
						module: read.module,
						fact,
						from,
						version,
						file: read.file,
					});
				}
				if (!recorded.has(`${fact}@${from}`)) {
					unrecorded.push({ module: read.module, fact, version: from });
				}
			}
		}
	}
	return { deviations, unrecorded };
}

export function check(inputs: CheckInputs): CheckReport {
	const {
		manifest,
		tree,
		sightings,
		tools,
		pages,
		pageFiles,
		evals,
		sessions,
		scope,
		modulePaths,
		templates,
		ports,
		evolution,
	} = inputs;
	const writes = inputs.writes ?? [];
	const flows = inputs.flows ?? [];
	const coverOf = coverer(manifest);
	const sightedBindings = new Map<string, Set<Binding>>();
	for (const s of sightings) {
		const set = sightedBindings.get(s.name) ?? new Set<Binding>();
		set.add(s.binding);
		sightedBindings.set(s.name, set);
	}
	const declaredFlowNames = new Set(
		manifest.modules.flatMap((m) => (m.flows ?? []).map((f) => f.name)),
	);
	const servicePath = normalisePath(manifest.service.path);
	const declaration =
		servicePath === ""
			? SERVICE_DECLARATION
			: `${servicePath}/${SERVICE_DECLARATION}`;

	const imports = checkImports(manifest, tree, coverOf);
	const cycles = checkModuleCycles(moduleImportsByFile(manifest, tree));
	const surfaces = checkSightings(
		manifest,
		sightings,
		sightedBindings,
		coverOf,
	);
	const routes = checkRoutes(sightings, inputs.routes ?? []);
	const forms = checkForms(manifest, inputs.lines ?? []);
	const tables = tablesOf(inputs);
	const tableWrites = checkWrites(
		manifest,
		writes,
		tables,
		coverOf,
		inputs.repositories,
	);
	const tableReadDeviations = checkReads(
		manifest,
		inputs.tableReads ?? [],
		tables,
		coverOf,
		inputs.repositories,
	);
	const kept = checkReadModels(tree, writes, tables);
	const shape = checkShape(inputs.shape);
	const unwritten = unwrittenReadModels(writes, tables);
	const flowChecks = checkFlows(
		manifest,
		flows,
		sessions,
		coverOf,
		inputs.facts,
	);
	const pageLists = checkPageLists(
		manifest,
		tools,
		pages,
		declaredFlowNames,
		coverOf,
		pageFiles,
	);
	const missingPaths = checkModulePaths(manifest, modulePaths, declaration);
	const purposes = checkPurposes(manifest);
	const tableNames = checkTableNames(inputs, tables, declaration);
	const notFound = checkFound(
		manifest,
		scope,
		sightedBindings,
		flows,
		pages,
		coverOf,
		pageFiles,
	);
	const unoffered = checkServices(inputs.services, sightings, coverOf);
	const unknownOffers = checkOffers(inputs.services, flows, coverOf);
	const unmatchedRules = checkRules(inputs.services, flows, coverOf);
	const unreachableRungs = checkPaths(inputs.services, flows, coverOf);
	const placed = checkPlaces(manifest, inputs, coverOf);
	const deliveries = checkDeliveries(
		inputs.gateways,
		[...(inputs.services ?? []), ...flows],
		coverOf,
	);
	const webhooks = checkWebhooks(
		inputs.gateways,
		sightings,
		inputs.commands ?? [],
		flows,
		coverOf,
	);
	const byGet = checkWritesByGet(sightings, inputs.handlers, inputs.services);
	const accessUnread = accessUnreadOf(scope, sightings, pages);
	const evalChecks = checkEvals(manifest, evals, declaredFlowNames);
	const templateChecks = checkTemplates(templates);
	const portChecks = checkPorts(ports);
	const versions = checkEvolution(evolution);
	const unlistedFacts = (inputs.facts ?? []).flatMap(
		({ module, file, unlisted }): Deviation[] =>
			unlisted === undefined
				? []
				: [{ kind: "facts-unlisted", module, ...unlisted, file }],
	);

	const deviations: Deviation[] = [
		...imports.deviations,
		...cycles,
		...surfaces.deviations,
		...routes,
		...(inputs.outsideBase ?? []).map(
			(p): Deviation => ({ kind: "page-outside-base", ...p }),
		),
		...forms.deviations,
		...tableWrites.deviations,
		...tableReadDeviations,
		...kept,
		...shape,
		...flowChecks,
		...pageLists,
		...missingPaths,
		...purposes,
		...tableNames,
		...notFound,
		...unoffered,
		...unknownOffers,
		...unmatchedRules,
		...unreachableRungs,
		...placed,
		...deliveries,
		...webhooks,
		...byGet,
		...evalChecks.deviations,
		...templateChecks,
		...portChecks,
		...versions.deviations,
		...unlistedFacts,
		...checkHoldings(inputs.holdings, manifest),
		...checkRetentions(inputs.retentions, manifest),
	];
	const { unresolved, importsIntoUnmanaged } = imports;
	const { undeclaredInUnmanaged } = surfaces;
	const { excused, unmanagedWrites } = tableWrites;
	const { unaccepted } = evalChecks;
	const { unrecorded } = versions;

	return {
		deviations: sortUnique(deviations, compareDeviations),
		unresolved: sortUnique(
			unresolved,
			(a, b) =>
				compareText(a.file, b.file) || compareText(a.specifier, b.specifier),
		),
		undeclaredInUnmanaged: sortUnique(undeclaredInUnmanaged, compareSightings),
		importsIntoUnmanaged: sortUnique(
			importsIntoUnmanaged,
			(a, b) =>
				compareText(a.file, b.file) || compareText(a.specifier, b.specifier),
		),
		excused: sortUnique(
			excused,
			(a, b) =>
				compareText(a.table, b.table) ||
				compareText(a.op, b.op) ||
				compareText(a.file, b.file),
		),
		unwritten: sortUnique(unwritten, (a, b) =>
			compareText(a.readModel, b.readModel),
		),
		...(evals !== undefined &&
		manifest.modules.some((m) => (m.evals ?? []).length > 0)
			? {
					unaccepted: sortUnique(
						unaccepted,
						(a, b) =>
							compareText(a.module, b.module) || compareText(a.eval, b.eval),
					),
				}
			: {}),
		...(evolution !== undefined && evolution.modules.length > 0
			? {
					unrecorded: sortUnique(
						unrecorded,
						(a, b) =>
							compareText(a.module, b.module) ||
							compareText(a.fact, b.fact) ||
							a.version - b.version,
					),
				}
			: {}),
		...(accessUnread.length === 0
			? {}
			: {
					accessUnread: sortUnique(
						accessUnread,
						(a, b) =>
							compareText(a.file, b.file) ||
							compareText(a.name, b.name) ||
							compareText(a.binding, b.binding),
					),
				}),
		...(unmanagedWrites.length === 0
			? {}
			: {
					unmanagedWrites: sortUnique(
						unmanagedWrites,
						(a, b) =>
							compareText(a.file, b.file) ||
							compareText(a.table, b.table) ||
							compareText(a.op, b.op),
					),
				}),
		...(inputs.callers === undefined || inputs.callers.length === 0
			? {}
			: { callers: [...inputs.callers] }),
		...(inputs.databaseTakers === undefined ||
		inputs.databaseTakers.length === 0
			? {}
			: { databaseTakers: [...inputs.databaseTakers] }),
		...(forms.excusedLines.length === 0
			? {}
			: {
					excusedLines: sortUnique(
						forms.excusedLines,
						(a, b) =>
							compareText(a.file, b.file) ||
							compareText(a.form, b.form) ||
							compareText(a.text, b.text),
					),
				}),
		...(inputs.noReader === true ? { notRun: [...CHECKS_OF_A_READER] } : {}),
	};
}
