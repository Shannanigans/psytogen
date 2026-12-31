import {
	mkdirSync,
	mkdtempSync,
	readFileSync,
	rmSync,
	writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, test } from "vitest";
import { check } from "../checker.js";
import type { Manifest, ManifestModule } from "../manifest.js";
import { isPlatform } from "../platform.js";
import { supply } from "../supply.js";
import { readTree } from "../tree.js";
import type { Surface } from "../vocabulary.js";
import { readService } from "./fastify-trpc.js";

const TEMPLATES = fileURLToPath(
	new URL(
		"../../../generator/templates/auth/backend/src/modules/Auth/",
		import.meta.url,
	),
);

const AUTH = "backend/src/modules/Auth";
const HANDLER = `${AUTH}/handler.ts`;
const GET = "GET /api/auth/*";
const POST = "POST /api/auth/*";
const TABLES = ["account", "session", "user", "verification"];

const lines = (...each: string[]) => each.join("\n");

const roots: string[] = [];
afterEach(() => {
	for (const each of roots.splice(0)) {
		rmSync(each, { recursive: true, force: true });
	}
});

const BASE: Record<string, string> = {
	"backend/prisma/schema.prisma": lines(
		'datasource db {\n  provider = "postgresql"\n}',
		'model User {\n  id String @id\n\n  @@map("user")\n}',
		'model Session {\n  id String @id\n\n  @@map("session")\n}',
		'model Account {\n  id String @id\n\n  @@map("account")\n}',
		'model Verification {\n  id String @id\n\n  @@map("verification")\n}',
		'model Note {\n  id String @id\n\n  @@map("note")\n}',
	),
	[HANDLER]: readFileSync(join(TEMPLATES, "handler.ts"), "utf8"),
	[`${AUTH}/auth.ts`]: readFileSync(join(TEMPLATES, "auth.ts"), "utf8"),
	"backend/src/wiring/server/app.ts": lines(
		'import { fastifyTRPCPlugin } from "@trpc/server/adapters/fastify";',
		'import Fastify from "fastify";',
		'import type { Auth } from "../../modules/Auth/auth.ts";',
		'import { mountAuth } from "../../modules/Auth/handler.ts";',
		'import { appRouter } from "../trpc/appRouter.ts";',
		"export function buildApp(auth: Auth) {",
		"  const app = Fastify();",
		'  app.route({ method: "GET", url: "/health", handler: async () => ({ ok: true }) });',
		"  mountAuth(app, auth);",
		'  app.register(fastifyTRPCPlugin, { prefix: "/trpc", trpcOptions: { router: appRouter } });',
		"  return app;",
		"}",
	),
	"backend/src/modules/Note/router.ts": lines(
		'import { serve } from "../../providers/offers/offers.ts";',
		'import { protectedProcedure, router } from "../../providers/procedures/trpc.ts";',
		'import { get as noteGet } from "./services/get.ts";',
		"export const moduleRouter = router({",
		"  get: protectedProcedure.input(noteGet.input).query(serve(noteGet)),",
		"});",
	),
	"backend/src/providers/procedures/trpc.ts": lines(
		'import { initTRPC, TRPCError } from "@trpc/server";',
		"const t = initTRPC.create();",
		"export const router = t.router;",
		"export const publicProcedure = t.procedure;",
		"export const protectedProcedure = t.procedure.use(({ ctx, next }) => {",
		'  if (ctx.session === null) throw new TRPCError({ code: "UNAUTHORIZED" });',
		"  return next({ ctx: { session: ctx.session } });",
		"});",
	),
	"backend/src/modules/Note/services/get.ts": lines(
		'import { service } from "@psytogen/flow";',
		'import { Effect, Schema } from "effect";',
		"export const get = service({",
		'  name: "get",',
		'  description: "Reads one note.",',
		"  input: Schema.Struct({ id: Schema.String }),",
		"  run: () => Effect.gen(function* () { return 1; }),",
		"});",
	),
	"backend/src/providers/offers/offers.ts":
		"export const serve = (svc) => (call) => svc;",
	"backend/src/wiring/trpc/appRouter.ts": lines(
		'import { moduleRouter as noteRouter } from "../../modules/Note/router.ts";',
		'import { router } from "../../providers/procedures/trpc.ts";',
		"export const appRouter = router({ note: noteRouter });",
	),
};

function project(files: Record<string, string | undefined> = {}): string {
	const dir = mkdtempSync(join(tmpdir(), "psytogen-better-auth-"));
	for (const [path, text] of Object.entries({ ...BASE, ...files })) {
		if (text === undefined) continue;
		mkdirSync(dirname(join(dir, path)), { recursive: true });
		writeFileSync(join(dir, path), text);
	}
	roots.push(dir);
	return dir;
}

function handlerWith(from: string, to: string): string {
	const text = BASE[HANDLER] ?? "";
	expect(text).toContain(from);
	return text.replace(from, to);
}

