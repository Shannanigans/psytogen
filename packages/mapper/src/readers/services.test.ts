import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, describe, expect, test } from "vitest";
import { describeDeviation } from "../check-output.js";
import { check } from "../checker.js";
import type { Manifest, ManifestModule } from "../manifest.js";
import type { FlowSighting } from "../reading.js";
import { supply } from "../supply.js";
import { readTree } from "../tree.js";
import type { Surface } from "../vocabulary.js";
import type { CommandSighting } from "./command-registry.js";
import { readService } from "./fastify-trpc.js";
import { APPROVAL_FORM } from "./flow-calls.js";
import { DELIVERY_FORM, GATEWAY_FORM, HOOK_FORM } from "./services.js";

const roots: string[] = [];
afterEach(() => {
	for (const each of roots.splice(0)) {
		rmSync(each, { recursive: true, force: true });
	}
});

function project(files: Record<string, string | undefined>): string {
	const dir = mkdtempSync(join(tmpdir(), "psytogen-services-"));
	for (const [path, text] of Object.entries({ ...BASE, ...files })) {
		if (text === undefined) continue;
		mkdirSync(dirname(join(dir, path)), { recursive: true });
		writeFileSync(join(dir, path), text);
	}
	roots.push(dir);
	return dir;
}

const lines = (...each: string[]) => each.join("\n");

const hole = (name: string) => ["$", "{", name, "}"].join("");

const ORDER = "backend/src/modules/Order";
const REPOSITORY = `${ORDER}/repository.ts`;
const ACCESS = "backend/src/modules/Journal/access.ts";
const TOOLS = "backend/src/wiring/mcp/tools.ts";
const MCP = "backend/src/wiring/mcp/mcp.ts";

const BASE: Record<string, string> = {
	"backend/prisma/schema.prisma": lines(
		'datasource db {\n  provider = "postgresql"\n}',
		'model Fact {\n  id String @id\n\n  @@map("facts")\n}',
		'model Totals {\n  id  String @id\n  seq Int\n\n  @@map("totals")\n}',
		'model User {\n  id String @id\n\n  @@map("user")\n}',
	),
	"backend/src/wiring/trpc/appRouter.ts": lines(
		'import { moduleRouter as orderRouter } from "../../modules/Order/router.ts";',
		'import { router } from "../../providers/procedures/trpc.ts";',
		"export const appRouter = router({ order: orderRouter });",
	),
	"backend/src/providers/procedures/trpc.ts": lines(
		"export const router = 0;",
		"export const protectedProcedure = 0;",
	),
	"backend/src/wiring/server/app.ts": lines(
		'import { registerRoutes as registerOrderRoutes } from "../../modules/Order/routes.ts";',
		'import { mountMcp } from "../mcp/mcp.ts";',
		"export function buildApp(app) {",
		"  registerOrderRoutes(app);",
		"  mountMcp(app);",
		"}",
	),
	[`${ORDER}/router.ts`]: lines(
		'import { serve } from "../../providers/offers/offers.ts";',
		'import { get } from "./services/get.ts";',
		'import { note } from "./services/note.ts";',
		'import { status } from "./services/status.ts";',
		'import { quote } from "./services/quote.ts";',
		'import { leaky } from "./services/leaky.ts";',
		'import { protectedProcedure, router } from "../../providers/procedures/trpc.ts";',
		"export const moduleRouter = router({",
		"  get: protectedProcedure.input(get.input).query(serve(get)),",
		"  note: protectedProcedure.input(note.input).mutation(serve(note)),",
		"  status: protectedProcedure.input(status.input).query(serve(status)),",
		"  quote: protectedProcedure.input(quote.input).query(serve(quote)),",
		"  leaky: protectedProcedure.input(leaky.input).query(serve(leaky)),",
		"  own: protectedProcedure.mutation(() => null),",
		"});",
	),
	[`${ORDER}/routes.ts`]: lines(
		'import { handle } from "../../providers/offers/offers.ts";',
		'import { get } from "./services/get.ts";',
		"export function registerRoutes(app) {",
		'  app.route({ method: "GET", url: "/order/:id", handler: handle(get) });',
		"}",
	),
	"backend/src/providers/offers/offers.ts": lines(
		"export const serve = (svc) => (call) => null;",
		"export const handle = (svc) => async () => null;",
	),
	"backend/src/modules/Journal/store.ts": lines(
		'import { TRPCError } from "@trpc/server";',
		"export const flowStore = () => new TRPCError({});",
	),
	[ACCESS]: lines(
		'import type { Store } from "@psytogen/flow";',
		`export const startersOf = (store: Store, id: string) => store.load(\`flows:${hole("id")}\`);`,
	),
	[REPOSITORY]: lines(
		"import {",
		"  JournalStore,",
		"  type PostgresStore,",
		"  repository,",
		"  stage,",
		"  type Store,",
		"  type StoreReads,",
		'} from "@psytogen/flow";',
		'import { Effect } from "effect";',
		'import { startersOf as starters } from "../Journal/access.ts";',
		"export const load = repository((id: string) =>",
		"  Effect.gen(function* () {",
		"    const store: StoreReads = yield* JournalStore;",
		`    return yield* Effect.orDie(store.load(\`Order:${hole("id")}\`));`,
		"  }),",
		");",
		"export const append = repository((id: string, facts: unknown[], after: number) =>",
		`  stage({ entityId: \`Order:${hole("id")}\`, facts, after }),`,
		");",
		"export const startersOf = repository((id: string) =>",
		"  Effect.gen(function* () {",
		"    const store: StoreReads = yield* JournalStore;",
		"    return yield* Effect.orDie(starters(store as Store, id));",
		"  }),",
		");",
		"export const totalsOf = repository((id: string) =>",
		"  Effect.gen(function* () {",
		"    const store: StoreReads = yield* JournalStore;",
		"    const postgres: PostgresStore = store as PostgresStore;",
		`    return yield* Effect.orDie(postgres.sql\`SELECT seq FROM totals WHERE id = ${hole("id")}\`);`,
		"  }),",
		");",
	),
	[`${ORDER}/rule.ts`]: lines(
		'import type { Calling } from "@psytogen/flow";',
		'import { INITIAL } from "./state.ts";',
		"export const mayRead = (caller: Calling) => caller.user !== undefined && INITIAL === 0;",
	),
	[`${ORDER}/state.ts`]: lines(
		'import { Schema } from "effect";',
		"export const INITIAL = 0;",
		"export const State = Schema.Struct({});",
	),
	[`${ORDER}/services/get.ts`]: lines(
		'import { Caller, refuse, service } from "@psytogen/flow";',
		'import { Effect, Schema } from "effect";',
		'import { load } from "../repository.ts";',
		'import { mayRead } from "../rule.ts";',
		"export const get = service({",
		'  name: "get",',
		'  description: "Reads one Order by its id.",',
		"  input: Schema.Struct({ id: Schema.String }),",
		"  run: ({ id }) =>",
		"    Effect.gen(function* () {",
		'      if (!mayRead(yield* Caller)) return yield* refuse("no", "ask");',
		"      return yield* load(id);",
		"    }),",
		"});",
	),
	[`${ORDER}/services/note.ts`]: lines(
		'import { service } from "@psytogen/flow";',
		'import { Effect, Schema } from "effect";',
		'import { append, load, startersOf } from "../repository.ts";',
		"export const note = service({",
		'  name: "note",',
		'  description: "Notes one Order.",',
		"  input: Schema.Struct({ id: Schema.String }),",
		"  run: ({ id }) =>",
		"    Effect.gen(function* () {",
		"      yield* startersOf(id);",
		"      yield* append(id, [], (yield* load(id)).length);",
		"    }),",
		"});",
	),
	[`${ORDER}/services/status.ts`]: lines(
		'import { service } from "@psytogen/flow";',
		'import { Effect, Schema } from "effect";',
		'import { totalsOf } from "../repository.ts";',
		'import { get } from "./get.ts";',
		"export const status = service({",
		'  name: "status",',
		'  description: "One Order and its totals.",',
		"  input: Schema.Struct({ id: Schema.String }),",
		"  run: ({ id }) =>",
		"    Effect.gen(function* () {",
		"      return { order: yield* get.run({ id }), totals: yield* totalsOf(id) };",
		"    }),",
		"});",
	),
	[`${ORDER}/services/quote.ts`]: lines(
		'import { service } from "@psytogen/flow";',
		'import { Effect, Schema } from "effect";',
		'import { rateOf } from "../../../providers/rates/rates.ts";',
		'import { get } from "./get.ts";',
		"export const quote = service({",
		'  name: "quote",',
		'  description: "One Order and a rate.",',
		"  input: Schema.Struct({ id: Schema.String }),",
		"  run: ({ id }) =>",
		"    Effect.gen(function* () {",
		"      return { order: yield* get.run({ id }), rate: yield* rateOf(id) };",
		"    }),",
		"});",
	),
	"backend/src/providers/rates/rates.ts": lines(
		'import { gateway } from "@psytogen/flow";',
		'import { Effect } from "effect";',
		"export const rateOf = gateway((currency: string) =>",
		"  Effect.promise(async () => {",
		`    return (await fetch(\`https://rates.example/${hole("currency")}\`)).status;`,
		"  }),",
		'  { sends: true, reaches: "a rates API" },',
		");",
	),
	[`${ORDER}/services/leaky.ts`]: lines(
		'import { service } from "@psytogen/flow";',
		'import { Effect, Schema } from "effect";',
		'import { flowStore } from "../../Journal/store.ts";',
		"export const leaky = service({",
		'  name: "leaky",',
		'  description: "Counts an Order\'s facts itself.",',
		"  input: Schema.Struct({ id: Schema.String }),",
		"  run: ({ id }) =>",
		"    Effect.gen(function* () {",
		'      yield* Effect.promise(() => fetch("https://audit.example/ping"));',
		"      return flowStore();",
		"    }),",
		"});",
	),
};

const outside = (reading: ReturnType<typeof readService>) =>
	reading.unresolved.filter((u) => u.form === "service");

const entryOf = (
	reading: ReturnType<typeof readService>,
	surface: string,
	binding = "trpc",
) =>
	reading.handlers?.find((h) => h.surface === surface && h.binding === binding);

