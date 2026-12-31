import { createHash } from "node:crypto";
import {
	cpSync,
	mkdirSync,
	mkdtempSync,
	readFileSync,
	rmSync,
	writeFileSync,
} from "node:fs";
import { stripTypeScriptTypes } from "node:module";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { afterEach, describe, expect, test } from "vitest";
import { extract } from "./extract.js";
import { type Manifest, serialiseManifest } from "./manifest.js";
import { readService } from "./readers/fastify-trpc.js";
import { readPrismaSchema } from "./readers/prisma.js";
import { supply } from "./supply.js";
import { readTree } from "./tree.js";
import { readFieldMessage } from "./vocabulary.js";

const FIXTURE = fileURLToPath(
	new URL("./fixtures/hand-written/", import.meta.url),
);

function oracle(name: string): Manifest {
	const text = readFileSync(
		new URL(`./fixtures/manifests/${name}`, import.meta.url),
		"utf8",
	);
	const parsed = JSON.parse(text) as Manifest;
	return parsed;
}

function extractedOf(name: string): Manifest {
	const m = oracle(name);
	return { ...m, stores: m.stores.map((s) => ({ ...s, tables: [] })) };
}

describe("the round trip", () => {
	test("the extracted manifest serialises byte-equal to the hand-written oracle", async () => {
		const { manifest } = await extract(FIXTURE);
		const extracted = serialiseManifest(manifest);
		const written = serialiseManifest(extractedOf("hand-written.json"));
		expect(typeof extracted).toBe("string");
		expect(extracted).toBe(written);
	});

	test("values keep declaration order, not a namespace's alphabetical order", async () => {
		const { manifest } = await extract(FIXTURE);
		expect(manifest.clients[0]?.pages.map((p) => p.name)).toEqual([
			"OrderList",
			"Home",
		]);
		expect(manifest.modules.map((m) => m.path)).toEqual([
			"modules/orders",
			"modules/pricing",
		]);
	});

	test("the declared surfaces are listed with their files, no binding: it is read", async () => {
		const { declared } = await extract(FIXTURE);
		expect(declared).toEqual([
			{ name: "orders.list", file: "modules/orders/surfaces.ts" },
			{ name: "placeOrder", file: "modules/orders/surfaces.ts" },
			{ name: "GET /prices", file: "modules/pricing/surfaces.ts" },
		]);
	});
});