function manifestOf(
	tables: readonly string[] = TABLES,
	routes: readonly string[] = [GET, POST],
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
		owned: readonly string[] = [],
	): ManifestModule => ({
		kind: "module",
		name,
		path,
		layer,
		...(isPlatform({ layer }) ? { purpose: `${name}, for the test` } : {}),
		pages: [],
		tables: [...owned],
		entities: [],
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
				"Auth",
				AUTH,
				"modules",
				routes.map((r) => surface(r, "Auth")),
				tables,
			),
			module(
				"Note",
				"backend/src/modules/Note",
				"modules",
				[surface("note.get", "Note")],
				["note"],
			),
			module("Offers", "backend/src/providers/offers", "providers", []),
			module("Procedures", "backend/src/providers/procedures", "providers", []),
			module("Server", "backend/src/wiring/server", "wiring", [
				surface("GET /health", "Server"),
			]),
			module("Trpc", "backend/src/wiring/trpc", "wiring", []),
		],
		unmanaged: { modules: [], files: [] },
	};
}

function checked(dir: string, manifest = manifestOf()) {
	const reading = readService(dir);
	const map = supply(manifest, {
		sightings: reading.sightings,
		flows: reading.flows ?? [],
		handlers: reading.handlers,
		services: reading.services,
		tables: reading.tables,
		models: reading.schema?.models ?? [],
	});
	const report = check({
		manifest,
		tree: readTree(dir, { include: ["backend/src/**/*.ts"] }),
		sightings: reading.sightings,
		flows: reading.flows ?? [],
		tools: reading.tools ?? [],
		services: reading.services,
		handlers: reading.handlers,
		scope: { clients: [] },
	});
	const auth = (name: string) =>
		map.modules
			.find((m) => m.name === "Auth")
			?.surfaces.find((s) => s.name === name);
	const entry = (name: string) =>
		reading.handlers?.find((h) => h.surface === name && h.binding === "http");
	return { reading, map, report, auth, entry };
}

const LIBRARY = { library: "better-auth", file: HANDLER };

describe("better-auth's handler, mounted as `new` writes it", () => {
	test("each route's handler reads and writes the library's, at the call's file; its access anyone, as every route with no hook", () => {
		const { reading, entry } = checked(project());
		expect(
			reading.sightings
				.filter((s) => s.file === HANDLER)
				.map((s) => [s.name, s.access]),
		).toEqual([
			[GET, "anyone"],
			[POST, "anyone"],
		]);
		for (const name of [GET, POST]) {
			expect(entry(name)).toEqual({
				surface: name,
				binding: "http",
				file: HANDLER,
				writes: [LIBRARY],
				reads: [LIBRARY],
			});
		}
	});

	test("the map draws both routes reading and writing the tables of the module covering the mount, by their database names", () => {
		const { auth } = checked(project());
		for (const name of [GET, POST]) {
			expect(auth(name)).toMatchObject({
				access: "anyone",
				binding: "http",
				reads: TABLES,
				writes: TABLES,
			});
		}
	});

	test("no deviation: a GET the library writes through is the library's to guard", () => {
		const { report } = checked(project());
		expect(report.deviations).toEqual([]);
	});
});