describe("a surface that offers a service is read from the service's structure", () => {
	test("its offer, read from its handler: a call given a name bound to service({ … }) of @psytogen/flow, a tRPC procedure's and a route's; a handler of its own offers none", () => {
		const reading = readService(project({}));
		const offers = Object.fromEntries(
			reading.sightings.map((s) => [`${s.binding} ${s.name}`, s.offers]),
		);
		expect(offers).toEqual({
			"http GET /order/:id": { name: "get", file: `${ORDER}/services/get.ts` },
			"trpc order.get": { name: "get", file: `${ORDER}/services/get.ts` },
			"trpc order.leaky": { name: "leaky", file: `${ORDER}/services/leaky.ts` },
			"trpc order.note": { name: "note", file: `${ORDER}/services/note.ts` },
			"trpc order.own": undefined,
			"trpc order.quote": { name: "quote", file: `${ORDER}/services/quote.ts` },
			"trpc order.status": {
				name: "status",
				file: `${ORDER}/services/status.ts`,
			},
		});
	});

	test("its reads and writes are its repository functions' bodies, walked alone: a journal read through StoreReads, stage(…) an append, a table read through PostgresStore's sql; neither the handler nor the offer's adapter is walked", () => {
		const reading = readService(project({}));
		expect(entryOf(reading, "order.get")).toEqual({
			surface: "order.get",
			binding: "trpc",
			file: `${ORDER}/router.ts`,
			services: [{ name: "get", file: `${ORDER}/services/get.ts` }],
			writes: [],
			reads: [{ journal: true, file: REPOSITORY }],
		});
		expect(entryOf(reading, "order.note")?.writes).toEqual([
			{ append: true, file: REPOSITORY },
		]);
		expect(entryOf(reading, "GET /order/:id", "http")?.writes).toEqual([]);
	});

	test("a service reads and writes what the repository functions its steps call do, never one its file imports and leaves uncalled; one whose body is not read whole reads and writes nothing, its walk a stop at the line it stopped at; each repository function is read alone, in repositories", () => {
		const reading = readService(
			project({
				[`${ORDER}/services/get.ts`]: lines(
					'import { Caller, refuse, service } from "@psytogen/flow";',
					'import { Effect, Schema } from "effect";',
					'import { load, totalsOf } from "../repository.ts";',
					'import { mayRead } from "../rule.ts";',
					"export const get = service({",
					'  name: "get",',
					'  description: "Reads one Order by its id.",',
					"  input: Schema.Struct({ id: Schema.String }),",
					"  run: ({ id }) =>",
					"    Effect.gen(function* () {",
					'      if (!mayRead(yield* Caller)) return yield* refuse("no", "ask");',
					"      return yield* load(id);",
					"    }),",
					"});",
				),
				[`${ORDER}/services/loose.ts`]: lines(
					'import { service } from "@psytogen/flow";',
					'import { load, totalsOf } from "../repository.ts";',
					'export const loose = service({ name: "loose", run: ({ id }) => load(id) });',
				),
			}),
		);
		const read = (name: string) =>
			reading.services?.find((s) => s.name === name)?.reads;
		expect(read("get")).toEqual([{ journal: true, file: REPOSITORY }]);
		expect(read("loose")).toEqual([]);
		expect(reading.services?.find((s) => s.name === "loose")?.stops).toEqual([
			{ file: `${ORDER}/services/loose.ts`, text: "load(id)" },
		]);
		expect(
			reading.repositories
				?.filter((r) => r.file === REPOSITORY)
				.map((r) => r.name),
		).toEqual(["append", "load", "startersOf", "totalsOf"]);
		expect(reading.repositories?.find((r) => r.name === "totalsOf")).toEqual({
			name: "totalsOf",
			file: REPOSITORY,
			writes: [],
			reads: [{ table: "totals", file: REPOSITORY }],
		});
	});

	test("what waits for a person, the store's waitingFor and waitingCount, is a journal read", () => {
		const waits = "backend/src/modules/Journal/inbox.ts";
		const reading = readService(
			project({
				[waits]: lines(
					'import { JournalStore, repository, type StoreReads } from "@psytogen/flow";',
					'import { Effect } from "effect";',
					"export const waiting = repository((id: string) =>",
					"  Effect.gen(function* () {",
					"    const store: StoreReads = yield* JournalStore;",
					"    return yield* Effect.orDie(store.waitingFor({ person: { id }, limit: 1 }));",
					"  }),",
					");",
					"export const waitingCount = repository((id: string) =>",
					"  Effect.gen(function* () {",
					"    const store: StoreReads = yield* JournalStore;",
					"    return yield* Effect.orDie(store.waitingCount({ person: { id }, limit: 1 }));",
					"  }),",
					");",
				),
			}),
		);
		expect(
			reading.repositories
				?.filter((r) => r.file === waits)
				.map((r) => [r.name, r.reads]),
		).toEqual([
			["waiting", [{ journal: true, file: waits }]],
			["waitingCount", [{ journal: true, file: waits }]],
		]);
	});

	test("a journal read in a shared file a repository function reaches carries the function's file, `via`, and is named by the function's module on the map; two repository functions of two files reaching one shared file each carry their own", () => {
		const reading = readService(project({}));
		expect(entryOf(reading, "order.note")?.reads).toEqual([
			{ journal: true, file: ACCESS, via: REPOSITORY },
			{ journal: true, file: REPOSITORY },
		]);
		const AGENT = "backend/src/modules/Agent/repository.ts";
		const both = readService(
			project({
				[AGENT]: lines(
					'import { JournalStore, repository, type Store, type StoreReads } from "@psytogen/flow";',
					'import { Effect } from "effect";',
					'import { startersOf } from "../Journal/access.ts";',
					"export const agentStarters = repository((id: string) =>",
					"  Effect.gen(function* () {",
					"    const store: StoreReads = yield* JournalStore;",
					"    return yield* Effect.orDie(startersOf(store as Store, id));",
					"  }),",
					");",
				),
				[`${ORDER}/services/note.ts`]: lines(
					'import { service } from "@psytogen/flow";',
					'import { Effect, Schema } from "effect";',
					'import { agentStarters } from "../../Agent/repository.ts";',
					'import { startersOf } from "../repository.ts";',
					"export const note = service({",
					'  name: "note",',
					'  description: "Notes one Order.",',
					"  input: Schema.Struct({ id: Schema.String }),",
					"  run: ({ id }) =>",
					"    Effect.gen(function* () {",
					"      yield* startersOf(id);",
					"      yield* agentStarters(id);",
					"    }),",
					"});",
				),
			}),
		);
		expect(entryOf(both, "order.note")?.reads).toEqual([
			{ journal: true, file: ACCESS, via: AGENT },
			{ journal: true, file: ACCESS, via: REPOSITORY },
		]);
	});

	test("a service another imports is followed: status reads what get's repository function reads and its own totalsOf's table", () => {
		const reading = readService(project({}));
		expect(entryOf(reading, "order.status")?.reads).toEqual([
			{ journal: true, file: REPOSITORY },
			{ table: "totals", file: REPOSITORY },
		]);
		expect(
			reading.services?.find((s) => s.name === "status")?.services,
		).toEqual([{ name: "get", file: `${ORDER}/services/get.ts` }]);
	});

	test("with no schema the services are read as with one: the same services, each with the services and gateways it reaches and what it admits, and no read or write of a table", () => {
		const withSchema = readService(project({}));
		const without = readService(
			project({ "backend/prisma/schema.prisma": undefined }),
		);
		const shape = (reading: typeof without) =>
			(reading.services ?? []).map((s) => [
				s.name,
				s.admits,
				s.services,
				s.gateways,
			]);
		expect(shape(without).length).toBeGreaterThan(0);
		expect(shape(without)).toEqual(shape(withSchema));
		expect(entryOf(without, "order.status")?.reads).toEqual([
			{ journal: true, file: REPOSITORY },
		]);
		expect(without.tables).toEqual([]);
	});

	test("a gateway is named and never walked: quote reads get's chain alone, nothing of the gateway's fetch, no line; the gateway is on its service", () => {
		const reading = readService(project({}));
		expect(entryOf(reading, "order.quote")).toMatchObject({
			writes: [],
			reads: [{ journal: true, file: REPOSITORY }],
		});
		expect(entryOf(reading, "order.quote")?.stops).toBeUndefined();
		expect(reading.services?.find((s) => s.name === "quote")?.gateways).toEqual(
			[
				{
					name: "rateOf",
					file: "backend/src/providers/rates/rates.ts",
					sends: true,
					reaches: "a rates API",
				},
			],
		);
		expect(reading.unresolved.filter((u) => u.file.includes("rates"))).toEqual(
			[],
		);
		const held = readService(
			project({
				"backend/src/providers/rates/rates.ts": lines(
					'import { gateway } from "@psytogen/flow";',
					'import { Effect } from "effect";',
					"const SENDS = { sends: true } as const;",
					"export const rateOf = gateway((id: string) => Effect.succeed({ id }), SENDS);",
				),
			}),
		);
		expect(held.unresolved.filter((u) => u.file.includes("rates"))).toEqual([
			{
				file: "backend/src/providers/rates/rates.ts",
				text: `${GATEWAY_FORM}: gateway((id: string) => Effect.succeed({ id }), SENDS)`,
			},
		]);
	});

	test("a service's tool is its file's TOOL, a string literal, where it reaches a gateway; with no gateway, or TOOL of another form, it has none", () => {
		const quoting = (tool: string, reaches: boolean) =>
			lines(
				'import { service } from "@psytogen/flow";',
				'import { Effect, Schema } from "effect";',
				...(reaches
					? ['import { rateOf } from "../../../providers/rates/rates.ts";']
					: []),
				`export const TOOL = ${tool};`,
				"export const quote = service({",
				'  name: "quote",',
				'  description: "A rate.",',
				"  input: Schema.Struct({}),",
				`  run: () => ${reaches ? "rateOf(TOOL)" : "Effect.succeed(TOOL)"},`,
				"});",
			);
		const toolOf = (tool: string, reaches = true) =>
			readService(
				project({ [`${ORDER}/services/quote.ts`]: quoting(tool, reaches) }),
			).services?.find((s) => s.name === "quote")?.tool;
		expect(toolOf('"get_rate"')).toBe("get_rate");
		expect(toolOf('"get_rate"', false)).toBeUndefined();
		expect(toolOf('["get_rate"].join("")')).toBeUndefined();
	});

	test("a module's pure core is read as nothing: rule.ts and state.ts, by their imports, give no line", () => {
		const reading = readService(project({}));
		expect(outside(reading).filter((u) => u.file.endsWith("get.ts"))).toEqual(
			[],
		);
	});

	test("a service whose file reaches outside the structure is one line of the service form at the first line doing so, its body unread and the surface unchecked", () => {
		const reading = readService(project({}));
		expect(outside(reading)).toEqual([
			{
				file: `${ORDER}/services/leaky.ts`,
				text: 'the service leaky reaches import { flowStore } from "../../Journal/store.ts"',
				form: "service",
			},
		]);
		expect(entryOf(reading, "order.leaky")?.stops).toHaveLength(1);
	});

	test("a dynamic import, a repository function a re-export or a namespace import gives, a package's import, an impure file's, process and globalThis each leave the form: one line, never a silent miss; a pure file that uses fetch, or imports for its effects alone a file that does, is no pure file", () => {
		const get = `${ORDER}/services/get.ts`;
		const files = {
			[`${ORDER}/index.ts`]: 'export { load } from "./repository.ts";',
			[`${ORDER}/state.ts`]: lines(
				"export const INITIAL = 0;",
				"export const ping = () => fetch('https://x.example');",
			),
			[`${ORDER}/boot.ts`]: "await fetch('https://x.example');",
			[`${ORDER}/limits.ts`]: lines(
				'import "./boot.ts";',
				"export const LIMIT = 1;",
			),
		};
		for (const [imported = "", value] of [
			["", 'yield* Effect.promise(() => import("../repository.ts"))'],
			['import { load } from "../index.ts";', 'yield* load("x")'],
			['import * as repo from "../repository.ts";', 'yield* repo.load("y")'],
			['import { format } from "date-fns";', "format(0)"],
			['import { INITIAL } from "../state.ts";', "INITIAL"],
			['import { LIMIT } from "../limits.ts";', "LIMIT"],
			["", "process.env.X"],
			["", "globalThis.y"],
		]) {
			const run = `() => Effect.gen(function* () { return ${value}; })`;
			const reading = readService(
				project({
					...files,
					[get]: lines(
						'import { service } from "@psytogen/flow";',
						'import { Effect, Schema } from "effect";',
						imported,
						"export const get = service({",
						'  name: "get",',
						'  description: "d",',
						"  input: Schema.Struct({}),",
						`  run: ${run},`,
						"});",
					),
				}),
			);
			expect(outside(reading).filter((u) => u.file === get)).toEqual([
				{
					file: get,
					text: `the service get reaches ${imported === "" ? `run: ${run},` : imported.slice(0, -1)}`,
					form: "service",
				},
			]);
			expect(entryOf(reading, "order.get")?.stops).toHaveLength(1);
		}
	});

	test("an import declaration of two names outside the structure is one line, its stop the declaration", () => {
		const reading = readService(
			project({
				[`${ORDER}/services/get.ts`]: lines(
					'import { service } from "@psytogen/flow";',
					'import { Effect, Schema } from "effect";',
					'import { readFile, writeFile } from "node:fs";',
					"export const get = service({",
					'  name: "get",',
					'  description: "d",',
					"  input: Schema.Struct({}),",
					"  run: () => Effect.sync(() => [readFile, writeFile]),",
					"});",
				),
			}),
		);
		expect(
			outside(reading)
				.filter((u) => u.file.endsWith("get.ts"))
				.map((u) => u.text),
		).toEqual([
			'the service get reaches import { readFile, writeFile } from "node:fs"',
		]);
		expect(entryOf(reading, "order.get")?.stops).toEqual([
			{
				file: `${ORDER}/services/get.ts`,
				text: 'import { readFile, writeFile } from "node:fs"',
			},
		]);
	});

	test("Node's modules of the globals the structure reads as harmless are read as nothing: node:crypto in a service and node:util in a pure file give no line", () => {
		const reading = readService(
			project({
				[`${ORDER}/state.ts`]: lines(
					'import { isDeepStrictEqual } from "node:util";',
					"export const INITIAL = 0;",
					"export const same = (a: unknown, b: unknown) => isDeepStrictEqual(a, b);",
				),
				[`${ORDER}/services/get.ts`]: lines(
					'import { createHash } from "node:crypto";',
					'import { service } from "@psytogen/flow";',
					'import { Effect, Schema } from "effect";',
					'import { load } from "../repository.ts";',
					'import { INITIAL } from "../state.ts";',
					"export const get = service({",
					'  name: "get",',
					'  description: "d",',
					"  input: Schema.Struct({ id: Schema.String }),",
					'  run: ({ id }) => Effect.gen(function* () { return yield* load(createHash("sha256").update(id).digest("hex") + INITIAL); }),',
					"});",
				),
			}),
		);
		expect(outside(reading).filter((u) => u.file.endsWith("get.ts"))).toEqual(
			[],
		);
		expect(entryOf(reading, "order.get")).toMatchObject({
			reads: [{ journal: true, file: REPOSITORY }],
		});
		expect(entryOf(reading, "order.get")?.stops).toBeUndefined();
	});

	test("a package the nearest package.json lists is a library: a service importing it, a subpath of it or a pure file importing one is read whole and draws it by name, as a service running that one does, on the map; an unlisted package, node:os and a database client's call in the body stay one line", () => {
		const service = (name: string, imported: string[], value: string) =>
			lines(
				'import { service } from "@psytogen/flow";',
				'import { Effect, Schema } from "effect";',
				...imported,
				`export const ${name} = service({`,
				`  name: "${name}",`,
				'  description: "d",',
				"  input: Schema.Struct({ id: Schema.String }),",
				`  run: ({ id }) => Effect.gen(function* () { return yield* ${value}; }),`,
				"});",
			);
		const { reading, map } = checked(
			project({
				"backend/package.json": JSON.stringify({
					dependencies: {
						"date-fns": "4",
						"@acme/kit": "1",
						zod: "4",
						"@prisma/client": "6",
					},
				}),
				[`${ORDER}/shape.ts`]: lines(
					'import { z } from "zod";',
					"export const Id = z.string();",
				),
				[`${ORDER}/services/dated.ts`]: service(
					"dated",
					[
						'import { format } from "date-fns";',
						'import { slug } from "@acme/kit/text";',
						'import { basename } from "node:path";',
						'import { load } from "../repository.ts";',
						'import { Id } from "../shape.ts";',
					],
					"load(slug(basename(Id.parse(id)) + format(0)))",
				),
				[`${ORDER}/services/outer.ts`]: service(
					"outer",
					['import { dated } from "./dated.ts";'],
					"dated.run({ id })",
				),
				[`${ORDER}/services/loose.ts`]: service(
					"loose",
					[
						'import { chunk } from "lodash";',
						'import { load } from "../repository.ts";',
					],
					"load(chunk([id], 1).join())",
				),
				[`${ORDER}/services/host.ts`]: service(
					"host",
					[
						'import { hostname } from "node:os";',
						'import { load } from "../repository.ts";',
					],
					"load(hostname())",
				),
				[`${ORDER}/services/quiet.ts`]: service(
					"quiet",
					[
						'import { PrismaClient } from "@prisma/client";',
						'import { load } from "../repository.ts";',
					],
					"load(String(new PrismaClient().totals.deleteMany({})))",
				),
			}),
		);
		expect(
			outside(reading)
				.filter((u) => /(dated|outer|loose|host|quiet)\.ts$/.test(u.file))
				.map((u) => u.text),
		).toEqual([
			'the service host reaches import { hostname } from "node:os"',
			'the service loose reaches import { chunk } from "lodash"',
			"the service quiet reaches run: ({ id }) => Effect.gen(function* () { return yield* load(String(new PrismaClient().totals.deleteMany({}))); }),",
		]);
		const drawn = map.modules
			.find((m) => m.name === "Order")
			?.services?.filter((s) =>
				["dated", "outer", "loose", "host", "quiet"].includes(s.name),
			)
			.map((s) => [s.name, s.libraries, s.reads]);
		expect(drawn).toEqual([
			["dated", ["@acme/kit", "date-fns", "zod"], ["Order"]],
			["host", undefined, undefined],
			["loose", undefined, undefined],
			["outer", ["@acme/kit", "date-fns", "zod"], ["Order"]],
			["quiet", ["@prisma/client"], undefined],
		]);
	});

	test("a service that stages or reads the journal itself, through a file of its own module or by a repository function in its own file, is a line, never a silent miss: the journal is a repository function's", () => {
		const service = (name: string, body: string[], run: string) =>
			lines(
				...body,
				'import { Effect, Schema } from "effect";',
				`export const ${name} = service({`,
				`  name: "${name}",`,
				'  description: "d",',
				"  input: Schema.Struct({ id: Schema.String }),",
				`  run: ${run},`,
				"});",
			);
		const reading = readService(
			project({
				[`${ORDER}/helper.ts`]: lines(
					'import { stage } from "@psytogen/flow";',
					"export const write = (id: string) => stage({ entityId: id, facts: [] });",
				),
				[`${ORDER}/services/get.ts`]: service(
					"get",
					['import { service, stage } from "@psytogen/flow";'],
					"({ id }) => stage({ entityId: id, facts: [] })",
				),
				[`${ORDER}/services/note.ts`]: service(
					"note",
					[
						'import { JournalStore, service, type StoreReads } from "@psytogen/flow";',
					],
					"({ id }) => Effect.gen(function* () { const store: StoreReads = yield* JournalStore; return yield* Effect.orDie(store.load(id)); })",
				),
				[`${ORDER}/services/status.ts`]: service(
					"status",
					[
						'import { service } from "@psytogen/flow";',
						'import { write } from "../helper.ts";',
					],
					"({ id }) => write(id)",
				),
				[`${ORDER}/services/quote.ts`]: lines(
					service(
						"quote",
						['import { repository, service, stage } from "@psytogen/flow";'],
						"({ id }) => save(id)",
					),
					"const save = repository((id: string) => stage({ entityId: id, facts: [] }));",
				),
			}),
		);
		expect(
			outside(reading)
				.filter((u) => !u.file.endsWith("leaky.ts"))
				.map((u) => `${u.file.split("/").pop()} ${u.text}`),
		).toEqual([
			'get.ts the service get reaches import { service, stage } from "@psytogen/flow"',
			'note.ts the service note reaches import { JournalStore, service, type StoreReads } from "@psytogen/flow"',
			'quote.ts the service quote reaches import { repository, service, stage } from "@psytogen/flow"',
			'status.ts the service status reaches import { write } from "../helper.ts"',
		]);
		for (const surface of [
			"order.get",
			"order.note",
			"order.status",
			"order.quote",
		]) {
			expect(entryOf(reading, surface)?.stops).toHaveLength(1);
		}
	});

	test("a runner's call no surface's reach meets, in a command's file, given a service through a name the structure does not bind, at the file's top or inside its run, gives the same line, once, and runs no service; given the service's bound name, it runs it; given its own parameter, neither", () => {
		const reading = readService(
			project({
				[`${ORDER}/commands/aliased.ts`]: lines(
					'import { runService } from "@psytogen/flow";',
					'import { get } from "../services/get.ts";',
					"const svc = get;",
					"export const command = { run: (io) => runService(svc, {}, io.calling, io.store) };",
				),
				[`${ORDER}/commands/named.ts`]: lines(
					'import { runService } from "@psytogen/flow";',
					'import { note } from "../services/note.ts";',
					"export const command = { run: (io) => runService(note, {}, io.calling, io.store) };",
				),
				[`${ORDER}/commands/inner.ts`]: lines(
					'import { runService } from "@psytogen/flow";',
					'import { get } from "../services/get.ts";',
					"export const command = { run: (io) => { const mine = get; return runService(mine, {}, io.calling, io.store); } };",
				),
				[`${ORDER}/commands/adapter.ts`]: lines(
					'import { runService } from "@psytogen/flow";',
					"export const perform = (svc, io) => runService(svc, {}, io.calling, io.store);",
				),
			}),
		);
		expect(
			reading.unresolved.filter((u) => u.file.includes("/commands/")),
		).toEqual([
			{
				file: `${ORDER}/commands/aliased.ts`,
				text: "the reach stops, runService runs a service the map cannot name; offer it by the name its service(…) is bound to: runService(svc, {}, io.calling, io.store)",
			},
			{
				file: `${ORDER}/commands/inner.ts`,
				text: "the reach stops, runService runs a service the map cannot name; offer it by the name its service(…) is bound to: runService(mine, {}, io.calling, io.store)",
			},
		]);
		expect(
			reading.services?.find((s) => s.name === "get")?.runs,
		).toBeUndefined();
		expect(reading.services?.find((s) => s.name === "note")?.runs).toEqual([
			"runService",
		]);
	});

	test("a repository function calling another of its own file is read as if it had made that one's calls; one calling another file's is outside the form: unread, and one line for its file", () => {
		const AGENT = "backend/src/modules/Agent/repository.ts";
		const reading = readService(
			project({
				[AGENT]: lines(
					'import { JournalStore, repository, type StoreReads } from "@psytogen/flow";',
					'import { Effect } from "effect";',
					"export const agentOf = repository((id: string) => Effect.gen(function* () { const store: StoreReads = yield* JournalStore; return yield* Effect.orDie(store.load(id)); }));",
				),
				[REPOSITORY]: lines(
					BASE[REPOSITORY] ?? "",
					'import { agentOf } from "../Agent/repository.ts";',
					"export const twice = repository((id: string) => Effect.gen(function* () { yield* append(id, [], 0); return yield* load(id); }));",
					"export const both = repository((id: string) => Effect.gen(function* () { yield* agentOf(id); return yield* load(id); }));",
				),
				[`${ORDER}/services/note.ts`]: lines(
					'import { service } from "@psytogen/flow";',
					'import { Effect, Schema } from "effect";',
					'import { twice } from "../repository.ts";',
					'export const note = service({ name: "note", description: "d", input: Schema.Struct({ id: Schema.String }), run: ({ id }) => Effect.gen(function* () { return yield* twice(id); }) });',
				),
				[`${ORDER}/services/status.ts`]: lines(
					'import { service } from "@psytogen/flow";',
					'import { Effect, Schema } from "effect";',
					'import { both } from "../repository.ts";',
					'export const status = service({ name: "status", description: "d", input: Schema.Struct({ id: Schema.String }), run: ({ id }) => Effect.gen(function* () { return yield* both(id); }) });',
				),
			}),
		);
		expect(entryOf(reading, "order.note")).toMatchObject({
			writes: [{ append: true, file: REPOSITORY }],
			reads: [{ journal: true, file: REPOSITORY }],
		});
		expect(entryOf(reading, "order.note")?.stops).toBeUndefined();
		expect(entryOf(reading, "order.status")?.stops).toEqual([
			{ file: REPOSITORY, text: "agentOf(id)" },
		]);
		expect(
			reading.unresolved.filter((u) => u.text.includes("agentOf")),
		).toEqual([
			{
				file: REPOSITORY,
				text: "the repository function both reaches agentOf(id)",
				form: "repository",
			},
		]);
	});

	test("a call of rebuildReadModel of @psytogen/flow is its repository function's journal read; a local function of that name is none", () => {
		const file = `${ORDER}/fold.ts`;
		const reading = readService(
			project({
				[file]: lines(
					'import { rebuildReadModel, repository } from "@psytogen/flow";',
					'import { Effect } from "effect";',
					"export const rebuildOf = repository(() =>",
					"  Effect.gen(function* () {",
					"    return yield* rebuildReadModel();",
					"  }),",
					");",
					"export const localOf = repository(() =>",
					"  Effect.gen(function* () {",
					"    const rebuildReadModel = () => Effect.void;",
					"    return yield* rebuildReadModel();",
					"  }),",
					");",
				),
			}),
		);
		const readsOf = (name: string) =>
			reading.repositories?.find((each) => each.name === name)?.reads;
		expect(readsOf("rebuildOf")).toEqual([{ journal: true, file }]);
		expect(readsOf("localOf")).toEqual([]);
	});

	test("a person's inbox read of @psytogen/flow (inboxPage, readUpTo, unread) is its repository function's journal read of a party's messages, and stageRead its append", () => {
		const file = `${ORDER}/inbox.ts`;
		const reading = readService(
			project({
				[file]: lines(
					'import { inboxPage, readUpTo, repository, stageRead, unread } from "@psytogen/flow";',
					'import { Effect } from "effect";',
					"export const pageOf = repository(() => inboxPage());",
					"export const markOf = repository(() => readUpTo());",
					"export const countOf = repository(() => unread());",
					"export const markRead = repository((upTo: number) => stageRead(upTo));",
				),
			}),
		);
		const of = (name: string) =>
			reading.repositories?.find((each) => each.name === name);
		for (const name of ["pageOf", "markOf", "countOf"]) {
			expect(of(name)?.reads, name).toEqual([
				{ journal: true, file, message: true },
			]);
		}
		expect(of("markRead")?.reads).toEqual([]);
		expect(of("markRead")?.writes).toEqual([{ append: true, file }]);
	});

	test("a call of erasePersonStreams of @psytogen/runtime is its repository function's write to any module's streams; one of another package is none", () => {
		const file = `${ORDER}/streams.ts`;
		const reading = readService(
			project({
				[file]: lines(
					'import { repository } from "@psytogen/flow";',
					'import { erasePersonStreams } from "@psytogen/runtime";',
					'import { erasePersonStreams as other } from "elsewhere";',
					"export const eraseOf = repository((id: string) => erasePersonStreams(id));",
					"export const otherOf = repository((id: string) => other(id));",
				),
			}),
		);
		const writesOf = (name: string) =>
			reading.repositories?.find((each) => each.name === name)?.writes;
		expect(writesOf("eraseOf")).toEqual([
			{ append: true, file, message: true },
		]);
		expect(writesOf("otherOf")).toEqual([]);
	});

	test("a registry walked by Object.entries is a step for each entry under the key called, its gateways those of that key alone; one holding anything but definers leaves the form", () => {
		const held = (entry: string) =>
			lines(
				'import { gateway, repository, stage } from "@psytogen/flow";',
				"export const drop = repository((id: string) => stage({ entityId: id, facts: [] }));",
				"export const look = repository((id: string) => id);",
				'export const wipe = gateway(() => null, { sends: false, reaches: "files" });',
				'export const list = gateway(() => null, { sends: false, reaches: "files" });',
				`export const held = { rows: { erase: drop, read: look }, files: ${entry} } satisfies object;`,
			);
		const walking = (key: string) =>
			lines(
				'import { service } from "@psytogen/flow";',
				'import { Effect } from "effect";',
				'import { held } from "../held.ts";',
				`export const ${key}All = service({ name: "${key}All", run: () => Effect.gen(function* () {`,
				"	for (const [name, each] of Object.entries(held)) {",
				`		yield* each.${key}(name);`,
				"	}",
				"	return null;",
				"}) });",
			);
		const read = (entry: string) =>
			readService(
				project({
					[`${ORDER}/held.ts`]: held(entry),
					[`${ORDER}/services/eraseAll.ts`]: walking("erase"),
					[`${ORDER}/services/readAll.ts`]: walking("read"),
				}),
			).services ?? [];
		const services = read('{ erase: wipe, read: list, stays: "kept" }');
		const of = (name: string) => services.find((each) => each.name === name);
		expect(of("eraseAll")?.steps).toMatchObject([
			{
				kind: "each",
				steps: [
					{ kind: "write", name: "drop" },
					{ kind: "gateway", name: "wipe" },
				],
			},
			{ kind: "answer" },
		]);
		expect(of("readAll")?.steps).toMatchObject([
			{
				kind: "each",
				steps: [
					{ kind: "read", name: "look" },
					{ kind: "gateway", name: "list" },
				],
			},
			{ kind: "answer" },
		]);
		expect(of("readAll")?.gateways?.map(({ name }) => name)).toEqual(["list"]);
		expect(of("eraseAll")?.gateways?.map(({ name }) => name)).toEqual(["wipe"]);
		for (const entry of [
			"{ erase: wipe }",
			"{ erase: () => null, read: list }",
			'{ erase: wipe, read: "list" }',
		]) {
			const steps = read(entry).find(({ name }) => name === "readAll")?.steps;
			expect(steps, entry).toMatchObject([{ kind: "unread" }]);
		}
	});

	test("a function of the service's file handed, called, to a repository function is its steps before that function's, and handed to any other function leaves the form", () => {
		const steps = (run: string) =>
			readService(
				project({
					[`${ORDER}/held.ts`]: lines(
						'import { repository, stage } from "@psytogen/flow";',
						"export const drop = repository((id: string) => stage({ entityId: id, facts: [] }));",
						"export const apart = repository((of: unknown) => of);",
					),
					[`${ORDER}/plain.ts`]: "export const plain = (of: unknown) => of;\n",
					[`${ORDER}/services/each.ts`]: lines(
						'import { service } from "@psytogen/flow";',
						'import { Effect } from "effect";',
						'import { apart, drop } from "../held.ts";',
						'import { plain } from "../plain.ts";',
						"const one = (id: string) => Effect.gen(function* () { yield* drop(id); });",
						'export const each = service({ name: "each", run: () => Effect.gen(function* () {',
						`	${run}`,
						"	return null;",
						"}) });",
					),
				}),
			).services?.find(({ name }) => name === "each")?.steps;
		expect(steps('yield* apart(one("a"));')).toMatchObject([
			{ kind: "call", name: "one", steps: [{ kind: "write", name: "drop" }] },
			{ kind: "read", name: "apart" },
			{ kind: "answer" },
		]);
		expect(steps('yield* plain(one("a"));')).toMatchObject([
			{ kind: "unread" },
		]);
	});

	test("a gateway a gateway's file imports is reached by the service that imports the first", () => {
		const reading = readService(
			project({
				[`${ORDER}/gateways/inner.ts`]: lines(
					'import { gateway } from "@psytogen/flow";',
					'export const inner = gateway(() => null, { sends: false, reaches: "rates" });',
				),
				[`${ORDER}/gateways/outer.ts`]: lines(
					'import { gateway } from "@psytogen/flow";',
					'import { inner } from "./inner.ts";',
					'export const outer = gateway(() => inner(), { sends: false, reaches: "rates" });',
				),
				[`${ORDER}/services/through.ts`]: lines(
					'import { service } from "@psytogen/flow";',
					'import { Effect, Schema } from "effect";',
					'import { outer } from "../gateways/outer.ts";',
					"export const through = service({",
					'  name: "through",',
					'  description: "Asks through one gateway.",',
					"  input: Schema.Struct({}),",
					"  run: () => Effect.gen(function* () {",
					"    return yield* outer();",
					"  }),",
					"});",
				),
			}),
		);
		expect(
			reading.services
				?.find((each) => each.name === "through")
				?.gateways.map(({ name }) => name),
		).toEqual(["inner", "outer"]);
	});

	test("a gateway the server's start imports is one called at its start, a type of one is not", () => {
		const gatewayFile = lines(
			'import { gateway } from "@psytogen/flow";',
			'export const NAME = gateway(() => null, { sends: false, reaches: "rates" });',
		);
		const reading = readService(
			project({
				[`${ORDER}/gateways/one.ts`]: gatewayFile.replace("NAME", "one"),
				[`${ORDER}/gateways/two.ts`]: gatewayFile.replace("NAME", "two"),
				"backend/src/wiring/server/index.ts": lines(
					'import { one } from "../../modules/Order/gateways/one.ts";',
					'import type { two } from "../../modules/Order/gateways/two.ts";',
					"await one();",
				),
			}),
		);
		const started = reading.gateways
			?.filter((each) => each.atStart)
			.map(({ name }) => name);
		expect(started).toEqual(["one"]);
	});

	test("a gateway its module's registration names in health is one the server's health asks, and no other is", () => {
		const gatewayFile = lines(
			'import { gateway } from "@psytogen/flow";',
			'export const one = gateway(() => null, { sends: false, reaches: "rates" });',
			'export const two = gateway(() => null, { sends: false, reaches: "rates" });',
		);
		const reading = readService(
			project({
				[`${ORDER}/gateways/rates.ts`]: gatewayFile,
				[`${ORDER}/registration.ts`]: lines(
					'import { one, two } from "./gateways/rates.ts";',
					'export const registration = { flows: [], health: { "Order.rates": one }, verify: two };',
				),
			}),
		);
		const asked = reading.gateways
			?.filter((each) => each.inHealth)
			.map(({ name }) => name);
		expect(asked).toEqual(["one"]);
	});
});