describe("the convention, on a service written in a temporary directory", () => {
	const roots: string[] = [];
	afterEach(() => {
		for (const each of roots.splice(0)) {
			rmSync(each, { recursive: true, force: true });
		}
	});

	function write(files: Record<string, string>): string {
		const dir = mkdtempSync(join(tmpdir(), "psytogen-extract-"));
		for (const [path, text] of Object.entries(files)) {
			mkdirSync(dirname(join(dir, path)), { recursive: true });
			writeFileSync(join(dir, path), text);
		}
		roots.push(dir);
		return dir;
	}

	const layer = `export const core = { kind: "layer", name: "core", mayImport: [] };\n`;
	const module = (name: string, path: string) =>
		`export const m = { kind: "module", name: "${name}", path: "${path}", layer: "core", pages: [], tables: [] };\n`;

	test("the round trip holds with a settings export present: the hand-written fixture, copied with one, extracts byte-equal to the oracle", async () => {
		const primitives = fileURLToPath(
			new URL("./primitives.ts", import.meta.url),
		);
		const files: Record<string, string> = {};
		for (const { path } of readTree(FIXTURE).files) {
			files[path] = readFileSync(join(FIXTURE, path), "utf8").replace(
				/"(\.\.\/)+primitives\.js"/,
				JSON.stringify(primitives),
			);
		}
		files["psytogen.ts"] = `${files["psytogen.ts"]}
export const settings = {
	include: ["**/*.ts", "**/*.tsx"],
	external: [],
	reader: "none",
};
`;
		const dir = write(files);
		const { manifest, settings } = await extract(dir);
		expect(serialiseManifest(manifest)).toBe(
			serialiseManifest(extractedOf("hand-written.json")),
		);
		expect(settings).toEqual({
			include: ["**/*.ts", "**/*.tsx"],
			external: [],
			reader: "none",
		});
		expect(manifest).not.toHaveProperty("settings");
	});

	test("settings.exceptions: the hand-written fixture, copied with one on order_fact, extracts it into the settings and onto no table; supplied with the oracle's tables, it is on order_fact alone, a fixed point", async () => {
		const primitives = fileURLToPath(
			new URL("./primitives.ts", import.meta.url),
		);
		const files: Record<string, string> = {};
		for (const { path } of readTree(FIXTURE).files) {
			files[path] = readFileSync(join(FIXTURE, path), "utf8").replace(
				/"(\.\.\/)+primitives\.js"/,
				JSON.stringify(primitives),
			);
		}
		const declared = [
			{
				op: "delete",
				file: "modules/orders/erase.ts",
				why: "erasure of a person's facts on request",
			},
		] as const;
		const stated = declared.map((e) => ({ table: "order_fact", ...e }));
		files["psytogen.ts"] =
			`${files["psytogen.ts"]}\nexport const settings = { exceptions: ${JSON.stringify(stated)} };\n`;
		const dir = write(files);
		const { manifest, settings } = await extract(dir);
		expect(settings.exceptions).toEqual(stated);
		expect(manifest.stores.flatMap((s) => s.tables)).toEqual([]);
		const supplied = supply(manifest, {
			sightings: [],
			tables: oracle("hand-written.json").stores.flatMap((s) => s.tables),
			exceptions: settings.exceptions,
		});
		const once = serialiseManifest(supplied);
		const reparsed = JSON.parse(once) as Manifest;
		expect(serialiseManifest(reparsed)).toBe(once);
		const table = (name: string) =>
			reparsed.stores.flatMap((s) => s.tables).find((t) => t.name === name);
		expect(table("order_fact")?.exceptions).toEqual(declared);
		expect(table("order_view")).not.toHaveProperty("exceptions");
	});

	const exceptions = (value: string) =>
		`export const settings = { exceptions: ${value} };\n`;
	const ok = `{ table: "t", op: "delete", file: "a.ts", why: "a reason" }`;
	test.each([
		["not a list", exceptions(`"all"`), "settings.exceptions"],
		[
			"an element naming no table",
			exceptions(`[{ op: "delete", file: "a.ts", why: "r" }]`),
			"settings.exceptions[0].table",
		],
		[
			"an element without why",
			exceptions(`[{ table: "t", op: "delete", file: "a.ts" }]`),
			"settings.exceptions[0].why",
		],
		[
			"an element with a number for its file",
			exceptions(`[{ table: "t", op: "delete", file: 1, why: "r" }]`),
			"settings.exceptions[0].file",
		],
		[
			"an op outside the list",
			exceptions(`[{ table: "t", op: "insert", file: "a.ts", why: "r" }]`),
			"settings.exceptions[0].op",
		],
		[
			"an empty why",
			exceptions(`[{ table: "t", op: "delete", file: "a.ts", why: "" }]`),
			"settings.exceptions[0].why",
		],
		["an empty list", exceptions("[]"), "settings.exceptions"],
		[
			"a second exception for one op and file on one table, its index the settings'",
			exceptions(
				`[${ok}, { table: "u", op: "delete", file: "a.ts", why: "r" }, ${ok}]`,
			),
			"settings.exceptions[2]",
		],
		[
			"a path-rule breach",
			exceptions(`[{ table: "t", op: "delete", file: "/a.ts", why: "r" }]`),
			"settings.exceptions[0].file",
		],
	])(
		"settings.exceptions the parser's rules reject (%s) throw one line naming psytogen.ts and the element",
		async (_, value, field) => {
			const dir = write({
				"psytogen.ts": `export const service = { name: "s" };\n${value}`,
			});
			const error = await extract(dir).then(
				() => undefined,
				(e: unknown) => e as Error,
			);
			expect(error?.message.startsWith(`psytogen.ts: ${field}: `)).toBe(true);
			expect(error?.message.split("\n")).toHaveLength(1);
		},
	);

	test("settings: absent is empty; each field is copied as given", async () => {
		const none = write({
			"psytogen.ts": `export const service = { name: "s" };\n${layer}`,
		});
		expect((await extract(none)).settings).toEqual({});
		rmSync(none, { recursive: true, force: true });
		const all = write({
			"psytogen.ts": `export const service = { name: "s" };\nexport const settings = { include: ["a/**/*.ts"], external: ["gen"], reader: "fastify-trpc", packages: { "@x/a": "a" } };\n`,
		});
		expect((await extract(all)).settings).toEqual({
			include: ["a/**/*.ts"],
			external: ["gen"],
			reader: "fastify-trpc",
			packages: { "@x/a": "a" },
		});
	});

	test.each([
		["not an object", `"all"`],
		["an unknown field", `{ service: "x" }`],
		["include not a list of strings", `{ include: "**/*.ts" }`],
		["external holding a number", `{ external: [1] }`],
		["an unknown reader", `{ reader: "rails" }`],
		["packages not a map of strings", `{ packages: { "@x/a": 1 } }`],
	])(
		"settings of the wrong shape (%s) throws naming psytogen.ts",
		async (_, value) => {
			const dir = write({
				"psytogen.ts": `export const service = { name: "s" };\nexport const settings = ${value};\n`,
			});
			await expect(extract(dir)).rejects.toThrow(
				/^psytogen\.ts: "settings" must be/,
			);
		},
	);

	const client = `export const web = { kind: "client", name: "web", path: "web", layer: "core", form: "spa" };\n`;
	test.each([
		[
			"m/surfaces.ts",
			`export const s = { kind: "surface", name: "a.list", module: "M", wraps: [], binding: "trpc" };\n`,
			`surface "a.list": binding`,
		],
		[
			"m/surfaces.ts",
			`export const s = { kind: "surface", name: "a.list", module: "M", wraps: [], shape: "query" };\n`,
			`surface "a.list": shape`,
		],
		[
			"m/surfaces.ts",
			`export const s = { kind: "surface", name: "a.list", module: "M", wraps: [], access: "signed-in" };\n`,
			`surface "a.list": access`,
		],
		[
			"m/surfaces.ts",
			`export const s = { kind: "surface", name: "a.list", module: "M", wraps: [], writes: [] };\n`,
			`surface "a.list": writes`,
		],
		[
			"m/surfaces.ts",
			`export const s = { kind: "surface", name: "a.list", module: "M", wraps: [], reads: [] };\n`,
			`surface "a.list": reads`,
		],
		[
			"m/pages.ts",
			`export const p = { kind: "page", name: "/p", client: "web", reads: [], tools: [], access: "anyone" };\n`,
			`page "/p": access`,
		],
		[
			"m/pages.ts",
			`export const p = { kind: "page", name: "/p", client: "web", reads: [], tools: [], render: "server" };\n`,
			`page "/p": render`,
		],
		[
			"m/pages.ts",
			`export const p = { kind: "page", name: "p", client: "web", path: "/p", reads: [], tools: [] };\n`,
			`page "p": path`,
		],
		[
			"m/flows.ts",
			`export const f = { kind: "flow", name: "M.go", module: "M", waits: {} };\n`,
			`flow "M.go": waits`,
		],
	])(
		"a plain declaration in %s stating a field the reader reads is refused in one line naming the file and the field (%s)",
		async (file, text, what) => {
			const dir = write({
				"psytogen.ts": `export const service = { name: "s" };\nexport const modulePaths = ["m"];\n${layer}${client}`,
				"m/module.ts": module("M", "m"),
				[file]: text,
			});
			await expect(extract(dir)).rejects.toThrow(
				`${file}: ${what} is read from the code, never declared; remove it`,
			);
		},
	);

	test("a primitive refusing a read field is named by the file it was thrown from", async () => {
		const primitives = pathToFileURL(
			fileURLToPath(new URL("./primitives.ts", import.meta.url)),
		).href;
		const dir = write({
			"psytogen.ts": `export const service = { name: "s" };\nexport const modulePaths = ["m"];\n${layer}`,
			"m/module.ts": module("M", "m"),
			"m/surfaces.ts": `import { defineSurface } from "${primitives}";\nexport const s = defineSurface({ name: "a.list", module: "M", wraps: [], binding: "trpc" });\n`,
		});
		await expect(extract(dir)).rejects.toThrow(
			'm/surfaces.ts: surface "a.list": binding is read from the code, never declared; remove it',
		);
	});

	test.each([
		[
			"m/module.ts",
			"module",
			`export const m = {\n\tkind: "module",\n\tname: "M",\n\tpath: "m",\n\tlayer: "core",\n\timports: [],\n\tpages: [],\n\ttables: [],\n};\n`,
			'module "M": imports',
		],
		[
			"m/entities.ts",
			"entity",
			`export const e = {\n\tkind: "entity",\n\tname: "E",\n\tmodule: "M",\n\thistory: true,\n\tfacts: ["Happened"],\n\ttables: [],\n};\n`,
			'entity "E": facts',
		],
		[
			"m/evals.ts",
			"eval",
			`export const e = {\n\tkind: "eval",\n\tname: "x",\n\tmodule: "M",\n\tflow: "M.x",\n\tpoints: [],\n};\n`,
			'eval "x": points',
		],
		[
			"m/evals.ts",
			"eval",
			`export const e = {\n\tkind: "eval",\n\tname: "x",\n\tmodule: "M",\n\tflow: "M.x",\n\tchanges: ["none"],\n};\n`,
			'eval "x": changes',
		],
		[
			"m/evals.ts",
			"eval",
			`export const e = {\n\tkind: "eval",\n\tname: "x",\n\tmodule: "M",\n\tflow: "M.x",\n\tpass: { differing: 0 },\n};\n`,
			'eval "x": pass',
		],
	])(
		"a plain declaration in %s stating a field read from the code (%s) is refused in one line naming the file and the field",
		async (file, _, text, what) => {
			const files: Record<string, string> = {
				"psytogen.ts": `export const service = { name: "s" };\nexport const modulePaths = ["m"];\n${layer}`,
				"m/module.ts": module("M", "m"),
				"m/flows.ts": `export const f = { kind: "flow", name: "M.x", module: "M" };\n`,
			};
			files[file] = text;
			await expect(extract(write(files))).rejects.toThrow(
				`${file}: ${what} is read from the code, never declared; remove it`,
			);
		},
	);

	test("values are placed by back-reference, modules sorted by path, other files not read", async () => {
		const dir = write({
			"psytogen.ts": `export const service = { name: "s" };\nexport const modulePaths = ["z", "a"];\n${layer}`,
			"z/module.ts": module("Zed", "z"),
			"a/module.ts": module("Alpha", "a"),
			"a/surfaces.ts": `export const s = { kind: "surface", name: "ping", module: "Zed", wraps: [] };\n`,
			"a/other.ts": `throw new Error("not a declaration file; must not be imported");\n`,
		});
		const { manifest, declared } = await extract(dir);
		expect(manifest.modules.map((m) => m.name)).toEqual(["Alpha", "Zed"]);
		expect(manifest.modules[1]?.surfaces.map((s) => s.name)).toEqual(["ping"]);
		expect(declared).toEqual([{ name: "ping", file: "a/surfaces.ts" }]);
	});

	test("the new fields are copied: service.path, a client's layer, an entity's tables, a surface's wraps", async () => {
		const dir = write({
			"backend/psytogen.ts": [
				`export const service = { name: "s", path: "backend" };`,
				`export const modulePaths = ["backend/m"];`,
				`export const unmanaged = { modules: [], files: [] };`,
				layer.trimEnd(),
				`export const web = { kind: "client", name: "web", path: "client", layer: "core", form: "spa" };`,
				"",
			].join("\n"),
			"backend/m/module.ts": module("M", "backend/m"),
			"backend/m/entities.ts": `export const e = { kind: "entity", name: "E", module: "M", history: false, tables: ["e_fact", "audit_log"] };\n`,
			"backend/m/surfaces.ts": [
				`export const proc = { kind: "surface", name: "m.do", module: "M", wraps: [] };`,
				`export const tool = { kind: "surface", name: "doIt", module: "M", wraps: ["m.do"] };`,
				"",
			].join("\n"),
		});
		const { manifest } = await extract(dir, { service: "backend" });
		expect(manifest.version).toBe(3);
		expect(manifest.service).toEqual({ name: "s", path: "backend" });
		expect(manifest.clients.map((c) => [c.name, c.layer])).toEqual([
			["web", "core"],
		]);
		const m = manifest.modules[0];
		expect(m?.entities[0]?.tables).toEqual(["e_fact", "audit_log"]);
		expect(m?.surfaces.map((s) => s.name)).toEqual(["m.do", "doIt"]);
	});

	test("a service path that is not a string is an error naming psytogen.ts", async () => {
		const dir = write({
			"psytogen.ts": `export const service = { name: "s", path: 3 };\n`,
		});
		await expect(extract(dir)).rejects.toThrow(/psytogen\.ts.*"service"/);
	});

	test("a back-reference to nothing declared is an error naming the file", async () => {
		const dir = write({
			"psytogen.ts": `export const service = { name: "s" };\nexport const modulePaths = ["m"];\n`,
			"m/entities.ts": `export const e = { kind: "entity", name: "E", module: "Nope", history: false, tables: [] };\n`,
		});
		await expect(extract(dir)).rejects.toThrow(/m\/entities\.ts.*"Nope"/);
	});

	const poison = `throw new Error("must not be imported");\n`;

	test("a convention file outside every listed directory, a client's own directory among them, is never imported", async () => {
		const dir = write({
			"backend/psytogen.ts": `export const service = { name: "s", path: "backend" };\nexport const modulePaths = ["backend/a"];\nexport const web = { kind: "client", name: "web", path: "web", layer: "core", form: "spa" };\n${layer}`,
			"backend/a/module.ts": module("A", "backend/a"),
			"backend/a/deeper/module.ts": poison,
			"backend/a/deeper/surfaces.ts": poison,
			"backend/elsewhere/surfaces.ts": poison,
			"backend/module.ts": poison,
			"elsewhere/entities.ts": poison,
			"pages.ts": poison,
			"web/deeper/pages.ts": poison,
			"web/surfaces.ts": poison,
			"web/pages.ts": poison,
			"backend/a/pages.ts": `export const home = { kind: "page", name: "Home", client: "web", reads: [], tools: [] };\n`,
		});
		const { manifest } = await extract(dir, { service: "backend" });
		expect(manifest.modules.map((m) => m.name)).toEqual(["A"]);
		expect(manifest.clients[0]?.pages.map((p) => p.name)).toEqual(["Home"]);
	});

	test("the declared surfaces' files are relative to the root, not the service", async () => {
		const dir = write({
			"backend/psytogen.ts": `export const service = { name: "s", path: "backend" };\nexport const modulePaths = ["backend/a"];\n${layer}`,
			"backend/a/module.ts": module("A", "backend/a"),
			"backend/a/surfaces.ts": `export const s = { kind: "surface", name: "ping", module: "A", wraps: [] };\n`,
		});
		const { declared } = await extract(dir, { service: "backend" });
		expect(declared.map((s) => s.file)).toEqual(["backend/a/surfaces.ts"]);
	});

	test("each declared page is listed with the file declaring it, relative to the root: beside a module, whichever; a pages.ts in its client's directory is never imported", async () => {
		const dir = write({
			"backend/psytogen.ts": `export const service = { name: "s", path: "backend" };\nexport const modulePaths = ["backend/pages", "backend/a"];\nexport const web = { kind: "client", name: "web", path: "web", layer: "core", form: "spa" };\n${layer}`,
			"backend/pages/module.ts": module("Pages", "backend/pages"),
			"backend/pages/pages.ts": `export const chat = { kind: "page", name: "/chat/:id", client: "web", reads: [], tools: ["lookup"] };\n`,
			"backend/a/module.ts": module("A", "backend/a"),
			"backend/a/pages.ts": `export const home = { kind: "page", name: "/", client: "web", reads: [], tools: [] };\n`,
			"web/pages.ts": poison,
		});
		const { manifest, pages } = await extract(dir, { service: "backend" });
		expect(manifest.clients[0]?.pages.map((p) => p.name)).toEqual([
			"/",
			"/chat/:id",
		]);
		expect(pages).toEqual([
			{ client: "web", name: "/", file: "backend/a/pages.ts" },
			{ client: "web", name: "/chat/:id", file: "backend/pages/pages.ts" },
		]);
	});

	test("a module whose path differs from its listed directory throws naming both", async () => {
		const dir = write({
			"psytogen.ts": `export const service = { name: "s" };\nexport const modulePaths = ["a"];\n${layer}`,
			"a/module.ts": module("A", "b"),
		});
		await expect(extract(dir)).rejects.toThrow(/"b".*"a"/);
	});

	test("a declared service.path that differs from the service option throws naming both", async () => {
		const dir = write({
			"backend/psytogen.ts": `export const service = { name: "s", path: "api" };\n`,
		});
		await expect(extract(dir, { service: "backend" })).rejects.toThrow(
			/"api".*"backend"/,
		);
	});

	test("modulePaths that is not a list of strings throws naming psytogen.ts", async () => {
		const dir = write({
			"psytogen.ts": `export const service = { name: "s" };\nexport const modulePaths = "a";\n`,
		});
		await expect(extract(dir)).rejects.toThrow(/psytogen\.ts.*"modulePaths"/);
	});
});

