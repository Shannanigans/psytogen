import {
	mkdirSync,
	mkdtempSync,
	readdirSync,
	readFileSync,
	rmSync,
	writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, test, vi } from "vitest";
import { addEntity } from "./add-entity.js";
import { addModule, moduleFiles, moduleNameProblem } from "./add-module.js";
import { addService } from "./add-service.js";
import { addTable } from "./add-table.js";
import { newProject } from "./new-project.js";

vi.setConfig({ testTimeout: 30_000 });

const made: string[] = [];
afterEach(() => {
	for (const dir of made.splice(0)) {
		rmSync(dir, { recursive: true, force: true });
	}
});

const fixture = (file: string): string[] =>
	readFileSync(
		new URL(`../fixtures/add-module/${file}`, import.meta.url),
		"utf8",
	)
		.trimEnd()
		.split("\n");

const EXPECTED_FILES = fixture("expected-files.txt");
const ORDER_LINES = fixture("expected-lines.txt");
const ORDER_LINE_LINES = fixture("expected-lines-OrderLine.txt");

const PSYTOGEN = "backend/psytogen.ts";
const COMPOSER = "backend/src/wiring/trpc/appRouter.ts";

function project(auth?: boolean): string {
	const dir = mkdtempSync(join(tmpdir(), "psytogen-add-module-"));
	made.push(dir);
	newProject(dir, {
		name: "demo",
		mapper: "link:/m",
		flow: "link:/f",
		runtime: "link:/r",
		cli: "link:/c",
		...(auth === undefined ? {} : { auth }),
	});
	return dir;
}

const read = (dir: string, path: string) =>
	readFileSync(join(dir, ...path.split("/")), "utf8");

function tree(dir: string): Record<string, string> {
	const out: [string, string][] = [];
	const walk = (prefix: string) => {
		for (const entry of readdirSync(join(dir, prefix), {
			withFileTypes: true,
		})) {
			const path = prefix === "" ? entry.name : `${prefix}/${entry.name}`;
			if (entry.isDirectory()) walk(path);
			else out.push([path, read(dir, path)]);
		}
	};
	walk("");
	out.sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0));
	return Object.fromEntries(out);
}

const imports = (text: string) =>
	text.split("\n").filter((line) => line.startsWith("import "));