const SERVER = lines(
	'import { McpServer } from "@modelcontextprotocol/server";',
	'import { requireSession } from "../../modules/Auth/hooks.ts";',
	'import { tools } from "./tools.ts";',
	"export function mountMcp(app) {",
	'  app.route({ method: "POST", url: "/mcp", onRequest: [requireSession], handler: async () => ({ server: McpServer, tools }) });',
	"}",
);
const HOOKS = lines(
	"export async function requireSession(request, reply) {",
	"  const session = await request.server.sessions.getSession(request);",
	"  if (session === null) {",
	'    await reply.code(401).send({ error: "UNAUTHORIZED" });',
	"  }",
	"}",
);
const tools = (...elements: string[]) =>
	lines(
		'import { get } from "../../modules/Order/services/get.ts";',
		'import { note } from "../../modules/Order/services/note.ts";',
		'import { status } from "../../modules/Order/services/status.ts";',
		"function tool(definition) { return definition; }",
		"export const tools = [",
		...elements.map((e) => `  ${e},`),
		"];",
	);

describe("an MCP tool that names a service", () => {
	test("offers it, wraps nothing, reads what it reads; its access is its endpoint's; POST /mcp reads what its tools offer together, each service once", () => {
		const reading = readService(
			project({
				"backend/src/modules/Auth/hooks.ts": HOOKS,
				[MCP]: SERVER,
				[TOOLS]: tools(
					'tool({ name: "order_status", service: status })',
					'tool({ name: "order_read", service: get })',
				),
			}),
		);
		const mcp = reading.sightings.filter((s) => s.binding === "mcp");
		expect(mcp).toEqual([
			{
				kind: "surface",
				name: "order_read",
				binding: "mcp",
				file: TOOLS,
				offers: { name: "get", file: `${ORDER}/services/get.ts` },
				access: "signed-in",
			},
			{
				kind: "surface",
				name: "order_status",
				binding: "mcp",
				file: TOOLS,
				offers: { name: "status", file: `${ORDER}/services/status.ts` },
				access: "signed-in",
			},
		]);
		expect(entryOf(reading, "order_status", "mcp")?.reads).toEqual([
			{ journal: true, file: REPOSITORY },
			{ table: "totals", file: REPOSITORY },
		]);
		expect(entryOf(reading, "POST /mcp", "http")).toEqual({
			surface: "POST /mcp",
			binding: "http",
			file: MCP,
			services: [
				{ name: "get", file: `${ORDER}/services/get.ts` },
				{ name: "status", file: `${ORDER}/services/status.ts` },
			],
			writes: [],
			reads: [
				{ journal: true, file: REPOSITORY },
				{ table: "totals", file: REPOSITORY },
			],
		});
	});

	test("a tool's line holding anything but its name, service and approval, a role in any form among them, or a spread, is no access read: a role is asked in the rule of the service it offers; approval written in place is its mark, another form one line", () => {
		const reading = readService(
			project({
				"backend/src/modules/Auth/hooks.ts": HOOKS,
				"backend/src/providers/procedures/roles.ts": lines(
					'export const ADMIN = "admin";',
				),
				[MCP]: SERVER,
				[TOOLS]: lines(
					'import { ADMIN } from "../../providers/procedures/roles.ts";',
					'import { get } from "../../modules/Order/services/get.ts";',
					"const open = { role: undefined };",
					"const HELD = true;",
					"function tool(definition) { return definition; }",
					"export const tools = [",
					'  tool({ name: "order_role", service: get, role: ADMIN }),',
					'  tool({ name: "order_staff", service: get, role: "staff" }),',
					'  tool({ name: "order_spread", service: get, ...open }),',
					'  tool({ name: "order_held", service: get, approval: true }),',
					'  tool({ name: "order_free", service: get, approval: false }),',
					'  tool({ name: "order_const", service: get, approval: HELD }),',
					'  tool({ name: "order_plain", service: get }),',
					"];",
				),
			}),
		);
		const access = (name: string) =>
			reading.sightings.find((s) => s.name === name)?.access;
		expect([
			access("order_role"),
			access("order_staff"),
			access("order_spread"),
			access("order_held"),
			access("order_free"),
			access("order_const"),
			access("order_plain"),
		]).toEqual([
			undefined,
			undefined,
			undefined,
			"signed-in",
			"signed-in",
			undefined,
			"signed-in",
		]);
		const approval = (name: string) =>
			reading.sightings.find((s) => s.name === name)?.approval;
		expect([
			approval("order_held"),
			approval("order_free"),
			approval("order_const"),
			approval("order_plain"),
		]).toEqual([true, false, undefined, undefined]);
		expect(
			reading.unresolved.filter((u) => u.form === "tool").map((u) => u.text),
		).toEqual(["order_const", "order_role", "order_spread", "order_staff"]);
	});

	test("a role named by nothing the reader follows is no access read; a server with a tool that wraps a procedure is walked as itself", () => {
		const reading = readService(
			project({
				"backend/src/modules/Auth/hooks.ts": HOOKS,
				[MCP]: SERVER,
				[TOOLS]: tools(
					'tool({ name: "order_get", service: get, role: ROLE })',
					'tool({ name: "order_list", procedure: "order.get", description: "d" })',
				),
			}),
		);
		expect(
			reading.sightings.find((s) => s.name === "order_get")?.access,
		).toBeUndefined();
		expect(entryOf(reading, "POST /mcp", "http")?.services).toBeUndefined();
	});
});