describe("erasable syntax in declaration files", () => {
	const files = readTree(FIXTURE).files.map((f) => f.path);

	test("the fixture has the seven declaration files the convention names", () => {
		expect(files).toEqual([
			"modules/orders/entities.ts",
			"modules/orders/module.ts",
			"modules/orders/pages.ts",
			"modules/orders/surfaces.ts",
			"modules/pricing/module.ts",
			"modules/pricing/surfaces.ts",
			"psytogen.ts",
		]);
	});

	test.each(files)("Node's own stripper accepts %s", (file) => {
		const source = readFileSync(join(FIXTURE, file), "utf8");
		expect(() => stripTypeScriptTypes(source)).not.toThrow();
	});

	test("Node's own stripper rejects an enum, so the check can trip", () => {
		expect(() => stripTypeScriptTypes("enum E { A }")).toThrow(
			expect.objectContaining({ code: "ERR_UNSUPPORTED_TYPESCRIPT_SYNTAX" }),
		);
	});
});

describe("read models", () => {
	const READ_MODELS = fileURLToPath(
		new URL("../fixtures/read-models/", import.meta.url),
	);
	const expected = JSON.parse(
		readFileSync(join(READ_MODELS, "expected.json"), "utf8"),
	);

	test("the fixture extracts its four read models on Books, in file order, every field as expected.json says", async () => {
		const { manifest } = await extract(READ_MODELS, { service: "backend" });
		const books = manifest.modules.find((m) => m.name === "Books");
		expect(books?.readModels).toEqual(expected.manifest.readModels);
	});

	test("Visit, which no entity or read model names, is read stateful once the schema's tables are supplied; the surfaces' reads are read from their handlers, the read model keeping a table read by its name, and the page's are copied", async () => {
		const extracted = await extract(READ_MODELS, { service: "backend" });
		const schema = "backend/prisma/schema.prisma";
		const read = readPrismaSchema(
			readFileSync(join(READ_MODELS, schema), "utf8"),
			schema,
		);
		const reading = readService(READ_MODELS);
		const manifest = supply(extracted.manifest, {
			sightings: reading.sightings,
			handlers: reading.handlers,
			tables: read.tables,
			models: read.models,
		});
		const tables = manifest.stores.flatMap((s) => s.tables);
		expect(tables.find((t) => t.name === "Visit")).toEqual(
			expected.manifest.visit,
		);
		expect(tables.filter((t) => "stateful" in t).map((t) => t.name)).toEqual([
			"Visit",
		]);
		const reads = Object.fromEntries(
			manifest.modules
				.flatMap((m) => m.surfaces)
				.filter((s) => s.reads !== undefined)
				.map((s) => [s.name, s.reads]),
		);
		expect(reads).toEqual(expected.manifest.surfaceReads);
		const pages = Object.fromEntries(
			manifest.clients.flatMap((c) => c.pages).map((p) => [p.name, p.reads]),
		);
		expect(pages).toEqual(expected.manifest.pageReads);
	});

	const roots: string[] = [];
	afterEach(() => {
		for (const each of roots.splice(0)) {
			rmSync(each, { recursive: true, force: true });
		}
	});

	function copyWith(file: string, from: string, to: string): string {
		const dir = mkdtempSync(join(tmpdir(), "psytogen-read-models-"));
		roots.push(dir);
		cpSync(READ_MODELS, dir, { recursive: true });
		const path = join(dir, file);
		const text = readFileSync(path, "utf8");
		if (!text.includes(from)) throw new Error(`${file} holds no ${from}`);
		writeFileSync(path, text.replace(from, to));
		return dir;
	}

	const ENTITIES = "backend/src/modules/Books/entities.ts";
	test.each([
		[
			"an on-read model with tables",
			ENTITIES,
			'kept: ["on-read"],\n\ttables: [],',
			'kept: ["on-read"],\n\ttables: ["Summary"],',
			'backend/src/modules/Books/entities.ts: read model "Search": tables: read model "Search" is kept "on-read", which stores nothing; it lists no tables',
		],
		[
			"a table in two read models",
			ENTITIES,
			'tables: ["Tally"],',
			'tables: ["Shelf"],',
			'backend/src/modules/Books/entities.ts: read model "Tallies": tables[0]: table "Shelf" is kept by read model "Shelves" too; a table is in one read model',
		],
		[
			"a way that is not one",
			ENTITIES,
			'kept: ["after"],',
			'kept: ["live"],',
			'backend/src/modules/Books/entities.ts: read model "Summaries": kept[0]: expected one of "inline", "after", "on-read", "snapshot", got "live"',
		],
		[
			"a read model on a module that is not declared",
			ENTITIES,
			'name: "Search",\n\tmodule: "Books",',
			'name: "Search",\n\tmodule: "Shelf",',
			'backend/src/modules/Books/entities.ts: read model\'s module names no declared one: "Shelf"',
		],
		[
			"a surface stating reads, read from its handler",
			"backend/src/modules/Books/surfaces.ts",
			'name: "books.stats",\n\tmodule: "Books",',
			'name: "books.stats",\n\tmodule: "Books",\n\treads: ["Summaries"],',
			`backend/src/modules/Books/surfaces.ts: ${readFieldMessage("surface", "books.stats", "reads")}`,
		],
		[
			"a page's reads naming nothing",
			"backend/src/modules/Books/pages.ts",
			'reads: ["Shelves"],',
			'reads: ["Ghost"],',
			'backend/src/modules/Books/pages.ts: page "/shelves": reads[0]: "Ghost" names no entity or read model',
		],
		[
			"an after cycle",
			ENTITIES,
			'rebuild: "backend/src/modules/Books/rebuild.ts",',
			'rebuild: "backend/src/modules/Books/rebuild.ts",\n\tafter: "Summaries",',
			'backend/src/modules/Books/entities.ts: read model "Shelves": after: read model "Shelves" runs after itself through "after": Shelves -> Summaries -> Shelves',
		],
	])(
		"the extractor refuses %s with one line naming the file",
		async (_, file, from, to, message) => {
			const dir = copyWith(file, from, to);
			const error = await extract(dir, { service: "backend" }).then(
				() => undefined,
				(e: Error) => e.message,
			);
			expect(error).toBe(message);
		},
	);
});

