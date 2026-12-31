import {
	existsSync,
	globSync,
	readdirSync,
	readFileSync,
	statSync,
} from "node:fs";
import { join, posix, relative, resolve, sep } from "node:path";
import { pathToFileURL } from "node:url";
import {
	type AnyFlow,
	type Bound,
	environmentConfigProvider,
	type MarkedFacts,
	type MarkedFlow,
	type Marks,
	type Rate,
	readEvalCases,
	readEvalResults,
} from "@psytogen/flow";
import {
	derivedTable,
	requiredTables,
	statableOf,
} from "@psytogen/flow/schema";
import { DEPLOY_MODULE, DEPLOY_PORT } from "@psytogen/generator";
import {
	BACKEND_LAYOUT,
	type CheckOptions,
	type CheckOutput,
	check,
	checkEvals,
	checkTableExceptions,
	clientImportsAcross,
	coverageOf,
	evalFile,
	extract,
	fileImportsAcross,
	freshUrl,
	gatewayConfig,
	type Manifest,
	moduleImports,
	optOutsOf,
	ownSightings,
	place,
	placeState,
	placeUnder,
	type ReaderName,
	readBases,
	readConfigValues,
	readProjectLimits,
	readPsytogenPackages,
	readTree,
	readWith,
	type SchemaTable,
	SERVICE_DECLARATION,
	type SettingsException,
	sightEvals,
	sightFactEvolution,
	supply,
	tableResolver,
	unreadImports,
} from "@psytogen/mapper";
import { Config, Effect, Exit } from "effect";
import type { Rollout } from "./plan.js";
import { firstLineOf } from "./text.js";

export type PipelineOptions = {
	service?: string | undefined;
	include?: readonly string[] | undefined;
	external?: readonly string[] | undefined;
	reader?: ReaderName | undefined;
};

export type PipelineResult = {
	manifest: Manifest;
	output: CheckOutput;
};

const DECLARATION_FILE = SERVICE_DECLARATION;

export function serviceCandidates(root: string): string[] {
	if (existsSync(join(root, DECLARATION_FILE))) return [""];
	if (!existsSync(root)) return [];
	return readdirSync(root, { withFileTypes: true })
		.filter((e) => e.isDirectory() && e.name !== "node_modules")
		.map((e) => e.name)
		.filter((name) => existsSync(join(root, name, DECLARATION_FILE)))
		.sort();
}

export function severalServices(
	where: string,
	candidates: readonly string[],
): string {
	return `several ${DECLARATION_FILE} under ${where}: ${candidates.map((c) => `${c}/${DECLARATION_FILE}`).join(", ")}; name one with --service`;
}

function deeperDeclarations(root: string): string[] {
	const directories = (dir: string): string[] => {
		try {
			return readdirSync(dir, { withFileTypes: true })
				.filter((e) => e.isDirectory() && e.name !== "node_modules")
				.map((e) => e.name);
		} catch {
			return [];
		}
	};
	return directories(root)
		.flatMap((a) => directories(join(root, a)).map((b) => `${a}/${b}`))
		.filter((path) => existsSync(join(root, path, DECLARATION_FILE)))
		.sort();
}

export function findService(root: string): string {
	const candidates = serviceCandidates(root);
	const [only, ...more] = candidates;
	if (only === undefined) {
		const deeper = deeperDeclarations(root);
		const found =
			deeper.length === 0
				? ""
				: `; found ${deeper.map((path) => `${path}/${DECLARATION_FILE}`).join(", ")}: run it from that project's root, or name the root`;
		throw new Error(
			`no ${DECLARATION_FILE} at ${root} or in a directory under it${found}`,
		);
	}
	if (more.length > 0) throw new Error(severalServices(root, candidates));
	return only;
}

export function discoverPackages(
	root: string,
	external: readonly string[],
): Record<string, string> {
	const outside = external.map((d) =>
		d.split("\\").join("/").replace(/\/+$/, ""),
	);
	const files = globSync(
		["package.json", "*/package.json", "*/*/package.json"],
		{
			cwd: root,
			exclude: (name: string) => name.split(/[\\/]/).includes("node_modules"),
		},
	)
		.map((p) => p.split("\\").join("/"))
		.filter(
			(p) =>
				!outside.some((d) => d !== "" && (p === d || p.startsWith(`${d}/`))),
		)
		.sort();
	const found: Record<string, string> = {};
	for (const file of files) {
		let json: unknown;
		try {
			json = JSON.parse(readFileSync(join(root, file), "utf8"));
		} catch (error) {
			throw new Error(
				`${file}: does not parse: ${error instanceof Error ? error.message : String(error)}`,
			);
		}
		const name = (json as { name?: unknown } | null)?.name;
		if (typeof name !== "string" || name in found) continue;
		found[name] =
			file === "package.json" ? "" : file.slice(0, -"/package.json".length);
	}
	return found;
}

