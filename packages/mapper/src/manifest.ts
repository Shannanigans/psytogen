import type { OptOuts } from "./forms.js";
import type { Step } from "./steps.js";
import {
	type Client,
	type Command,
	type ConfigValue,
	type DatabaseTaker,
	type Entity,
	type EntryPoint,
	type Eval,
	type Flow,
	type Gateway,
	isAccess,
	isWaitAnswer,
	type Layer,
	MIGRATION_WORDS,
	type Module,
	namesASystem,
	type Page,
	type Port,
	READ_MODEL_WAYS,
	type ReadModel,
	type Repository,
	type Retention,
	type Service,
	type StackEntry,
	type Store,
	type Surface,
	TABLE_EXCEPTION_OPS,
	type Table,
	type TableException,
	type TableExceptionOp,
	type Template,
	tableKind,
	type WrittenCaller,
	type WrittenPolicy,
} from "./vocabulary.js";

export type ManifestClient = Client & {
	base?: string;
	pages: Page[];
	takes?: Record<string, string[]>;
};

export type ManifestStore = Store & { tables: Table[] };

export type ManifestModule = Module & {
	entities: Entity[];
	surfaces: Surface[];
	services?: Service[];
	repositories?: Repository[];
	gateways?: Gateway[];
	readModels?: ReadModel[];
	flows?: Flow[];
	evals?: Eval[];
	templates?: Template[];
	commands?: Command[];
	ports?: Port[];
};

export type UnmanagedModule = { name: string; path: string; layer?: string };

export type Unmanaged = {
	modules: UnmanagedModule[];
	files: string[];
};

export type Manifest = {
	version: 3;
	service: { name: string; path: string };
	layers: Layer[];
	clients: ManifestClient[];
	stores: ManifestStore[];
	modules: ManifestModule[];
	unmanaged: Unmanaged;
	entryPoints?: EntryPoint[];
	config?: ConfigValue[];
	limits?: Record<string, number | string>;
	psytogen?: Record<string, string>;
	optOuts?: OptOuts;
	requestStack?: StackEntry[];
	callers?: WrittenCaller[];
	databaseTakers?: DatabaseTaker[];
	policies?: WrittenPolicy[];
	retentions?: Retention[];
};

export type ManifestError = {
	path: string;
	message: string;
};

type Obj = Record<string, unknown>;

class Collector {
	readonly errors: ManifestError[] = [];

	add(path: string, message: string): void {
		this.errors.push({ path, message });
	}

	object(
		value: unknown,
		path: string,
		keys: readonly string[],
		optional: readonly string[] = [],
	): Obj | undefined {
		if (typeof value !== "object" || value === null || Array.isArray(value)) {
			this.add(path, `expected an object, got ${describe(value)}`);
			return undefined;
		}
		const o = value as Obj;
		for (const key of Object.keys(o)) {
			if (!keys.includes(key) && !optional.includes(key))
				this.add(join(path, key), `unknown field "${key}"`);
		}
		for (const key of keys) {
			if (!(key in o)) this.add(join(path, key), `missing field "${key}"`);
		}
		return o;
	}

	string(o: Obj, key: string, path: string): string {
		const v = o[key];
		if (key in o && typeof v !== "string") {
			this.add(join(path, key), `expected a string, got ${describe(v)}`);
		}
		return typeof v === "string" ? v : "";
	}

	oneOf<T extends string>(
		o: Obj,
		key: string,
		path: string,
		allowed: readonly T[],
	): T {
		const v = o[key];
		if (key in o && !(allowed as readonly unknown[]).includes(v)) {
			this.add(
				join(path, key),
				`expected one of ${allowed.map((a) => `"${a}"`).join(", ")}, got ${describe(v)}`,
			);
		}
		return (allowed as readonly unknown[]).includes(v)
			? (v as T)
			: (allowed[0] as T);
	}
}

function accessMessage(value: unknown): string {
	return `expected "anyone", "signed-in" or "role:<name>", got ${describe(value)}`;
}

function join(path: string, key: string): string {
	return path === "" ? key : `${path}.${key}`;
}

