import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, posix } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, test } from "vitest";
import { extract } from "../extract.js";
import type { Manifest, ManifestModule } from "../manifest.js";
import { readTree } from "../tree.js";
import { readCommandRegistry } from "./command-registry.js";
import type { Reading } from "./unit.js";

const FIXTURE = fileURLToPath(
	new URL("../../fixtures/commands/", import.meta.url),
);

function module(): ManifestModule {
	return {
		kind: "module",
		name: "m",
		path: "m",
		layer: "core",
		pages: [],
		tables: [],
		entities: [],
		surfaces: [],
	};
}

function manifest(): Manifest {
	return {
		version: 3,
		service: { name: "s", path: "" },
		layers: [{ kind: "layer", name: "core", mayImport: [] }],
		clients: [],
		stores: [],
		modules: [module()],
		unmanaged: { modules: [], files: [] },
	};
}

function read(
	files: Readonly<Record<string, string>>,
	options: {
		packages?: string[];
		workspace?: Readonly<Record<string, string>>;
	} = {},
): Reading {
	const root = mkdtempSync(join(tmpdir(), "psytogen-command-registry-"));
	try {
		for (const [path, text] of Object.entries(files)) {
			mkdirSync(dirname(join(root, path)), { recursive: true });
			writeFileSync(join(root, path), text);
		}
		return readCommandRegistry({
			root,
			service: "",
			tree: readTree(root, {
				include: ["**/*.ts"],
				...(options.workspace === undefined
					? {}
					: { packages: options.workspace }),
			}),
			manifest: manifest(),
			options: {
				packages: options.packages ?? Object.keys(options.workspace ?? {}),
			},
		}).reading;
	} finally {
		rmSync(root, { recursive: true, force: true });
	}
}

const ONE = `import { go } from "../run.ts";\n\nexport const COMMANDS = [{ name: "go", run: go }];\n`;

const ENV_FILE = "src/providers/env/env.ts";

const envSpecifier = (from: string): string => {
	const rel = posix.relative(posix.dirname(from), ENV_FILE);
	return rel.startsWith(".") ? rel : `./${rel}`;
};

const envImport = (from: string, names: readonly string[]): string =>
	`import { ${names.join(", ")} } from "${envSpecifier(from)}";\n`;

const envProvider = (names: readonly string[]): string =>
	names
		.map((name) => `export const ${name} = Config.String("${name}");\n`)
		.join("");

function goWith(run: string, more: Readonly<Record<string, string>> = {}) {
	const reading = read({
		"m/commands/index.ts": ONE,
		"m/run.ts": run,
		...more,
	});
	return { command: reading.commands?.[0], unresolved: reading.unresolved };
}

describe("the fixture commands", () => {
	test("five entries sighted at the registry, sorted by name, each its needs as read, and no line", async () => {
		const { manifest } = await extract(FIXTURE);
		const reading = readCommandRegistry({
			root: FIXTURE,
			service: "",
			tree: readTree(FIXTURE, { include: ["src/**/*.ts"] }),
			manifest,
			options: { packages: [] },
		}).reading;
		const file = "src/ops/commands/index.ts";
		expect(reading.commands).toEqual([
			{ kind: "command", name: "copy", file, needs: [] },
			{ kind: "command", name: "dump", file, needs: ["DUMP_URL", "TOKEN"] },
			{ kind: "command", name: "report.write", file, needs: ["REPORT_DIR"] },
			{ kind: "command", name: "serve", file, needs: [] },
			{ kind: "command", name: "stray", file, needs: [] },
		]);
		expect(reading.unresolved).toEqual([]);
		expect([reading.sightings, reading.pages, reading.writes]).toEqual([
			[],
			[],
			[],
		]);
	});
});

