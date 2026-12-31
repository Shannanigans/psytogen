import { existsSync, readFileSync, statSync } from "node:fs";
import { isAbsolute, join } from "node:path";
import { pathToFileURL } from "node:url";
import { parseSync } from "oxc-parser";
import { READERS, type ReaderName } from "./check-output.js";
import type { OptOut, OptOuts } from "./forms.js";
import { DECLARATION_FILES, SERVICE_DECLARATION } from "./layout.js";
import {
	checkManifestReferences,
	checkTableExceptions,
	type Manifest,
	type ManifestClient,
	type ManifestError,
	type ManifestModule,
	type ManifestStore,
	readTableExceptions,
	type Unmanaged,
} from "./manifest.js";
import { generatedPurpose } from "./platform.js";
import { sha256 } from "./readers/templates.js";
import { compareText, normalisePath } from "./tree.js";
import {
	CLIENT_FORMS,
	type Client,
	type ClientForm,
	type Entity,
	type Eval,
	type Flow,
	type Layer,
	type Module,
	type Noun,
	type Page,
	READ_FIELDS,
	type ReadModel,
	type ReadModelWay,
	readFieldMessage,
	type Store,
	type Surface,
	type TableException,
} from "./vocabulary.js";

export type Settings = {
	include?: string[];
	external?: string[];
	reader?: ReaderName;
	packages?: Record<string, string>;
	exceptions?: SettingsException[];
	optOuts?: OptOut[];
};

export type SettingsException = TableException & { table: string };

export type Extraction = {
	manifest: Manifest;
	declared: { name: string; file: string }[];
	pages: DeclaredPageFile[];
	settings: Settings;
	modulePaths: string[];
};

export type DeclaredPageFile = { client: string; name: string; file: string };

export type ExtractOptions = {
	service?: string;
};

const DECLARATION_FILE = SERVICE_DECLARATION;

const DECLARATION_NAMES: readonly string[] = DECLARATION_FILES;

const KINDS: readonly Noun["kind"][] = [
	"layer",
	"module",
	"entity",
	"surface",
	"page",
	"client",
	"store",
	"readmodel",
	"flow",
	"eval",
];

function inside(dir: string, name: string): string {
	return dir === "" ? name : `${dir}/${name}`;
}

function dirOf(file: string): string {
	return file.includes("/") ? file.slice(0, file.lastIndexOf("/")) : "";
}

function modulePathsOf(value: unknown): string[] {
	if (value === undefined) return [];
	if (!Array.isArray(value) || !value.every((p) => typeof p === "string")) {
		throw new Error(
			`${DECLARATION_FILE}: "modulePaths" must be a list of directories relative to the repository root`,
		);
	}
	return [...new Set((value as string[]).map(normalisePath))].sort(compareText);
}

function exportOrder(path: string, source: string): string[] {
	const result = parseSync(path, source);
	const first = result.errors[0];
	if (first !== undefined) {
		throw new Error(`${path}: does not parse: ${first.message}`);
	}
	const entries = result.module.staticExports
		.flatMap((e) => e.entries)
		.filter((entry) => !entry.isType)
		.sort((a, b) => a.start - b.start);
	const names: string[] = [];
	for (const entry of entries) {
		const name =
			entry.exportName.kind === "Default" ? "default" : entry.exportName.name;
		if (name !== null && !names.includes(name)) names.push(name);
	}
	return names;
}

function refuseUnknownKind(value: unknown, name: string, file: string): void {
	if (typeof value !== "object" || value === null) return;
	const { kind } = value as { kind?: unknown };
	if (typeof kind !== "string" || (KINDS as readonly string[]).includes(kind))
		return;
	throw new Error(
		`${file}: export "${name}": kind ${JSON.stringify(kind)} is no kind a declaration file declares; the kinds are ${KINDS.join(", ")}`,
	);
}

function isNoun(value: unknown): value is Noun {
	return (
		typeof value === "object" &&
		value !== null &&
		(KINDS as readonly unknown[]).includes((value as { kind?: unknown }).kind)
	);
}

const NAMED: Partial<
	Record<Noun["kind"], { noun: string; parent?: "module" | "client" }>
> = {
	layer: { noun: "layer" },
	module: { noun: "module" },
	entity: { noun: "entity", parent: "module" },
	surface: { noun: "surface", parent: "module" },
	page: { noun: "page", parent: "client" },
	client: { noun: "client" },
	store: { noun: "store" },
	readmodel: { noun: "read model", parent: "module" },
	eval: { noun: "eval", parent: "module" },
};