function isDirectory(path: string): boolean {
	return existsSync(path) && statSync(path).isDirectory();
}

export type ResolvedRoot = {
	root: string;
	service: string | undefined;
	declared?: string;
};

function segmentsOf(path: string): string[] {
	return path.split(/[\\/]+/).filter((s) => s !== "" && s !== ".");
}

export async function resolveRoot(
	root: string,
	cwd: string = root,
): Promise<ResolvedRoot> {
	const absolute = resolve(root);
	const file = join(absolute, DECLARATION_FILE);
	if (!existsSync(file)) return { root: absolute, service: undefined };
	let namespace: { service?: { path?: unknown } };
	try {
		namespace = (await import(freshUrl(file))) as typeof namespace;
	} catch (error) {
		const first =
			(error instanceof Error ? error.message : String(error)).split("\n")[0] ??
			"";
		if (first.includes(file)) throw error;
		throw new Error(`${relative(cwd, file).split(sep).join("/")}: ${first}`, {
			cause: error,
		});
	}
	return rebased(absolute, namespace.service?.path);
}

export async function registeredFlow(
	root: string,
	registrations: Readonly<Record<string, string>>,
	name: string,
): Promise<AnyFlow> {
	const file = Object.hasOwn(registrations, name)
		? registrations[name]
		: undefined;
	if (file === undefined) {
		throw new Error(
			`the project's map reads no flow named ${name}; next: run it in the project whose code holds ${name}`,
		);
	}
	let namespace: { registration?: { flows?: readonly AnyFlow[] } };
	try {
		namespace = await import(freshUrl(join(root, file)));
	} catch (error) {
		throw new Error(`${file}: ${firstLineOf(error)}`, { cause: error });
	}
	const found = namespace.registration?.flows?.find(
		(each) => each.name === name,
	);
	if (found === undefined) {
		throw new Error(
			`${file} registers no flow named ${name}; next: list it in that file's flows`,
		);
	}
	return found;
}

export const marksIfRead = (root: string): Promise<Marks | undefined> =>
	registeredMarks(root).catch(() => undefined);

async function modelKeysUnset(root: string): Promise<readonly string[]> {
	if (!existsSync(join(root, place("modelKeys")))) return [];
	for (const file of [place("models"), place("embedder")]) {
		if (existsSync(join(root, file))) {
			await import(pathToFileURL(join(root, file)).href);
		}
	}
	const held: { keysUnset(): readonly string[] } = await import(
		pathToFileURL(join(root, place("env"))).href
	);
	return held.keysUnset();
}

export async function settingsUnset(
	root: string,
): Promise<string[] | undefined> {
	let namespace: Readonly<Record<string, unknown>> & {
		readonly inUse?: (config: Config.Config<unknown>) => boolean;
	};
	let keys: readonly string[];
	try {
		namespace = await import(freshUrl(join(root, place("env"))));
		keys = await modelKeysUnset(root);
	} catch {
		return undefined;
	}
	const unset = Object.entries(namespace).flatMap(([name, value]) =>
		Config.isConfig(value) &&
		(namespace.inUse?.(value) ?? true) &&
		Exit.isFailure(Effect.runSyncExit(value.parse(environmentConfigProvider)))
			? [name]
			: [],
	);
	return [...new Set([...unset, ...keys])].sort();
}

export async function rolloutOf(
	root: string,
): Promise<Effect.Effect<Rollout> | undefined> {
	const file = join(
		root,
		place("gateway", { Module: DEPLOY_MODULE, name: DEPLOY_PORT }),
	);
	if (!existsSync(file)) return undefined;
	const { rollout }: { rollout: () => Effect.Effect<Rollout> } = await import(
		freshUrl(file)
	);
	return rollout();
}

export type AdapterFiles = {
	readonly root: string;
	readonly adapters: Readonly<Record<string, string>>;
};

type Pricing = { rate(id: string): Effect.Effect<Rate | undefined> };