describe("settings.optOuts", () => {
	const roots: string[] = [];
	afterEach(() => {
		for (const each of roots.splice(0)) {
			rmSync(each, { recursive: true, force: true });
		}
	});

	function declared(settings: string): string {
		const dir = mkdtempSync(join(tmpdir(), "psytogen-extract-reader-"));
		roots.push(dir);
		writeFileSync(
			join(dir, "psytogen.ts"),
			`export const service = { name: "s" };\nexport const settings = ${settings};\n`,
		);
		return dir;
	}

	test("settings.optOuts: each file on the manifest, with why and the sha-256 of the file's text", async () => {
		const dir = declared(
			`{ optOuts: [{ file: "./b.ts", why: "loads a plugin" }, { file: "a.ts", why: "w" }] }`,
		);
		writeFileSync(join(dir, "a.ts"), "export {};\n");
		writeFileSync(join(dir, "b.ts"), "await import(name);\n");
		const { manifest, settings } = await extract(dir);
		expect(settings.optOuts).toEqual([
			{ file: "b.ts", why: "loads a plugin" },
			{ file: "a.ts", why: "w" },
		]);
		const sha = (text: string) =>
			createHash("sha256").update(text).digest("hex");
		expect(manifest.optOuts).toEqual({
			"a.ts": { why: "w", hash: sha("export {};\n") },
			"b.ts": { why: "loads a plugin", hash: sha("await import(name);\n") },
		});
	});

	test.each([
		["not a list", `{ optOuts: { file: "a.ts" } }`],
		["an empty list", `{ optOuts: [] }`],
		["an empty why", `{ optOuts: [{ file: "a.ts", why: " " }] }`],
		[
			"a field more",
			`{ optOuts: [{ file: "a.ts", form: "import", why: "w" }] }`,
		],
		[
			"one file twice",
			`{ optOuts: [{ file: "a.ts", why: "w" }, { file: "a.ts", why: "v" }] }`,
		],
		[
			"one file twice, written two ways",
			`{ optOuts: [{ file: "a.ts", why: "w" }, { file: "./a.ts", why: "v" }] }`,
		],
	])(
		"settings.optOuts (%s) throws the settings line, naming optOuts",
		async (_, value) => {
			await expect(extract(declared(value))).rejects.toThrow(
				/^psytogen\.ts: "settings" must be \{.*optOuts\?: \{ file: string; why: string \}\[\] \}$/,
			);
		},
	);

	test("settings.optOuts naming a file the project does not hold is refused in one line", async () => {
		await expect(
			extract(declared(`{ optOuts: [{ file: "gone.ts", why: "w" }] }`)),
		).rejects.toThrow(
			/^psytogen\.ts: settings\.optOuts: gone\.ts is no file of the project; name a file relative to the project root$/,
		);
	});

	test.each([
		["a directory", "d"],
		["a path out of the root", "d/../../outside.ts"],
		["an absolute path", "/etc/hosts"],
		["a pattern", "d/*.ts"],
	])("settings.optOuts naming %s is refused in one line", async (_, file) => {
		const dir = declared(
			`{ optOuts: [{ file: ${JSON.stringify(file)}, why: "w" }] }`,
		);
		mkdirSync(join(dir, "d"));
		writeFileSync(join(dir, "d", "a.ts"), "export {};\n");
		writeFileSync(join(dir, "..", "outside.ts"), "export {};\n");
		roots.push(join(dir, "..", "outside.ts"));
		await expect(extract(dir)).rejects.toThrow(
			`psytogen.ts: settings.optOuts: ${file} is no file of the project; name a file relative to the project root`,
		);
	});
});