describe("the registry's forms read", () => {
	test.each([
		[
			"object literals: an arrow, a method and a template name",
			'export const COMMANDS = [\n\t{ name: "a", run: () => 0 },\n\t{ name: `b`, run() {\n\t\treturn 0;\n\t} },\n];\n',
			{},
			[
				["a", []],
				["b", []],
			],
		],
		[
			"as const",
			`import { go } from "../run.ts";\nexport const COMMANDS = [{ name: "a", run: go }] as const;\n`,
			{
				"m/run.ts": `${envImport("m/run.ts", ["A"])}export function go() {\n\treturn A;\n}\n`,
				[ENV_FILE]: envProvider(["A"]),
			},
			[["a", ["A"]]],
		],
		[
			"satisfies",
			`import { go } from "../run.ts";\nexport const COMMANDS = [{ name: "a", run: go }] satisfies readonly Entry[];\n`,
			{
				"m/run.ts": `${envImport("m/run.ts", ["A"])}export const go = () => A;\n`,
				[ENV_FILE]: envProvider(["A"]),
			},
			[["a", ["A"]]],
		],
		[
			"an identifier through a named relative import, aliased, to an annotated export const, the command's file that const's",
			`import { command as alpha } from "../alpha.ts";\nexport const COMMANDS: readonly Entry[] = [alpha];\n`,
			{
				"m/alpha.ts": `${envImport("m/alpha.ts", ["X"])}export const command: Entry = { name: "alpha", run: (io) => X };\n`,
				[ENV_FILE]: envProvider(["X"]),
			},
			[["alpha", ["X"]]],
		],
	])("%s", (_what, registry, more, expected) => {
		const reading = read({ "m/commands/index.ts": registry, ...more });
		expect(reading.commands?.map((c) => [c.name, c.needs])).toEqual(expected);
		expect(reading.commands?.map((c) => c.file)).toEqual(
			expected.map(([name]) =>
				name === "alpha" ? "m/alpha.ts" : "m/commands/index.ts",
			),
		);
		expect(reading.unresolved).toEqual([]);
	});
});

describe("a registry leaving its form is one command line for the file, at its first place", () => {
	const RUN = { "m/run.ts": "export function go() {\n\treturn 0;\n}\n" };
	test.each([
		[
			"COMMANDS from a call",
			"export const COMMANDS = make();\n",
			"export const COMMANDS = make();",
			[],
		],
		[
			"COMMANDS by let",
			"export let COMMANDS = [];\n",
			"export let COMMANDS = [];",
			[],
		],
		[
			"COMMANDS in an export list",
			"const COMMANDS = [];\nexport { COMMANDS };\n",
			"export { COMMANDS };",
			[],
		],
		[
			"COMMANDS exported by no name, its default: the file's first statement",
			"const COMMANDS = [{ name: 'a', run: () => 0 }];\nexport default COMMANDS;\n",
			"const COMMANDS = [{ name: 'a', run: () => 0 }];",
			[],
		],
		[
			"a spread, then a call element",
			"export const COMMANDS = [...MORE, make()];\n",
			"...MORE",
			[],
		],
		[
			"a variable name, then a name an earlier entry gives, then a member run: the first entry not sighted, the third sighted with no needs",
			`import { go } from "../run.ts";\nimport * as ops from "../run.ts";\nconst N = "a";\nexport const COMMANDS = [{ name: N, run: go }, { name: "b", run: go }, { name: "b", run: go }, { name: "c", run: ops.go }];\n`,
			"name: N",
			[
				["b", []],
				["c", undefined],
			],
		],
	])("%s", (_what, registry, line, sighted) => {
		const reading = read({ "m/commands/index.ts": registry, ...RUN });
		expect(reading.unresolved).toEqual([
			{
				file: "m/commands/index.ts",
				text: `the command registry: ${line}`,
				form: "command",
			},
		]);
		expect((reading.commands ?? []).map((c) => [c.name, c.needs])).toEqual(
			sighted,
		);
	});
});