export const adapterRates = ({ root, adapters }: AdapterFiles) => {
	const made = new Map<string, Promise<Pricing | undefined>>();
	const read = async (adapter: string, file: string) => {
		let namespace: Readonly<Record<string, unknown>>;
		try {
			namespace = await import(freshUrl(join(root, file)));
			const name = adapter.slice(adapter.indexOf(".") + 1);
			const held = Object.values(namespace).find(
				(each): each is { make(): Pricing } =>
					typeof each === "object" &&
					each !== null &&
					"make" in each &&
					"name" in each &&
					each.name === name,
			);
			return held?.make();
		} catch (error) {
			throw new Error(`${file}: ${firstLineOf(error)}`, { cause: error });
		}
	};
	return async ({ adapter, model }: Bound): Promise<Rate | undefined> => {
		const file = Object.hasOwn(adapters, adapter)
			? adapters[adapter]
			: undefined;
		if (file === undefined) return undefined;
		const held = made.get(adapter) ?? read(adapter, file);
		made.set(adapter, held);
		const pricing = await held;
		return pricing === undefined
			? undefined
			: Effect.runPromise(pricing.rate(model)).catch(() => undefined);
	};
};

export async function registeredMarks(root: string): Promise<Marks> {
	const file = place("registrations");
	let namespace: {
		registrations?: readonly {
			readonly facts?: MarkedFacts;
			readonly flows: readonly MarkedFlow[];
		}[];
	};
	try {
		namespace = await import(freshUrl(join(root, file)));
	} catch (error) {
		throw new Error(`${file}: ${firstLineOf(error)}`, { cause: error });
	}
	if (namespace.registrations === undefined) {
		throw new Error(`${file} exports no registrations`);
	}
	const each = namespace.registrations;
	return {
		facts: each.flatMap(({ facts }) => facts ?? []),
		flows: each.flatMap(({ flows }) => flows),
	};
}

export function rebased(absolute: string, path: unknown): ResolvedRoot {
	if (typeof path !== "string") return { root: absolute, service: undefined };
	const declared = segmentsOf(path);
	if (declared.length === 0) return { root: absolute, service: undefined };
	const have = segmentsOf(absolute);
	const tail = have.slice(have.length - declared.length);
	if (
		declared.length < have.length &&
		tail.every((segment, i) => segment === declared[i])
	) {
		return {
			root: resolve(absolute, ...declared.map(() => "..")),
			service: declared.join("/"),
		};
	}
	return { root: absolute, service: undefined, declared: path };
}

function refuseEvalsRead(manifest: Manifest): void {
	const first = checkEvals(manifest)[0];
	if (first === undefined) return;
	const [, i = "", j = "", rest = ""] =
		/^modules\[(\d+)\]\.evals\[(\d+)\]\.?(.*)$/.exec(first.path) ?? [];
	const m = manifest.modules[Number(i)];
	const e = m?.evals?.[Number(j)];
	if (m === undefined || e === undefined || i === "") {
		throw new Error(`${first.path}: ${first.message}`);
	}
	throw new Error(
		`${evalFile(m.path, e.name)}: eval "${e.name}": ${rest === "" ? "" : `${rest}: `}${first.message}`,
	);
}

function refuseTablesRead(
	schemaFile: string,
	read: readonly SchemaTable[],
	supplied: Manifest,
	models: readonly { model: string; table: string }[],
	exceptions: readonly SettingsException[],
	declaration: string,
): void {
	const stores = new Set(supplied.stores.map((s) => s.name));
	const homeless = read.find((t) => !stores.has(t.store));
	if (homeless !== undefined) {
		throw new Error(
			`${schemaFile}: the datasource "${homeless.store}" names no store ${declaration} declares; declare it with defineStore`,
		);
	}
	const tableOf = tableResolver(
		read.map((t) => t.name),
		models,
	);
	for (const s of supplied.stores) {
		for (const t of s.tables) {
			const first = checkTableExceptions(t, "settings")[0];
			if (first === undefined) continue;
			const on = exceptions.flatMap((e, k) =>
				tableOf(e.table) === t.name ? [k] : [],
			);
			const path = first.path.replace(
				/^settings\.exceptions\[(\d+)\]/,
				(_, i: string) => `settings.exceptions[${on[Number(i)] ?? i}]`,
			);
			throw new Error(`${declaration}: ${path}: ${first.message}`);
		}
	}
}

function storedTables(
	manifest: Manifest,
	read: readonly SchemaTable[],
): string[] {
	const tables = new Set<string>();
	for (const module of manifest.modules) {
		for (const readModel of module.readModels ?? []) {
			if (readModel.kept.every((way) => way === "on-read")) continue;
			const own = new Set(readModel.tables);
			const related = new Set(
				read
					.filter((t) => own.has(t.name))
					.flatMap((t) =>
						t.relations
							.filter(
								(r) => r.held === undefined && r.to !== t.name && own.has(r.to),
							)
							.map((r) => r.to),
					),
			);
			readModel.tables.forEach((table, index) => {
				if (index === 0 || !related.has(table)) tables.add(table);
			});
		}
	}
	return [...tables];
}