describe("flows", () => {
	const FLOWS = fileURLToPath(new URL("../fixtures/flows/", import.meta.url));

	test("a module's flows.ts gives its manifest module flows, in file order; a module with none has no flows key", async () => {
		const { manifest } = await extract(FLOWS, { service: "backend" });
		expect(manifest.version).toBe(3);
		const order = manifest.modules.find((m) => m.name === "Order");
		expect(order?.flows).toEqual([
			{ kind: "flow", name: "Order.fulfil", module: "Order" },
			{ kind: "flow", name: "Order.pack", module: "Order" },
			{ kind: "flow", name: "Order.alias", module: "Order" },
		]);
		const stock = manifest.modules.find((m) => m.name === "Stock");
		expect(stock === undefined ? "no Stock" : "flows" in stock).toBe(false);
	});

	test("the flow files under flows/ are never imported: they import @psytogen/flow, which does not resolve here", async () => {
		await expect(extract(FLOWS, { service: "backend" })).resolves.toBeDefined();
	});

	const roots: string[] = [];
	afterEach(() => {
		for (const each of roots.splice(0)) {
			rmSync(each, { recursive: true, force: true });
		}
	});

	function write(files: Record<string, string>): string {
		const dir = mkdtempSync(join(tmpdir(), "psytogen-extract-flows-"));
		for (const [path, text] of Object.entries(files)) {
			mkdirSync(dirname(join(dir, path)), { recursive: true });
			writeFileSync(join(dir, path), text);
		}
		roots.push(dir);
		return dir;
	}

	const declaration = `export const service = { name: "s" };\nexport const modulePaths = ["a", "b"];\nexport const core = { kind: "layer", name: "core", mayImport: [] };\n`;
	const module = (name: string, path: string) =>
		`export const m = { kind: "module", name: "${name}", path: "${path}", layer: "core", pages: [], tables: [] };\n`;
	const flow = (name: string, module: string) =>
		`{ kind: "flow", name: "${name}", module: "${module}" }`;

	test("a flow may be exported from any of the five names and is placed by its module", async () => {
		const dir = write({
			"psytogen.ts": declaration,
			"a/module.ts": module("A", "a"),
			"b/module.ts": module("B", "b"),
			"a/surfaces.ts": `export const f = ${flow("B.one", "B")};\n`,
			"b/flows.ts": `export const g = ${flow("B.two", "B")};\n`,
			"a/other.ts": `export const h = ${flow("A.never", "A")};\n`,
		});
		const { manifest } = await extract(dir);
		expect(manifest.modules.map((m) => [m.name, m.flows])).toEqual([
			["A", undefined],
			[
				"B",
				[
					{ kind: "flow", name: "B.one", module: "B" },
					{ kind: "flow", name: "B.two", module: "B" },
				],
			],
		]);
	});

	test("readModels.ts, the sixth convention file: a read model exported from it is placed by its module, its table a model of the schema and never declared", async () => {
		const dir = write({
			"psytogen.ts": `${declaration}export const db = { kind: "store", name: "db", engine: "postgres" };\n`,
			"a/module.ts": module("A", "a").replace(
				"tables: []",
				'tables: ["shelf"]',
			),
			"b/module.ts": module("B", "b"),
			"a/entities.ts":
				'export const e = { kind: "entity", name: "Book", module: "A", history: true, tables: [] };\n',
			"a/readModels.ts": [
				'export const shelf = { kind: "readmodel", name: "shelf", module: "A", from: ["Book"], kept: ["inline"], tables: ["shelf"] };',
				"",
			].join("\n"),
			"b/read-models.ts":
				'export const never = { kind: "table", name: "never", store: "db", derived: true, relations: [] };\n',
		});
		const { manifest } = await extract(dir);
		expect(
			manifest.stores.map((s) => [s.name, s.tables.map((t) => t.name)]),
		).toEqual([["db", []]]);
		expect(manifest.modules.map((m) => [m.name, m.readModels])).toEqual([
			[
				"A",
				[
					{
						kind: "readmodel",
						name: "shelf",
						module: "A",
						from: ["Book"],
						kept: ["inline"],
						tables: ["shelf"],
					},
				],
			],
			["B", undefined],
		]);
	});

	test.each([
		[
			"an empty name",
			flow("", "A"),
			'a/flows.ts: flow "": name: a flow\'s name is empty',
		],
		[
			"a module not declared",
			flow("A.x", "Ghost"),
			'a/flows.ts: flow\'s module names no declared one: "Ghost"',
		],
		[
			"a name that is not a string",
			`{ kind: "flow", name: 7, module: "A" }`,
			'a/flows.ts: flow "7": name must be a string',
		],
		[
			"an actor",
			`{ kind: "flow", name: "A.x", module: "A", actor: "a person" }`,
			'a/flows.ts: flow "A.x": actor is not a field of a flow',
		],
	])(
		"the extractor refuses %s with one line naming the file",
		async (_, value, message) => {
			const dir = write({
				"psytogen.ts": declaration,
				"a/module.ts": module("A", "a"),
				"b/module.ts": module("B", "b"),
				"a/flows.ts": `export const f = ${value};\n`,
			});
			const error = await extract(dir).then(
				() => undefined,
				(e: Error) => e.message,
			);
			expect(error).toBe(message);
		},
	);

	test("a name declared twice, in two modules, is refused naming the second file", async () => {
		const dir = write({
			"psytogen.ts": declaration,
			"a/module.ts": module("A", "a"),
			"b/module.ts": module("B", "b"),
			"a/flows.ts": `export const f = ${flow("X.same", "A")};\n`,
			"b/flows.ts": `export const g = ${flow("X.same", "B")};\n`,
		});
		await expect(extract(dir)).rejects.toThrow(
			'b/flows.ts: flow "X.same": name: duplicate flow name "X.same"',
		);
	});
});