describe("the service a command offers", () => {
	const SERVICE = (name: string) =>
		[
			'import { service } from "@psytogen/flow";',
			`export const ${name} = service({ name: "${name}", run: () => undefined });`,
			"",
		].join("\n");

	test("a run giving runService a name bound to a service offers it, by its name and file, through a helper its walk follows too; a run offering none, two, or one given through a local carries no offers", () => {
		const offering = goWith(
			[
				'import { runService } from "@psytogen/flow";',
				'import { perform } from "./perform.ts";',
				'import { list as listing } from "./services/list.ts";',
				"export const go = (io) => perform(io, listing, (input, calling, store) => runService(listing, input, calling, store));",
				"",
			].join("\n"),
			{
				"m/perform.ts":
					"export const perform = (io, svc, run) => run(io.args, {}, undefined);\n",
				"m/services/list.ts": SERVICE("list"),
			},
		);
		expect(offering.command?.offers).toEqual({
			name: "list",
			file: "m/services/list.ts",
		});
		const helped = goWith(
			[
				'import { helper } from "./helper.ts";',
				"export const go = (io) => helper(io);",
				"",
			].join("\n"),
			{
				"m/helper.ts": [
					'import { runService } from "@psytogen/flow";',
					'import { list } from "./services/list.ts";',
					"export const helper = (io) => runService(list, io.args, {}, undefined);",
					"",
				].join("\n"),
				"m/services/list.ts": SERVICE("list"),
			},
		);
		expect(helped.command?.offers).toEqual({
			name: "list",
			file: "m/services/list.ts",
		});
		const none = goWith("export const go = (io) => 0;\n");
		expect(none.command).toEqual({
			kind: "command",
			name: "go",
			file: "m/commands/index.ts",
			needs: [],
		});
		const two = goWith(
			[
				'import { runService } from "@psytogen/flow";',
				'import { list } from "./services/list.ts";',
				'import { get } from "./services/get.ts";',
				"export const go = (io) => [runService(list, {}, {}, undefined), runService(get, {}, {}, undefined)];",
				"",
			].join("\n"),
			{
				"m/services/list.ts": SERVICE("list"),
				"m/services/get.ts": SERVICE("get"),
			},
		);
		expect(two.command?.offers).toBeUndefined();
		const local = goWith(
			[
				'import { runService } from "@psytogen/flow";',
				'import { list } from "./services/list.ts";',
				"export const go = (io) => { const svc = list; return runService(svc, {}, {}, undefined); };",
				"",
			].join("\n"),
			{ "m/services/list.ts": SERVICE("list") },
		);
		expect(local.command?.offers).toBeUndefined();
	});

	test("a run whose walk also calls runService given no service's name (a call's answer, or a parameter of a function it calls) offers none", () => {
		const answered = goWith(
			[
				'import { runService } from "@psytogen/flow";',
				'import { list } from "./services/list.ts";',
				'import { get } from "./services/get.ts";',
				"const pick = () => get;",
				"export const go = (io) => [runService(list, {}, {}, undefined), runService(pick(), {}, {}, undefined)];",
				"",
			].join("\n"),
			{
				"m/services/list.ts": SERVICE("list"),
				"m/services/get.ts": SERVICE("get"),
			},
		);
		expect(answered.command?.offers).toBeUndefined();
		const adapted = goWith(
			[
				'import { runService } from "@psytogen/flow";',
				'import { list } from "./services/list.ts";',
				'import { get } from "./services/get.ts";',
				"const runVia = (svc) => runService(svc, {}, {}, undefined);",
				"export const go = (io) => [runVia(get), runService(list, {}, {}, undefined)];",
				"",
			].join("\n"),
			{
				"m/services/list.ts": SERVICE("list"),
				"m/services/get.ts": SERVICE("get"),
			},
		);
		expect(adapted.command?.offers).toBeUndefined();
	});
});

describe("the walk (the flow walk's rules)", () => {
	test("a same-file declaration and a relative import through a named re-export are followed, each once", () => {
		const reading = read({
			"m/commands/index.ts": ONE,
			"m/run.ts": `${envImport("m/run.ts", ["A"])}import { other } from "./again.ts";\n\nfunction helper() {\n\treturn A;\n}\n\nexport function go() {\n\thelper();\n\thelper();\n\treturn other();\n}\n`,
			"m/again.ts": 'export { other } from "./deep.ts";\n',
			"m/deep.ts": `${envImport("m/deep.ts", ["B"])}export function other() {\n\treturn B;\n}\n`,
			[ENV_FILE]: envProvider(["A", "B"]),
		});
		expect(reading.commands?.[0]?.needs).toEqual(["A", "B"]);
		expect(reading.unresolved).toEqual([]);
	});

	test("a default import's stop is one line of unread text, the walk's form; the command sighted with what was read before it", () => {
		const reading = read({
			"m/commands/index.ts": ONE,
			"m/run.ts": `${envImport("m/run.ts", ["A"])}import thing from "./thing.ts";\n\nexport function go() {\n\tthing();\n\treturn A;\n}\n`,
			"m/thing.ts": "export default function thing() {}\n",
			[ENV_FILE]: envProvider(["A"]),
		});
		expect(reading.commands?.[0]?.needs).toEqual(["A"]);
		expect(reading.unresolved).toEqual([
			{
				file: "m/run.ts",
				text: "the walk stops, a default import of ./thing.ts: thing()",
			},
		]);
	});

	test("a workspace package's name is one line of unread text; @psytogen/flow's, a third-party package's and Node's end the walk silently", () => {
		const reading = read(
			{
				"m/commands/index.ts": ONE,
				"m/run.ts":
					'import { readFileSync } from "node:fs";\nimport { a } from "@acme/lib";\nimport { b } from "@psytogen/flow";\nimport { c } from "zod";\n\nexport function go() {\n\ta();\n\tb();\n\tc();\n\treturn readFileSync("x");\n}\n',
			},
			{ packages: ["@acme/lib", "@psytogen/flow"] },
		);
		expect(reading.commands?.[0]?.needs).toEqual([]);
		expect(reading.unresolved).toEqual([
			{
				file: "m/run.ts",
				text: "the walk stops, the workspace package @acme/lib: a()",
			},
		]);
	});

	test("a local named as a top-level function of its file is that local, read where it stands: never followed, so the command's needs are what the local reads", () => {
		const reading = read({
			"m/commands/index.ts": ONE,
			"m/run.ts":
				'import { spawn } from "node:child_process";\n\nfunction serve() {\n\treturn spawn("node", ["x"]);\n}\n\nexport function go() {\n\tconst serve = () => 0;\n\treturn serve();\n}\n',
		});
		expect(reading.commands?.[0]?.needs).toEqual([]);
		expect(reading.unresolved).toEqual([]);
	});

	test("a local named as an import is that local: a parameter named as a default import is no stop, and a const named as a named import is not followed", () => {
		const reading = read({
			"m/commands/index.ts": ONE,
			"m/run.ts": `${envImport("m/run.ts", ["A"])}import thing from "./thing.ts";\nimport { serve } from "./serve.ts";\n\nexport function go(thing) {\n\tconst serve = () => A;\n\tthing();\n\treturn serve();\n}\n`,
			"m/thing.ts": "export default function thing() {}\n",
			[ENV_FILE]: envProvider(["A"]),
			"m/serve.ts":
				'import { spawn } from "node:child_process";\n\nexport function serve() {\n\treturn spawn("node", ["x"]);\n}\n',
		});
		expect(reading.commands?.[0]?.needs).toEqual(["A"]);
		expect(reading.unresolved).toEqual([]);
	});
});