describe("fail safe: anything else is no library", () => {
	test("a mount behind a hook is read by the hook as every route is: the rule reads no access", () => {
		const dir = project({
			[HANDLER]: handlerWith(
				'\t\turl: "/api/auth/*",',
				'\t\turl: "/api/auth/*",\n\t\tonRequest: [requireSession],',
			).replace(
				'import { type Auth, CLIENT_IP } from "./auth.ts";',
				'import { type Auth, CLIENT_IP } from "./auth.ts";\nimport { requireSession } from "./hooks.ts";',
			),
			[`${AUTH}/hooks.ts`]: lines(
				"export async function requireSession(request, reply) {",
				"  if ((await request.server.sessions.getSession(request)) === null) {",
				"    await reply.code(401).send({});",
				"  }",
				"}",
			),
		});
		const { reading, entry } = checked(dir);
		const mounted = reading.sightings.filter((s) => s.file === HANDLER);
		expect(mounted.map((s) => s.name)).toEqual([GET, POST]);
		expect(mounted.every((s) => s.access !== "anyone")).toBe(true);
		expect(entry(GET)?.writes).toEqual([LIBRARY]);
	});

	test("a module covering the mount that names no table: the library's reads and writes cannot be named, so both are drawn unchecked, never as nothing", () => {
		const { auth, report } = checked(project(), manifestOf([]));
		for (const name of [GET, POST]) {
			const s = auth(name);
			expect([s?.writes, s?.reads, s?.access]).toEqual([
				undefined,
				undefined,
				"anyone",
			]);
		}
		expect(report.deviations).toEqual([]);
	});

	test("a second mount in another module's file, its Auth type imported from ../Auth/auth.ts, is no library: none of that module's tables drawn as the library's", () => {
		const second = "GET /api/note-auth/*";
		const file = "backend/src/modules/Note/mount.ts";
		const dir = project({
			[file]: lines(
				'import type { FastifyInstance } from "fastify";',
				'import type { Auth } from "../Auth/auth.ts";',
				"export function mountNoteAuth(app: FastifyInstance, auth: Auth): void {",
				'  app.route({ method: "GET", url: "/api/note-auth/*", handler: async (request) => auth.handler(new Request(request.url)) });',
				"}",
			),
		});
		const manifest = manifestOf();
		manifest.modules
			.find((m) => m.name === "Note")
			?.surfaces.push({
				kind: "surface",
				name: second,
				module: "Note",
			});
		const { entry, map, report } = checked(dir, manifest);
		expect(entry(second)).toBeUndefined();
		const drawn = map.modules
			.find((m) => m.name === "Note")
			?.surfaces.find((s) => s.name === second);
		expect([drawn?.writes, drawn?.reads]).toEqual([undefined, undefined]);
		expect(report.deviations).toEqual([]);
		expect(entry(GET)?.writes).toEqual([LIBRARY]);
	});

	const forms: [string, Record<string, string>][] = [
		[
			"an instance bound to betterAuth(…) and imported",
			{
				[HANDLER]: handlerWith(
					"export function mountAuth(app: FastifyInstance, auth: Auth): void {",
					"export function mountAuth(app: FastifyInstance): void {",
				).replace(
					'import { type Auth, CLIENT_IP } from "./auth.ts";',
					'import { auth, CLIENT_IP } from "./auth.ts";',
				),
				[`${AUTH}/auth.ts`]: lines(
					'import { betterAuth } from "better-auth";',
					'export const CLIENT_IP = "x-client-ip";',
					"export const auth = betterAuth({});",
				),
			},
		],
		[
			"a parameter typed by the return of another package's factory",
			{
				[`${AUTH}/auth.ts`]: lines(
					'import { lucia } from "lucia";',
					'export const CLIENT_IP = "x-client-ip";',
					"export function createAuth() {",
					"  return lucia({});",
					"}",
					"export type Auth = ReturnType<typeof createAuth>;",
				),
			},
		],
		[
			"betterAuth imported from another package",
			{
				[`${AUTH}/auth.ts`]: lines(
					'import { betterAuth } from "better-auth-lookalike";',
					'export const CLIENT_IP = "x-client-ip";',
					"export function createAuth() {",
					"  return betterAuth({});",
					"}",
					"export type Auth = ReturnType<typeof createAuth>;",
				),
			},
		],
		[
			"a factory one of whose returns is something else",
			{
				[`${AUTH}/auth.ts`]: lines(
					'import { betterAuth } from "better-auth";',
					'export const CLIENT_IP = "x-client-ip";',
					"export function createAuth(test: boolean) {",
					"  if (test) return { handler: (request: Request) => request };",
					"  return betterAuth({});",
					"}",
					"export type Auth = ReturnType<typeof createAuth>;",
				),
			},
		],
		[
			"a factory whose betterAuth is a local shadowing the import",
			{
				[`${AUTH}/auth.ts`]: lines(
					'import { betterAuth } from "better-auth";',
					'export const CLIENT_IP = "x-client-ip";',
					"export function createAuth() {",
					"  const betterAuth = (options: object) => ({ handler: (request: Request) => request, options });",
					"  return betterAuth({});",
					"}",
					"export type Auth = ReturnType<typeof createAuth>;",
				),
			},
		],
		[
			"an alias of the factory's type written another way",
			{
				[`${AUTH}/auth.ts`]: lines(
					'import { betterAuth } from "better-auth";',
					'export const CLIENT_IP = "x-client-ip";',
					"export function createAuth() {",
					"  return betterAuth({});",
					"}",
					"export type Auth = Awaited<ReturnType<typeof createAuth>>;",
				),
			},
		],
		[
			"a file binding a ReturnType of its own",
			{
				[`${AUTH}/auth.ts`]: lines(
					'import { betterAuth } from "better-auth";',
					'export const CLIENT_IP = "x-client-ip";',
					"type ReturnType<T> = { handler: (request: Request) => T };",
					"export function createAuth() {",
					"  return betterAuth({});",
					"}",
					"export type Auth = ReturnType<typeof createAuth>;",
				),
			},
		],
		[
			"another member of the instance called",
			{
				[HANDLER]: handlerWith("auth.handler(", "auth.fetch("),
			},
		],
		[
			"a member of the instance destructured under the instance's name",
			{
				[HANDLER]: handlerWith(
					"export function mountAuth(app: FastifyInstance, auth: Auth): void {",
					"export function mountAuth(app: FastifyInstance, { api: auth }: Auth): void {",
				),
			},
		],
	];
	test.each(forms)("%s: no library, nothing drawn", (_form, files) => {
		const { entry } = checked(project(files));
		for (const name of [GET, POST]) {
			expect(entry(name)).toBeUndefined();
		}
	});
});