function describe(value: unknown): string {
	if (value === undefined) return "nothing";
	if (value === null) return "null";
	if (Array.isArray(value)) return "an array";
	if (typeof value === "object") return "an object";
	return JSON.stringify(value);
}

export function readTableExceptions(
	value: unknown,
	at: string,
	table: string,
): { exceptions: TableException[] | undefined; errors: ManifestError[] } {
	const c = new Collector();
	if (!Array.isArray(value)) {
		c.add(at, `expected an array, got ${describe(value)}`);
		return { exceptions: undefined, errors: c.errors };
	}
	if (value.length === 0) {
		c.add(
			at,
			`table "${table}" declares an empty exceptions list; omit the key instead`,
		);
		return { exceptions: undefined, errors: c.errors };
	}
	const exceptions: TableException[] = [];
	value.forEach((e, k) => {
		const path = `${at}[${k}]`;
		const o = c.object(e, path, ["op", "file", "why"]);
		if (o === undefined) return;
		const op = c.oneOf<TableExceptionOp>(o, "op", path, TABLE_EXCEPTION_OPS);
		const file = c.string(o, "file", path);
		const why = c.string(o, "why", path);
		if (o.why === "") {
			c.add(
				join(path, "why"),
				`table "${table}": an exception's why is empty; state the reason`,
			);
		}
		exceptions.push({ op, file, why });
	});
	// Any breach drops the whole list: dropping one element would move the indices errors name.
	return {
		exceptions: c.errors.length === 0 ? exceptions : undefined,
		errors: c.errors,
	};
}

export function checkTableExceptions(
	table: Pick<Table, "name" | "exceptions">,
	at: string,
): ManifestError[] {
	const c = new Collector();
	const exceptions = table.exceptions ?? [];
	if (exceptions.length === 0) return [];
	const path = join(at, "exceptions");
	const seen = new Set<string>();
	exceptions.forEach((e, k) => {
		const key = `${e.op}\u0000${e.file}`;
		if (seen.has(key)) {
			c.add(
				`${path}[${k}]`,
				`table "${table.name}" declares a second exception for ${e.op} in ${e.file}`,
			);
		}
		seen.add(key);
		checkPath(c, `${path}[${k}].file`, e.file);
	});
	return c.errors;
}

function checkUnique(
	c: Collector,
	noun: string,
	entries: [name: string, path: string][],
): void {
	const seen = new Set<string>();
	for (const [name, path] of entries) {
		if (seen.has(name))
			c.add(join(path, "name"), `duplicate ${noun} name "${name}"`);
		seen.add(name);
	}
}

function checkRefs(
	c: Collector,
	path: string,
	names: string[],
	known: Set<string>,
	noun: string,
): void {
	names.forEach((name, i) => {
		if (!known.has(name)) c.add(`${path}[${i}]`, `"${name}" names no ${noun}`);
	});
}

function checkBackRef(
	c: Collector,
	path: string,
	field: string,
	value: string,
	parent: string,
	parentNoun: string,
): void {
	if (value !== parent) {
		c.add(
			join(path, field),
			`${field} "${value}" does not match the enclosing ${parentNoun} "${parent}"`,
		);
	}
}

function checkPath(c: Collector, at: string, value: string): void {
	if (value.includes("\\")) {
		c.add(
			at,
			`path "${value}" holds a "\\"; paths are written with "/" and are relative to the repository root`,
		);
	} else if (value.startsWith("/")) {
		c.add(
			at,
			`path "${value}" starts with "/"; paths are relative to the repository root`,
		);
	} else if (value.split("/").includes("..")) {
		c.add(
			at,
			`path "${value}" has a ".." segment; paths are relative to the repository root`,
		);
	}
}