function refuseUnnamed(value: Noun, file: string): void {
	const held = NAMED[value.kind];
	if (held === undefined) return;
	for (const field of [
		"name",
		...(held.parent === undefined ? [] : [held.parent]),
	]) {
		const x: unknown = (value as unknown as Record<string, unknown>)[field];
		if (typeof x === "string" && x !== "") continue;
		throw new Error(
			`${file}: ${held.noun}: ${field} must be a string that is not empty, found ${JSON.stringify(x) ?? String(x)}`,
		);
	}
}

let imports = 0;

/** A counter, not a clock: a query no import used before, so the file is loaded as it is now. */
export function freshUrl(path: string): string {
	imports += 1;
	return `${pathToFileURL(path).href}?run=${imports}`;
}

async function load(
	root: string,
	path: string,
): Promise<[name: string, value: unknown][]> {
	const absolute = join(root, path);
	let namespace: Record<string, unknown>;
	try {
		namespace = (await import(freshUrl(absolute))) as Record<string, unknown>;
	} catch (error) {
		const first =
			(error instanceof Error ? error.message : String(error)).split("\n")[0] ??
			"";
		if (first.includes(path) || first.includes(absolute)) throw error;
		throw new Error(`${path}: ${first}`, { cause: error });
	}
	const ordered = exportOrder(path, readFileSync(absolute, "utf8"));
	// Never a namespace's own key order: Node lists exports alphabetically, Vitest as declared.
	const rest = Object.keys(namespace)
		.filter((name) => !ordered.includes(name))
		.sort(compareText);
	return [...ordered, ...rest]
		.filter((name) => name in namespace)
		.map((name) => [name, namespace[name]]);
}

function serviceOf(value: unknown): Manifest["service"] {
	const s = value as { name?: unknown; path?: unknown };
	if (
		typeof value !== "object" ||
		value === null ||
		typeof s.name !== "string" ||
		(s.path !== undefined && typeof s.path !== "string")
	) {
		throw new Error(
			`${DECLARATION_FILE}: "service" must be a plain { name: string; path?: string }`,
		);
	}
	return { name: s.name, path: typeof s.path === "string" ? s.path : "" };
}

function unmanagedOf(value: unknown): Unmanaged {
	if (value === undefined) return { modules: [], files: [] };
	const u = value as Partial<Record<keyof Unmanaged, unknown>>;
	const hasBadLayer = (m: unknown) =>
		typeof m === "object" &&
		m !== null &&
		"layer" in m &&
		typeof (m as { layer?: unknown }).layer !== "string";
	if (
		typeof value !== "object" ||
		value === null ||
		!Array.isArray(u.modules) ||
		u.modules.some(hasBadLayer) ||
		!Array.isArray(u.files) ||
		Object.keys(u).some((key) => key !== "modules" && key !== "files")
	) {
		throw new Error(
			`${DECLARATION_FILE}: "unmanaged" must be { modules: { name; path; layer?: string }[]; files: string[] }`,
		);
	}
	const modules = u.modules as Unmanaged["modules"];
	return {
		modules: modules.map((m) => ({
			name: m.name,
			path: m.path,
			...(m.layer === undefined ? {} : { layer: m.layer }),
		})),
		files: [...(u.files as string[])],
	};
}

const SETTINGS_SHAPE = `"settings" must be { include?: string[]; external?: string[]; reader?: ${READERS.map((r) => `"${r}"`).join(" | ")}; packages?: Record<string, string>; exceptions?: { table: string; op; file: string; why: string }[]; optOuts?: { file: string; why: string }[] }`;

function isStrings(value: unknown): value is string[] {
	return Array.isArray(value) && value.every((x) => typeof x === "string");
}