describe("a page's streams", () => {
	const PAGE_STREAMS = fileURLToPath(
		new URL("../fixtures/page-streams/", import.meta.url),
	);
	const roots: string[] = [];
	afterEach(() => {
		for (const each of roots.splice(0)) {
			rmSync(each, { recursive: true, force: true });
		}
	});

	test("copied when declared, the key absent when not", async () => {
		const { manifest } = await extract(PAGE_STREAMS, { service: "backend" });
		const pages = manifest.clients[0]?.pages ?? [];
		expect(pages.map((p) => [p.name, p.streams])).toEqual([
			["/orders/:id", ["Order.ship"]],
			["/drafts", ["Order.draft"]],
			["/stock", ["Stock.recount", "Order.nothere"]],
			["/", undefined],
		]);
		expect(Object.keys(pages[3] ?? {})).not.toContain("streams");
	});

	test("an empty list is refused with one line naming the file", async () => {
		const dir = mkdtempSync(join(tmpdir(), "psytogen-page-streams-"));
		roots.push(dir);
		cpSync(PAGE_STREAMS, dir, { recursive: true });
		const path = join(dir, "backend/src/modules/Order/pages.ts");
		writeFileSync(
			path,
			readFileSync(path, "utf8").replace(
				'streams: ["Order.ship"],',
				"streams: [],",
			),
		);
		await expect(extract(dir, { service: "backend" })).rejects.toThrow(
			'backend/src/modules/Order/pages.ts: page "/orders/:id": streams: must be a list of flow names, not empty; omit the key instead',
		);
	});
});

describe("a client's form", () => {
	const made: string[] = [];
	afterEach(() => {
		for (const dir of made.splice(0))
			rmSync(dir, { recursive: true, force: true });
	});
	const declaring = (form: string) => {
		const dir = mkdtempSync(join(tmpdir(), "psytogen-form-"));
		made.push(dir);
		writeFileSync(
			join(dir, "psytogen.ts"),
			`export const service = { name: "s" };\nexport const core = { kind: "layer", name: "core", mayImport: [] };\nexport const web = { kind: "client", name: "web", path: "web", layer: "core"${form} };\n`,
		);
		return dir;
	};

	test("copied as declared; a client declaring none throws naming the file and the client", async () => {
		const ssr = await extract(declaring(`, form: "ssr"`));
		expect(ssr.manifest.clients[0]?.form).toBe("ssr");
		await expect(extract(declaring(""))).rejects.toThrow(
			'psytogen.ts: client "web": form: expected one of "spa", "ssr", got undefined',
		);
	});

	test("a value that is not a form throws naming the file, the client and the field", async () => {
		await expect(extract(declaring(`, form: "nope"`))).rejects.toThrow(
			'psytogen.ts: client "web": form: expected one of "spa", "ssr", got "nope"',
		);
	});
});

describe("a declaration read fresh on every run", () => {
	const made: string[] = [];
	afterEach(() => {
		for (const dir of made.splice(0))
			rmSync(dir, { recursive: true, force: true });
	});

	test("two runs in one process read two declarations", async () => {
		const root = mkdtempSync(join(tmpdir(), "psytogen-fresh-"));
		made.push(root);
		const declare = (name: string) =>
			writeFileSync(
				join(root, "psytogen.ts"),
				`export const service = { name: "${name}", path: "" };\nexport const modulePaths = [];\n`,
			);
		declare("first");
		const first = await extract(root);
		declare("second");
		const second = await extract(root);
		expect([first.manifest.service.name, second.manifest.service.name]).toEqual(
			["first", "second"],
		);
	});
});

describe("evals", () => {
	const EVALS = fileURLToPath(new URL("../fixtures/evals/", import.meta.url));

	test("a module's evals.ts, the seventh convention file, gives its manifest module evals, in file order; the eval files are never imported", async () => {
		const { manifest } = await extract(EVALS, { service: "backend" });
		const order = manifest.modules.find((m) => m.name === "Order");
		expect(order?.evals?.map((e) => e.name)).toEqual([
			"fulfil",
			"ship",
			"pack",
			"never",
			"ghost",
			"lost",
			"opaque",
			"broken",
		]);
		expect(order?.evals?.[0]).toEqual({
			kind: "eval",
			name: "fulfil",
			module: "Order",
			flow: "Order.fulfil",
		});
	});

	const roots: string[] = [];
	afterEach(() => {
		for (const each of roots.splice(0)) {
			rmSync(each, { recursive: true, force: true });
		}
	});

	function write(files: Record<string, string>): string {
		const dir = mkdtempSync(join(tmpdir(), "psytogen-extract-evals-"));
		for (const [path, text] of Object.entries(files)) {
			mkdirSync(dirname(join(dir, path)), { recursive: true });
			writeFileSync(join(dir, path), text);
		}
		roots.push(dir);
		return dir;
	}

	const declaration = `export const service = { name: "s" };\nexport const modulePaths = ["a"];\nexport const core = { kind: "layer", name: "core", mayImport: [] };\n`;
	const module = `export const m = { kind: "module", name: "A", path: "a", layer: "core", pages: [], tables: [] };\n`;

	test.each([
		[
			"a file field",
			'{ kind: "eval", name: "x", module: "A", flow: "A.x", file: "a/evals/x/x.eval.ts" }',
			'a/evals.ts: eval "x": file is not a field of an eval',
		],
	])("rejected, as one line naming the file: %s", async (_, value, message) => {
		const dir = write({
			"psytogen.ts": declaration,
			"a/module.ts": module,
			"a/evals.ts": `export const e = ${value};\n`,
		});
		await expect(extract(dir)).rejects.toThrow(message);
	});
});