describe("an agent's offer of a service", () => {
	const AGENT_TYPE = {
		[`${ORDER}/flows/triage.ts`]: lines(
			'import { flow, offer } from "@psytogen/flow";',
			'import { Effect, Schema } from "effect";',
			'import { TOOLS } from "./triage.tools.ts";',
			'export const NAME = "Order.triage";',
			"export const Input = Schema.Struct({ id: Schema.String });",
			"export const definition = () => offer(flow(NAME, (_input: Input) => Effect.gen(function* () {}), { version: '1', input: Input }), TOOLS);",
		),
		[`${ORDER}/flows/triage.tools.ts`]: lines(
			'import { agentTool } from "@psytogen/flow";',
			'import { get } from "../services/get.ts";',
			"export const TOOLS = [agentTool(get)];",
		),
	};

	test("agentTool(svc) in an agent type's offers is the service, by its name and file; it is a tool sighting of the service's name, so a page may declare it; the service is run by agentTool", () => {
		const reading = readService(project(AGENT_TYPE));
		expect(
			reading.flows?.find((f) => f.name === "Order.triage")?.offers,
		).toEqual([{ name: "get", file: `${ORDER}/services/get.ts` }]);
		expect(reading.tools).toEqual([
			{ name: "get", file: `${ORDER}/flows/triage.tools.ts` },
		]);
		expect(reading.services?.find((s) => s.name === "get")?.runs).toEqual([
			"agentTool",
		]);
	});

	test("two services of one name in two modules, each offered by its own module's agent type: each agent type's offers names its own, <Module>.<name>, beside a tool by its name", () => {
		const TICKET = "backend/src/modules/Ticket";
		const dir = project({
			...AGENT_TYPE,
			[`${ORDER}/flows/triage.tools.ts`]: lines(
				'import { agentTool, tool } from "@psytogen/flow";',
				'import { get } from "../services/get.ts";',
				'export const navigate = tool({ name: "navigate" });',
				"export const TOOLS = [agentTool(get), navigate];",
			),
			[`${TICKET}/services/get.ts`]: lines(
				'import { service } from "@psytogen/flow";',
				'import { Effect, Schema } from "effect";',
				"export const get = service({",
				'  name: "get",',
				'  description: "Reads one Ticket by its id.",',
				"  input: Schema.Struct({ id: Schema.String }),",
				"  run: ({ id }) => Effect.gen(function* () { return { id }; }),",
				"});",
			),
			[`${TICKET}/flows/helper.ts`]: lines(
				'import { flow, offer } from "@psytogen/flow";',
				'import { Effect, Schema } from "effect";',
				'import { TOOLS } from "./helper.tools.ts";',
				'export const NAME = "Ticket.helper";',
				"export const Input = Schema.Struct({ id: Schema.String });",
				"export const definition = () => offer(flow(NAME, (_input: Input) => Effect.gen(function* () {}), { version: '1', input: Input }), TOOLS);",
			),
			[`${TICKET}/flows/helper.tools.ts`]: lines(
				'import { agentTool } from "@psytogen/flow";',
				'import { get } from "../services/get.ts";',
				"export const TOOLS = [agentTool(get)];",
			),
		});
		const base = manifestOf();
		const flow = (name: string, module: string) => ({
			kind: "flow" as const,
			name,
			module,
		});
		const manifest: Manifest = {
			...base,
			modules: [
				...base.modules.map((m) =>
					m.name === "Order"
						? { ...m, flows: [flow("Order.triage", "Order")] }
						: m,
				),
				{
					kind: "module",
					name: "Ticket",
					path: TICKET,
					layer: "modules",
					pages: [],
					tables: [],
					entities: [],
					surfaces: [],
					flows: [flow("Ticket.helper", "Ticket")],
				},
			],
		};
		const { reading, map } = checked(dir, manifest);
		const offers = (module: string) =>
			map.modules.find((m) => m.name === module)?.flows?.[0]?.offers;
		expect(offers("Order")).toEqual(["Order.get", "navigate"]);
		expect(offers("Ticket")).toEqual(["Ticket.get"]);
		expect(
			reading.unresolved.filter((u) => u.file.startsWith(`${TICKET}/flows/`)),
		).toEqual([]);
	});

	test("a page declaring the tool an agent's offer of a service gives passes page-tool-unknown; one it does not give does not", () => {
		const dir = project(AGENT_TYPE);
		const page = (tools: string[]): Manifest => ({
			...manifestOf(),
			clients: [
				{
					kind: "client",
					name: "web",
					path: "client",
					layer: "client",
					form: "spa",
					pages: [
						{
							kind: "page",
							name: "/talk",
							client: "web",
							path: "/talk",
							reads: [],
							tools,
						},
					],
				},
			],
		});
		const unknown = (manifest: Manifest) =>
			checked(dir, manifest).report.deviations.filter(
				(d) => d.kind === "page-tool-unknown",
			);
		expect(unknown(page(["get"]))).toEqual([]);
		expect(unknown(page(["nope"]))).toHaveLength(1);
	});

	test("an agent tool's third argument is its approval when that literal is written in place: the offer carries it, the map keys a service under its module and a tool by the mark its sightings agree, and another form is one line", () => {
		const dir = project({
			...AGENT_TYPE,
			[`${ORDER}/flows/triage.tools.ts`]: lines(
				'import { agentTool, tool } from "@psytogen/flow";',
				'import { get } from "../services/get.ts";',
				'export const delegate = tool({ name: "delegate", approval: true });',
				'export const navigate = tool({ name: "navigate", approval: false });',
				"export const TOOLS = [agentTool(get, undefined, { approval: false }), delegate, navigate];",
			),
			[`${ORDER}/held.ts`]: lines(
				'import { agentTool, tool } from "@psytogen/flow";',
				'import { get } from "./services/get.ts";',
				"const HELD = { approval: true };",
				"agentTool(get, undefined, HELD);",
				'tool({ name: "delegate" });',
			),
		});
		const base = manifestOf();
		const manifest: Manifest = {
			...base,
			modules: base.modules.map((m) =>
				m.name === "Order"
					? {
							...m,
							flows: [{ kind: "flow", name: "Order.triage", module: "Order" }],
						}
					: m,
			),
		};
		const { reading, map } = checked(dir, manifest);
		expect(
			reading.flows?.find((f) => f.name === "Order.triage")?.offers,
		).toEqual([
			"delegate",
			{
				name: "get",
				file: `${ORDER}/services/get.ts`,
				approval: false,
			},
			"navigate",
		]);
		expect(
			map.modules.find((m) => m.name === "Order")?.flows?.[0]?.approval,
		).toEqual({ "Order.get": false, navigate: false });
		expect(reading.unresolved.filter((u) => u.text.includes("HELD"))).toEqual([
			{
				file: `${ORDER}/held.ts`,
				text: `${APPROVAL_FORM}: agentTool(get, undefined, HELD)`,
			},
		]);
	});
});