function checkPaths(c: Collector, m: Manifest): void {
	checkPath(c, "service.path", m.service.path);
	m.modules.forEach((mod, i) => {
		checkPath(c, `modules[${i}].path`, mod.path);
	});
	m.clients.forEach((x, i) => {
		checkPath(c, `clients[${i}].path`, x.path);
	});
	m.unmanaged.modules.forEach((u, i) => {
		checkPath(c, `unmanaged.modules[${i}].path`, u.path);
	});
	m.unmanaged.files.forEach((f, i) => {
		checkPath(c, `unmanaged.files[${i}]`, f);
	});
	(m.entryPoints ?? []).forEach((e, i) => {
		checkPath(c, `entryPoints[${i}].file`, e.file);
		(e.exports ?? []).forEach((f, j) => {
			checkPath(c, `entryPoints[${i}].exports[${j}]`, f);
		});
	});
}

function checkReferences(c: Collector, m: Manifest): void {
	const layers = new Set(m.layers.map((l) => l.name));
	const pages = m.clients.flatMap((x, i) =>
		x.pages.map((p, j) => ({ page: p, path: `clients[${i}].pages[${j}]` })),
	);
	const tables = m.stores.flatMap((s, i) =>
		s.tables.map((t, j) => ({ table: t, path: `stores[${i}].tables[${j}]` })),
	);
	const entities = m.modules.flatMap((mod, i) =>
		mod.entities.map((e, j) => ({
			entity: e,
			path: `modules[${i}].entities[${j}]`,
		})),
	);
	const surfaces = m.modules.flatMap((mod, i) =>
		mod.surfaces.map((s, j) => ({
			surface: s,
			path: `modules[${i}].surfaces[${j}]`,
		})),
	);

	checkUnique(
		c,
		"layer",
		m.layers.map((l, i) => [l.name, `layers[${i}]`]),
	);
	checkUnique(
		c,
		"client",
		m.clients.map((x, i) => [x.name, `clients[${i}]`]),
	);
	m.clients.forEach((x, i) => {
		checkUnique(
			c,
			"page",
			x.pages.map((p, j) => [p.name, `clients[${i}].pages[${j}]`]),
		);
	});
	checkUnique(
		c,
		"store",
		m.stores.map((s, i) => [s.name, `stores[${i}]`]),
	);
	checkUnique(
		c,
		"table",
		tables.map((t) => [t.table.name, t.path]),
	);
	checkUnique(c, "module", [
		...m.modules.map((mod, i): [string, string] => [mod.name, `modules[${i}]`]),
		...m.unmanaged.modules.map((u, i): [string, string] => [
			u.name,
			`unmanaged.modules[${i}]`,
		]),
	]);
	checkUnique(
		c,
		"entity",
		entities.map((e) => [e.entity.name, e.path]),
	);
	checkUnique(
		c,
		"surface",
		surfaces.map((s) => [s.surface.name, s.path]),
	);
	const entryPoints = m.entryPoints ?? [];
	checkUnique(
		c,
		"entry point",
		entryPoints.map((e, i) => [e.name, `entryPoints[${i}]`]),
	);
	checkUnique(
		c,
		"config value",
		(m.config ?? []).map((v, i) => [v.name, `config[${i}]`]),
	);
	entryPoints.forEach((e, i) => {
		for (const list of ["values", "types", "exports"] as const) {
			const seen = new Set<string>();
			(e[list] ?? []).forEach((name, j) => {
				if (seen.has(name)) {
					c.add(
						`entryPoints[${i}].${list}[${j}]`,
						`entry point "${e.name}" lists "${name}" twice in ${list}`,
					);
				}
				seen.add(name);
			});
		}
	});

	const moduleNames = new Set([
		...m.modules.map((mod) => mod.name),
		...m.unmanaged.modules.map((u) => u.name),
	]);
	const pageNames = new Set(pages.map((p) => p.page.name));
	const tableNames = new Set(tables.map((t) => t.table.name));
	const entityNames = new Set(entities.map((e) => e.entity.name));

	m.layers.forEach((l, i) => {
		checkRefs(c, `layers[${i}].mayImport`, l.mayImport, layers, "layer");
	});
	m.clients.forEach((x, i) => {
		if (!layers.has(x.layer))
			c.add(`clients[${i}].layer`, `"${x.layer}" names no layer`);
		x.pages.forEach((p, j) => {
			const at = `clients[${i}].pages[${j}]`;
			checkBackRef(c, at, "client", p.client, x.name, "client");
			const calls = p.calls ?? [];
			if (calls.some((s, k) => k > 0 && !((calls[k - 1] ?? "") < s))) {
				c.add(`${at}.calls`, "calls are not sorted, each once");
			}
			const files = p.files ?? [];
			if (files.some((s, k) => k > 0 && !((files[k - 1] ?? "") < s))) {
				c.add(`${at}.files`, "files are not sorted, each once");
			}
		});
	});
	m.stores.forEach((s, i) => {
		s.tables.forEach((t, j) => {
			const at = `stores[${i}].tables[${j}]`;
			checkBackRef(c, at, "store", t.store, s.name, "store");
			c.errors.push(...checkTableExceptions(t, at));
			t.relations.forEach((r, k) => {
				if (!tableNames.has(r.to)) {
					c.add(`${at}.relations[${k}].to`, `"${r.to}" names no table`);
				}
			});
		});
	});
	m.unmanaged.modules.forEach((u, i) => {
		if (u.layer !== undefined && !layers.has(u.layer))
			c.add(`unmanaged.modules[${i}].layer`, `"${u.layer}" names no layer`);
	});
	m.modules.forEach((mod, i) => {
		const at = `modules[${i}]`;
		if (!layers.has(mod.layer))
			c.add(`${at}.layer`, `"${mod.layer}" names no layer`);
		checkRefs(c, `${at}.imports`, mod.imports ?? [], moduleNames, "module");
		checkRefs(c, `${at}.pages`, mod.pages, pageNames, "page");
		mod.entities.forEach((e, j) => {
			const eat = `${at}.entities[${j}]`;
			checkBackRef(c, eat, "module", e.module, mod.name, "module");
		});
		mod.surfaces.forEach((s, j) => {
			const sat = `${at}.surfaces[${j}]`;
			checkBackRef(c, sat, "module", s.module, mod.name, "module");
			checkRefs(
				c,
				`${sat}.writes`,
				s.writes ?? [],
				new Set([...entityNames, ...tableNames]),
				"entity or table",
			);
		});
	});
	const ownerOf = new Map<string, string>();
	m.modules.forEach((mod, i) => {
		mod.tables.forEach((name, j) => {
			const owner = ownerOf.get(name);
			if (owner === undefined) ownerOf.set(name, mod.name);
			else if (owner === mod.name) {
				c.add(
					`modules[${i}].tables[${j}]`,
					`module "${mod.name}" lists table "${name}" twice`,
				);
			} else {
				c.add(
					`modules[${i}].tables[${j}]`,
					`table "${name}" is listed by module "${owner}" too; a table belongs to one module`,
				);
			}
		});
	});
	checkPaths(c, m);
	c.errors.push(...checkReadModels(m));
	c.errors.push(...checkFlows(m));
	c.errors.push(...checkEvals(m));
	c.errors.push(...checkTemplates(m));
	c.errors.push(...checkCommands(m));
	c.errors.push(...checkGateways(m));
	c.errors.push(...checkPorts(m));
}