describe("a declared name that names nothing", () => {
	const roots: string[] = [];
	afterEach(() => {
		for (const each of roots.splice(0)) {
			rmSync(each, { recursive: true, force: true });
		}
	});

	const DECLARATION = "backend/psytogen.ts";
	const ORDER = "backend/src/modules/Order/module.ts";
	const ENTITIES = "backend/src/modules/Order/entities.ts";
	const SURFACES = "backend/src/modules/Order/surfaces.ts";
	const STOCK = "backend/src/modules/Stock/module.ts";
	const CLEAN: Record<string, string> = {
		[DECLARATION]: [
			'export const service = { name: "s", path: "backend" };',
			'export const modulePaths = ["backend/src/modules/Order", "backend/src/modules/Stock"];',
			'export const modules = { kind: "layer", name: "modules", mayImport: [] };',
			'export const web = { kind: "client", name: "web", path: "web", layer: "modules", form: "spa" };',
			'export const main = { kind: "store", name: "main", engine: "postgres" };',
			"",
		].join("\n"),
		[ORDER]:
			'export const order = { kind: "module", name: "Order", path: "backend/src/modules/Order", layer: "modules", pages: ["Home"], tables: ["orders"] };\n',
		[ENTITIES]:
			'export const orderEntity = { kind: "entity", name: "Order", module: "Order", history: true, tables: ["orders"] };\n',
		[SURFACES]:
			'export const place = { kind: "surface", name: "place", module: "Order", wraps: [] };\n',
		[STOCK]:
			'export const stock = { kind: "module", name: "Stock", path: "backend/src/modules/Stock", layer: "modules", pages: [], tables: ["stock"] };\n',
		"backend/src/modules/Order/pages.ts":
			'export const home = { kind: "page", name: "Home", client: "web", reads: [], tools: [] };\n',
	};

	function service(plant?: { file: string; from: string; to: string }): string {
		const dir = mkdtempSync(join(tmpdir(), "psytogen-names-"));
		roots.push(dir);
		for (const [path, text] of Object.entries(CLEAN)) {
			let written = text;
			if (plant !== undefined && path === plant.file) {
				if (plant.from === "") written = `${text}${plant.to}\n`;
				else {
					expect(text.split(plant.from)).toHaveLength(2);
					written = text.replace(plant.from, plant.to);
				}
			}
			mkdirSync(dirname(join(dir, path)), { recursive: true });
			writeFileSync(join(dir, path), written);
		}
		return dir;
	}

	test("the clean service extracts, and its manifest parses", async () => {
		const { manifest } = await extract(service(), { service: "backend" });
		expect(manifest.modules.map((m) => m.name)).toEqual(["Order", "Stock"]);
	});

	test.each([
		[
			"a layer's mayImport naming no layer",
			DECLARATION,
			"mayImport: []",
			'mayImport: ["modulez"]',
			'backend/psytogen.ts: layer "modules": mayImport[0]: "modulez" names no layer',
		],
		[
			"a module's imports, read from the code, stated",
			ORDER,
			'pages: ["Home"]',
			'\n\timports: ["Stok"],\n\tpages: ["Home"]',
			'backend/src/modules/Order/module.ts: module "Order": imports is read from the code, never declared; remove it',
		],
		[
			"a module's pages naming no page",
			ORDER,
			'pages: ["Home"]',
			'pages: ["Checkout"]',
			'backend/src/modules/Order/module.ts: module "Order": pages[0]: "Checkout" names no page',
		],
		[
			"a table declared as a plain value",
			DECLARATION,
			"",
			'export const orders = { kind: "table", name: "orders", store: "main", derived: false, relations: [] };',
			'backend/psytogen.ts: export "orders": kind "table" is no kind a declaration file declares; the kinds are layer, module, entity, surface, page, client, store, readmodel, flow, eval',
		],
		[
			"a surface's writes, read from its handler, stated",
			SURFACES,
			"wraps: []",
			'writes: ["Order"], wraps: []',
			'backend/src/modules/Order/surfaces.ts: surface "place": writes is read from the code, never declared; remove it',
		],
		[
			"a module declared in psytogen.ts stating its imports",
			DECLARATION,
			"",
			'export const loose = {\n\tkind: "module",\n\tname: "Loose",\n\tpath: "backend/src/modules/Loose",\n\tlayer: "modules",\n\timports: ["Nowhere"],\n\tpages: [],\n\ttables: [],\n};',
			'backend/psytogen.ts: module "Loose": imports is read from the code, never declared; remove it',
		],
		[
			"an unmanaged key but modules and files",
			DECLARATION,
			"",
			'export const unmanaged = { modules: [], files: [], tables: ["orders"] };',
			'psytogen.ts: "unmanaged" must be { modules: { name; path; layer?: string }[]; files: string[] }',
		],
		[
			"a second module of one name, at another path",
			DECLARATION,
			"",
			'export const orderAgain = { kind: "module", name: "Order", path: "backend/src/modules/Order2", layer: "modules", pages: [], tables: [] };',
			'backend/psytogen.ts: module "Order": name: duplicate module name "Order"',
		],
		[
			"a second client of one name",
			DECLARATION,
			"",
			'export const webAgain = { kind: "client", name: "web", path: "web2", layer: "modules", form: "spa" };',
			'backend/psytogen.ts: client "web": name: duplicate client name "web"',
		],
		[
			"a second store of one name",
			DECLARATION,
			"",
			'export const mainAgain = { kind: "store", name: "main", engine: "postgres" };',
			'backend/psytogen.ts: store "main": name: duplicate store name "main"',
		],
		[
			"a client's layer naming no layer",
			DECLARATION,
			'path: "web", layer: "modules"',
			'path: "web", layer: "nope"',
			'backend/psytogen.ts: client "web": layer: "nope" names no layer',
		],
		[
			"a module's layer naming no layer",
			ORDER,
			'layer: "modules"',
			'layer: "nope"',
			'backend/src/modules/Order/module.ts: module "Order": layer: "nope" names no layer',
		],
		[
			"an unmanaged module's layer naming no layer",
			DECLARATION,
			"",
			'export const unmanaged = { modules: [{ name: "Legacy", path: "backend/src/legacy", layer: "nope" }], files: [] };',
			'backend/psytogen.ts: unmanaged.modules[0].layer: "nope" names no layer',
		],
	])(
		"the extractor refuses %s with one line naming its file",
		async (_, file, from, to, line) => {
			const error = await extract(service({ file, from, to }), {
				service: "backend",
			}).then(
				() => undefined,
				(e: Error) => e.message,
			);
			expect(error).toBe(line);
		},
	);
});

describe("a declared value of an unknown kind is refused", () => {
	let root: string | undefined;
	afterEach(() => {
		if (root !== undefined) rmSync(root, { recursive: true, force: true });
		root = undefined;
	});

	test("a server psytogen.ts exporting { kind: tempate, … } is refused: one line naming the file, the export and the kinds", async () => {
		root = mkdtempSync(join(tmpdir(), "psytogen-extract-unknown-kind-"));
		mkdirSync(join(root, "backend"), { recursive: true });
		writeFileSync(
			join(root, "backend", "psytogen.ts"),
			[
				'export const service = { name: "s", path: "backend" };',
				'export const core = { kind: "layer", name: "core", mayImport: [] };',
				'export const receipt = { kind: "tempate", name: "receipt", module: "Books", renders: "email" };',
				"",
			].join("\n"),
		);
		const error = await extract(root, { service: "backend" }).then(
			() => undefined,
			(e: Error) => e.message,
		);
		expect(error).toBe(
			'backend/psytogen.ts: export "receipt": kind "tempate" is no kind a declaration file declares; the kinds are layer, module, entity, surface, page, client, store, readmodel, flow, eval',
		);
	});
});

describe("templates", () => {
	const roots: string[] = [];
	afterEach(() => {
		for (const each of roots.splice(0)) {
			rmSync(each, { recursive: true, force: true });
		}
	});

	const TEMPLATES = fileURLToPath(
		new URL("../fixtures/templates/", import.meta.url),
	);
	const MAIL = "backend/src/modules/Mail/module.ts";

	function copy(from: string, to: string): string {
		const dir = mkdtempSync(join(tmpdir(), "psytogen-extract-templates-"));
		roots.push(dir);
		cpSync(TEMPLATES, dir, { recursive: true });
		const text = readFileSync(join(dir, MAIL), "utf8");
		expect(text.split(from)).toHaveLength(2);
		writeFileSync(join(dir, MAIL), text.replace(from, to));
		return dir;
	}

	async function refusal(dir: string): Promise<string | undefined> {
		return extract(dir, { service: "backend" }).then(
			() => undefined,
			(e: Error) => e.message,
		);
	}

	test("no template is declared; the manifest parses", async () => {
		const plain = await extract(TEMPLATES, { service: "backend" });
		const [mail] = plain.manifest.modules;
		expect("templates" in (mail ?? {})).toBe(false);
	});

	test.each([
		[
			"a template declared, which its directory is",
			"\ttables: [],\n};",
			'\ttables: [],\n};\nexport const receipt = { kind: "template", name: "receipt", module: "Mail" };',
			`export "receipt": kind "template" is no kind a declaration file declares; the kinds are ${"layer, module, entity, surface, page, client, store, readmodel, flow, eval"}`,
		],
	])(
		"%s is refused: one line naming Mail's module.ts",
		async (_what, from, to, line) => {
			expect(await refusal(copy(from, to))).toBe(`${MAIL}: ${line}`);
		},
	);
});