describe("addModule on a new project", () => {
	for (const auth of [true, false]) {
		test(`${auth ? "with" : "without"} auth: writes exactly the hand-written file list, and the three lines at their anchors`, () => {
			const dir = project(auth);
			const before = tree(dir);
			const result = addModule(dir, { name: "Order" });
			expect(result.written).toEqual(EXPECTED_FILES);
			expect(result.skipped).toEqual([]);
			const [modulePath, key, importLine] = ORDER_LINES as [
				string,
				string,
				string,
			];
			expect(result.insertions).toEqual([
				{
					file: PSYTOGEN,
					anchor: "modulePaths",
					line: modulePath,
					outcome: "inserted",
				},
				{
					file: COMPOSER,
					anchor: "routers",
					line: key,
					outcome: "inserted",
				},
				{
					file: COMPOSER,
					anchor: "router-imports",
					line: importLine,
					outcome: "inserted",
				},
			]);
			expect(read(dir, PSYTOGEN)).toContain(
				`\n\t${modulePath}\n\t// psytogen:modulePaths\n`,
			);
			expect(read(dir, COMPOSER)).toContain(
				`\n\t${key}\n\t// psytogen:routers\n`,
			);
			expect(imports(read(dir, COMPOSER))).toEqual(
				auth
					? [
							'import { moduleRouter as authRouter } from "../../modules/Auth/router.ts";',
							importLine,
							'import { router } from "../../providers/procedures/trpc.ts";',
						]
					: [
							importLine,
							'import { router } from "../../providers/procedures/trpc.ts";',
						],
			);
			const after = tree(dir);
			for (const [path, text] of Object.entries(before)) {
				if (path === PSYTOGEN) {
					expect(after[path]).toBe(
						text.replace(
							"\t// psytogen:modulePaths\n",
							`\t${modulePath}\n\t// psytogen:modulePaths\n`,
						),
					);
				} else if (path === COMPOSER) {
					const authImport =
						'import { moduleRouter as authRouter } from "../../modules/Auth/router.ts";\n';
					expect(after[path]).toBe(
						(auth
							? text.replace(authImport, `${authImport}${importLine}\n`)
							: `${importLine}\n${text}`
						).replace(
							"\t// psytogen:routers\n",
							`\t${key}\n\t// psytogen:routers\n`,
						),
					);
				} else {
					expect(after[path], path).toBe(text);
				}
			}
		});
	}

	test("the name's lower-cased first character names the key and the import", () => {
		const dir = project();
		const result = addModule(dir, { name: "OrderLine" });
		expect(result.insertions.map((i) => i.line)).toEqual(ORDER_LINE_LINES);
		expect(read(dir, COMPOSER)).toContain("\torderLine: orderLineRouter,\n");
	});

	test("Order, OrderLine, Customer, Item10, Item2 in that order: the imports sorted, the keys and paths in arrival order", () => {
		const dir = project();
		const names = ["Order", "OrderLine", "Customer", "Item10", "Item2"];
		for (const name of names) addModule(dir, { name });
		const lower = (n: string) => `${n[0]?.toLowerCase()}${n.slice(1)}`;
		const importOf = (n: string) =>
			`import { moduleRouter as ${lower(n)}Router } from "../../modules/${n}/router.ts";`;
		expect(imports(read(dir, COMPOSER))).toEqual([
			'import { moduleRouter as authRouter } from "../../modules/Auth/router.ts";',
			importOf("Customer"),
			importOf("Item2"),
			importOf("Item10"),
			importOf("Order"),
			importOf("OrderLine"),
			'import { router } from "../../providers/procedures/trpc.ts";',
		]);
		expect(read(dir, COMPOSER)).toContain(
			`${names.map((n) => `\t${lower(n)}: ${lower(n)}Router,\n`).join("")}\t// psytogen:routers\n`,
		);
		expect(read(dir, PSYTOGEN)).toContain(
			`${names.map((n) => `\t"backend/src/modules/${n}",\n`).join("")}\t// psytogen:modulePaths\n`,
		);
	});

	test("a second addModule of the same name writes nothing and inserts nothing twice", () => {
		const dir = project();
		addModule(dir, { name: "Order" });
		const before = tree(dir);
		const result = addModule(dir, { name: "Order" });
		expect(result.written).toEqual([]);
		expect(result.skipped).toEqual(EXPECTED_FILES);
		expect(result.insertions.map((i) => i.outcome)).toEqual([
			"present",
			"present",
			"present",
		]);
		expect(tree(dir)).toEqual(before);
	});

	test("over a module.ts add module did not write: refused, nothing written (Journal and Auth as new wrote them, one written by hand); one it wrote passes again, a table another command inserted with it", () => {
		for (const name of ["Journal", "Auth"]) {
			const dir = project();
			const before = tree(dir);
			expect(() => addModule(dir, { name })).toThrow(
				`the module "${name}" is refused: backend/src/modules/${name}/module.ts is there, and add module did not write it`,
			);
			expect(tree(dir)).toEqual(before);
		}
		const dir = project();
		const billing = join(dir, "backend", "src", "modules", "Billing");
		mkdirSync(billing, { recursive: true });
		writeFileSync(
			join(billing, "module.ts"),
			'export const declaration = { kind: "module", name: "Billing" };\n',
		);
		const before = tree(dir);
		expect(() => addModule(dir, { name: "Billing" })).toThrow(
			'the module "Billing" is refused: backend/src/modules/Billing/module.ts is there, and add module did not write it',
		);
		expect(tree(dir)).toEqual(before);
		addModule(dir, { name: "Order" });
		const order = join(dir, "backend", "src", "modules", "Order", "module.ts");
		writeFileSync(
			order,
			readFileSync(order, "utf8").replace(
				"\t\t// psytogen:module-tables\n",
				'\t\t"totals",\n\t\t// psytogen:module-tables\n',
			),
		);
		const kept = tree(dir);
		expect(addModule(dir, { name: "Order" }).written).toEqual([]);
		expect(tree(dir)).toEqual(kept);
	});

	test("a module the engineer edited (a page named in pages, a comment added, the composer's key commented, the path list on one line) is add module's own: the same module again writes nothing and loses nothing", () => {
		const dir = project();
		addModule(dir, { name: "Order" });
		const edit = (path: string, from: string, to: string) => {
			const text = read(dir, path);
			expect(text, path).toContain(from);
			writeFileSync(join(dir, ...path.split("/")), text.replace(from, to));
		};
		const declared = "backend/src/modules/Order/module.ts";
		edit(declared, "\tpages: [],\n", '\tpages: ["home"],\n');
		edit(
			declared,
			'import { defineModule } from "@psytogen/mapper/declare";\n',
			'// Mine.\nimport { defineModule } from "@psytogen/mapper/declare";\n',
		);
		edit(
			COMPOSER,
			"\torder: orderRouter,\n",
			"\torder: orderRouter, // mine\n",
		);
		edit(
			PSYTOGEN,
			'\t"backend/src/api/router",\n\t"backend/src/modules/Order",\n',
			'\t"backend/src/api/router", "backend/src/modules/Order",\n',
		);
		const before = tree(dir);
		const again = addModule(dir, { name: "Order" });
		expect(again.written).toEqual([]);
		expect(again.insertions.map((i) => i.outcome)).toEqual([
			"present",
			"present",
			"present",
		]);
		expect(tree(dir)).toEqual(before);
	});

	test("refused, nothing written: a module.ts without its mark (// psytogen:module-tables), and the composer's key with no module.ts (another's)", () => {
		const dir = project();
		addModule(dir, { name: "Order" });
		const declared = join(
			dir,
			"backend",
			"src",
			"modules",
			"Order",
			"module.ts",
		);
		writeFileSync(
			declared,
			readFileSync(declared, "utf8").replace(
				"\t\t// psytogen:module-tables\n",
				"",
			),
		);
		const before = tree(dir);
		expect(() => addModule(dir, { name: "Order" })).toThrow(
			new Error(
				'the module "Order" is refused: backend/src/modules/Order/module.ts is there, and add module did not write it',
			),
		);
		expect(tree(dir)).toEqual(before);
		const other = project();
		const composer = join(other, ...COMPOSER.split("/"));
		writeFileSync(
			composer,
			readFileSync(composer, "utf8").replace(
				"\t// psytogen:routers\n",
				"\torder: router({}),\n\t// psytogen:routers\n",
			),
		);
		const held = tree(other);
		expect(() => addModule(other, { name: "Order" })).toThrow(
			new Error(
				`the module name "Order" is refused: its key "order" is already in ${COMPOSER}, and there is no backend/src/modules/Order/module.ts; add module did not write it`,
			),
		);
		expect(tree(other)).toEqual(held);
	});

	for (const [what, edit] of [
		[
			"without its anchors",
			(text: string) =>
				text
					.replace("// psytogen:routers\n", "")
					.replace("// psytogen:router-imports\n", ""),
		],
		[
			"with each anchor twice",
			(text: string) =>
				text
					.replace(
						"\t// psytogen:routers\n",
						"\t// psytogen:routers\n\t// psytogen:routers\n",
					)
					.replace(
						"// psytogen:router-imports\n",
						"// psytogen:router-imports\n// psytogen:router-imports\n",
					),
		],
	] as const) {
		test(`a composer ${what}: refused, naming both markers, nothing written`, () => {
			const dir = project();
			const path = join(dir, ...COMPOSER.split("/"));
			writeFileSync(path, edit(read(dir, COMPOSER)));
			const before = tree(dir);
			expect(() => addModule(dir, { name: "Order" })).toThrow(
				`add module is refused, nothing written: ${COMPOSER} holds no single // psytogen:routers; ${COMPOSER} holds no single // psytogen:router-imports`,
			);
			expect(tree(dir)).toEqual(before);
		});
	}

	test("a project with no composer: refused, nothing written, no composer created", () => {
		const dir = project();
		rmSync(join(dir, ...COMPOSER.split("/")));
		const before = tree(dir);
		expect(() => addModule(dir, { name: "Order" })).toThrow(
			`add module is refused, nothing written: ${COMPOSER} holds no single // psytogen:routers; ${COMPOSER} holds no single // psytogen:router-imports`,
		);
		expect(tree(dir)).toEqual(before);
	});
});