const IDENTIFIER = /^[A-Za-z_$][\w$]*$/;

const CONTRACT = /^[A-Za-z_$][\w$]*\.contract$/;

export function checkPorts(m: Manifest): ManifestError[] {
	const c = new Collector();
	const modules = new Set(m.modules.map((mod) => mod.name));
	const seen = new Set<string>();
	m.modules.forEach((mod, i) => {
		(mod.ports ?? []).forEach((p, j) => {
			const at = `modules[${i}].ports[${j}]`;
			if (!IDENTIFIER.test(p.name)) {
				c.add(join(at, "name"), `port name "${p.name}" is not an identifier`);
			} else if (seen.has(p.name)) {
				c.add(join(at, "name"), `duplicate port name "${p.name}"`);
			}
			seen.add(p.name);
			checkBackRef(c, at, "module", p.module, mod.name, "module");
			if (!CONTRACT.test(p.contract)) {
				c.add(
					join(at, "contract"),
					`contract "${p.contract}" is not <variable>.contract`,
				);
			}
			checkPath(c, join(at, "file"), p.file);
			p.adapters.forEach((a, k) => {
				const aat = `${join(at, "adapters")}[${k}]`;
				if (!modules.has(a.module)) {
					c.add(join(aat, "module"), `"${a.module}" names no module`);
				}
				checkPath(c, join(aat, "file"), a.file);
				if (Array.isArray(a.rates)) {
					const models = a.rates.map(({ model }) => model);
					if (new Set(models).size !== models.length) {
						c.add(join(aat, "rates"), "rates name a model twice");
					}
				}
				a.runs.forEach((run, l) => {
					checkPath(c, `${join(aat, "runs")}[${l}]`, run);
				});
				if (a.runs.some((run, l) => l > 0 && !((a.runs[l - 1] ?? "") < run))) {
					c.add(join(aat, "runs"), "runs are not sorted, each once");
				}
			});
		});
	});
	return c.errors;
}