describe("ports", () => {
	const roots: string[] = [];
	afterEach(() => {
		for (const each of roots.splice(0)) {
			rmSync(each, { recursive: true, force: true });
		}
	});

	function write(files: Record<string, string>): string {
		const dir = mkdtempSync(join(tmpdir(), "psytogen-extract-ports-"));
		for (const [path, text] of Object.entries(files)) {
			mkdirSync(dirname(join(dir, path)), { recursive: true });
			writeFileSync(join(dir, path), text);
		}
		roots.push(dir);
		return dir;
	}

	const declaration = `export const service = { name: "s" };\nexport const modulePaths = ["a", "b"];\nexport const core = { kind: "layer", name: "core", mayImport: [] };\n`;
	const module = (name: string, path: string) =>
		`export const m = { kind: "module", name: "${name}", path: "${path}", layer: "core", pages: [], tables: [] };\n`;
	const port = (name: string, module: string, rest = "") =>
		`{ kind: "port", name: "${name}", module: "${module}", contract: "${name.toLowerCase()}Contract"${rest} }`;

	test("a port, a command and an artifact are never declared: ports.ts is no convention name and is never imported, and a convention file's export of { kind: port }, { kind: command } or { kind: artifact } is refused in one line naming the kinds", async () => {
		const ignored = write({
			"psytogen.ts": declaration,
			"a/module.ts": module("A", "a"),
			"a/ports.ts": `export const payments = ${port("Payments", "A")};\nthrow new Error("imported");\n`,
		});
		const { manifest } = await extract(ignored);
		expect("ports" in (manifest.modules[0] ?? {})).toBe(false);
		const declared = write({
			"psytogen.ts": declaration,
			"a/module.ts": module("A", "a"),
			"a/surfaces.ts": `export const payments = ${port("Payments", "A")};\n`,
		});
		const kinds =
			"is no kind a declaration file declares; the kinds are layer, module, entity, surface, page, client, store, readmodel, flow, eval";
		await expect(extract(declared)).rejects.toThrow(
			`a/surfaces.ts: export "payments": kind "port" ${kinds}`,
		);
		for (const [kind, rest] of [
			["command", "writes: []"],
			["artifact", 'form: "data"'],
		]) {
			const stated = write({
				"psytogen.ts": declaration,
				"a/module.ts": `${module("A", "a")}export const dump = { kind: "${kind}", name: "dump", module: "A", ${rest} };\n`,
			});
			await expect(extract(stated)).rejects.toThrow(
				`a/module.ts: export "dump": kind "${kind}" ${kinds}`,
			);
		}
	});
});

describe("a declaration the extractor loads that will not load is named", () => {
	test("a generated layout whose backend/psytogen.ts ends early rejects naming the file relative to the root before the loader's first line, once", async () => {
		const root = mkdtempSync(join(tmpdir(), "psytogen-broken-declaration-"));
		try {
			mkdirSync(join(root, "backend"));
			writeFileSync(
				join(root, "backend", "psytogen.ts"),
				"export const service = {\n",
			);
			let message = "";
			try {
				await extract(root, { service: "backend" });
			} catch (error) {
				message = error instanceof Error ? error.message : String(error);
			}
			expect(message.startsWith("backend/psytogen.ts: ")).toBe(true);
			expect(message.split("\n")).toHaveLength(1);
			expect(message.indexOf("backend/psytogen.ts")).toBe(
				message.lastIndexOf("backend/psytogen.ts"),
			);
		} finally {
			rmSync(root, { recursive: true, force: true });
		}
	});
});

describe("a declaration's name is a string", () => {
	let root: string | undefined;
	afterEach(() => {
		if (root !== undefined) rmSync(root, { recursive: true, force: true });
		root = undefined;
	});

	const declaration = (extra = "") =>
		[
			'export const service = { name: "s" };',
			'export const modulePaths = ["a"];',
			'export const core = { kind: "layer", name: "core", mayImport: [] };',
			'export const web = { kind: "client", name: "web", path: "web", layer: "core", form: "spa" };',
			extra,
		].join("\n");
	const moduleA =
		'export const m = { kind: "module", name: "A", path: "a", layer: "core", pages: [], tables: [] };\n';

	test.each([
		[
			"a surface's name: 5",
			"a/surfaces.ts",
			'{ kind: "surface", name: 5, module: "A", wraps: [] }',
			"a/surfaces.ts: surface: name must be a string that is not empty, found 5",
		],
		[
			"a page's name: 5",
			"a/pages.ts",
			'{ kind: "page", name: 5, client: "web", reads: [], tools: [] }',
			"a/pages.ts: page: name must be a string that is not empty, found 5",
		],
		[
			"an entity's name: 5",
			"a/entities.ts",
			'{ kind: "entity", name: 5, module: "A", history: true, tables: [] }',
			"a/entities.ts: entity: name must be a string that is not empty, found 5",
		],
		[
			"a module's name: 5",
			"a/module.ts",
			'{ kind: "module", name: 5, path: "a", layer: "core", pages: [], tables: [] }',
			"a/module.ts: module: name must be a string that is not empty, found 5",
		],
		[
			"a surface's module that is empty",
			"a/surfaces.ts",
			'{ kind: "surface", name: "GET /x", module: "", wraps: [] }',
			'a/surfaces.ts: surface: module must be a string that is not empty, found ""',
		],
		[
			"a page's client that is no string",
			"a/pages.ts",
			'{ kind: "page", name: "/", client: 7, reads: [], tools: [] }',
			"a/pages.ts: page: client must be a string that is not empty, found 7",
		],
		[
			"a read model's name: null",
			"a/readModels.ts",
			'{ kind: "readmodel", name: null, module: "A", from: [], kept: ["inline"], tables: [] }',
			"a/readModels.ts: read model: name must be a string that is not empty, found null",
		],
		[
			"an eval's empty name",
			"a/evals.ts",
			'{ kind: "eval", name: "", module: "A", flow: "A.x" }',
			'a/evals.ts: eval: name must be a string that is not empty, found ""',
		],
	])(
		"%s is refused at extraction: one line naming the file, the kind and the value as JSON",
		async (_, file, value, message) => {
			root = mkdtempSync(join(tmpdir(), "psytogen-extract-named-"));
			const files: Record<string, string> = {
				"psytogen.ts": declaration(),
				"a/module.ts": moduleA,
				[file]: `export const x = ${value};\n`,
			};
			for (const [path, text] of Object.entries(files)) {
				mkdirSync(dirname(join(root, path)), { recursive: true });
				writeFileSync(join(root, path), text);
			}
			const error = await extract(root).then(
				() => undefined,
				(e: Error) => e.message,
			);
			expect(error).toBe(message);
		},
	);

	test("a layer, a client and a store in psytogen.ts are held the same: a name absent reads undefined", async () => {
		for (const [extra, message] of [
			[
				'export const bad = { kind: "layer", name: 5, mayImport: [] };',
				"psytogen.ts: layer: name must be a string that is not empty, found 5",
			],
			[
				'export const bad = { kind: "client", name: "", path: "x", layer: "core", form: "spa" };',
				'psytogen.ts: client: name must be a string that is not empty, found ""',
			],
			[
				'export const bad = { kind: "store", engine: "postgres" };',
				"psytogen.ts: store: name must be a string that is not empty, found undefined",
			],
		] as const) {
			root = mkdtempSync(join(tmpdir(), "psytogen-extract-named-"));
			mkdirSync(join(root, "a"), { recursive: true });
			writeFileSync(join(root, "psytogen.ts"), declaration(extra));
			writeFileSync(join(root, "a/module.ts"), moduleA);
			const error = await extract(root).then(
				() => undefined,
				(e: Error) => e.message,
			);
			expect(error).toBe(message);
			rmSync(root, { recursive: true, force: true });
			root = undefined;
		}
	});
});