function settingsOf(value: unknown): Settings {
	if (value === undefined) return {};
	const wrong = (s = SETTINGS_SHAPE) => new Error(`${DECLARATION_FILE}: ${s}`);
	if (typeof value !== "object" || value === null || Array.isArray(value)) {
		throw wrong();
	}
	const s = value as Record<string, unknown>;
	const known = [
		"include",
		"external",
		"reader",
		"packages",
		"exceptions",
		"optOuts",
	];
	if (Object.keys(s).some((key) => !known.includes(key))) throw wrong();
	const out: Settings = {};
	if (s.include !== undefined) {
		if (!isStrings(s.include)) throw wrong();
		out.include = [...s.include];
	}
	if (s.external !== undefined) {
		if (!isStrings(s.external)) throw wrong();
		out.external = [...s.external];
	}
	if (s.reader !== undefined) {
		if (!(READERS as readonly unknown[]).includes(s.reader)) throw wrong();
		out.reader = s.reader as ReaderName;
	}
	if (s.packages !== undefined) {
		const p = s.packages;
		if (
			typeof p !== "object" ||
			p === null ||
			Array.isArray(p) ||
			!Object.values(p).every((d) => typeof d === "string")
		)
			throw wrong();
		out.packages = { ...(p as Record<string, string>) };
	}
	if (s.exceptions !== undefined) {
		out.exceptions = settingsExceptions(s.exceptions);
	}
	if (s.optOuts !== undefined) {
		const list = s.optOuts;
		const places = new Set<string>();
		if (
			!Array.isArray(list) ||
			list.length === 0 ||
			!list.every((o: unknown) => {
				if (typeof o !== "object" || o === null || Array.isArray(o))
					return false;
				const { file, why, ...rest } = o as Record<string, unknown>;
				if (typeof file !== "string") return false;
				const fresh = !places.has(normalisePath(file));
				places.add(normalisePath(file));
				return (
					Object.keys(rest).length === 0 &&
					file !== "" &&
					typeof why === "string" &&
					why.trim() !== "" &&
					fresh
				);
			})
		)
			throw wrong();
		out.optOuts = (list as OptOut[]).map(({ file, why }) => ({
			file: normalisePath(file),
			why,
		}));
	}
	return out;
}

function optOutsOnTheMap(
	root: string,
	optOuts: readonly OptOut[],
): OptOuts | undefined {
	if (optOuts.length === 0) return undefined;
	const out: OptOuts = {};
	for (const o of [...optOuts].sort((a, b) => compareText(a.file, b.file))) {
		const path = join(root, o.file);
		if (
			isAbsolute(o.file) ||
			o.file.split("/").includes("..") ||
			!existsSync(path) ||
			!statSync(path).isFile()
		) {
			throw new Error(
				`${DECLARATION_FILE}: settings.optOuts: ${o.file} is no file of the project; name a file relative to the project root`,
			);
		}
		out[o.file] = { why: o.why, hash: sha256(readFileSync(path)) };
	}
	return out;
}

function settingsExceptions(value: unknown): SettingsException[] {
	const at = "settings.exceptions";
	const fail = (path: string, message: string) =>
		new Error(`${DECLARATION_FILE}: ${path}: ${message}`);
	if (!Array.isArray(value) || value.length === 0) {
		throw fail(
			at,
			"must be a list of { table, op, file, why }, not empty; omit the key instead",
		);
	}
	const byTable = new Map<string, { k: number; rest: unknown }[]>();
	value.forEach((e: unknown, k) => {
		if (typeof e !== "object" || e === null || Array.isArray(e)) {
			throw fail(`${at}[${k}]`, "must be { table, op, file, why }");
		}
		const { table, ...rest } = e as Record<string, unknown>;
		if (typeof table !== "string" || table === "") {
			throw fail(
				`${at}[${k}].table`,
				"must name the table the exception is on, a string not empty",
			);
		}
		byTable.set(table, [...(byTable.get(table) ?? []), { k, rest }]);
	});
	const breaches: { k: number; path: string; message: string }[] = [];
	const read = new Map<number, TableException>();
	for (const [table, elements] of byTable) {
		const parsed = readTableExceptions(
			elements.map((x) => x.rest),
			at,
			table,
		);
		const errors = [
			...parsed.errors,
			...(parsed.exceptions === undefined
				? []
				: checkTableExceptions(
						{ name: table, exceptions: parsed.exceptions },
						"settings",
					)),
		];
		for (const error of errors) {
			const i = /^settings\.exceptions\[(\d+)\]/.exec(error.path)?.[1];
			const k = i === undefined ? -1 : (elements[Number(i)]?.k ?? -1);
			breaches.push({
				k,
				path:
					i === undefined
						? error.path
						: error.path.replace(/^settings\.exceptions\[\d+\]/, `${at}[${k}]`),
				message: error.message,
			});
		}
		parsed.exceptions?.forEach((e, i) => {
			const k = elements[i]?.k;
			if (k !== undefined) read.set(k, { op: e.op, file: e.file, why: e.why });
		});
	}
	const first = breaches.sort((a, b) => a.k - b.k)[0];
	if (first !== undefined) throw fail(first.path, first.message);
	return value.map((e, k) => {
		const x = read.get(k) as TableException;
		return {
			table: (e as { table: string }).table,
			op: x.op,
			file: x.file,
			why: x.why,
		};
	});
}