export function checkCommands(m: Manifest): ManifestError[] {
	const c = new Collector();
	m.modules.forEach((mod, i) => {
		const seen = new Set<string>();
		(mod.commands ?? []).forEach((x, j) => {
			const at = `modules[${i}].commands[${j}]`;
			if (seen.has(x.name)) {
				c.add(join(at, "name"), `duplicate command name "${x.name}"`);
			}
			seen.add(x.name);
			checkBackRef(c, at, "module", x.module, mod.name, "module");
			if (Array.isArray(x.needs)) {
				const named = new Set<string>();
				x.needs.forEach((name, k) => {
					if (named.has(name)) {
						c.add(`${join(at, "needs")}[${k}]`, `needs names "${name}" twice`);
					}
					named.add(name);
				});
			}
		});
	});
	return c.errors;
}

export function checkGateways(m: Manifest): ManifestError[] {
	const c = new Collector();
	const values = new Set((m.config ?? []).map((v) => v.name));
	m.modules.forEach((mod, i) => {
		const seen = new Set<string>();
		(mod.gateways ?? []).forEach((g, j) => {
			const at = `modules[${i}].gateways[${j}]`;
			if (seen.has(g.name)) {
				c.add(join(at, "name"), `duplicate gateway name "${g.name}"`);
			}
			seen.add(g.name);
			checkBackRef(c, at, "module", g.module, mod.name, "module");
			checkPath(c, join(at, "file"), g.file);
			if (g.reaches !== undefined && !namesASystem(g.reaches)) {
				c.add(
					join(at, "reaches"),
					"reaches names the system in one line of more than spaces",
				);
			}
			const named = new Set<string>();
			(g.config ?? []).forEach((name, k) => {
				const vat = `${join(at, "config")}[${k}]`;
				if (!values.has(name)) c.add(vat, `"${name}" names no config value`);
				else if (named.has(name)) {
					c.add(vat, `config names "${name}" twice`);
				}
				named.add(name);
			});
		});
	});
	return c.errors;
}

export function checkTemplates(m: Manifest): ManifestError[] {
	const c = new Collector();
	m.modules.forEach((mod, i) => {
		const at = `modules[${i}]`;
		const seen = new Set<string>();
		(mod.templates ?? []).forEach((t, j) => {
			const tat = `${at}.templates[${j}]`;
			if (
				t.name === "" ||
				t.name === "." ||
				t.name === ".." ||
				/[\\/]/.test(t.name)
			) {
				c.add(
					join(tat, "name"),
					`template name "${t.name}" is not one directory's name`,
				);
			} else if (seen.has(t.name)) {
				c.add(join(tat, "name"), `duplicate template name "${t.name}"`);
			}
			seen.add(t.name);
			checkBackRef(c, tat, "module", t.module, mod.name, "module");
		});
	});
	return c.errors;
}

export function checkManifestReferences(m: Manifest): ManifestError[] {
	const c = new Collector();
	checkReferences(c, m);
	return c.errors;
}