describe("moduleFiles: the templates, substituted", () => {
	test("the declaration, the router and a rule.ts of anchors alone; the name only inside strings; no placeholder left", () => {
		const files = moduleFiles("Order");
		expect(Object.keys(files)).toEqual(EXPECTED_FILES);
		for (const text of Object.values(files)) expect(text).not.toContain("{{");
		const module = files["backend/src/modules/Order/module.ts"];
		expect(module).toContain('name: "Order",');
		expect(module).toContain('path: "backend/src/modules/Order",');
		expect(files["backend/src/modules/Order/router.ts"]).toContain(
			"export const moduleRouter = router({\n\t// psytogen:procedures\n});",
		);
		expect(files["backend/src/modules/Order/rule.ts"]).toBe(
			"// psytogen:imports\n// psytogen:rules\n",
		);
	});
});

describe("refused names", () => {
	const PATTERN =
		"must start with an upper-case letter and hold only letters and digits";
	const cases: [string, string][] = [
		["orderLine", PATTERN],
		["Order-Line", PATTERN],
		["", PATTERN],
		["1Order", PATTERN],
		["Ordér", PATTERN],
		["App", "appRouter"],
		["Then", "tRPC"],
		["Call", "tRPC"],
		["Apply", "tRPC"],
	];
	for (const [name, says] of cases) {
		test(`"${name}": refused naming the rule, nothing written`, () => {
			expect(moduleNameProblem(name)).toContain(says);
			const dir = project();
			const before = tree(dir);
			expect(() => addModule(dir, { name })).toThrow(says);
			expect(tree(dir)).toEqual(before);
		});
	}

	test("Me is written with auth and without: the composer's keys are its modules alone", () => {
		expect(moduleNameProblem("Me")).toBeUndefined();
		expect(addModule(project(), { name: "Me" }).written).not.toEqual([]);
		const plain = project(false);
		expect(addModule(plain, { name: "Me" }).written).not.toEqual([]);
	});

	test("a name of 17 is refused with the measure and the install; 16 is written", () => {
		const long = `O${"x".repeat(16)}`;
		const says = `the module name "${long}" is longer than 16 characters: its entity's decide.ts would pass the project's 80 columns, which its lint refuses; run pnpm install first and the name is taken`;
		expect(moduleNameProblem(long)).toBe(says);
		const dir = project();
		const before = tree(dir);
		expect(() => addModule(dir, { name: long })).toThrow(new Error(says));
		expect(tree(dir)).toEqual(before);
		const name = `O${"x".repeat(15)}`;
		expect(name).toHaveLength(16);
		expect(moduleNameProblem(name)).toBeUndefined();
		expect(addModule(dir, { name }).written).not.toEqual([]);
	});

	test("formatted: a name of 25 is taken and written, its key registered; the pattern and App still refused", () => {
		const name = "AVeryLongModuleNameIndeed";
		expect(name).toHaveLength(25);
		expect(moduleNameProblem(name, { formatted: true })).toBeUndefined();
		expect(moduleNameProblem(name, { formatted: false })).toContain(
			"; run pnpm install first and the name is taken",
		);
		expect(moduleNameProblem("orderLine", { formatted: true })).toContain(
			PATTERN,
		);
		expect(moduleNameProblem("App", { formatted: true })).toContain(
			"appRouter",
		);
		const dir = project();
		const result = addModule(dir, { name, formatted: true });
		expect(result.written).not.toEqual([]);
		expect(read(dir, COMPOSER)).toContain(
			`\taVeryLongModuleNameIndeed: aVeryLongModuleNameIndeedRouter,\n`,
		);
		expect(moduleFiles(name, { formatted: true })).toHaveProperty(
			`backend/src/modules/${name}/module.ts`,
		);
		expect(() => moduleFiles(name)).toThrow("run pnpm install first");
	});

	test("names Biome and tRPC accept: ABC, Item2, Z, A0a", () => {
		for (const name of ["ABC", "Item2", "Z", "A0a"]) {
			expect(moduleNameProblem(name), name).toBeUndefined();
		}
	});

	test("no backend/psytogen.ts at the root: refused naming the layout, nothing written", () => {
		const dir = mkdtempSync(join(tmpdir(), "psytogen-add-module-"));
		made.push(dir);
		expect(() => addModule(dir, { name: "Order" })).toThrow(
			"backend/psytogen.ts",
		);
		expect(readdirSync(dir)).toEqual([]);
	});
});

