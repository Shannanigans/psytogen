import { existsSync, readFileSync, statSync } from "node:fs";
import { join, posix } from "node:path";
import { resolveImport } from "../checker.js";
import {
	BACKEND_LAYOUT,
	place,
	placeInModules,
	placeUnder,
} from "../layout.js";
import type {
	ReadRoute,
	ReadScope,
	ReadServiceOptions,
	ServiceReading,
	Sighting,
	SqlRead,
	TableWrite,
} from "../reading.js";
import { compareText, dependenciesOf, readTree, type Tree } from "../tree.js";
import type { SchemaTable } from "../vocabulary.js";
import { AccessReader } from "./access.js";
import { readCallers } from "./callers.js";
import { readTools } from "./flow-calls.js";
import { readFlows } from "./flows.js";
import { readHandlers } from "./handlers.js";
import { heldModels, readHoldings } from "./holdings.js";
import { readTableMarks } from "./marks.js";
import { StoreValues } from "./origin.js";
import { readClientPages } from "./pages/index.js";
import { readPrismaSchema, type SchemaModel } from "./prisma.js";
import { indexCode, inlineSites, resolveCall, sortWrites } from "./reach.js";
import { readRegistrations } from "./registration.js";
import { readRetentions } from "./retentions.js";
import { ParseCache, Reading, TEST_FILE } from "./shapes.js";
import { readSilences } from "./silences.js";
import { readSqlWrites, StatementReader } from "./sql.js";
import { otherScripts, readSurfaces } from "./surfaces.js";
import { isFile, listFiles } from "./syntax.js";

export type {
	FlowSighting,
	HandlerReading,
	HandlerStop,
	HandlerWrite,
	ReadServiceOptions,
	ServiceReading,
	SqlRead,
	TableRead,
	TableWrite,
	ToolSighting,
} from "../reading.js";
export type { ReadPage } from "./pages/index.js";
export { importCandidates } from "./shapes.js";

export function readScope(
	root: string,
	options: ReadServiceOptions = {},
): ReadScope {
	const clients = options.clients ?? [];
	const isDirectory = (path: string) => {
		const at = join(root, path);
		return existsSync(at) && statSync(at).isDirectory();
	};
	return {
		clients: clients
			.filter((c) =>
				isDirectory(posix.join(c.path, placeUnder("clientSource", "client"))),
			)
			.map((c) => c.path),
	};
}

