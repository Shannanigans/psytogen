import { describeCaller, describeDatabaseTaker } from "./check-output.js";
import type { Manifest, ManifestModule } from "./manifest.js";
import type { PolicyVersion, WrittenPolicy } from "./vocabulary.js";

function byWords<T extends { file: string }>(
	a: readonly T[] = [],
	b: readonly T[] = [],
	words: (entry: T) => string,
): T[] {
	const said = (entry: T) => `${entry.file}: ${words(entry)}`;
	const there = new Set(b.map(said));
	return [...b, ...a.filter((entry) => !there.has(said(entry)))];
}

function byName<T extends { name: string }>(
	a: readonly T[],
	b: readonly T[],
	merge: (x: T, y: T) => T = (_x, y) => y,
): T[] {
	const inB = new Map(b.map((y) => [y.name, y]));
	const inA = new Set(a.map((x) => x.name));
	return [
		...a.map((x) => {
			const y = inB.get(x.name);
			return y === undefined ? x : merge(x, y);
		}),
		...b.filter((y) => !inA.has(y.name)),
	];
}

function versionsOf(x: WrittenPolicy, y: WrittenPolicy): PolicyVersion[] {
	const held = new Map(
		[...x.versions, ...y.versions].map((v) => [v.version, v]),
	);
	return [...held.values()].sort((p, q) => p.version - q.version);
}

function strings(a: readonly string[], b: readonly string[]): string[] {
	return [...a, ...b.filter((v) => !a.includes(v))];
}

function unionModule(x: ManifestModule, y: ManifestModule): ManifestModule {
	return {
		...y,
		...(x.imports === undefined && y.imports === undefined
			? {}
			: { imports: strings(x.imports ?? [], y.imports ?? []) }),
		pages: strings(x.pages, y.pages),
		tables: strings(x.tables, y.tables),
		entities: byName(x.entities, y.entities, (p, q) => ({
			...q,
			tables: strings(p.tables, q.tables),
		})),
		surfaces: byName(x.surfaces, y.surfaces),
		...(x.readModels === undefined && y.readModels === undefined
			? {}
			: { readModels: byName(x.readModels ?? [], y.readModels ?? []) }),
		...(x.flows === undefined && y.flows === undefined
			? {}
			: { flows: byName(x.flows ?? [], y.flows ?? []) }),
		...(x.evals === undefined && y.evals === undefined
			? {}
			: { evals: byName(x.evals ?? [], y.evals ?? []) }),
		...(x.templates === undefined && y.templates === undefined
			? {}
			: { templates: byName(x.templates ?? [], y.templates ?? []) }),
		...(x.commands === undefined && y.commands === undefined
			? {}
			: { commands: byName(x.commands ?? [], y.commands ?? []) }),
		...(x.ports === undefined && y.ports === undefined
			? {}
			: { ports: byName(x.ports ?? [], y.ports ?? []) }),
		...(x.services === undefined && y.services === undefined
			? {}
			: { services: byName(x.services ?? [], y.services ?? []) }),
		...(x.repositories === undefined && y.repositories === undefined
			? {}
			: {
					repositories: byName(x.repositories ?? [], y.repositories ?? []),
				}),
		...(x.gateways === undefined && y.gateways === undefined
			? {}
			: { gateways: byName(x.gateways ?? [], y.gateways ?? []) }),
	};
}

export function unionOf(a: Manifest, b: Manifest): Manifest {
	const storeInB = new Map(
		b.stores.flatMap((s) => s.tables).map((t) => [t.name, t.store]),
	);
	const aStores = a.stores.map((s) => ({
		...s,
		tables: s.tables.filter((t) => {
			const there = storeInB.get(t.name);
			return there === undefined || there === s.name;
		}),
	}));
	const stores = byName(aStores, b.stores, (x, y) => ({
		...y,
		tables: byName(x.tables, y.tables, (p, q) => ({
			...q,
			relations: [...q.relations, ...p.relations.slice(q.relations.length)],
		})),
	}));
	const requestStack = b.requestStack ?? a.requestStack;
	const callers = byWords(a.callers, b.callers, describeCaller);
	const databaseTakers = byWords(
		a.databaseTakers,
		b.databaseTakers,
		describeDatabaseTaker,
	);
	const policies = byName(a.policies ?? [], b.policies ?? [], (x, y) => ({
		...y,
		versions: versionsOf(x, y),
	}));
	return {
		version: 3,
		service: b.service,
		layers: byName(a.layers, b.layers),
		clients: byName(a.clients, b.clients, (x, y) => ({
			...y,
			pages: byName(x.pages, y.pages),
		})),
		stores,
		modules: byName(a.modules, b.modules, unionModule),
		unmanaged: {
			modules: byName(a.unmanaged.modules, b.unmanaged.modules),
			files: strings(a.unmanaged.files, b.unmanaged.files),
		},
		...(a.entryPoints === undefined && b.entryPoints === undefined
			? {}
			: { entryPoints: byName(a.entryPoints ?? [], b.entryPoints ?? []) }),
		...(a.config === undefined && b.config === undefined
			? {}
			: { config: byName(a.config ?? [], b.config ?? []) }),
		...(a.limits === undefined && b.limits === undefined
			? {}
			: { limits: { ...a.limits, ...b.limits } }),
		...(a.psytogen === undefined && b.psytogen === undefined
			? {}
			: { psytogen: { ...a.psytogen, ...b.psytogen } }),
		...(a.optOuts === undefined && b.optOuts === undefined
			? {}
			: { optOuts: { ...a.optOuts, ...b.optOuts } }),
		...(requestStack === undefined ? {} : { requestStack }),
		...(callers.length === 0 ? {} : { callers }),
		...(databaseTakers.length === 0 ? {} : { databaseTakers }),
		...(policies.length === 0 ? {} : { policies }),
	};
}