function refuseRead(
	kind: keyof typeof READ_FIELDS,
	value: object,
	file: string,
): void {
	for (const field of READ_FIELDS[kind]) {
		if ((value as Record<string, unknown>)[field] !== undefined) {
			throw new Error(
				`${file}: ${readFieldMessage(kind, (value as { name?: unknown }).name, field)}`,
			);
		}
	}
}

function formOf(client: Client, file: string): ClientForm {
	const form: unknown = client.form;
	if (!(CLIENT_FORMS as readonly unknown[]).includes(form)) {
		throw new Error(
			`${file}: client "${client.name}": form: expected one of ${CLIENT_FORMS.map((f) => `"${f}"`).join(", ")}, got ${JSON.stringify(form)}`,
		);
	}
	return form as ClientForm;
}

function streamsOf(page: Page, file: string): { streams?: string[] } {
	if (!("streams" in page) || page.streams === undefined) return {};
	const streams: unknown = page.streams;
	if (!isStringList(streams) || streams.length === 0) {
		throw new Error(
			`${file}: page "${page.name}": streams: must be a list of flow names, not empty; omit the key instead`,
		);
	}
	return { streams: [...streams] };
}

function isStringList(value: unknown): value is string[] {
	return Array.isArray(value) && value.every((x) => typeof x === "string");
}

function flowOf(value: Flow, file: string): Flow {
	const f = value as unknown as Record<string, unknown>;
	for (const field of ["name", "module"]) {
		if (typeof f[field] !== "string") {
			throw new Error(
				`${file}: flow "${String(f.name)}": ${field} must be a string`,
			);
		}
	}
	for (const field of Object.keys(f)) {
		if (!["kind", "name", "module"].includes(field)) {
			throw new Error(
				`${file}: flow "${String(f.name)}": ${field} is not a field of a flow`,
			);
		}
	}
	return { kind: "flow", name: value.name, module: value.module };
}

function evalOf(value: Eval, file: string): Eval {
	const e = value as unknown as Record<string, unknown>;
	const wrong = (field: string, what: string) =>
		new Error(`${file}: eval "${String(e.name)}": ${field} must be ${what}`);
	for (const field of ["name", "module", "flow"]) {
		if (typeof e[field] !== "string") throw wrong(field, "a string");
	}
	for (const field of Object.keys(e)) {
		if (!["kind", "name", "module", "flow"].includes(field)) {
			throw new Error(
				`${file}: eval "${String(e.name)}": ${field} is not a field of an eval`,
			);
		}
	}
	return {
		kind: "eval",
		name: value.name,
		module: value.module,
		flow: value.flow,
	};
}

function readModelOf(value: ReadModel, file: string): ReadModel {
	const r = value as unknown as Record<string, unknown>;
	const wrong = (field: string, what: string) =>
		new Error(
			`${file}: read model "${String(r.name)}": ${field} must be ${what}`,
		);
	for (const field of ["name", "module"]) {
		if (typeof r[field] !== "string") throw wrong(field, "a string");
	}
	for (const field of ["from", "kept", "tables"]) {
		if (!isStringList(r[field])) throw wrong(field, "a list of strings");
	}
	for (const field of ["rebuild", "also", "grants", "after"]) {
		if (r[field] !== undefined && typeof r[field] !== "string") {
			throw wrong(field, "a string");
		}
	}
	return {
		kind: "readmodel",
		name: value.name,
		module: value.module,
		from: [...value.from],
		kept: [...value.kept] as ReadModelWay[],
		tables: [...value.tables],
		...(value.rebuild === undefined ? {} : { rebuild: value.rebuild }),
		...(value.also === undefined ? {} : { also: value.also }),
		...(value.grants === undefined ? {} : { grants: value.grants }),
		...(value.after === undefined ? {} : { after: value.after }),
	};
}