describe("add module writes no entity", () => {
	test("module.ts, router.ts and a rule.ts of anchors alone, registered as any module; a role and a table each import in one block", () => {
		const dir = project(true);
		const result = addModule(dir, { name: "Tool" });
		expect(result.written).toEqual(
			["module.ts", "router.ts", "rule.ts"].map(
				(file) => `backend/src/modules/Tool/${file}`,
			),
		);
		expect(result.insertions.map((i) => i.outcome)).toEqual([
			"inserted",
			"inserted",
			"inserted",
		]);
		expect(read(dir, "backend/src/modules/Tool/rule.ts")).toBe(
			"// psytogen:imports\n// psytogen:rules\n",
		);
		addService(dir, { module: "Tool", name: "audit", access: "role:auditor" });
		addTable(dir, { module: "Tool", name: "entry" });
		const rule = read(dir, "backend/src/modules/Tool/rule.ts");
		expect(imports(rule)).toEqual(["import {", "import {"]);
		expect(rule.match(/\/\/ psytogen:rule-imports/g)).toHaveLength(1);
		expect(rule).toContain("\thasRole,\n\trule,\n");
	});

	test("over a module holding an entity: every file already there, nothing written", () => {
		const dir = project(false);
		addModule(dir, { name: "Order" });
		addEntity(dir, { name: "Order" });
		const before = tree(dir);
		const again = addModule(dir, { name: "Order" });
		expect(again.written).toEqual([]);
		expect(again.skipped).toEqual(EXPECTED_FILES);
		expect(tree(dir)).toEqual(before);
	});
});