export function checkEvals(m: Manifest): ManifestError[] {
	const c = new Collector();
	m.modules.forEach((mod, i) => {
		const seen = new Set<string>();
		(mod.evals ?? []).forEach((e, j) => {
			const at = `modules[${i}].evals[${j}]`;
			if (e.name === "") c.add(join(at, "name"), "an eval's name is empty");
			else if (seen.has(e.name)) {
				c.add(join(at, "name"), `duplicate eval name "${e.name}"`);
			}
			seen.add(e.name);
			checkBackRef(c, at, "module", e.module, mod.name, "module");
			if (e.flow === "") c.add(join(at, "flow"), "an eval's flow is empty");
			const points = new Set<string>();
			(e.points ?? []).forEach((p, k) => {
				const pat = `${join(at, "points")}[${k}]`;
				if (p.name === "") c.add(join(pat, "name"), "a point's name is empty");
				else if (points.has(p.name)) {
					c.add(join(pat, "name"), `duplicate point name "${p.name}"`);
				}
				points.add(p.name);
			});
			const changes = new Set<string>();
			(e.changes ?? []).forEach((name, k) => {
				const cat = `${join(at, "changes")}[${k}]`;
				if (name === "") c.add(cat, "a change's name is empty");
				else if (changes.has(name)) {
					c.add(cat, `duplicate change name "${name}"`);
				}
				changes.add(name);
			});
			if (e.changes !== undefined && !changes.has("none")) {
				c.add(
					join(at, "changes"),
					`eval "${e.name}" lists no change "none", the flow as recorded`,
				);
			}
			if (e.pass !== undefined) {
				const keys = (["score", "differing"] as const).filter(
					(key) => e.pass?.[key] !== undefined,
				);
				if (keys.length === 0) {
					c.add(
						join(at, "pass"),
						`eval "${e.name}" declares an empty pass; omit the key instead`,
					);
				}
				for (const key of keys) {
					const n = e.pass[key];
					if (typeof n !== "number" || !Number.isFinite(n) || n < 0) {
						c.add(
							join(join(at, "pass"), key),
							`expected a finite number, at least 0, got ${describe(n)}`,
						);
					}
				}
			}
		});
	});
	return c.errors;
}

export function checkFlows(m: Manifest): ManifestError[] {
	const c = new Collector();
	const seen = new Set<string>();
	m.modules.forEach((mod, i) => {
		(mod.flows ?? []).forEach((f, j) => {
			const at = `modules[${i}].flows[${j}]`;
			if (f.name === "") c.add(join(at, "name"), "a flow's name is empty");
			else if (seen.has(f.name)) {
				c.add(join(at, "name"), `duplicate flow name "${f.name}"`);
			}
			seen.add(f.name);
			checkBackRef(c, at, "module", f.module, mod.name, "module");
			if (
				f.version !== undefined &&
				(typeof f.version !== "string" || f.version === "")
			) {
				c.add(
					join(at, "version"),
					`expected a non-empty string, got ${describe(f.version)}`,
				);
			}
			if (
				f.input !== undefined &&
				(typeof f.input !== "object" || f.input === null
					? typeof f.input !== "string" || f.input === ""
					: Object.values(f.input).some(
							(schema) => typeof schema !== "string" || schema === "",
						))
			) {
				c.add(
					join(at, "input"),
					`expected each field's schema, or one schema, as text, got ${describe(f.input)}`,
				);
			}
			for (const [from, way] of Object.entries(f.migrations ?? {})) {
				if (!Object.hasOwn(MIGRATION_WORDS, way)) {
					c.add(
						join(join(at, "migrations"), from),
						`expected "no-transform", "transform" or "unread", got ${describe(way)}`,
					);
				}
			}
			const continues = (steps: readonly Step[], path: string): void => {
				steps.forEach((s, k) => {
					const step = `${path}[${k}]`;
					if (s.kind === "continue" && s.flow !== f.name) {
						c.add(
							join(step, "flow"),
							`a flow continues as itself, "${f.name}", got ${describe(s.flow)}`,
						);
					}
					if ("steps" in s) continues(s.steps, join(step, "steps"));
					if (s.kind === "branch" && s.else !== undefined)
						continues(s.else, join(step, "else"));
				});
			};
			continues(f.steps ?? [], join(at, "steps"));
			if (f.waits !== undefined) {
				const entries = Object.entries(f.waits);
				for (const [name, rule] of entries) {
					if (name === "") c.add(join(at, "waits"), "a wait's name is empty");
					if (!isWaitAnswer(rule.answer)) {
						c.add(
							join(join(join(at, "waits"), name), "answer"),
							`expected "starter", "flow" or an access ("anyone", "signed-in", "role:<name>"), got ${describe(rule.answer)}`,
						);
					}
					if (rule.payload !== undefined && typeof rule.payload !== "string") {
						c.add(
							join(join(join(at, "waits"), name), "payload"),
							`expected a schema's text, got ${describe(rule.payload)}`,
						);
					}
					if (
						rule.notifies !== undefined &&
						!(Number.isInteger(rule.notifies) && rule.notifies > 0)
					) {
						c.add(
							join(join(join(at, "waits"), name), "notifies"),
							`expected a whole number above 0, got ${describe(rule.notifies)}`,
						);
					}
				}
			}
		});
	});
	return c.errors;
}