function firstError(
	manifest: Manifest,
	errors: readonly ManifestError[],
	files: ReadonlyMap<object, string>,
	declaration: string,
): Error | undefined {
	const first = errors[0];
	if (first === undefined) return undefined;
	if (/^(service|unmanaged)\./.test(first.path)) {
		return new Error(`${declaration}: ${first.path}: ${first.message}`);
	}
	const [, top = "", i = "0", tail = ""] =
		/^(layers|clients|stores|modules)\[(\d+)\]\.?(.*)$/.exec(first.path) ?? [];
	const outer = (manifest as unknown as Record<string, unknown[] | undefined>)[
		top
	]?.[Number(i)] as Record<string, unknown> | undefined;
	const [, list = "", j = "0", inner = ""] =
		/^(\w+)\[(\d+)\]\.?(.*)$/.exec(tail) ?? [];
	const held = outer?.[list];
	const element: unknown = Array.isArray(held) ? held[Number(j)] : undefined;
	const nested =
		typeof element === "object" && element !== null && files.has(element);
	const value = nested ? (element as object) : outer;
	const rest = nested ? inner : tail;
	const file = value === undefined ? undefined : files.get(value);
	if (value === undefined || file === undefined) {
		return new Error(`${first.path}: ${first.message}`);
	}
	const { kind, name } = value as { kind: string; name: string };
	const noun = kind === "readmodel" ? "read model" : kind;
	return new Error(
		`${file}: ${noun} "${name}": ${rest === "" ? "" : `${rest}: `}${first.message}`,
	);
}

function parentOf<T>(
	parents: ReadonlyMap<string, T>,
	name: string,
	what: string,
	file: string,
): T {
	const parent = parents.get(name);
	if (parent === undefined) {
		throw new Error(`${file}: ${what} names no declared one: "${name}"`);
	}
	return parent;
}