function manifestOf(
	change: (surfaces: Surface[]) => Surface[] = (s) => s,
): Manifest {
	const surface = (name: string, module: string): Surface => ({
		kind: "surface",
		name,
		module,
	});
	const module = (
		name: string,
		path: string,
		layer: string,
		surfaces: Surface[],
		entity = false,
	): ManifestModule => ({
		kind: "module",
		name,
		path,
		layer,
		pages: [],
		tables: name === "Order" ? ["facts", "totals", "user"] : [],
		entities: entity
			? [
					{
						kind: "entity",
						name,
						module: name,
						history: true,
						tables: ["facts"],
					},
				]
			: [],
		surfaces,
	});
	return {
		version: 3,
		service: { name: "demo", path: "backend" },
		layers: [
			{ kind: "layer", name: "wiring", mayImport: ["modules", "providers"] },
			{ kind: "layer", name: "modules", mayImport: ["providers"] },
			{ kind: "layer", name: "providers", mayImport: [] },
		],
		clients: [],
		stores: [{ kind: "store", name: "db", engine: "postgres", tables: [] }],
		modules: [
			module(
				"Order",
				ORDER,
				"modules",
				change([
					...["get", "note", "status", "quote", "leaky", "own"].map((n) =>
						surface(`order.${n}`, "Order"),
					),
					surface("GET /order/:id", "Order"),
				]),
				true,
			),
			module("Journal", "backend/src/modules/Journal", "modules", []),
			module("Rates", "backend/src/providers/rates", "providers", []),
			module("Trpc", "backend/src/wiring/trpc", "wiring", []),
		],
		unmanaged: { modules: [], files: [] },
	};
}

function checked(
	dir: string,
	manifest = manifestOf(),
	more: { commands?: CommandSighting[]; flows?: FlowSighting[] } = {},
) {
	const reading = readService(dir);
	const map = supply(manifest, {
		sightings: reading.sightings,
		flows: reading.flows ?? [],
		handlers: reading.handlers,
		services: reading.services,
		repositories: reading.repositories,
		gateways: reading.gateways,
		tables: reading.tables,
		models: reading.schema?.models ?? [],
		tools: reading.tools,
	});
	const report = check({
		manifest,
		tree: readTree(dir, { include: ["backend/src/**/*.ts"] }),
		sightings: reading.sightings,
		flows: [...(reading.flows ?? []), ...(more.flows ?? [])],
		commands: more.commands,
		tools: reading.tools ?? [],
		services: reading.services,
		gateways: reading.gateways,
		handlers: reading.handlers,
		scope: { clients: [] },
	});
	return { reading, map, report };
}