const ENGINE = "@psytogen/flow";

const SERVED_BY = ["fastify", ENGINE] as const;

function dependsOn(service: string, name: string): boolean {
	const file = join(service, "package.json");
	if (!existsSync(file)) return false;
	try {
		const json: unknown = JSON.parse(readFileSync(file, "utf8"));
		if (typeof json !== "object" || json === null) return false;
		const dependencies = (json as { dependencies?: unknown }).dependencies;
		return (
			typeof dependencies === "object" &&
			dependencies !== null &&
			Object.hasOwn(dependencies, name)
		);
	} catch {
		return false;
	}
}

export async function runPipeline(
	root: string,
	options: PipelineOptions = {},
): Promise<PipelineResult> {
	const resolved =
		options.service === undefined
			? await resolveRoot(root)
			: { root: resolve(root), service: undefined };
	const absolute = resolved.root;
	const service = options.service ?? resolved.service ?? findService(absolute);

	let extracted: Awaited<ReturnType<typeof extract>>;
	try {
		extracted = await extract(absolute, { service });
	} catch (error) {
		if (resolved.declared === undefined) throw error;
		const message = error instanceof Error ? error.message : String(error);
		const [first = "", ...rest] = message.split("\n");
		throw new Error(
			[
				`${first}; run it from the project root, the directory holding ${resolved.declared}`,
				...rest,
			].join("\n"),
		);
	}
	const { settings } = extracted;
	const include = [...(options.include ?? settings.include ?? [])];
	const external = [...(options.external ?? settings.external ?? [])];
	if (options.reader === undefined && settings.reader === undefined) {
		const served = SERVED_BY.find((name) =>
			dependsOn(join(absolute, service), name),
		);
		if (served !== undefined) {
			throw new Error(
				`${posix.join(service, DECLARATION_FILE)}: its settings state no reader, and ${posix.join(service, "package.json")} lists ${served} among its dependencies; state reader: "fastify-trpc" or "none" there, or give --reader`,
			);
		}
	}
	const reader = options.reader ?? settings.reader ?? "none";
	const packages = {
		...discoverPackages(absolute, external),
		...(settings.packages ?? {}),
	};
	const hasPackages = Object.keys(packages).length > 0;

	const tree = readTree(absolute, {
		...(include.length > 0 ? { include } : {}),
		external,
		...(hasPackages ? { packages } : {}),
	});
	const clients = extracted.manifest.clients.map((c) => ({
		name: c.name,
		path: c.path,
		form: c.form,
	}));
	const server = posix.join(service, placeUnder("source", "service"));
	const engine = dependsOn(join(absolute, service), ENGINE);
	const readOptions = {
		server,
		schema: posix.join(service, placeUnder("schema", "service")),
		packages: Object.keys(packages),
		clients,
	};
	const read =
		reader === "none"
			? undefined
			: readWith(reader, {
					root: absolute,
					service,
					tree,
					manifest: extracted.manifest,
					options: readOptions,
				});
	const reading = read?.reading;
	const scope = read?.scope;
	const evals = sightEvals(
		absolute,
		extracted.manifest,
		readEvalResults,
		readEvalCases,
	);
	const evolution = sightFactEvolution(absolute, extracted.manifest, service);
	const bases =
		reading === undefined
			? undefined
			: readBases(absolute, service, extracted.manifest.clients, reading.pages);
	const config =
		reading === undefined
			? undefined
			: readConfigValues(absolute, service, tree, extracted.manifest);
	const installed =
		reading === undefined ? undefined : readPsytogenPackages(absolute);
	const schema = reading?.schema;
	const exceptions = settings.exceptions ?? [];
	const manifest = supply(
		extracted.manifest,
		reading === undefined
			? undefined
			: {
					sightings: reading.sightings,
					pages: reading.pages,
					bases: bases?.bases,
					flows: reading.flows ?? [],
					handlers: reading.handlers,
					entryPoints: reading.entryPoints,
					config: config?.values,
					limits: readProjectLimits(absolute, service),
					psytogen: installed?.packages,
					stack: reading.stack,
					gate: reading.gate,
					callers: reading.callers,
					databaseTakers: reading.databaseTakers,
					policies: reading.policies,
					retentions: reading.retentions,
					templates: reading.templates,
					facts: reading.facts,
					commands: reading.commands,
					ports: reading.ports,
					services: reading.services,
					repositories: reading.repositories,
					gateways: reading.gateways?.map((gateway) => ({
						...gateway,
						config: gatewayConfig(
							absolute,
							service,
							tree,
							extracted.manifest,
							config?.values ?? [],
							gateway.file,
						),
					})),
					tools: reading.tools,
					...(schema === undefined
						? {}
						: {
								tables: reading.tables,
								models: schema.models ?? [],
								exceptions,
								schemaFile: schema.file,
							}),
				},
		{
			imports: moduleImports(extracted.manifest, tree),
			evals,
			files: fileImportsAcross(extracted.manifest, tree),
			clientFiles: clientImportsAcross(extracted.manifest, tree),
			paths: tree.files.map((f) => f.path),
			evolution: evolution.modules,
		},
	);
	refuseEvalsRead(manifest);
	if (schema !== undefined) {
		refuseTablesRead(
			schema.file,
			reading?.tables ?? [],
			manifest,
			schema.models ?? [],
			exceptions,
			posix.join(service, DECLARATION_FILE),
		);
	}
	const sightings = [
		...ownSightings(extracted.declared, manifest),
		...(reading?.sightings ?? []),
	];
	const modulePaths = extracted.modulePaths.map((path) => ({
		path,
		directory: isDirectory(join(absolute, path)),
	}));
	const lines = [
		...(reading?.unresolved ?? []),
		...unreadImports(extracted.manifest, tree),
		...evolution.unread,
		...(bases?.unread ?? []),
		...(config?.unread ?? []),
		...(installed?.unread ?? []),
	];
	const optOuts = optOutsOf(extracted.manifest);
	const report = check({
		lines,
		routes: [...(reading?.routes ?? []), ...(bases?.routes ?? [])],
		outsideBase: bases?.outside,
		manifest: { ...extracted.manifest, stores: manifest.stores },
		...(schema !== undefined &&
		engine &&
		(schema.models !== undefined ||
			existsSync(join(absolute, server, BACKEND_LAYOUT.server)))
			? {
					shape: {
						file: schema.file,
						required: [
							...Object.values(requiredTables).map(statableOf),
							...storedTables(manifest, reading?.tables ?? []).map(
								derivedTable,
							),
						],
						...(schema.models === undefined ? {} : { models: schema.models }),
					},
				}
			: {}),
		...(schema === undefined
			? {}
			: {
					models: schema.models ?? [],
					exceptionTables: exceptions.map((e) => e.table),
					schemaFile: schema.file,
				}),
		tree,
		sightings: reading?.sightings ?? [],
		writes: reading?.writes ?? [],
		callers: reading?.callers,
		databaseTakers: reading?.databaseTakers,
		repositories: reading?.repositories,
		tableReads: reading?.tableReads,
		flows: reading?.flows ?? [],
		facts: reading === undefined ? undefined : (reading.facts ?? []),
		tools: reading === undefined ? undefined : (reading.tools ?? []),
		services: reading?.services,
		gateways: reading?.gateways,
		holdings: reading?.holdings,
		retentions: reading?.retentions,
		commands: reading?.commands,
		handlers: reading?.handlers,
		pages: reading?.pages,
		pageFiles: extracted.pages,
		evals,
		sessions: reading?.sessions,
		scope,
		modulePaths,
		templates: reading?.templates,
		ports: reading?.ports,
		evolution,
		noReader: reading === undefined,
	});
	const recorded: CheckOptions = {
		service,
		include,
		external,
		reader,
		...(hasPackages ? { packages } : {}),
	};

	return {
		manifest,
		output: {
			version: 1,
			options: recorded,
			report,
			sightings,
			reading:
				reading === undefined
					? null
					: {
							pages: reading.pages,
							...(scope === undefined || scope.clients.length === 0
								? {}
								: { clients: [...scope.clients] }),
							tables: reading.tables,
							unresolved: lines.filter(
								(line) => placeState(line, optOuts) === "unread",
							),
							writes: reading.writes,
							...(reading.reads === undefined ? {} : { reads: reading.reads }),
							...(reading.handlers === undefined
								? {}
								: { handlers: reading.handlers }),
							...(reading.tableReads === undefined
								? {}
								: { tableReads: reading.tableReads }),
							...(reading.flows === undefined ? {} : { flows: reading.flows }),
							...(reading.tools === undefined ? {} : { tools: reading.tools }),
							...(reading.services === undefined
								? {}
								: { services: reading.services }),
							...(reading.repositories === undefined
								? {}
								: { repositories: reading.repositories }),
							...(reading.commands === undefined
								? {}
								: { commands: reading.commands }),
						},
			coverage: coverageOf(extracted.manifest, tree),
			...(evals.length === 0 ? {} : { evals }),
			...(evolution.modules.length === 0
				? {}
				: { evolution: evolution.modules }),
		},
	};
}