export function checkReadModels(m: Manifest): ManifestError[] {
	const c = new Collector();
	const entityNames = new Set(
		m.modules.flatMap((mod) => mod.entities.map((e) => e.name)),
	);
	const models = m.modules.flatMap((mod, i) =>
		(mod.readModels ?? []).map((r, j) => ({
			r,
			mod,
			at: `modules[${i}].readModels[${j}]`,
		})),
	);
	const modelNames = new Set(models.map((x) => x.r.name));
	const tables = new Map(
		m.stores.flatMap((s) => s.tables.map((t) => [t.name, t] as const)),
	);
	const byName = new Map<string, ReadModel>();
	const keptBy = new Map<string, string>();
	const ways = READ_MODEL_WAYS.map((w) => `"${w}"`).join(", ");

	for (const { r, mod, at } of models) {
		if (byName.has(r.name)) {
			c.add(join(at, "name"), `duplicate read model name "${r.name}"`);
		} else byName.set(r.name, r);
		if (entityNames.has(r.name)) {
			c.add(
				join(at, "name"),
				`read model "${r.name}" has an entity's name; a name in from and reads resolves one way`,
			);
		}
		checkBackRef(c, at, "module", r.module, mod.name, "module");

		if (r.from.length === 0) {
			c.add(
				join(at, "from"),
				`read model "${r.name}" derives from nothing; name an entity or a read model`,
			);
		}
		r.from.forEach((name, k) => {
			if (name === r.name) {
				c.add(
					`${join(at, "from")}[${k}]`,
					`read model "${r.name}" derives from itself`,
				);
			} else if (!entityNames.has(name) && !modelNames.has(name)) {
				c.add(
					`${join(at, "from")}[${k}]`,
					`"${name}" names no entity or read model`,
				);
			}
		});

		if (r.kept.length === 0) {
			c.add(
				join(at, "kept"),
				`read model "${r.name}" is kept no way; name one or more of ${ways}`,
			);
		}
		const seen = new Set<string>();
		r.kept.forEach((way, k) => {
			const path = `${join(at, "kept")}[${k}]`;
			if (!(READ_MODEL_WAYS as readonly string[]).includes(way)) {
				c.add(path, `expected one of ${ways}, got ${describe(way)}`);
			} else if (seen.has(way)) {
				c.add(path, `read model "${r.name}" lists the way "${way}" twice`);
			}
			seen.add(way);
		});
		const onRead = r.kept.includes("on-read");
		if (onRead && r.kept.some((w) => w !== "on-read")) {
			c.add(
				join(at, "kept"),
				`read model "${r.name}" is kept "on-read" beside another way; "on-read" stands alone`,
			);
		}

		if (onRead && r.tables.length > 0) {
			c.add(
				join(at, "tables"),
				`read model "${r.name}" is kept "on-read", which stores nothing; it lists no tables`,
			);
		} else if (!onRead && r.tables.length === 0) {
			c.add(
				join(at, "tables"),
				`read model "${r.name}" lists no tables; only an "on-read" model stores nothing`,
			);
		}
		(onRead ? [] : r.tables).forEach((name, k) => {
			const path = `${join(at, "tables")}[${k}]`;
			const table = tables.get(name);
			const kind = table === undefined ? "derived" : tableKind(table);
			if (kind !== "derived") {
				c.add(
					path,
					`read model "${r.name}" lists "${name}", which is declared ${kind}; a read model keeps derived tables only`,
				);
			} else if (!mod.tables.includes(name)) {
				c.add(
					path,
					`read model "${r.name}" lists "${name}", which module "${mod.name}" does not keep`,
				);
			}
			const other = keptBy.get(name);
			if (other !== undefined && other !== r.name) {
				c.add(
					path,
					`table "${name}" is kept by read model "${other}" too; a table is in one read model`,
				);
			} else keptBy.set(name, r.name);
		});

		if (r.rebuild !== undefined) {
			if (onRead) {
				c.add(
					join(at, "rebuild"),
					`read model "${r.name}" is kept "on-read"; it has nothing to rebuild`,
				);
			} else checkPath(c, join(at, "rebuild"), r.rebuild);
		}
		if (r.also === "") {
			c.add(
				join(at, "also"),
				`read model "${r.name}": also is empty; state the input or omit the key`,
			);
		}
		if (r.grants !== undefined && !isAccess(r.grants)) {
			c.add(join(at, "grants"), accessMessage(r.grants));
		}
	}

	for (const { r, at } of models) {
		if (r.after === undefined) continue;
		const path = join(at, "after");
		if (r.after === r.name) {
			c.add(path, `read model "${r.name}" runs after itself`);
			continue;
		}
		if (!modelNames.has(r.after)) {
			c.add(path, `"${r.after}" names no read model`);
			continue;
		}
		const chain = [r.name];
		let next: string | undefined = r.after;
		while (next !== undefined && !chain.includes(next)) {
			chain.push(next);
			next = byName.get(next)?.after;
		}
		if (next === r.name) {
			c.add(
				path,
				`read model "${r.name}" runs after itself through "after": ${[...chain, r.name].join(" -> ")}`,
			);
		}
	}

	m.stores.forEach((s, i) => {
		s.tables.forEach((t, j) => {
			if (t.stateful === true && t.derived) {
				c.add(
					`stores[${i}].tables[${j}].stateful`,
					`table "${t.name}" is declared derived and stateful; a stateful table is never derived`,
				);
			}
		});
	});

	const readable = new Set([...entityNames, ...modelNames]);
	m.clients.forEach((x, i) => {
		x.pages.forEach((p, j) => {
			checkReads(c, `clients[${i}].pages[${j}].reads`, p.reads, readable);
		});
	});
	const surfaceReadable = new Set([...readable, ...tables.keys()]);
	m.modules.forEach((mod, i) => {
		mod.surfaces.forEach((s, j) => {
			checkReads(
				c,
				`modules[${i}].surfaces[${j}].reads`,
				s.reads ?? [],
				surfaceReadable,
				"entity, read model or table",
			);
		});
	});
	return c.errors;
}

function checkReads(
	c: Collector,
	path: string,
	names: readonly string[],
	readable: ReadonlySet<string>,
	what = "entity or read model",
): void {
	names.forEach((name, k) => {
		if (!readable.has(name)) {
			c.add(`${path}[${k}]`, `"${name}" names no ${what}`);
		}
	});
}

export function serialiseManifest(m: Manifest): string {
	return canonicalJson(m);
}

export function canonicalJson(value: unknown): string {
	return `${JSON.stringify(canonical(value), null, 2)}\n`;
}

export function canonical(value: unknown): unknown {
	if (Array.isArray(value)) return value.map(canonical);
	if (typeof value === "object" && value !== null) {
		const out: Obj = {};
		for (const key of Object.keys(value).sort())
			out[key] = canonical((value as Obj)[key]);
		return out;
	}
	return value;
}