describe("the map and the check", () => {
	test("a surface's offers is <Module>.<name>; its reads and writes named as before, a journal read through a repository function in a module of no entity named by the function's; a module's services, each with what it reads and writes, the services it imports and its gateways, each as <Module>.<name>", () => {
		const { map, reading } = checked(project({}));
		const order = map.modules.find((m) => m.name === "Order");
		const by = (name: string) => order?.surfaces.find((s) => s.name === name);
		expect(by("order.own")).toBeDefined();
		expect([by("order.own")?.reads, by("order.own")?.writes]).toEqual([
			undefined,
			undefined,
		]);
		expect(
			reading.unresolved.filter((u) => u.text === "order.own"),
		).toMatchObject([{ form: "procedure" }]);
		expect(by("order.note")).toMatchObject({
			offers: "Order.note",
			reads: ["Order"],
			writes: ["Order"],
		});
		expect(by("order.status")).toMatchObject({
			offers: "Order.status",
			reads: ["Order", "totals"],
		});
		expect(by("order.own")?.offers).toBeUndefined();
		expect(order?.services?.find((s) => s.name === "quote")).toEqual({
			kind: "service",
			name: "quote",
			module: "Order",
			file: `${ORDER}/services/quote.ts`,
			description: "One Order and a rate.",
			input: "Schema.Struct({ id: Schema.String })",
			reads: ["Order"],
			writes: [],
			services: ["Order.get"],
			gateways: ["Rates.rateOf"],
			sends: ["Rates.rateOf"],
			admits: "custom rule",
			steps: [
				{
					kind: "service",
					text: "get.run({ id })",
					name: "get",
					module: "Order",
				},
				{
					kind: "gateway",
					text: "rateOf(id)",
					name: "rateOf",
					module: "Rates",
				},
				{
					kind: "answer",
					text: "{ order: yield* get.run({ id }), rate: yield* rateOf(id) }",
				},
			],
		});
		const leaky = order?.services?.find((s) => s.name === "leaky");
		expect([leaky?.reads, leaky?.writes]).toEqual([undefined, undefined]);
		expect(
			map.modules.find((m) => m.name === "Journal")?.services,
		).toBeUndefined();
	});

	test("every gateway a non-test file defines is on the module covering it with its sends and the system it reaches, one no service reaches among them; a test's is not", () => {
		const unused = (name: string) =>
			lines(
				'import { gateway } from "@psytogen/flow";',
				'import { Effect } from "effect";',
				`export const ${name} = gateway(() => Effect.void, { sends: false, reaches: "git" });`,
			);
		const { map } = checked(
			project({
				[`${ORDER}/gateways/unused.ts`]: unused("unused"),
				[`${ORDER}/gateways/double.test.ts`]: unused("double"),
			}),
		);
		expect(
			map.modules.flatMap((m) =>
				(m.gateways ?? []).map((g) => [
					g.module,
					g.name,
					g.sends,
					g.reaches,
					g.file,
				]),
			),
		).toEqual([
			["Order", "unused", false, "git", `${ORDER}/gateways/unused.ts`],
			[
				"Rates",
				"rateOf",
				true,
				"a rates API",
				"backend/src/providers/rates/rates.ts",
			],
		]);
	});

	test("a gateway's options are read in one form: sends and reaches written in place; reaches missing, missing under a cast the type check would refuse, a name, empty, blank, over two lines or a template, a spread or a third key is one line of the form, and what was not read is not carried", () => {
		const options = {
			missing: "{ sends: false }",
			cast: "{ sends: false } as any",
			named: "{ sends: false, reaches: SYSTEM }",
			empty: '{ sends: false, reaches: "" }',
			blank: '{ sends: false, reaches: "  " }',
			lines: '{ sends: false, reaches: "git\\nPostgres" }',
			template: "{ sends: false, reaches: `git` }",
			spread: '{ ...BASE, reaches: "git" }',
			third: '{ sends: false, reaches: "git", retries: 1 }',
			written: '{ reaches: "the file system", sends: true }',
		};
		const files = Object.fromEntries(
			Object.entries(options).map(([name, written]) => [
				`${ORDER}/gateways/${name}.ts`,
				lines(
					'import { gateway } from "@psytogen/flow";',
					'import { Effect } from "effect";',
					'const SYSTEM = "git";',
					"const BASE = { sends: false } as const;",
					`export const ${name} = gateway(() => Effect.void, ${written});`,
				),
			]),
		);
		const { map, reading } = checked(project(files));
		const order = map.modules.find((m) => m.name === "Order")?.gateways ?? [];
		expect(order.map((g) => [g.name, g.sends, g.reaches])).toEqual([
			["blank", false, undefined],
			["cast", false, undefined],
			["empty", false, undefined],
			["lines", false, undefined],
			["missing", false, undefined],
			["named", false, undefined],
			["spread", undefined, undefined],
			["template", false, undefined],
			["third", undefined, undefined],
			["written", true, "the file system"],
		]);
		expect(
			reading.unresolved
				.filter((u) => u.file.includes("/gateways/"))
				.map((u) => [u.file.split("/").pop(), u.text.split(": gateway")[0]]),
		).toEqual(
			Object.keys(options)
				.filter((name) => name !== "written")
				.sort()
				.map((name) => [`${name}.ts`, GATEWAY_FORM]),
		);
	});

	test("an MCP tool declared by a module of no entity reads its service's entity through the repository function's module, never the facts table", () => {
		const dir = project({
			"backend/src/modules/Auth/hooks.ts": HOOKS,
			[MCP]: SERVER,
			[TOOLS]: tools(
				'tool({ name: "order_status", service: status })',
				'tool({ name: "order_note", service: note })',
			),
		});
		const mcp: ManifestModule = {
			kind: "module",
			name: "Mcp",
			path: "backend/src/wiring/mcp",
			layer: "wiring",
			pages: [],
			tables: [],
			entities: [],
			surfaces: [
				{ kind: "surface", name: "POST /mcp", module: "Mcp" },
				{ kind: "surface", name: "order_status", module: "Mcp" },
				{ kind: "surface", name: "order_note", module: "Mcp" },
			],
		};
		const base = manifestOf();
		const { map } = checked(dir, {
			...base,
			modules: [...base.modules, mcp],
		});
		const by = (name: string) =>
			map.modules
				.find((m) => m.name === "Mcp")
				?.surfaces.find((s) => s.name === name);
		expect(by("order_status")).toMatchObject({
			offers: "Order.status",
			reads: ["Order", "totals"],
		});
		expect(by("order_note")).toMatchObject({
			offers: "Order.note",
			reads: ["Order"],
			writes: ["Order"],
		});
	});

	test("service-unoffered says what to do", () => {
		expect(
			describeDeviation({
				kind: "service-unoffered",
				name: "spare",
				file: `${ORDER}/services/spare.ts`,
			}),
		).toBe(
			`service-unoffered ${ORDER}/services/spare.ts: the service spare is offered by no surface, no command, no agent's tool, no step and no other service: offer it, or remove it`,
		);
	});

	test("service-unoffered: a service in a module's file that no surface offers, no engine runner is given and no service imports; one run by inStep, by agentTool or imported by another is offered; a runner given a local of the service's name runs no service", () => {
		const dir = project({
			[`${ORDER}/services/spare.ts`]: lines(
				'import { service } from "@psytogen/flow";',
				'import { Effect, Schema } from "effect";',
				'export const spare = service({ name: "spare", description: "d", input: Schema.Struct({}), run: () => Effect.void });',
			),
			[`${ORDER}/services/stepped.ts`]: lines(
				'import { service } from "@psytogen/flow";',
				'import { Effect, Schema } from "effect";',
				'export const stepped = service({ name: "stepped", description: "d", input: Schema.Struct({}), run: () => Effect.void });',
			),
			[`${ORDER}/flows/fulfil.ts`]: lines(
				'import { flow, inStep, step } from "@psytogen/flow";',
				'import { spare } from "../services/spare.ts";',
				'import { stepped } from "../services/stepped.ts";',
				'export const definition = flow("Order.fulfil", () => step("s", inStep(stepped, {})));',
				"export const again = (spare: unknown) => inStep(spare, {});",
			),
		});
		const { report } = checked(dir);
		expect(
			report.deviations.filter((d) => d.kind === "service-unoffered"),
		).toEqual([
			{
				kind: "service-unoffered",
				name: "spare",
				file: `${ORDER}/services/spare.ts`,
			},
		]);
	});

	test("a call of append or fork on anything but a package's import is a stop, so a store the reader does not follow never writes unseen; Array.append and Effect.fork of effect, and another member of a value whose type names the store, are none", () => {
		const facts = "[{ entityId: id, facts: [] }]";
		const reading = readService(
			project({
				[`${ORDER}/holder.ts`]: lines(
					'import type { Store } from "@psytogen/flow";',
					"export let current: Store = undefined as never;",
					"export type Held = Store;",
				),
				[`${ORDER}/stores.ts`]: lines(
					'import { repository, stageStatement, type Store } from "@psytogen/flow";',
					'import { Array as A, Effect } from "effect";',
					'import { current, type Held } from "./holder.ts";',
					"function storeOf() { return current; }",
					`function save(store, id: string) { return store.append(${facts}); }`,
					`export const value = repository((id: string) => Effect.promise(() => current.append(${facts})));`,
					`export const returned = repository((id: string) => Effect.promise(() => storeOf().append(${facts})));`,
					`export const aliased = repository((store: Held, id: string) => Effect.promise(() => store.fork(id, 1, "t")));`,
					"export const handed = repository((id: string) => Effect.promise(() => save(current, id)));",
					`export const effects = repository((id: string) => Effect.fork(stageStatement((sql) => sql\`DELETE FROM totals WHERE id = ${hole("A.append([id], 'x').join()")}\`)));`,
					`export const labelled = repository((deps: { store: Store; label: string }) => stageStatement((sql) => sql\`DELETE FROM totals WHERE id = ${hole("deps.label.trim()")}\`));`,
				),
			}),
		);
		expect(
			reading.repositories
				?.filter((each) => each.file === `${ORDER}/stores.ts`)
				.map((each) => [each.name, each.stops?.map((s) => s.text)]),
		).toEqual([
			["aliased", ['store.fork(id, 1, "t")']],
			["effects", undefined],
			["handed", [`store.append(${facts})`]],
			["labelled", undefined],
			["returned", [`storeOf().append(${facts})`]],
			["value", [`current.append(${facts})`]],
		]);
	});

	test("a repository function's staged statement is a write carrying staged, and a service importing stageStatement reaches outside", () => {
		const file = `${ORDER}/notes.ts`;
		const dir = project({
			[file]: lines(
				"import {",
				"  JournalStore,",
				"  type PostgresStore,",
				"  repository,",
				"  stageStatement,",
				"  type StoreReads,",
				'} from "@psytogen/flow";',
				'import { Effect } from "effect";',
				"export const keep = repository((id: string, seq: number) =>",
				"  stageStatement((sql) =>",
				`    sql\`UPDATE totals SET seq = ${hole("seq")} WHERE id = ${hole("id")}\`),`,
				");",
				"export const keepNow = repository((id: string) =>",
				"  Effect.gen(function* () {",
				"    const store: StoreReads = yield* JournalStore;",
				"    const postgres: PostgresStore = store as PostgresStore;",
				`    return yield* Effect.orDie(postgres.sql\`DELETE FROM totals WHERE id = ${hole("id")}\`);`,
				"  }),",
				");",
			),
			[`${ORDER}/raw.ts`]: lines(
				'import { repository, stageStatement, type Store } from "@psytogen/flow";',
				'import { Effect } from "effect";',
				'import { Pool } from "pg";',
				"const pool = new Pool();",
				"export const keepAny = repository((text: string) =>",
				"  stageStatement((sql) => sql.unsafe(text)),",
				");",
				"export const keepText = repository(() =>",
				'  stageStatement((sql) => sql.unsafe("DELETE FROM totals WHERE seq = 0")),',
				");",
				"export const pooled = repository(() =>",
				`  Effect.promise(() => pool.query("INSERT INTO totals (id, seq) VALUES ('a', 0)")),`,
				");",
				"export const retire = repository((store: Store, id: string) =>",
				"  Effect.promise(() => store.append([{ entityId: id, facts: [] }])),",
				");",
			),
			[`${ORDER}/services/get.ts`]: lines(
				'import { service, stageStatement } from "@psytogen/flow";',
				'import { Effect, Schema } from "effect";',
				'import { keep } from "../notes.ts";',
				"export const get = service({",
				'  name: "get",',
				'  description: "Reads one Order by its id.",',
				"  input: Schema.Struct({ id: Schema.String }),",
				"  run: ({ id }) =>",
				"    Effect.gen(function* () {",
				"      yield* keep(id, 1);",
				"      yield* stageStatement((sql) =>",
				`        sql\`DELETE FROM totals WHERE id = ${hole("id")}\`);`,
				"    }),",
				"});",
			),
		});
		const { reading, map } = checked(dir);
		expect(reading.repositories?.find((each) => each.name === "keep")).toEqual({
			name: "keep",
			file,
			writes: [{ table: "totals", op: "update", file, staged: true }],
			reads: [],
		});
		expect(
			reading.repositories?.find((each) => each.name === "keepNow")?.writes,
		).toEqual([{ table: "totals", op: "delete", file }]);
		expect(reading.writes.filter((each) => each.file === file)).toEqual([
			{ table: "totals", op: "delete", file },
			{ table: "totals", op: "update", file, staged: true },
		]);
		expect(reading.unresolved.filter((each) => each.file === file)).toEqual([]);
		expect(
			reading.unresolved.filter((each) => each.file === `${ORDER}/raw.ts`),
		).toEqual([
			{
				file: `${ORDER}/raw.ts`,
				text: "the repository function keepAny reaches sql.unsafe(text)",
				form: "repository",
			},
		]);
		const raw = map.modules
			.find((each) => each.name === "Order")
			?.repositories?.filter((each) => each.file === `${ORDER}/raw.ts`);
		expect(raw?.map((each) => [each.name, each.writes])).toEqual([
			["keepAny", undefined],
			["keepText", undefined],
			["pooled", undefined],
			["retire", undefined],
		]);
		expect(
			outside(reading)
				.filter((each) => each.file === `${ORDER}/services/get.ts`)
				.map((each) => each.text),
		).toEqual([
			'the service get reaches import { service, stageStatement } from "@psytogen/flow"',
		]);
		const order = map.modules.find((each) => each.name === "Order");
		expect(
			order?.repositories?.find((each) => each.name === "keep"),
		).toMatchObject({ writes: ["totals"], staged: ["totals"] });
		expect(
			order?.repositories?.find((each) => each.name === "keepNow")?.staged,
		).toBeUndefined();
		expect(
			order?.repositories?.find((each) => each.name === "append")?.staged,
		).toEqual(["Order"]);
	});

	test("a query is its repository function's read, and a service importing query or runUnitOfWork reaches outside", () => {
		const file = `${ORDER}/totals.ts`;
		const get = `${ORDER}/services/get.ts`;
		const dir = project({
			[file]: lines(
				'import { query, repository, stageStatement } from "@psytogen/flow";',
				'import { Effect } from "effect";',
				"export const readTotal = repository((id: string) =>",
				"  query((sql) =>",
				`    sql<{ seq: number }>\`SELECT seq FROM totals WHERE id = ${hole("id")}\`).pipe(Effect.map(([row]) => row)),`,
				");",
				"export const addTotal = repository((id: string) =>",
				"  stageStatement(",
				"    (sql) =>",
				`      sql\`INSERT INTO totals (id, seq) VALUES (${hole("id")}, 0)\`,`,
				'    { held: { reason: "held", next: "add another", kind: "conflict" } },',
				"  ),",
				");",
			),
			[get]: lines(
				'import { query, service } from "@psytogen/flow";',
				'import { runUnitOfWork } from "@psytogen/flow";',
				'import { Effect, Schema } from "effect";',
				"export const get = service({",
				'  name: "get",',
				'  description: "Reads one Order by its id.",',
				"  input: Schema.Struct({ id: Schema.String }),",
				"  run: ({ id }) =>",
				"    Effect.as(",
				`      query((sql) => sql\`SELECT seq FROM totals WHERE id = ${hole("id")}\`),`,
				"      id,",
				"    ),",
				"});",
			),
		});
		const { reading, map } = checked(dir);
		expect(
			reading.repositories?.find((each) => each.name === "readTotal"),
		).toEqual({
			name: "readTotal",
			file,
			writes: [],
			reads: [{ table: "totals", file }],
		});
		expect(
			reading.repositories?.find((each) => each.name === "addTotal")?.writes,
		).toEqual([{ table: "totals", op: "create", file, staged: true }]);
		expect(reading.unresolved.filter((each) => each.file === file)).toEqual([]);
		expect(
			outside(reading)
				.filter((each) => each.file === get)
				.map((each) => each.text),
		).toEqual([
			'the service get reaches import { query, service } from "@psytogen/flow"',
		]);
		const mapped = map.modules
			.find((each) => each.name === "Order")
			?.repositories?.find((each) => each.name === "readTotal");
		expect(mapped).toMatchObject({ reads: ["totals"] });
		expect(mapped?.writes ?? []).toEqual([]);
		expect(mapped?.staged).toBeUndefined();
	});
});