export async function extract(
	root: string,
	options: ExtractOptions = {},
): Promise<Extraction> {
	const servicePath = normalisePath(options.service ?? "");
	const declaration = inside(servicePath, DECLARATION_FILE);
	if (!existsSync(join(root, declaration))) {
		throw new Error(`${root}: no ${declaration}`);
	}

	const loaded = new Map<string, [name: string, value: unknown][]>();
	let service: Manifest["service"] | undefined;
	let unmanaged: unknown;
	let modulePaths: unknown;
	let settings: unknown;
	loaded.set(declaration, await load(root, declaration));
	for (const [name, value] of loaded.get(declaration) ?? []) {
		if (name === "service") service = serviceOf(value);
		else if (name === "unmanaged") unmanaged = value;
		else if (name === "modulePaths") modulePaths = value;
		else if (name === "settings") settings = value;
	}
	if (service === undefined) {
		throw new Error(`${DECLARATION_FILE}: no "service" export`);
	}
	if (normalisePath(service.path) !== servicePath) {
		throw new Error(
			`${declaration}: the declared service.path "${service.path}" is not the service option "${servicePath}"`,
		);
	}

	const listed = modulePathsOf(modulePaths);
	const written =
		modulePaths === undefined ? [] : [...(modulePaths as string[])];
	const conventional = listed.flatMap((dir) =>
		DECLARATION_NAMES.map((n) => inside(dir, n)),
	);
	for (const file of conventional) {
		if (!loaded.has(file) && existsSync(join(root, file))) {
			loaded.set(file, await load(root, file));
		}
	}
	const found: { value: Noun; file: string }[] = [];
	for (const file of [...loaded.keys()].sort(compareText)) {
		for (const [name, value] of loaded.get(file) ?? []) {
			if (
				file === declaration &&
				(name === "service" ||
					name === "unmanaged" ||
					name === "modulePaths" ||
					name === "settings")
			)
				continue;
			refuseUnknownKind(value, name, file);
			if (!isNoun(value)) continue;
			refuseUnnamed(value, file);
			const dir = dirOf(file);
			if (
				value.kind === "module" &&
				file !== declaration &&
				listed.includes(dir) &&
				normalisePath(value.path) !== dir
			) {
				throw new Error(
					`${file}: module "${value.name}" has path "${value.path}", not its listed directory "${dir}"`,
				);
			}
			found.push({ value, file });
		}
	}

	for (const { value, file } of found) {
		if (
			value.kind !== "surface" &&
			value.kind !== "page" &&
			value.kind !== "flow" &&
			value.kind !== "module" &&
			value.kind !== "entity" &&
			value.kind !== "eval"
		)
			continue;
		refuseRead(value.kind, value, file);
	}
	const of = <K extends Noun["kind"]>(kind: K) =>
		found.filter(
			(f): f is { value: Extract<Noun, { kind: K }>; file: string } =>
				f.value.kind === kind,
		);

	const files = new Map<object, string>();
	const layers: Layer[] = of("layer").map(({ value: l, file }) => {
		const copy: Layer = {
			kind: "layer",
			name: l.name,
			mayImport: [...l.mayImport],
		};
		files.set(copy, file);
		return copy;
	});
	const clientList: ManifestClient[] = [];
	const clients = new Map<string, ManifestClient>();
	for (const { value: c, file } of of("client")) {
		const client: Client = c;
		const copy: ManifestClient = {
			kind: "client",
			name: client.name,
			path: client.path,
			layer: client.layer,
			form: formOf(client, file),
			pages: [],
		};
		files.set(copy, file);
		clientList.push(copy);
		if (!clients.has(client.name)) clients.set(client.name, copy);
	}
	const pageFiles: DeclaredPageFile[] = [];
	for (const { value: p, file } of of("page")) {
		const page: Page = p;
		const streams = streamsOf(page, file);
		const copy: Page = {
			kind: "page",
			name: page.name,
			client: page.client,
			reads: [...page.reads],
			tools: [...page.tools],
			...streams,
		};
		files.set(copy, file);
		parentOf(clients, page.client, "page's client", file).pages.push(copy);
		pageFiles.push({ client: page.client, name: page.name, file });
	}

	const storeList: ManifestStore[] = [];
	const stores = new Map<string, ManifestStore>();
	for (const { value: s, file } of of("store")) {
		const store: Store = s;
		const copy: ManifestStore = {
			kind: "store",
			name: store.name,
			engine: store.engine,
			tables: [],
		};
		files.set(copy, file);
		storeList.push(copy);
		if (!stores.has(store.name)) stores.set(store.name, copy);
	}
	const moduleList: ManifestModule[] = [];
	const modules = new Map<string, ManifestModule>();
	for (const { value: m, file } of of("module")) {
		const module: Module = m;
		const purpose =
			typeof module.purpose === "string"
				? module.purpose
				: generatedPurpose(module, servicePath);
		const copy: ManifestModule = {
			kind: "module",
			name: module.name,
			path: module.path,
			layer: module.layer,
			...(purpose === undefined ? {} : { purpose }),
			pages: [...module.pages],
			tables: [...module.tables],
			entities: [],
			surfaces: [],
		};
		files.set(copy, file);
		moduleList.push(copy);
		if (!modules.has(module.name)) modules.set(module.name, copy);
	}
	for (const { value: e, file } of of("entity")) {
		const entity: Entity = e;
		const copy: Entity = {
			kind: "entity",
			name: entity.name,
			module: entity.module,
			history: entity.history,
			tables: [...entity.tables],
		};
		files.set(copy, file);
		parentOf(modules, entity.module, "entity's module", file).entities.push(
			copy,
		);
	}
	const declared: { name: string; file: string }[] = [];
	for (const { value: s, file } of of("surface")) {
		const surface: Surface = s;
		const copy: Surface = {
			kind: "surface",
			name: surface.name,
			module: surface.module,
		};
		files.set(copy, file);
		parentOf(modules, surface.module, "surface's module", file).surfaces.push(
			copy,
		);
		declared.push({ name: surface.name, file });
	}
	for (const { value: r, file } of of("readmodel")) {
		const copy = readModelOf(r, file);
		files.set(copy, file);
		const module = parentOf(modules, copy.module, "read model's module", file);
		module.readModels = [...(module.readModels ?? []), copy];
	}

	for (const { value: f, file } of of("flow")) {
		const copy = flowOf(f, file);
		files.set(copy, file);
		const module = parentOf(modules, copy.module, "flow's module", file);
		module.flows = [...(module.flows ?? []), copy];
	}

	for (const { value: e, file } of of("eval")) {
		const copy = evalOf(e, file);
		files.set(copy, file);
		const module = parentOf(modules, copy.module, "eval's module", file);
		module.evals = [...(module.evals ?? []), copy];
	}

	const read = settingsOf(settings);
	const optOuts = optOutsOnTheMap(root, read.optOuts ?? []);
	const manifest: Manifest = {
		version: 3,
		service,
		layers,
		clients: clientList,
		stores: storeList,
		modules: moduleList.sort((a, b) => compareText(a.path, b.path)),
		unmanaged: unmanagedOf(unmanaged),
		...(optOuts === undefined ? {} : { optOuts }),
	};
	const error = firstError(
		manifest,
		checkManifestReferences(manifest),
		files,
		declaration,
	);
	if (error !== undefined) throw error;
	return {
		manifest,
		declared,
		pages: pageFiles,
		settings: read,
		modulePaths: written,
	};
}