export function readService(
	root: string,
	options: ReadServiceOptions = {},
	tree?: Tree,
): ServiceReading {
	const server = options.server ?? place("source");
	const clients = options.clients ?? [];
	const schema = options.schema ?? place("schema");
	const parses = new ParseCache(root, server);
	const accesses = new AccessReader(root, parses.parse);
	const reading = new Reading(accesses);
	const schemaText = existsSync(join(root, schema))
		? readFileSync(join(root, schema), "utf8")
		: undefined;
	const others = otherScripts(root, server, parses.parse);
	readSurfaces(root, server, reading, parses.parse, others, options.modules);
	const builders = posix.join(server, BACKEND_LAYOUT.procedures);
	accesses.defined(builders);

	let tables: SchemaTable[] = [];
	let models: SchemaModel[] | undefined;
	let prismaWrites: TableWrite[] = [];
	const delegates = new Set<string>();
	if (schemaText !== undefined) {
		const prisma = readPrismaSchema(schemaText, schema);
		tables = prisma.tables;
		models = prisma.models;
		prismaWrites = prisma.writes;
		reading.unresolved.push(...prisma.unresolved);
		for (const m of prisma.models) {
			delegates.add(`${m.model.charAt(0).toLowerCase()}${m.model.slice(1)}`);
		}
	}
	const schemaTables = new Set(tables.map((t) => t.name));
	const index = indexCode(root, server, parses.parse);
	const statements = new StatementReader(
		new StoreValues((file, name) => {
			const found = resolveCall(index, file, name);
			const source = found && index.byFile.get(found.file);
			return source && found && { source, node: found.node };
		}),
	);
	const tableReads: SqlRead[] = [];
	const writes = sortWrites([
		...prismaWrites,
		...readSqlWrites(
			index,
			statements,
			[...schemaTables],
			inlineSites(index, reading),
			reading,
			tableReads,
		),
	]);
	const {
		reads,
		handlers,
		offers,
		services,
		repositories,
		gateways,
		registry,
	} = readHandlers(index, statements, reading.handlers, reading, {
		tables: schemaTables,
		delegates,
		listed: dependenciesOf(root),
		start: posix.join(server, BACKEND_LAYOUT.serverStart),
	});
	let read = tree;
	const routes: ReadRoute[] = [];
	const served = new Set(
		reading.sightings.filter((s) => s.binding === "http").map((s) => s.name),
	);
	const pages = readClientPages(root, server, clients, {
		accesses,
		unread: (source, node, form) => reading.unread(source, node, form),
		outside: (file, text, form) =>
			reading.unresolved.push({ file, text, form }),
		route: (file, name) => routes.push({ file, name }),
		serves: (surface) => served.has(surface),
		resolve: (from, specifier) => {
			read ??= readTree(root);
			return resolveImport(read, from, specifier);
		},
	});
	const flows = readFlows(root, server, reading, parses.parse, {
		services,
		repositories,
		...(options.modules === undefined ? {} : { modules: options.modules }),
	});
	const registrations = readRegistrations(root, server, reading, parses.parse, {
		services,
		gateways,
		flows,
		modules: options.modules,
	});
	models =
		models &&
		readTableMarks(
			listFiles(root, server, ["**/*.ts"]).filter(
				(file) =>
					!TEST_FILE.test(file) &&
					placeInModules(file, server, options.modules) === "table",
			),
			models,
			(file) => isFile(root, file),
			parses.parse,
			reading.unresolved,
		);
	const holdings = readHoldings(root, server, reading, parses.parse, {
		registry,
		repositories,
	});
	models = models && heldModels(models, holdings);
	const periods = readRetentions(root, server, reading, parses.parse);
	readSilences(root, server, reading, parses.parse, {
		tables: schemaTables,
		statements,
		others,
	});
	const fileReads = [
		...new Map(
			tableReads.map((r) => [
				`${r.file}\u0000${r.table}\u0000${r.handed === true}`,
				r,
			]),
		).values(),
	].sort(
		(a, b) =>
			compareText(a.file, b.file) ||
			compareText(a.table, b.table) ||
			Number(a.handed === true) - Number(b.handed === true),
	);
	const tools = readTools(root, server, reading, parses.parse);
	const callers = readCallers(root, server, parses.parse, others);

	const sightings = reading.sightings
		.map((s): Sighting => {
			const offer = offers.get(`${s.name}\u0000${s.binding}\u0000${s.file}`);
			if (offer === undefined) return s;
			const { approval, access, ...rest } = s;
			return s.binding === "mcp"
				? {
						...rest,
						offers: offer,
						...(approval === undefined ? {} : { approval }),
						...(access === undefined ? {} : { access }),
					}
				: { ...s, offers: offer };
		})
		.sort(
			(a, b) =>
				compareText(a.file, b.file) ||
				compareText(a.name, b.name) ||
				compareText(a.binding, b.binding),
		);
	const handled = [...handlers].sort(
		(a, b) =>
			compareText(a.surface, b.surface) ||
			compareText(a.binding, b.binding) ||
			compareText(a.file, b.file),
	);
	const unresolved = [...reading.unresolved].sort(
		(a, b) => compareText(a.file, b.file) || compareText(a.text, b.text),
	);
	return {
		sightings,
		sessions: accesses.sessions,
		tables,
		pages,
		...(routes.length === 0 ? {} : { routes }),
		unresolved,
		writes,
		...(reads.length === 0 ? {} : { reads }),
		...(handled.length === 0 ? {} : { handlers: handled }),
		...(fileReads.length === 0 ? {} : { tableReads: fileReads }),
		...(flows.length === 0
			? {}
			: {
					flows: flows.map((x) =>
						registrations.standing.has(x.name) ? { ...x, standing: true } : x,
					),
				}),
		...(tools.length === 0 ? {} : { tools }),
		...(services.length === 0
			? {}
			: {
					services: services.map((x) => {
						const gate = registrations.gateOf(x);
						return gate === undefined ? x : { ...x, gate };
					}),
				}),
		...(registrations.gate === undefined ? {} : { gate: registrations.gate }),
		...(holdings?.file === undefined ? {} : { holdings: holdings.file }),
		...(holdings === undefined
			? {}
			: { retentions: { ...periods, entries: holdings.entries } }),
		...(repositories.length === 0 ? {} : { repositories }),
		...(gateways.length === 0
			? {}
			: {
					gateways: gateways.map((x) =>
						registrations.inHealth(x) ? { ...x, inHealth: true } : x,
					),
				}),
		schema: { file: schema, ...(models === undefined ? {} : { models }) },
		...(reading.stack.length === 0 ? {} : { stack: reading.stack }),
		...(callers.length === 0 ? {} : { callers }),
	};
}