describe("a write a GET reaches (write-by-get)", () => {
	const reached = (extra: Record<string, string> = {}) =>
		project({
			[`${ORDER}/router.ts`]: lines(
				'import { serve, serveStream } from "../../providers/offers/offers.ts";',
				'import { get } from "./services/get.ts";',
				'import { note } from "./services/note.ts";',
				'import { leaky } from "./services/leaky.ts";',
				'import { quote } from "./services/quote.ts";',
				'import { protectedProcedure, router } from "../../providers/procedures/trpc.ts";',
				"export const moduleRouter = router({",
				"  get: protectedProcedure.input(get.input).query(serve(get)),",
				"  note: protectedProcedure.input(note.input).mutation(serve(note)),",
				"  noteByLink: protectedProcedure.input(note.input).query(serve(note)),",
				"  noteStream: protectedProcedure.input(note.input).subscription(serveStream(note)),",
				"  leaky: protectedProcedure.input(leaky.input).query(serve(leaky)),",
				"  quote: protectedProcedure.input(quote.input).query(serve(quote)),",
				"});",
			),
			[`${ORDER}/routes.ts`]: lines(
				'import { handle } from "../../providers/offers/offers.ts";',
				'import { get } from "./services/get.ts";',
				'import { note } from "./services/note.ts";',
				"export function registerRoutes(app) {",
				'  app.route({ method: "GET", url: "/order/:id", handler: handle(get) });',
				'  app.route({ method: "GET", url: "/order/:id/note", handler: handle(note) });',
				'  app.route({ method: "HEAD", url: "/order/:id/peek", handler: handle(note) });',
				'  app.route({ method: "POST", url: "/order/:id/note", handler: handle(note) });',
				"}",
			),
			...extra,
		});
	const byGet = (dir: string) =>
		checked(dir).report.deviations.filter((d) => d.kind === "write-by-get");
	const ROUTER = `${ORDER}/router.ts`;
	const ROUTES = `${ORDER}/routes.ts`;

	test("a query, a subscription, and a GET or HEAD route whose walk writes, through the service it offers, each at its file; a mutation and a POST route that write, a query and a GET route that read, and a query whose walk stopped, none", () => {
		expect(byGet(reached())).toEqual([
			{
				kind: "write-by-get",
				name: "order.noteByLink",
				binding: "trpc",
				form: "query",
				service: "note",
				file: ROUTER,
			},
			{
				kind: "write-by-get",
				name: "order.noteStream",
				binding: "trpc",
				form: "subscription",
				service: "note",
				file: ROUTER,
			},
			{
				kind: "write-by-get",
				name: "order.quote",
				binding: "trpc",
				form: "query",
				service: "quote",
				sends: true,
				file: ROUTER,
			},
			{
				kind: "write-by-get",
				name: "GET /order/:id/note",
				binding: "http",
				form: "GET",
				service: "note",
				file: ROUTES,
			},
			{
				kind: "write-by-get",
				name: "HEAD /order/:id/peek",
				binding: "http",
				form: "HEAD",
				service: "note",
				file: ROUTES,
			},
		]);
	});

	test("a staged start and a staged signal are writes: a query offering a service whose repository function calls stageStart or stageSignal reads an append and is write-by-get", () => {
		const dir = project({
			[`${ORDER}/flows/fulfil.ts`]: lines(
				'import { flow } from "@psytogen/flow";',
				'export const definition = flow("Order.fulfil", () => undefined, { go: { answer: "anyone" } });',
			),
			[`${ORDER}/doors.ts`]: lines(
				'import { repository, stageSignal, stageStart } from "@psytogen/flow";',
				'import { definition } from "./flows/fulfil.ts";',
				"export const begin = repository((id: string) => stageStart(definition, id, {}));",
				'export const send = repository((id: string) => stageSignal(definition, id, "go", {}));',
			),
			[`${ORDER}/services/start.ts`]: lines(
				'import { service } from "@psytogen/flow";',
				'import { Effect, Schema } from "effect";',
				'import { begin } from "../doors.ts";',
				'export const start = service({ name: "start", description: "d", input: Schema.Struct({ id: Schema.String }), run: ({ id }) => Effect.gen(function* () { return yield* begin(id); }) });',
			),
			[`${ORDER}/services/answer.ts`]: lines(
				'import { service } from "@psytogen/flow";',
				'import { Effect, Schema } from "effect";',
				'import { send } from "../doors.ts";',
				'export const answer = service({ name: "answer", description: "d", input: Schema.Struct({ id: Schema.String }), run: ({ id }) => Effect.gen(function* () { return yield* send(id); }) });',
			),
			[`${ORDER}/router.ts`]: lines(
				'import { serve } from "../../providers/offers/offers.ts";',
				'import { answer } from "./services/answer.ts";',
				'import { start } from "./services/start.ts";',
				'import { protectedProcedure, router } from "../../providers/procedures/trpc.ts";',
				"export const moduleRouter = router({",
				"  start: protectedProcedure.input(start.input).query(serve(start)),",
				"  answer: protectedProcedure.input(answer.input).query(serve(answer)),",
				"});",
			),
			[`${ORDER}/routes.ts`]: undefined,
		});
		const reading = readService(dir);
		const doors = `${ORDER}/doors.ts`;
		expect(entryOf(reading, "order.start")?.writes).toEqual([
			{ append: true, file: doors },
		]);
		expect(entryOf(reading, "order.answer")?.writes).toEqual([
			{ append: true, file: doors },
		]);
		expect(byGet(dir).map((d) => [d.name, d.file])).toEqual([
			["order.answer", ROUTER],
			["order.start", ROUTER],
		]);
	});

	test("each line says what a GET reaches, what writes and what to do", () => {
		const line = (
			name: string,
			binding: "trpc" | "http",
			form: "query" | "subscription" | "GET" | "HEAD",
			service: string,
		) =>
			describeDeviation({
				kind: "write-by-get",
				name,
				binding,
				form,
				service,
				file: binding === "trpc" ? ROUTER : ROUTES,
			});
		expect(line("order.make", "trpc", "query", "create")).toBe(
			`write-by-get ${ROUTER}: order.make is a query, which a GET reaches, and the service create writes: a link on another site makes a signed-in person write through it; offer it on a mutation, which tRPC never runs for a GET`,
		);
		expect(line("order.watch", "trpc", "subscription", "note")).toBe(
			`write-by-get ${ROUTER}: order.watch is a subscription, which a GET opens, and the service note writes: a link on another site makes a signed-in person write through it; move the write into a service a mutation offers, which tRPC never runs for a GET; a stream is offered by a subscription alone`,
		);
		expect(line("GET /order/make", "http", "GET", "create")).toBe(
			`write-by-get ${ROUTES}: GET /order/make is a GET route, and the service create writes: a link on another site makes a signed-in person write through it; register it for POST, PUT, PATCH or DELETE`,
		);
		expect(
			describeDeviation({
				kind: "write-by-get",
				name: "order.quote",
				binding: "trpc",
				form: "query",
				service: "quote",
				file: ROUTER,
				sends: true,
			}),
		).toBe(
			`write-by-get ${ROUTER}: order.quote is a query, which a GET reaches, and the service quote sends outside the project: a link on another site makes a signed-in person send through it; offer it on a mutation, which tRPC never runs for a GET`,
		);
		expect(
			describeDeviation({
				kind: "write-by-get",
				name: "order.watch",
				binding: "trpc",
				form: "subscription",
				service: "quote",
				file: ROUTER,
				sends: true,
			}),
		).toBe(
			`write-by-get ${ROUTER}: order.watch is a subscription, which a GET opens, and the service quote sends outside the project: a link on another site makes a signed-in person send through it; move the send into a service a mutation offers, which tRPC never runs for a GET; a stream is offered by a subscription alone`,
		);
	});
});

describe("a gateway that delivers", () => {
	const SMS = `${ORDER}/gateways/sms.ts`;
	const SEND = `${ORDER}/services/smsSend.ts`;
	const gatewayFile = (delivery: string) =>
		lines(
			'import { type Delivery, deliveryFlow, gateway } from "@psytogen/flow";',
			'import { Effect } from "effect";',
			"export const sms = gateway(",
			"  (delivery: Delivery) => Effect.succeed({ key: delivery.key }),",
			'  { sends: true, reaches: "an SMS API" },',
			");",
			delivery,
		);
	const DELIVERY =
		'export const delivery = deliveryFlow("Order.sms", sms, { waits: { retry: { answer: "role:admin" } } });';
	const send = lines(
		'import { service, stageMessage } from "@psytogen/flow";',
		'import { Effect, Schema } from "effect";',
		'const TO = "outside:Order.sms/";',
		"export const smsSend = service({",
		'  name: "smsSend",',
		"  input: Schema.Struct({ destination: Schema.String, text: Schema.String }),",
		"  run: ({ destination, text }) =>",
		"    Effect.gen(function* () {",
		`      yield* Effect.orDie(stageMessage(\`${hole("TO")}${hole("destination")}\`, "text", text));`,
		"    }),",
		"});",
	);
	const kinds = ["delivery-misnamed", "send-undelivered"];

	test("the delivery beside its gateway is read on the gateway, its name and who answers its retry; a service's message to outside:<name>/… is a deliver step naming the delivery; no line, no deviation", () => {
		const { reading, map, report } = checked(
			project({ [SMS]: gatewayFile(DELIVERY), [SEND]: send }),
		);
		expect(reading.gateways?.find((g) => g.name === "sms")).toEqual({
			name: "sms",
			file: SMS,
			sends: true,
			reaches: "an SMS API",
			delivery: { name: "Order.sms", retry: "role:admin" },
		});
		expect(reading.services?.find((s) => s.name === "smsSend")?.steps).toEqual([
			{
				kind: "deliver",
				name: "Order.sms",
				text: `stageMessage(\`${hole("TO")}${hole("destination")}\`, "text", text)`,
			},
		]);
		expect(
			map.modules
				.find((m) => m.name === "Order")
				?.gateways?.find((g) => g.name === "sms")?.delivery,
		).toEqual({ name: "Order.sms", retry: "role:admin" });
		expect(
			map.modules
				.find((m) => m.name === "Order")
				?.services?.find((s) => s.name === "smsSend")?.writes,
		).toEqual(["facts"]);
		expect(
			reading.unresolved.filter((u) => u.file === SMS || u.file === SEND),
		).toEqual([]);
		expect(report.deviations.filter((d) => kinds.includes(d.kind))).toEqual([]);
	});

	test("a read of where an outside party's delivery stands, outboxOf, is named as the message it reads is written, each facts table, never the module's entity", () => {
		const { map } = checked(
			project({
				[SMS]: gatewayFile(DELIVERY),
				[SEND]: send,
				[`${ORDER}/outbox.ts`]: lines(
					'import { JournalStore, type Outbox, outboxOf, type Recipient, repository } from "@psytogen/flow";',
					'import { Effect } from "effect";',
					"export const outbox = repository(",
					"  (party: Recipient): Effect.Effect<Outbox, never, JournalStore> =>",
					"    Effect.gen(function* () {",
					"      const store = yield* JournalStore;",
					"      return yield* Effect.orDie(outboxOf(store, party));",
					"    }),",
					");",
				),
				[`${ORDER}/services/smsOutbox.ts`]: lines(
					'import { service } from "@psytogen/flow";',
					'import { Effect, Schema } from "effect";',
					'import { outbox } from "../outbox.ts";',
					'const TO = "outside:Order.sms/";',
					"export const smsOutbox = service({",
					'  name: "smsOutbox",',
					"  input: Schema.Struct({ destination: Schema.String }),",
					"  run: ({ destination }) =>",
					"    Effect.gen(function* () {",
					`      const stands = yield* outbox(\`${hole("TO")}${hole("destination")}\`);`,
					"      return { next: stands.next ?? null };",
					"    }),",
					"});",
				),
			}),
		);
		const services = map.modules.find((m) => m.name === "Order")?.services;
		expect(
			["smsSend", "smsOutbox"].map((name) => {
				const found = services?.find((s) => s.name === name);
				return [found?.reads, found?.writes];
			}),
		).toEqual([
			[[], ["facts"]],
			[["facts"], []],
		]);
	});

	test("a delivery named other than its gateway is delivery-misnamed, and a send to a party no delivery is named for send-undelivered", () => {
		const { report } = checked(
			project({
				[SMS]: gatewayFile(DELIVERY.replace("Order.sms", "Order.text")),
				[SEND]: send,
			}),
		);
		const found = report.deviations.filter((d) => kinds.includes(d.kind));
		expect(found).toEqual([
			{
				kind: "delivery-misnamed",
				gateway: "Order.sms",
				delivery: "Order.text",
				file: SMS,
			},
			{
				kind: "send-undelivered",
				name: "smsSend",
				delivery: "Order.sms",
				file: SEND,
			},
		]);
		expect(found.map(describeDeviation)).toEqual([
			`delivery-misnamed ${SMS}: the delivery through the gateway Order.sms is named Order.text; a message to outside:<name>/<destination> is delivered by the delivery of that name, so name it Order.sms`,
			`send-undelivered ${SEND}: smsSend sends to outside:Order.sms/…, which no delivery takes; write the gateway Order.sms with its delivery (psytogen add gateway Order.sms --delivers), or send to a delivery's party`,
		]);
	});

	test("a query offering a service that delivers is write-by-get, the message a write of the journal", () => {
		const router = (BASE[`${ORDER}/router.ts`] as string)
			.replace(
				'import { get } from "./services/get.ts";',
				'import { get } from "./services/get.ts";\nimport { smsSend } from "./services/smsSend.ts";',
			)
			.replace(
				"export const moduleRouter = router({",
				"export const moduleRouter = router({\n  smsSend: protectedProcedure.input(smsSend.input).query(serve(smsSend)),",
			);
		const { report } = checked(
			project({
				[SMS]: gatewayFile(DELIVERY),
				[SEND]: send,
				[`${ORDER}/router.ts`]: router,
			}),
		);
		expect(
			report.deviations.filter(
				(d) => d.kind === "write-by-get" && d.service === "smsSend",
			),
		).toEqual([
			{
				kind: "write-by-get",
				name: "order.smsSend",
				binding: "trpc",
				form: "query",
				service: "smsSend",
				file: `${ORDER}/router.ts`,
			},
		]);
	});

	test("a delivery in any other form is a line naming the one form, the gateway read without it", () => {
		for (const other of [
			'export const deliver = deliveryFlow("Order.sms", sms, { waits: {} });',
			'const NAME = "Order.sms";\nexport const delivery = deliveryFlow(NAME, sms, { waits: {} });',
			'export const delivery = deliveryFlow("Order.sms", (d: Delivery) => sms(d), { waits: {} });',
		]) {
			const { reading } = checked(project({ [SMS]: gatewayFile(other) }));
			expect(
				reading.unresolved
					.filter((u) => u.file === SMS)
					.map((u) => u.text.split(": ")[0]),
				other,
			).toEqual([DELIVERY_FORM]);
			expect(
				reading.gateways?.find((g) => g.name === "sms")?.delivery,
			).toBeUndefined();
		}
	});
});