describe("a workspace package's entry point is followed into its source", () => {
	const LIB = {
		"lib/package.json": JSON.stringify({
			name: "@acme/lib",
			exports: {
				".": { types: "./dist/index.d.ts", default: "./dist/index.js" },
				"./extra": "./src/extra.ts",
			},
		}),
		"lib/tsconfig.json":
			'{\n\t// the package\'s own build\n\t"compilerOptions": { "rootDir": "src", "outDir": "dist" }\n}\n',
		"lib/src/index.ts": 'export { key } from "./key.js";\n',
		"lib/src/key.ts": `${envImport("lib/src/key.ts", ["LIB_KEY"])}export function key() {\n\treturn LIB_KEY;\n}\n`,
		"lib/src/extra.ts": `${envImport("lib/src/extra.ts", ["EXTRA"])}export const extra = () => EXTRA;\n`,
		"lib/src/deep.ts": `${envImport("lib/src/deep.ts", ["DEEP"])}export const deep = () => DEEP;\n`,
		"bare/package.json": JSON.stringify({ name: "@acme/bare" }),
		[ENV_FILE]: envProvider(["LIB_KEY", "EXTRA", "DEEP"]),
	};
	const WORKSPACE = { "@acme/bare": "bare", "@acme/lib": "lib" };
	const stop = (pkg: string, text: string) => ({
		file: "m/run.ts",
		text: `the walk stops, the workspace package ${pkg}: ${text}`,
	});

	test("a name the entry exports, through its dist target mapped to src and a named re-export, is followed: what it reads is the command's needs, and no line", () => {
		const reading = read(
			{
				...LIB,
				"m/commands/index.ts": ONE,
				"m/run.ts":
					'import { key } from "@acme/lib";\n\nexport function go() {\n\treturn key();\n}\n',
			},
			{ workspace: WORKSPACE },
		);
		expect(reading.commands?.[0]?.needs).toEqual(["LIB_KEY"]);
		expect(reading.unresolved).toEqual([]);
	});

	test("a subpath entry is followed by its key; a subpath the map lacks, a namespace, default or type-only import of the package, and a package with no exports each stay the stop", () => {
		const reading = read(
			{
				...LIB,
				"m/commands/index.ts": ONE,
				"m/run.ts": [
					'import { b } from "@acme/bare";',
					'import * as lib from "@acme/lib";',
					'import whole from "@acme/lib";',
					'import { type key } from "@acme/lib";',
					'import { extra } from "@acme/lib/extra";',
					'import { deep } from "@acme/lib/src/deep.ts";',
					"",
					"export function go() {",
					"\textra();",
					"\tdeep();",
					"\tlib.key();",
					"\twhole();",
					"\tkey();",
					"\tb();",
					"}",
					"",
				].join("\n"),
			},
			{ workspace: WORKSPACE },
		);
		expect(reading.commands?.[0]?.needs).toEqual(["EXTRA"]);
		expect(reading.unresolved).toEqual([
			stop("@acme/bare", "b()"),
			stop("@acme/lib/src/deep.ts", "deep()"),
			stop("@acme/lib", "key()"),
			stop("@acme/lib", "lib.key()"),
			stop("@acme/lib", "whole()"),
		]);
	});

	test("an entry whose file Node may not run stays the stop: a condition beside types, import and default, a types target naming another file than its runtime one, or default before import naming another file than import; types and import naming one file is followed", () => {
		const reading = read(
			{
				"cond/package.json": JSON.stringify({
					name: "@acme/cond",
					exports: {
						"./node": { node: "./src/node.ts", default: "./src/browser.ts" },
						"./split": { types: "./src/types.ts", default: "./src/split.ts" },
						"./same": { types: "./src/same.ts", import: "./src/same.ts" },
						"./order": { default: "./src/def.ts", import: "./src/imp.ts" },
					},
				}),
				"cond/src/node.ts": `${envImport("cond/src/node.ts", ["NODE_SIDE"])}export const n = () => NODE_SIDE;\n`,
				"cond/src/browser.ts": `${envImport("cond/src/browser.ts", ["BROWSER"])}export const n = () => BROWSER;\n`,
				"cond/src/types.ts": `${envImport("cond/src/types.ts", ["TYPES"])}export const s = () => TYPES;\n`,
				"cond/src/split.ts": `${envImport("cond/src/split.ts", ["SPLIT"])}export const s = () => SPLIT;\n`,
				"cond/src/same.ts": `${envImport("cond/src/same.ts", ["SAME"])}export const same = () => SAME;\n`,
				"cond/src/def.ts": `${envImport("cond/src/def.ts", ["DEF"])}export const o = () => DEF;\n`,
				"cond/src/imp.ts": `${envImport("cond/src/imp.ts", ["IMP"])}export const o = () => IMP;\n`,
				[ENV_FILE]: envProvider([
					"NODE_SIDE",
					"BROWSER",
					"TYPES",
					"SPLIT",
					"SAME",
					"DEF",
					"IMP",
				]),
				"m/commands/index.ts": ONE,
				"m/run.ts": [
					'import { n } from "@acme/cond/node";',
					'import { o } from "@acme/cond/order";',
					'import { same } from "@acme/cond/same";',
					'import { s } from "@acme/cond/split";',
					"",
					"export function go() {",
					"\tn();",
					"\ts();",
					"\tsame();",
					"\to();",
					"}",
					"",
				].join("\n"),
			},
			{ workspace: { "@acme/cond": "cond" } },
		);
		expect(reading.commands?.[0]?.needs).toEqual(["SAME"]);
		expect(reading.unresolved).toEqual([
			stop("@acme/cond/node", "n()"),
			stop("@acme/cond/order", "o()"),
			stop("@acme/cond/split", "s()"),
		]);
	});

	test("a name a file gives only through a relative export * is followed into the one file that gives it; default, a name two stars give and a star cycle stay the stop", () => {
		const reading = read({
			"m/commands/index.ts": ONE,
			"m/hub.ts": [
				'export * from "./a.ts";',
				'export * from "./b.ts";',
				'export * from "./loop1.ts";',
				"",
			].join("\n"),
			"m/a.ts": [
				envImport("m/a.ts", ["STAR", "TWICE_A", "DEFAULT_A"]).replace(
					/\n$/,
					"",
				),
				"export const viaStar = () => STAR;",
				"export const twice = () => TWICE_A;",
				"export default function fallback() {",
				"\treturn DEFAULT_A;",
				"}",
				"",
			].join("\n"),
			"m/b.ts": `${envImport("m/b.ts", ["TWICE_B"])}export const twice = () => TWICE_B;\n`,
			[ENV_FILE]: envProvider(["STAR", "TWICE_A", "TWICE_B", "DEFAULT_A"]),
			"m/loop1.ts": 'export * from "./loop2.ts";\n',
			"m/loop2.ts": 'export * from "./loop1.ts";\n',
			"m/run.ts": [
				'import { default as d, loop, twice, viaStar } from "./hub.ts";',
				"",
				"export function go() {",
				"\tviaStar();",
				"\ttwice();",
				"\tloop();",
				"\td();",
				"}",
				"",
			].join("\n"),
		});
		expect(reading.commands?.[0]?.needs).toEqual(["STAR"]);
		const missing = (name: string, text: string) => ({
			file: "m/run.ts",
			text: `the walk stops, ${name} is not declared in m/hub.ts: ${text}`,
		});
		expect(reading.unresolved).toEqual([
			missing("default", "d()"),
			missing("loop", "loop()"),
			missing("twice", "twice()"),
		]);
	});
});