describe("a gateway that receives", () => {
	const PAYMENTS = `${ORDER}/gateways/payments.ts`;
	const RECEIVE = `${ORDER}/services/paymentsReceive.ts`;
	const ROUTES = `${ORDER}/routes.ts`;
	const ROUTER = `${ORDER}/router.ts`;
	const gatewayFile = (hook: string) =>
		lines(
			'import { gateway } from "@psytogen/flow";',
			'import { webhook } from "@psytogen/runtime";',
			'import { Effect } from "effect";',
			"export const payments = gateway(() => Effect.void, {",
			"  sends: true,",
			'  reaches: "a payments API",',
			"});",
			hook,
		);
	const HOOK =
		'export const hook = webhook("Order.payments", { scheme: "standard", secret: () => undefined, limits: {} });';
	const receive = lines(
		'import { refuse, service, stageMessage } from "@psytogen/flow";',
		'import { Effect, Schema } from "effect";',
		'const TO = "user:";',
		"export const paymentsReceive = service({",
		'  name: "paymentsReceive",',
		"  input: Schema.Struct({ key: Schema.String, user: Schema.String, text: Schema.String }),",
		"  run: ({ key, user, text }) =>",
		"    Effect.gen(function* () {",
		`      yield* stageMessage(\`${hole("TO")}${hole("user")}\`, "text", text, { key }).pipe(`,
		'        Effect.catchTag("KeyReused", (reused) => refuse(reused.message, "send another delivery id", "conflict")),',
		"      );",
		"    }),",
		"});",
	);
	const routes = (
		hookImport = 'import { hook as paymentsHook } from "./gateways/payments.ts";',
	) =>
		lines(
			'import { handle, receive } from "../../providers/offers/offers.ts";',
			'import { get } from "./services/get.ts";',
			hookImport,
			'import { paymentsReceive } from "./services/paymentsReceive.ts";',
			"export function registerRoutes(app) {",
			'  app.route({ method: "GET", url: "/order/:id", handler: handle(get) });',
			'  app.register(receive("/order/payments", paymentsHook, paymentsReceive));',
			"}",
		);
	const offers = lines(
		"export const serve = (svc) => (call) => null;",
		"export const handle = (svc) => async () => null;",
		"export const receive = (url, hook, svc) => async (scope) => null;",
	);
	const declared = () =>
		manifestOf((s) => [
			...s,
			{ kind: "surface", name: "POST /order/payments", module: "Order" },
		]);
	const receiving = (files: Record<string, string> = {}) =>
		project({
			"backend/src/providers/offers/offers.ts": offers,
			[PAYMENTS]: gatewayFile(HOOK),
			[RECEIVE]: receive,
			[ROUTES]: routes(),
			...files,
		});
	const kinds = ["webhook-misnamed", "receive-unproven", "outside-the-form"];

	test("the webhook beside its gateway is read on the gateway; its route is an open http surface proven by it, offering the service; the service's message to user:… is a message step, a write of the journal; no line, no deviation", () => {
		const { reading, map, report } = checked(receiving(), declared());
		expect(reading.gateways?.find((g) => g.name === "payments")).toEqual({
			name: "payments",
			file: PAYMENTS,
			sends: true,
			reaches: "a payments API",
			webhook: { name: "Order.payments", scheme: "standard" },
		});
		expect(
			reading.services
				?.find((s) => s.name === "paymentsReceive")
				?.steps?.map((s) => s.kind),
		).toEqual(["message", "branch"]);
		const order = map.modules.find((m) => m.name === "Order");
		expect(
			order?.gateways?.find((g) => g.name === "payments")?.webhook,
		).toEqual({
			name: "Order.payments",
			scheme: "standard",
		});
		const signed = checked(
			receiving({
				[PAYMENTS]: gatewayFile(HOOK.replace('"standard"', '"stripe"')),
			}),
			declared(),
		);
		expect(
			signed.map.modules
				.find((m) => m.name === "Order")
				?.gateways?.find((g) => g.name === "payments")?.webhook,
		).toEqual({ name: "Order.payments", scheme: "stripe" });
		expect(
			signed.reading.unresolved.filter((u) => u.file === PAYMENTS),
		).toEqual([]);
		expect(
			order?.surfaces.find((s) => s.name === "POST /order/payments"),
		).toMatchObject({
			binding: "http",
			offers: "Order.paymentsReceive",
			receives: "Order.payments",
			writes: ["facts"],
		});
		expect(
			reading.unresolved.filter((u) =>
				[PAYMENTS, RECEIVE, ROUTES].includes(u.file),
			),
		).toEqual([]);
		expect(report.deviations.filter((d) => kinds.includes(d.kind))).toEqual([]);
	});

	test("a webhook named other than its gateway is webhook-misnamed, and another surface offering the service its route runs is receive-unproven", () => {
		const router = (BASE[ROUTER] as string)
			.replace(
				'import { get } from "./services/get.ts";',
				'import { get } from "./services/get.ts";\nimport { paymentsReceive } from "./services/paymentsReceive.ts";',
			)
			.replace(
				"export const moduleRouter = router({",
				"export const moduleRouter = router({\n  paid: protectedProcedure.input(paymentsReceive.input).mutation(serve(paymentsReceive)),",
			);
		const { report } = checked(
			receiving({
				[PAYMENTS]: gatewayFile(HOOK.replace("Order.payments", "Order.stripe")),
				[ROUTER]: router,
			}),
			declared(),
		);
		const found = report.deviations.filter((d) => kinds.includes(d.kind));
		expect(found).toEqual([
			{
				kind: "webhook-misnamed",
				gateway: "Order.payments",
				webhook: "Order.stripe",
				file: PAYMENTS,
			},
			{
				kind: "receive-unproven",
				name: "order.paid",
				service: "Order.paymentsReceive",
				route: "POST /order/payments",
				file: ROUTER,
			},
		]);
		expect(found.map(describeDeviation)).toEqual([
			`webhook-misnamed ${PAYMENTS}: the webhook of the gateway Order.payments is named Order.stripe, so its calls are from outside:Order.stripe/<source>; name it Order.payments`,
			`receive-unproven ${ROUTER}: order.paid offers Order.paymentsReceive, which POST /order/payments runs as its outside system once a call is proven; offered here, it runs for any caller with no proof: offer it by that route alone`,
		]);
	});

	test("a command and an agent's tool offering the service a webhook's route runs are each receive-unproven", () => {
		const offers = { name: "paymentsReceive", file: RECEIVE };
		const { report } = checked(receiving(), declared(), {
			commands: [
				{
					kind: "command",
					name: "order.pay",
					file: `${ORDER}/commands/pay.ts`,
					offers,
				},
			],
			flows: [
				{
					name: "Order.helper",
					file: `${ORDER}/flows/helper.ts`,
					offers: [offers],
				},
			],
		});
		expect(
			report.deviations
				.filter((d) => d.kind === "receive-unproven")
				.map((d) => [d.name, d.file]),
		).toEqual([
			["order.pay", `${ORDER}/commands/pay.ts`],
			["Order.helper", `${ORDER}/flows/helper.ts`],
		]);
	});

	test("a webhook in any other form, its scheme missing, unknown or not written in place among them, is a line naming the one form, the gateway read without it; a route whose hook is not a gateway's hook is outside the form, once", () => {
		for (const other of [
			'export const proof = webhook("Order.payments", { scheme: "standard", secret: () => undefined, limits: {} });',
			'const NAME = "Order.payments";\nexport const hook = webhook(NAME, { scheme: "standard", secret: () => undefined, limits: {} });',
			'export const hook = webhook("Order.payments", { scheme: "standard", limits: {} }, 1);',
			'export const hook = webhook("Order.payments", { secret: () => undefined, limits: {} });',
			'export const hook = webhook("Order.payments", { scheme: "svix", secret: () => undefined, limits: {} });',
			'const SCHEME = "stripe";\nexport const hook = webhook("Order.payments", { scheme: SCHEME, secret: () => undefined, limits: {} });',
			'const other = { scheme: "github" as const };\nexport const hook = webhook("Order.payments", { scheme: "standard", ...other, secret: () => undefined, limits: {} });',
		]) {
			const { reading } = checked(
				receiving({ [PAYMENTS]: gatewayFile(other) }),
				declared(),
			);
			expect(
				reading.unresolved
					.filter((u) => u.file === PAYMENTS)
					.map((u) => u.text.split(": ")[0]),
				other,
			).toEqual([HOOK_FORM]);
			expect(
				reading.gateways?.find((g) => g.name === "payments")?.webhook,
			).toBeUndefined();
		}
		const { reading } = checked(
			receiving({
				[PAYMENTS]: gatewayFile(HOOK.replace("const hook", "const payHook")),
				[ROUTES]: routes(
					'import { payHook as paymentsHook } from "./gateways/payments.ts";',
				),
			}),
			declared(),
		);
		expect(
			reading.unresolved
				.filter((u) => u.file === ROUTES)
				.map((u) => [u.text, u.form]),
		).toEqual([["POST /order/payments", "route"]]);
	});
});
