import {
	existsSync,
	mkdirSync,
	mkdtempSync,
	readFileSync,
	rmSync,
	writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { framedMigration } from "@psytogen/mapper";
import { afterEach, describe, expect, test } from "vitest";
import {
	by,
	checkAnchors,
	compareModuleNames,
	declarationsOf,
	exportsUnread,
	fieldsDiffer,
	insertAtAnchor,
	insertLine,
	keyFound,
	leadOf,
	literalsOf,
	markOf,
	modelsOf,
	propertiesOf,
	propertyOf,
	readerOf,
	servicePathOf,
	sortImports,
	Unparsable,
	waitsOf,
	wantedOf,
	writeTree,
} from "./write.js";

const made: string[] = [];
afterEach(() => {
	for (const dir of made.splice(0)) {
		rmSync(dir, { recursive: true, force: true });
	}
});

function temporary(): string {
	const dir = mkdtempSync(join(tmpdir(), "psytogen-write-"));
	made.push(dir);
	return dir;
}

describe("writeTree", () => {
	test("writes every file, creating its directories, and reports them sorted", () => {
		const dir = temporary();
		const result = writeTree(dir, {
			"b/c/d.txt": "d\n",
			"a.txt": "a\n",
		});
		expect(result).toEqual({ written: ["a.txt", "b/c/d.txt"], skipped: [] });
		expect(readFileSync(join(dir, "b", "c", "d.txt"), "utf8")).toBe("d\n");
	});

	test("frames a migration of the database, by its directory's name, and nothing else", () => {
		const dir = temporary();
		const sql = 'CREATE TABLE "a" ();\n';
		writeTree(dir, {
			"backend/prisma/migrations/1_a/migration.sql": sql,
			"b.sql": sql,
		});
		expect(
			readFileSync(
				join(dir, "backend/prisma/migrations/1_a/migration.sql"),
				"utf8",
			),
		).toBe(framedMigration("1_a", sql));
		expect(readFileSync(join(dir, "b.sql"), "utf8")).toBe(sql);
	});

	test("skips a path that exists and leaves its bytes alone", () => {
		const dir = temporary();
		writeFileSync(join(dir, "a.txt"), "mine\n");
		const result = writeTree(dir, { "a.txt": "theirs\n", "b.txt": "b\n" });
		expect(result).toEqual({ written: ["b.txt"], skipped: ["a.txt"] });
		expect(readFileSync(join(dir, "a.txt"), "utf8")).toBe("mine\n");
	});

	test("skips a path that exists as a directory", () => {
		const dir = temporary();
		mkdirSync(join(dir, "a.txt"));
		expect(writeTree(dir, { "a.txt": "x" })).toEqual({
			written: [],
			skipped: ["a.txt"],
		});
	});

	test("creates the root when it is absent", () => {
		const dir = join(temporary(), "new", "project");
		writeTree(dir, { "a.txt": "a" });
		expect(existsSync(join(dir, "a.txt"))).toBe(true);
	});

	test("refuses a path that leaves the root, before writing anything", () => {
		const dir = temporary();
		for (const bad of ["../x", "a/../../x", "/abs", "", "a//b", "a\\b"]) {
			expect(() => writeTree(dir, { "ok.txt": "", [bad]: "" }), bad).toThrow(
				/path/,
			);
		}
		expect(existsSync(join(dir, "ok.txt"))).toBe(false);
	});
});

/** Written by hand from Biome's own order, never from the comparator. */
const BIOME_ORDER = readFileSync(
	new URL("../fixtures/add-module/biome-order.txt", import.meta.url),
	"utf8",
)
	.trimEnd()
	.split("\n");

function shuffled<T>(items: readonly T[], seed: number): T[] {
	const out = [...items];
	let state = seed;
	for (let i = out.length - 1; i > 0; i--) {
		state = (state * 1103515245 + 12345) % 2147483648;
		const j = state % (i + 1);
		[out[i], out[j]] = [out[j] as T, out[i] as T];
	}
	return out;
}

describe("compareModuleNames: Biome's order of module names", () => {
	test("sorts the names shuffled into exactly biome-order.txt", () => {
		expect(BIOME_ORDER).toHaveLength(24);
		for (const seed of [1, 2, 3, 42, 2026]) {
			expect(shuffled(BIOME_ORDER, seed).sort(compareModuleNames)).toEqual(
				BIOME_ORDER,
			);
		}
		expect([...BIOME_ORDER].reverse().sort(compareModuleNames)).toEqual(
			BIOME_ORDER,
		);
	});

	test("a name equals itself; the order is antisymmetric", () => {
		for (const a of BIOME_ORDER) {
			expect(compareModuleNames(a, a)).toBe(0);
			for (const b of BIOME_ORDER) {
				expect(
					Math.sign(compareModuleNames(a, b)) +
						Math.sign(compareModuleNames(b, a)),
				).toBe(0);
			}
		}
	});
});

const IMPORT = (name: string, Name: string) =>
	`import { moduleRouter as ${name}Router } from "../../modules/${Name}/router.ts";`;

describe("insertLine: one line at an anchor", () => {
	const LIST = "export const a = [\n\t// psytogen:list\n];\n";

	test("inserts before the anchor with the anchor's indentation", () => {
		expect(insertLine(LIST, "list", '"x",')).toEqual({
			outcome: "inserted",
			text: 'export const a = [\n\t"x",\n\t// psytogen:list\n];\n',
		});
	});

	test("lines at one anchor read in the order they arrived", () => {
		let text = LIST;
		for (const line of ['"b",', '"a",', '"c",']) {
			const result = insertLine(text, "list", line);
			if (result.outcome !== "inserted") throw new Error(result.outcome);
			text = result.text;
		}
		expect(text).toBe(
			'export const a = [\n\t"b",\n\t"a",\n\t"c",\n\t// psytogen:list\n];\n',
		);
	});

	test.each([
		[
			"a comment between the item and the anchor, a comma in it",
			"a.ts",
			'const a = [\n\t"b" // one, two\n\t// psytogen:list\n];\n',
			'const a = [\n\t"b", // one, two\n\t"x",\n\t// psytogen:list\n];\n',
		],
		[
			"a call's arguments",
			"a.ts",
			'f(\n\tg("b", 1)\n\t// psytogen:list\n);\n',
			'f(\n\tg("b", 1),\n\t"x",\n\t// psytogen:list\n);\n',
		],
		[
			"a JSON file",
			"a.json",
			'{ "a": [\n\t"b"\n\t// psytogen:list\n] }\n',
			'{ "a": [\n\t"b",\n\t"x",\n\t// psytogen:list\n] }\n',
		],
	])(
		"the item above the anchor is given the comma it lacks: %s",
		(_, path, text, inserted) => {
			expect(insertLine(text, "list", '"x",', undefined, path)).toEqual({
				outcome: "inserted",
				text: inserted,
			});
		},
	);

	test("a line already present anywhere, trimmed, is not inserted again", () => {
		const once = insertLine(LIST, "list", '"x",');
		if (once.outcome !== "inserted") throw new Error(once.outcome);
		expect(insertLine(once.text, "list", '"x",')).toEqual({
			outcome: "present",
		});
		expect(insertLine('  "x",\n// psytogen:list\n', "list", '"x",')).toEqual({
			outcome: "present",
		});
	});

	test("an anchor absent, present twice, or only part of a line is absent", () => {
		for (const text of [
			"export const a = [];\n",
			"// psytogen:list\n// psytogen:list\n",
			"const x = 1; // psytogen:list\n",
			"// psytogen:lists\n",
		]) {
			expect(insertLine(text, "list", '"x",'), text).toEqual({
				outcome: "absent",
			});
		}
	});

	test("an import goes at its sorted place in the run above the anchor", () => {
		const composer = [
			'import { router } from "./trpc.ts";',
			"// psytogen:router-imports",
			"",
			"export const appRouter = router({",
			"\t// psytogen:routers",
			"});",
			"",
		].join("\n");
		let text = composer;
		for (const [name, Name] of [
			["order", "Order"],
			["orderLine", "OrderLine"],
			["customer", "Customer"],
			["item10", "Item10"],
			["item2", "Item2"],
		] as const) {
			const result = insertLine(text, "router-imports", IMPORT(name, Name));
			if (result.outcome !== "inserted") throw new Error(result.outcome);
			text = result.text;
		}
		expect(text).toBe(
			[
				IMPORT("customer", "Customer"),
				IMPORT("item2", "Item2"),
				IMPORT("item10", "Item10"),
				IMPORT("order", "Order"),
				IMPORT("orderLine", "OrderLine"),
				'import { router } from "./trpc.ts";',
				"// psytogen:router-imports",
				"",
				"export const appRouter = router({",
				"\t// psytogen:routers",
				"});",
				"",
			].join("\n"),
		);
	});

	test("with auth's builder import too, the module imports go above it", () => {
		const composer =
			'import { protectedProcedure, router } from "./trpc.ts";\n// psytogen:router-imports\n';
		const result = insertLine(composer, "router-imports", IMPORT("a", "A"));
		expect(result).toEqual({
			outcome: "inserted",
			text: `${IMPORT("a", "A")}\nimport { protectedProcedure, router } from "./trpc.ts";\n// psytogen:router-imports\n`,
		});
	});

	test("with no import directly above the anchor, an import goes before it", () => {
		const text = "const x = 1;\n// psytogen:imports\n";
		expect(insertLine(text, "imports", IMPORT("a", "A"))).toEqual({
			outcome: "inserted",
			text: `const x = 1;\n${IMPORT("a", "A")}\n// psytogen:imports\n`,
		});
	});
});

describe("insertLine: a keyed insertion is judged by its key alone", () => {
	const text = [
		"import {",
		"\tfollowAfterTotals,",
		"\trebuildAfterTotals,",
		'} from "./readModels/afterTotals.ts";',
		"",
		"export const registration = {",
		"\tfollowers: [",
		"\t\t// psytogen:followers",
		"\t],",
		"};",
		"",
	].join("\n");

	test("an element whose line stands elsewhere in the file as an import's is inserted", () => {
		const result = insertLine(
			text,
			"followers",
			"followAfterTotals,",
			by.element("followAfterTotals"),
			"registration.ts",
		);
		expect(result.outcome).toBe("inserted");
		if (result.outcome !== "inserted") return;
		expect(result.text).toContain(
			"\tfollowers: [\n\t\tfollowAfterTotals,\n\t\t// psytogen:followers",
		);
		expect(
			insertLine(
				result.text,
				"followers",
				"followAfterTotals,",
				by.element("followAfterTotals"),
				"registration.ts",
			),
		).toEqual({ outcome: "present" });
	});

	test("with no key the text rule stands: the same line anywhere in the file is present", () => {
		expect(insertLine(text, "followers", "followAfterTotals,")).toEqual({
			outcome: "present",
		});
	});
});

describe("insertAtAnchor: the rule on a file", () => {
	test("inserts into the file and says so", () => {
		const dir = temporary();
		const file = join(dir, "a.ts");
		writeFileSync(file, "export const a = [\n\t// psytogen:list\n];\n");
		expect(insertAtAnchor(file, "list", '"x",')).toBe("inserted");
		expect(readFileSync(file, "utf8")).toBe(
			'export const a = [\n\t"x",\n\t// psytogen:list\n];\n',
		);
		expect(insertAtAnchor(file, "list", '"x",')).toBe("present");
		expect(readFileSync(file, "utf8")).toBe(
			'export const a = [\n\t"x",\n\t// psytogen:list\n];\n',
		);
	});

	test("a line standing on the file's last line, which ends with no newline, is present and not inserted again", () => {
		const dir = temporary();
		const file = join(dir, "a.ts");
		const text = "// psytogen:list\nx();";
		writeFileSync(file, text);
		expect(insertAtAnchor(file, "list", "x();")).toBe("present");
		expect(readFileSync(file, "utf8")).toBe(text);
	});

	test("a file without the anchor is left byte-equal; an absent file is not created", () => {
		const dir = temporary();
		const file = join(dir, "a.ts");
		writeFileSync(file, "// psytogen:list\n// psytogen:list\n");
		expect(insertAtAnchor(file, "list", '"x",')).toBe("absent");
		expect(readFileSync(file, "utf8")).toBe(
			"// psytogen:list\n// psytogen:list\n",
		);
		expect(insertAtAnchor(join(dir, "none.ts"), "list", '"x",')).toBe("absent");
		expect(existsSync(join(dir, "none.ts"))).toBe(false);
	});
});

describe("insertLine: a block", () => {
	const ROUTER = [
		"export const moduleRouter = router({",
		"\t// psytogen:procedures",
		"});",
		"",
	].join("\n");
	const GET = [
		"get: protectedProcedure",
		"\t.input(z.object({ id: z.string() }))",
		"\t.query(({ input }) => ({ id: input.id })),",
	];

	test("each line given the anchor's indentation before its own", () => {
		expect(insertLine(ROUTER, "procedures", GET)).toEqual({
			outcome: "inserted",
			text: [
				"export const moduleRouter = router({",
				"\tget: protectedProcedure",
				"\t\t.input(z.object({ id: z.string() }))",
				"\t\t.query(({ input }) => ({ id: input.id })),",
				"\t// psytogen:procedures",
				"});",
				"",
			].join("\n"),
		});
	});

	test("a block whose lines stand together already is present; one sharing only its first line is not", () => {
		const once = insertLine(ROUTER, "procedures", GET);
		if (once.outcome !== "inserted") throw new Error(once.outcome);
		expect(insertLine(once.text, "procedures", GET)).toEqual({
			outcome: "present",
		});
		const route = (url: string) => [
			"app.route({",
			'\tmethod: "GET",',
			`\turl: "${url}",`,
			"});",
		];
		const routes = "function f(app) {\n\t// psytogen:routes\n}\n";
		const first = insertLine(routes, "routes", route("/a"));
		if (first.outcome !== "inserted") throw new Error(first.outcome);
		const second = insertLine(first.text, "routes", route("/b"));
		expect(second.outcome).toBe("inserted");
	});

	test("an anchor absent: absent, whatever the block", () => {
		expect(insertLine("const x = 1;\n", "procedures", GET)).toEqual({
			outcome: "absent",
		});
	});
});

describe("insertLine: a specifier line in a brace import", () => {
	const ROUTER = [
		"import {",
		"\trouter,",
		"\t// psytogen:builder-imports",
		'} from "../../providers/trpc/trpc.ts";',
		"",
	].join("\n");

	test("names placed in Biome's order whatever order they arrive in", () => {
		let text = ROUTER;
		for (const name of [
			"z",
			"protectedProcedure",
			"adminProcedure",
			"publicProcedure",
		]) {
			const result = insertLine(text, "builder-imports", `${name},`);
			if (result.outcome !== "inserted") throw new Error(name);
			text = result.text;
		}
		expect(text).toBe(
			[
				"import {",
				"\tadminProcedure,",
				"\tprotectedProcedure,",
				"\tpublicProcedure,",
				"\trouter,",
				"\tz,",
				"\t// psytogen:builder-imports",
				'} from "../../providers/trpc/trpc.ts";',
				"",
			].join("\n"),
		);
	});

	test("a hook name among the hooks: requireRole before requireSession", () => {
		const text =
			'import {\n\trequireSession,\n\t// psytogen:hook-imports\n} from "../../providers/auth/hooks.ts";\n';
		expect(insertLine(text, "hook-imports", "requireRole,")).toEqual({
			outcome: "inserted",
			text: 'import {\n\trequireRole,\n\trequireSession,\n\t// psytogen:hook-imports\n} from "../../providers/auth/hooks.ts";\n',
		});
	});
});

describe("insertLine: an import by its source", () => {
	const APP = [
		'import { fastifyTRPCPlugin } from "@trpc/server/adapters/fastify";',
		'import Fastify from "fastify";',
		'import type { Auth } from "./providers/auth/auth.ts";',
		'import { mountAuth } from "./providers/auth/handler.ts";',
		'import { appRouter } from "./providers/trpc/appRouter.ts";',
		'import { createContext } from "./providers/trpc/trpc.ts";',
		"// psytogen:route-imports",
		"",
	];
	const routes = (Name: string) =>
		`import { registerRoutes as register${Name}Routes } from "./modules/${Name}/routes.ts";`;

	test("a module's routes import goes before the first import whose source sorts after its own", () => {
		let text = APP.join("\n");
		for (const Name of ["Order", "Customer", "OrderLine", "Item10", "Item2"]) {
			const result = insertLine(text, "route-imports", routes(Name));
			if (result.outcome !== "inserted") throw new Error(Name);
			text = result.text;
		}
		expect(text).toBe(
			[
				...APP.slice(0, 2),
				routes("Customer"),
				routes("Item2"),
				routes("Item10"),
				routes("Order"),
				routes("OrderLine"),
				...APP.slice(2),
			].join("\n"),
		);
	});

	test("a relative import after a bare package; a brace import across lines is one import", () => {
		const text = [
			'import type { FastifyInstance } from "fastify";',
			"// psytogen:imports",
			"",
		].join("\n");
		const hooks = [
			"import {",
			"\trequireSession,",
			"\t// psytogen:hook-imports",
			'} from "../../providers/auth/hooks.ts";',
		];
		const once = insertLine(text, "imports", hooks);
		expect(once).toEqual({
			outcome: "inserted",
			text: [
				'import type { FastifyInstance } from "fastify";',
				...hooks,
				"// psytogen:imports",
				"",
			].join("\n"),
		});
		if (once.outcome !== "inserted") throw new Error(once.outcome);
		expect(
			insertLine(once.text, "imports", 'import { a } from "../../a/a.ts";'),
		).toEqual({
			outcome: "inserted",
			text: [
				'import type { FastifyInstance } from "fastify";',
				'import { a } from "../../a/a.ts";',
				...hooks,
				"// psytogen:imports",
				"",
			].join("\n"),
		});
	});

	test("a type's import goes before an import of the same source, where Biome sorts it; a value's import of that source goes after", () => {
		const name = 'import { NAME as fulfilFlow } from "./flows/fulfil.ts";';
		const type =
			'import type { Input as fulfilInput } from "./flows/fulfil.ts";';
		const text = [
			'import { a } from "./a.ts";',
			name,
			'import { z } from "./z.ts";',
			"// psytogen:imports",
			"",
		].join("\n");
		expect(insertLine(text, "imports", type)).toEqual({
			outcome: "inserted",
			text: text.replace(name, `${type}\n${name}`),
		});
		const other = 'import { other } from "./flows/fulfil.ts";';
		expect(insertLine(text, "imports", other)).toEqual({
			outcome: "inserted",
			text: text.replace(name, `${name}\n${other}`),
		});
	});

	test("a bare package goes before every relative import", () => {
		const text = 'import { a } from "./a.ts";\n// psytogen:imports\n';
		expect(insertLine(text, "imports", 'import { z } from "zod";')).toEqual({
			outcome: "inserted",
			text: 'import { z } from "zod";\nimport { a } from "./a.ts";\n// psytogen:imports\n',
		});
	});
});

describe("insertLine: the Markdown anchor", () => {
	const BRIEFING = [
		"## Runtime",
		"",
		"- one bullet",
		"  continued line.",
		"- two",
		"<!-- psytogen:runtime -->",
		"",
		"---",
		"",
	].join("\n");
	const BULLET = ["- three, a bullet", "  of two lines."];

	test("a bullet goes directly before the anchor, each continuation line keeping its own indent", () => {
		expect(insertLine(BRIEFING, "runtime", BULLET)).toEqual({
			outcome: "inserted",
			text: [
				"## Runtime",
				"",
				"- one bullet",
				"  continued line.",
				"- two",
				"- three, a bullet",
				"  of two lines.",
				"<!-- psytogen:runtime -->",
				"",
				"---",
				"",
			].join("\n"),
		});
	});

	test("a bullet already there is present, and a second bullet follows the first", () => {
		const once = insertLine(BRIEFING, "runtime", BULLET);
		if (once.outcome !== "inserted") throw new Error(once.outcome);
		expect(insertLine(once.text, "runtime", BULLET)).toEqual({
			outcome: "present",
		});
		const twice = insertLine(once.text, "runtime", ["- four."]);
		if (twice.outcome !== "inserted") throw new Error(twice.outcome);
		expect(twice.text).toContain(
			"  of two lines.\n- four.\n<!-- psytogen:runtime -->\n",
		);
	});

	test("the two forms count together: either twice, or one of each, is absent; part of a line or another spelling is absent", () => {
		for (const text of [
			"<!-- psytogen:runtime -->\n<!-- psytogen:runtime -->\n",
			"<!-- psytogen:runtime -->\n// psytogen:runtime\n",
			"text <!-- psytogen:runtime -->\n",
			"<!--psytogen:runtime-->\n",
			"<!-- psytogen:runtimes -->\n",
			"# nothing\n",
		]) {
			expect(insertLine(text, "runtime", BULLET), text).toEqual({
				outcome: "absent",
			});
		}
	});

	test("insertAtAnchor on a Markdown file", () => {
		const dir = temporary();
		const file = join(dir, "AGENTS.md");
		writeFileSync(file, BRIEFING);
		expect(insertAtAnchor(file, "runtime", BULLET)).toBe("inserted");
		expect(readFileSync(file, "utf8")).toContain(
			"- two\n- three, a bullet\n  of two lines.\n<!-- psytogen:runtime -->\n",
		);
		expect(insertAtAnchor(file, "runtime", BULLET)).toBe("present");
	});
});

describe("insertLine: the JSX anchor", () => {
	const ROUTES = [
		"\t\t<Routes>",
		"\t\t\t<Route path={urls.home()} element={<HomePage />} />",
		"\t\t\t{/* psytogen:a */}",
		"\t\t</Routes>",
		"",
	].join("\n");

	test("a line goes directly before {/* psytogen:a */} with its indent", () => {
		expect(
			insertLine(
				ROUTES,
				"a",
				"<Route path={urls.about()} element={<AboutPage />} />",
			),
		).toEqual({
			outcome: "inserted",
			text: [
				"\t\t<Routes>",
				"\t\t\t<Route path={urls.home()} element={<HomePage />} />",
				"\t\t\t<Route path={urls.about()} element={<AboutPage />} />",
				"\t\t\t{/* psytogen:a */}",
				"\t\t</Routes>",
				"",
			].join("\n"),
		});
	});

	test("the three forms count together: one // and one {/* form of a is absent; {/*psytogen:a*/} and {/* psytogen:a */} x are absent", () => {
		for (const text of [
			"{/* psytogen:a */}\n// psytogen:a\n",
			"{/* psytogen:a */}\n{/* psytogen:a */}\n",
			"{/*psytogen:a*/}\n",
			"{/* psytogen:a */} x\n",
		]) {
			expect(insertLine(text, "a", "line"), text).toEqual({
				outcome: "absent",
			});
		}
	});
});

describe("insertLine: the YAML anchor", () => {
	const COMPOSE = [
		"x-node: &node",
		"  volumes:",
		"    - .:/app",
		"    # psytogen:a",
		"    - pnpm:/pnpm",
		"",
	].join("\n");
	const BLOCK = ["- client:/app/client", "- ./client/.keep:/keep/client"];

	test("a block goes directly before # psytogen:a with its indent; again, present", () => {
		const first = insertLine(COMPOSE, "a", BLOCK, undefined, "compose.yaml");
		expect(first).toEqual({
			outcome: "inserted",
			text: [
				"x-node: &node",
				"  volumes:",
				"    - .:/app",
				"    - client:/app/client",
				"    - ./client/.keep:/keep/client",
				"    # psytogen:a",
				"    - pnpm:/pnpm",
				"",
			].join("\n"),
		});
		expect(
			insertLine(
				(first as { text: string }).text,
				"a",
				BLOCK,
				undefined,
				"compose.yaml",
			),
		).toEqual({ outcome: "present" });
	});

	test("the four forms count together: # psytogen:a twice, or beside // psytogen:a, is absent; #psytogen:a and # psytogen:a x are absent", () => {
		for (const text of [
			"  # psytogen:a\n  # psytogen:a\n",
			"# psytogen:a\n// psytogen:a\n",
			"#psytogen:a\n",
			"# psytogen:a x\n",
		]) {
			expect(
				insertLine(text, "a", "- x", undefined, "compose.yaml"),
				text,
			).toEqual({ outcome: "absent" });
		}
	});

	test("insertAtAnchor on a YAML file; a file with no anchor is left byte for byte", () => {
		const dir = temporary();
		const file = join(dir, "compose.yaml");
		writeFileSync(file, COMPOSE);
		expect(insertAtAnchor(file, "a", BLOCK)).toBe("inserted");
		expect(readFileSync(file, "utf8")).toContain(
			"    - ./client/.keep:/keep/client\n    # psytogen:a\n",
		);
		expect(insertAtAnchor(file, "a", BLOCK)).toBe("present");
		const none = COMPOSE.replace("    # psytogen:a\n", "");
		writeFileSync(file, none);
		expect(insertAtAnchor(file, "a", BLOCK)).toBe("absent");
		expect(readFileSync(file, "utf8")).toBe(none);
	});

	test("markOf names the anchor in its file's form: # in a .yaml or .yml file, <!-- --> in Markdown, // elsewhere, an insertion's own mark first", () => {
		expect(markOf({ file: "compose.yaml", anchor: "a" })).toBe("# psytogen:a");
		expect(markOf({ file: "docker/compose.yml", anchor: "a" })).toBe(
			"# psytogen:a",
		);
		expect(markOf({ file: "CLAUDE.md", anchor: "a" })).toBe(
			"<!-- psytogen:a -->",
		);
		expect(markOf({ file: "backend/psytogen.ts", anchor: "a" })).toBe(
			"// psytogen:a",
		);
		expect(markOf({ file: "yaml.ts", anchor: "a" })).toBe("// psytogen:a");
		expect(
			markOf({ file: "compose.yaml", anchor: "a", mark: "{/* psytogen:a */}" }),
		).toBe("{/* psytogen:a */}");
	});
});

describe("checkAnchors: the marker check, before anything is written", () => {
	test("each insertion runs in order on its file as the command leaves it: on disk, else the one the command creates, an earlier insertion's marker found", () => {
		const dir = temporary();
		writeFileSync(join(dir, "a.ts"), "// psytogen:one\n");
		const before = readFileSync(join(dir, "a.ts"), "utf8");
		expect(() =>
			checkAnchors("add x", dir, { "b.ts": "// psytogen:two\n" }, [
				{ file: "a.ts", anchor: "one", lines: ["x();", "// psytogen:three"] },
				{ file: "a.ts", anchor: "three", lines: "y();" },
				{ file: "b.ts", anchor: "two", lines: "z();" },
				{ file: "README.md", anchor: "four", lines: "w" },
			]),
		).toThrow(
			"add x is refused, nothing written: README.md holds no single <!-- psytogen:four -->",
		);
		expect(readFileSync(join(dir, "a.ts"), "utf8")).toBe(before);
		expect(existsSync(join(dir, "b.ts"))).toBe(false);
	});

	test("a marker absent, present twice, or in a file absent: each named once, in order, by its file's mark; one present once passes", () => {
		const dir = temporary();
		writeFileSync(join(dir, "a.ts"), "// psytogen:one\n// psytogen:one\n");
		writeFileSync(join(dir, "c.tsx"), "<div>\n</div>\n");
		expect(() =>
			checkAnchors("add y", dir, {}, [
				{ file: "a.ts", anchor: "one", lines: "x," },
				{ file: "a.ts", anchor: "one", lines: "y," },
				{ file: "none.ts", anchor: "two", lines: "z," },
				{
					file: "c.tsx",
					anchor: "routes",
					lines: "<A />",
					mark: "{/* psytogen:routes */}",
				},
			]),
		).toThrow(
			"add y is refused, nothing written: a.ts holds no single // psytogen:one; none.ts holds no single // psytogen:two; c.tsx holds no single {/* psytogen:routes */}",
		);
		expect(() =>
			checkAnchors("add z", dir, { "d.ts": "// psytogen:one\n" }, [
				{ file: "d.ts", anchor: "one", lines: "x();" },
			]),
		).not.toThrow();
	});
});

describe("insertLine: a bullet is known by its lead", () => {
	const OLDER = ["- Reading: the entity's", "  state, in older words."];
	const BULLET = [
		"- Reading: the entity's state",
		"  and seq, in",
		"  today's words.",
	];
	const briefing = (...items: string[][]) =>
		[
			"## Runtime",
			"",
			"- Install: `pnpm install`.",
			...items.flat(),
			"- Last: a bullet",
			"  after it.",
			"<!-- psytogen:runtime -->",
			"",
		].join("\n");

	test("a bullet whose lead the list holds in other words is replaced where it stands, lines and all; again, it is present", () => {
		expect(leadOf(BULLET[0] as string)).toBe("- Reading:");
		expect(leadOf("  and seq, in")).toBeUndefined();
		const once = insertLine(briefing(OLDER), "runtime", BULLET);
		expect(once).toEqual({ outcome: "replaced", text: briefing(BULLET) });
		if (once.outcome !== "replaced") throw new Error(once.outcome);
		expect(insertLine(once.text, "runtime", BULLET)).toEqual({
			outcome: "present",
		});
		const dir = temporary();
		const file = join(dir, "CLAUDE.md");
		writeFileSync(file, briefing(OLDER));
		expect(insertAtAnchor(file, "runtime", BULLET)).toBe("replaced");
		expect(readFileSync(file, "utf8")).toBe(briefing(BULLET));
		writeFileSync(file, briefing(OLDER));
		expect(() =>
			checkAnchors("add x", dir, {}, [
				{ file: "CLAUDE.md", anchor: "runtime", lines: BULLET },
				{ file: "CLAUDE.md", anchor: "runtime", lines: ["- More: one."] },
			]),
		).not.toThrow();
		expect(readFileSync(file, "utf8")).toBe(briefing(OLDER));
	});

	test("a list holding the lead twice, the bullet's words among them, is left with the one bullet where the first stood", () => {
		expect(insertLine(briefing(OLDER, BULLET), "runtime", BULLET)).toEqual({
			outcome: "replaced",
			text: briefing(BULLET),
		});
		expect(insertLine(briefing(BULLET, OLDER), "runtime", BULLET)).toEqual({
			outcome: "replaced",
			text: briefing(BULLET),
		});
		expect(insertLine(briefing(BULLET, BULLET), "runtime", BULLET)).toEqual({
			outcome: "replaced",
			text: briefing(BULLET),
		});
	});

	test("a loose list, a blank line between its items, is one list: the older form above the blank line is replaced", () => {
		const loose = (item: string[]) =>
			briefing(item).replace("- Last: a bullet", "\n- Last: a bullet");
		expect(insertLine(loose(OLDER), "runtime", BULLET)).toEqual({
			outcome: "replaced",
			text: loose(BULLET),
		});
	});

	test("the lead is looked for in the list the anchor closes alone, and only at a Markdown anchor", () => {
		const above = "- Reading: a note of the person's own.\n\n";
		const result = insertLine(`${above}${briefing()}`, "runtime", BULLET);
		expect(result).toEqual({
			outcome: "inserted",
			text: `${above}${briefing().replace("<!-- psytogen:runtime -->", `${BULLET.join("\n")}\n<!-- psytogen:runtime -->`)}`,
		});
		expect(
			insertLine("- Reading: x\n// psytogen:list\n", "list", BULLET),
		).toEqual({
			outcome: "inserted",
			text: `- Reading: x\n${BULLET.join("\n")}\n// psytogen:list\n`,
		});
	});
});

describe("insertLine: the file's own line ending", () => {
	const crlf = (text: string) => text.split("\n").join("\r\n");
	const OLDER = ["- Reading: the entity's", "  state, in older words."];
	const BULLET = [
		"- Reading: the entity's state",
		"  and seq, in today's words.",
	];
	const briefing = (...items: string[][]) =>
		[
			"## Runtime",
			"",
			"- Install: `pnpm install`.",
			...items.flat(),
			"<!-- psytogen:runtime -->",
			"",
		].join("\n");

	test("a CRLF briefing keeps CRLF on every line after an insertion and after a replacement; again, present", () => {
		expect(insertLine(crlf(briefing()), "runtime", BULLET)).toEqual({
			outcome: "inserted",
			text: crlf(briefing(BULLET)),
		});
		expect(insertLine(crlf(briefing(OLDER)), "runtime", BULLET)).toEqual({
			outcome: "replaced",
			text: crlf(briefing(BULLET)),
		});
		expect(insertLine(crlf(briefing(BULLET)), "runtime", BULLET)).toEqual({
			outcome: "present",
		});
		const file = join(temporary(), "CLAUDE.md");
		writeFileSync(file, crlf(briefing(OLDER)));
		expect(insertAtAnchor(file, "runtime", BULLET)).toBe("replaced");
		expect(readFileSync(file, "utf8")).toBe(crlf(briefing(BULLET)));
	});

	test("an LF file keeps LF, and a file with no line break takes LF", () => {
		expect(insertLine(briefing(), "runtime", BULLET)).toEqual({
			outcome: "inserted",
			text: briefing(BULLET),
		});
		expect(insertLine("// psytogen:list", "list", ["one(", ")"])).toEqual({
			outcome: "inserted",
			text: "one(\n)\n// psytogen:list",
		});
	});

	test("an import into a CRLF file goes to its place by its source, as in an LF file", () => {
		const app = [
			'import Fastify from "fastify";',
			'import { mountB } from "./b.ts";',
			"// psytogen:route-imports",
			"",
		];
		const line = 'import { mountA } from "./a.ts";';
		const sorted = [app[0], line, ...app.slice(1)].join("\n");
		expect(insertLine(app.join("\n"), "route-imports", line)).toEqual({
			outcome: "inserted",
			text: sorted,
		});
		expect(insertLine(crlf(app.join("\n")), "route-imports", line)).toEqual({
			outcome: "inserted",
			text: crlf(sorted),
		});
	});

	test("a file whose endings are mixed, as an earlier insertion left a CRLF one, takes its first line break's on every line", () => {
		const EARLIER = ["- Earlier: inserted with LF."];
		const mixed = crlf(briefing()).replace(
			"<!-- psytogen:runtime -->",
			`${EARLIER[0]}\n<!-- psytogen:runtime -->`,
		);
		expect(insertLine(mixed, "runtime", BULLET)).toEqual({
			outcome: "inserted",
			text: crlf(briefing(EARLIER, BULLET)),
		});
		const first = mixed.replace("## Runtime\r\n", "## Runtime\n");
		expect(insertLine(first, "runtime", BULLET)).toEqual({
			outcome: "inserted",
			text: briefing(EARLIER, BULLET),
		});
	});
});

describe("sortImports: the relative imports of the first run in Biome's order", () => {
	const written = (module: string) =>
		[
			"// A test.",
			"",
			'import { Effect } from "effect";',
			`import { versions } from "../../src/modules/${module}/facts.ts";`,
			"import {",
			"\tkeyOf,",
			"\trebuild,",
			'} from "../../src/modules/Journal/rebuild.ts";',
			'import { withTestDatabase } from "../database.ts";',
			"",
			'const NAME = "x";',
			"",
		].join("\n");

	test("a module named after Journal goes after its brace import, which moves whole; one named before stays; the package import and every other line where they were", () => {
		expect(sortImports(written("Order")).split("\n")).toEqual([
			"// A test.",
			"",
			'import { Effect } from "effect";',
			"import {",
			"\tkeyOf,",
			"\trebuild,",
			'} from "../../src/modules/Journal/rebuild.ts";',
			'import { versions } from "../../src/modules/Order/facts.ts";',
			'import { withTestDatabase } from "../database.ts";',
			"",
			'const NAME = "x";',
			"",
		]);
		expect(sortImports(written("Billing"))).toBe(written("Billing"));
		expect(sortImports(written("Jo"))).toBe(written("Jo"));
		expect(sortImports(written("Journals")).split("\n")[7]).toBe(
			'import { versions } from "../../src/modules/Journals/facts.ts";',
		);
	});

	test("a file with no import, one already in order, and the imports after a bare import or a blank line: unchanged", () => {
		expect(sortImports("const x = 1;\n")).toBe("const x = 1;\n");
		const sorted = sortImports(written("Order"));
		expect(sortImports(sorted)).toBe(sorted);
		for (const text of [
			'import { z } from "./z.ts";\nimport "./side.ts";\nimport { a } from "./a.ts";\n',
			'import { z } from "./z.ts";\n\nimport { a } from "./a.ts";\n',
		]) {
			expect(sortImports(text)).toBe(text);
		}
	});
});

describe("keys", () => {
	const ROUTER = [
		"import {",
		"\tprotectedProcedure,",
		"\trouter,",
		"\t// psytogen:builder-imports",
		'} from "../../providers/trpc/trpc.ts";',
		'import { followEntity, readEntity as read } from "../Journal/entity.ts";',
		'import type { Fact } from "./facts.ts";',
		"// psytogen:imports",
		"",
		"export const moduleRouter = router({",
		"\tget: protectedProcedure // mine",
		"\t\t.input(z.object({ id: z.string() }))",
		"\t\t.query(({ input }) => read(input.id)),",
		"\t'follow': protectedProcedure.input(z.object({ id: z.string(), after: z.number().int().min(0) })).subscription((call) => followEntity(call)),",
		"\tnested: router({ inner: protectedProcedure }),",
		"\t// psytogen:procedures",
		"});",
		"",
	].join("\n");

	test("a property: by its name in the object the anchor stands in, reflowed, commented, quoted, at any width; never a nested object's", () => {
		expect(
			keyFound(ROUTER, "router.ts", "procedures", by.property("get")),
		).toBe(true);
		expect(
			keyFound(ROUTER, "router.ts", "procedures", by.property("follow")),
		).toBe(true);
		expect(
			keyFound(ROUTER, "router.ts", "procedures", by.property("inner")),
		).toBe(false);
		expect(
			keyFound(ROUTER, "router.ts", "procedures", by.property("fulfilStart")),
		).toBe(false);
	});

	test("a property named with its object is found there when the anchor is gone, and an interface's and an arrow's object answer by their names", () => {
		const gone = ROUTER.replace("\t// psytogen:procedures\n", "");
		expect(keyFound(gone, "router.ts", "procedures", by.property("get"))).toBe(
			false,
		);
		expect(
			keyFound(
				gone,
				"router.ts",
				"procedures",
				by.property("get", "moduleRouter"),
			),
		).toBe(true);
		const deps = [
			"export interface Deps {",
			"\treadonly pause: number;",
			"\treadonly models: unknown;",
			"\t// psytogen:deps",
			"}",
			"export const deps: Deps = { pause: 1, models: 2 };",
			"export const testDeps = (given: Partial<Deps> = {}): Deps => ({",
			"\tpause: 0,",
			"\t...given,",
			"});",
			"",
		].join("\n");
		expect(
			keyFound(deps, "deps.ts", "deps", by.property("models", "Deps")),
		).toBe(true);
		expect(
			keyFound(deps, "deps.ts", "deps", by.property("models", "deps")),
		).toBe(true);
		expect(
			keyFound(deps, "deps.ts", "deps", by.property("models", "testDeps")),
		).toBe(false);
		expect(
			keyFound(deps, "deps.ts", "deps", by.property("pause", "testDeps")),
		).toBe(true);
	});

	test("an import: each name bound and its source, on one line or several, beside other names, renamed or type-only", () => {
		const found = (names: string[], from: string) =>
			keyFound(ROUTER, "router.ts", "imports", by.imported(names, from));
		expect(found(["protectedProcedure"], "../../providers/trpc/trpc.ts")).toBe(
			true,
		);
		expect(found(["z"], "../../providers/trpc/trpc.ts")).toBe(false);
		expect(found(["followEntity", "read"], "../Journal/entity.ts")).toBe(true);
		expect(found(["readEntity"], "../Journal/entity.ts")).toBe(false);
		expect(found(["Fact"], "./facts.ts")).toBe(true);
		expect(found(["Fact"], "./state.ts")).toBe(false);
	});

	test("a declaration: its exported identifier, on one line or several, or exported by a specifier", () => {
		const text = [
			'export const getSurface = defineSurface({ name: "order.get", module: "Order" });',
			"const followSurface = defineSurface({",
			'\tname: "order.follow",',
			"});",
			"export { followSurface };",
			"const hidden = 1;",
			"// psytogen:surfaces",
			"",
		].join("\n");
		for (const [identifier, held] of [
			["getSurface", true],
			["followSurface", true],
			["hidden", false],
		] as const) {
			expect(
				keyFound(text, "surfaces.ts", "surfaces", by.declared(identifier)),
				identifier,
			).toBe(held);
		}
		expect(
			declarationsOf(text, "surfaces.ts").map((each) => [
				each.identifier,
				each.callee,
				each.fields.get("name"),
			]),
		).toEqual([
			["getSurface", "defineSurface", "order.get"],
			["followSurface", "defineSurface", "order.follow"],
		]);
	});

	test("a list entry: an identifier, a string, a call's callee or first string, the member a call or its first argument calls, a spread's identifier, an object's name", () => {
		const text = [
			"export const registration = {",
			'\tflows: [orderFulfil(deps), orderShip(PAUSE), ...more, "backend/src/modules/Order", route("/sitemap.xml", "./x.ts"), route(urls.chat(":id"), "./c.ts"), urls.about(), tool({ name: "order_get" }), { name: "web", path: "p" }, { ...rebuildTotals, clear() {} },',
			"\t\t// psytogen:flows",
			"\t],",
			"};",
			"",
		].join("\n");
		for (const name of [
			"orderFulfil",
			"orderShip",
			"more",
			"backend/src/modules/Order",
			"/sitemap.xml",
			"urls.chat",
			"urls.about",
			"order_get",
			"web",
			"rebuildTotals",
		]) {
			expect(
				keyFound(text, "registration.ts", "flows", by.element(name)),
				name,
			).toBe(true);
		}
		expect(
			keyFound(
				text,
				"registration.ts",
				"flows",
				by.element("orderFulfil", "x"),
			),
		).toBe(false);
	});

	test("a JSON file's list entry, tsconfig.json's reference, by its path, on one line or several, comments allowed", () => {
		const tsconfig =
			'{\n\t"files": [],\n\t"references": [{"path":"./client"},\n\t\t// psytogen:references\n\t\t{ "path": "./backend" }\n\t]\n}\n';
		expect(
			keyFound(tsconfig, "tsconfig.json", "references", by.element("./client")),
		).toBe(true);
		expect(
			keyFound(tsconfig, "tsconfig.json", "references", by.element("./web")),
		).toBe(false);
		expect(
			insertLine(
				tsconfig,
				"references",
				['{ "path": "./client" },'],
				by.element("./client"),
				"tsconfig.json",
			),
		).toEqual({ outcome: "present" });
	});

	test("a statement's call and a Prisma model: by name, a model commented out not counted, its @@map read", () => {
		expect(
			keyFound(
				"app.get('/');\nmountWorker(app, registrations); // mine\n// psytogen:routes\n",
				"app.ts",
				"routes",
				by.called("mountWorker"),
			),
		).toBe(true);
		expect(
			keyFound(
				"function* round() {\n\tyield* forget(copies);\n\t// psytogen:past\n}\n",
				"round.ts",
				"past",
				by.called("forget"),
			),
		).toBe(true);
		const schema = [
			"// model Ghost {",
			"model Fact {",
			'  id String @id\n  @@map("facts")',
			"}",
			"model   Agents{",
			"  id String @id",
			"}",
			"// psytogen:models",
			"",
		].join("\n");
		expect(modelsOf(schema)).toEqual([
			{ name: "Fact", table: "facts" },
			{ name: "Agents" },
		]);
		expect(
			keyFound(schema, "schema.prisma", "models", by.model("Fact", "Agents")),
		).toBe(true);
		expect(keyFound(schema, "schema.prisma", "models", by.model("Ghost"))).toBe(
			false,
		);
	});

	test("insertLine with a key: present when the key is there, whatever its text (a comment, a second line width); inserted when it is not; an anchor absent stays absent", () => {
		const block = [
			"get: protectedProcedure",
			"\t.input(z.object({ id: z.string() }))",
			"\t.query(({ input }) => read(input.id)),",
		];
		expect(
			insertLine(ROUTER, "procedures", block, by.property("get"), "router.ts"),
		).toEqual({ outcome: "present" });
		const wide = ROUTER.replace(
			"\tget: protectedProcedure // mine\n\t\t.input(z.object({ id: z.string() }))\n\t\t.query(({ input }) => read(input.id)),\n",
			"\tget: protectedProcedure.input(z.object({ id: z.string() })).query(({ input }) => read(input.id)),\n",
		);
		expect(wide).not.toBe(ROUTER);
		expect(
			insertLine(wide, "procedures", block, by.property("get"), "router.ts"),
		).toEqual({ outcome: "present" });
		const ship = insertLine(
			ROUTER,
			"procedures",
			["shipStart: protectedProcedure,"],
			by.property("shipStart"),
			"router.ts",
		);
		expect(ship.outcome).toBe("inserted");
		expect(
			insertLine(
				ROUTER.replace("\t// psytogen:procedures\n", ""),
				"procedures",
				block,
				by.property("get"),
				"router.ts",
			),
		).toEqual({ outcome: "absent" });
	});

	test("an import is made only with a block that uses it: settled present when each block is there, planned when one is not (wantedOf)", () => {
		const dir = temporary();
		mkdirSync(join(dir, "m"));
		writeFileSync(join(dir, "m", "router.ts"), ROUTER);
		const reader = readerOf("add x", dir);
		const get = { anchor: "procedures", key: by.property("get") };
		const ship = { anchor: "procedures", key: by.property("ship") };
		const planned = wantedOf(reader, [
			{
				file: "m/router.ts",
				anchor: "imports",
				lines: ['import { apply } from "./state.ts";'],
				key: by.imported(["apply"], "./state.ts"),
				usedBy: [get],
			},
			{
				file: "m/router.ts",
				anchor: "imports",
				lines: ['import { ship } from "./ship.ts";'],
				key: by.imported(["ship"], "./ship.ts"),
				usedBy: [get, ship],
			},
		]);
		expect(
			planned.map(
				(each) =>
					insertLine(ROUTER, each.anchor, each.lines, each.key, each.file)
						.outcome,
			),
		).toEqual(["present", "inserted"]);
	});

	test("fieldsDiffer names the first field whose value differs, both values; propertyOf reads a setting's list", () => {
		const [found] = declarationsOf(
			'export const totalsReadModel = psytogen.defineReadModel({ name: "totals", module: "Order", kept: ["inline"] });\n',
			"readModels.ts",
		);
		expect(found?.callee).toBe("defineReadModel");
		expect(
			fieldsDiffer("f.ts", found as never, { name: "totals", module: "Order" }),
		).toBeUndefined();
		expect(
			fieldsDiffer("f.ts", found as never, {
				name: "totals",
				kept: ["after"],
			}),
		).toBe(
			'f.ts declares totalsReadModel with the kept ["inline"], not ["after"]',
		);
		expect(fieldsDiffer("f.ts", found as never, { rebuild: "x.ts" })).toBe(
			'f.ts declares totalsReadModel with the rebuild none, not "x.ts"',
		);
		const settings =
			'export const settings = {\n\tappend: ["mine", "store.append"],\n\t// psytogen:settings\n};\n';
		expect(propertyOf(settings, "psytogen.ts", "settings", "append")).toEqual([
			"mine",
			"store.append",
		]);
		expect(
			propertyOf(settings, "psytogen.ts", "settings", "sql"),
		).toBeUndefined();
	});

	test("a file that does not parse is refused, naming it, before anything is written", () => {
		const dir = temporary();
		const file = join(dir, "router.ts");
		writeFileSync(
			file,
			"export const x = router({\n\tget: (,\n\t// psytogen:procedures\n});\n",
		);
		expect(() =>
			checkAnchors("add flow", dir, {}, [
				{
					file: "router.ts",
					anchor: "procedures",
					lines: ["get: x,"],
					key: by.property("get"),
				},
			]),
		).toThrow(
			"add flow is refused, nothing written: router.ts does not parse, so its keys cannot be read:",
		);
		expect(readFileSync(file, "utf8")).toContain("get: (,");
		expect(existsSync(join(dir, "other.ts"))).toBe(false);
	});

	test("a file that would not parse with the lines at its anchor is refused, naming both, and is left as it was", () => {
		const dir = temporary();
		const file = join(dir, "router.ts");
		const text = "export type X = [\n\tA\n\t// psytogen:list\n];\n";
		writeFileSync(file, text);
		expect(() =>
			checkAnchors("add flow", dir, {}, [
				{ file: "router.ts", anchor: "list", lines: ["B,"] },
			]),
		).toThrow(
			"add flow is refused, nothing written: router.ts holds no place at its psytogen:list for the lines to insert there: the file would not parse with them",
		);
		expect(() => insertAtAnchor(file, "list", ["B,"])).toThrow(Unparsable);
		expect(readFileSync(file, "utf8")).toBe(text);
	});
});

describe("servicePathOf: a service's path read from its declaration's text", () => {
	test("the path of an exported service object literal when it is a string; undefined for a file that does not parse, one with no service, a path given by a name and a service made by a call", () => {
		const file = "psytogen.ts";
		expect(
			servicePathOf(
				'import * as psytogen from "@psytogen/mapper";\n\nexport const service = { name: "shop", path: "backend" };\n',
				file,
			),
		).toBe("backend");
		expect(
			servicePathOf(
				'export const service = { name: "psytogen", path: "" };\n',
				file,
			),
		).toBe("");
		for (const [label, text] of [
			[
				"does not parse",
				'export const service = { name: "shop"; path: "backend" };\n',
			],
			[
				"no service",
				'export const modulePaths = ["backend/src/modules/Order"];\n',
			],
			[
				"a name",
				'const DIR = "backend";\nexport const service = { name: "shop", path: DIR };\n',
			],
			[
				"a call",
				'export const service = Object.freeze({ name: "shop", path: "backend" });\n',
			],
		] as const) {
			expect(servicePathOf(text, file), label).toBeUndefined();
		}
	});
});

describe("literalsOf: the string each member of a type alias states for a property", () => {
	const types = (text: string) =>
		literalsOf(text, "decide.ts", "Command", "type");

	test("a union of object types, exported or not, gives each member's string in order; one object type gives its one; a member naming another alias of the file is read through it", () => {
		expect(
			types(
				'export type Command =\n\t| { type: "receive"; id: string }\n\t| { type: "split"; chunks: readonly string[] }\n\t| { type: "index" };\n',
			),
		).toEqual(["receive", "split", "index"]);
		expect(types('type Command = { type: "create"; id: string };\n')).toEqual([
			"create",
		]);
		expect(
			types(
				'type Configure = { type: "configure"; id: string };\nexport type Command = Configure | { type: "retire" };\n',
			),
		).toEqual(["configure", "retire"]);
	});

	test("undefined where it cannot be read for certain: no such alias, a member that is an imported type, an alias of itself, an interface, an intersection, an alias taking type parameters or a name given type arguments, a member stating no string for the property, a member holding another field", () => {
		for (const text of [
			'export type Other = { type: "create" };\n',
			'import type { Create } from "./create.ts";\nexport type Command = Create | { type: "close" };\n',
			'type Loop = Command;\nexport type Command = Loop | { type: "close" };\n',
			'interface Create { type: "create" }\nexport type Command = Create | { type: "close" };\n',
			'export interface Command { type: "create" }\n',
			'export type Command = ({ type: "create" } & Base) | { type: "close" };\n',
			'type Close = { type: "close" };\ntype Box<Close> = Close;\nexport type Command = Box<{ type: "create" }>;\n',
			'type Box<T = { type: "create" }> = { type: "close"; of?: T };\nexport type Command = Box;\n',
			'export type Command = { type: string } | { type: "close" };\n',
			'export type Command = { kind: "create" };\n',
		]) {
			expect(types(text), text).toBeUndefined();
		}
	});
});

describe("propertiesOf: the properties an object type states, each with whether it may be left out", () => {
	const input = (text: string) => propertiesOf(text, "flow.ts", "Input");

	test("an interface or an object type alias, exported or not, gives each property in order with whether it may be left out, a documented, a readonly and a quoted one among them; an empty interface none", () => {
		expect(
			input(
				'export interface Input {\n\t/** The id. */\n\treadonly id: string;\n\ttitle: string;\n\tnote?: string;\n\t"a-b": number;\n}\n',
			),
		).toEqual([
			{ name: "id", optional: false },
			{ name: "title", optional: false },
			{ name: "note", optional: true },
			{ name: "a-b", optional: false },
		]);
		expect(input("type Input = { id: string; due?: number };\n")).toEqual([
			{ name: "id", optional: false },
			{ name: "due", optional: true },
		]);
		expect(input("export interface Input {}\n")).toEqual([]);
	});

	test("a schema written out, Schema.Struct({ … }), gives each field in order, one made by Schema.optional or Schema.optionalKey left out at will, its own type beside it the same statement; undefined for a spread, a computed key, two of the name or a schema of another form", () => {
		const own = "export type Input = typeof Input.Type;\n";
		expect(
			input(
				`export const Input = Schema.Struct({ id: Schema.String, "a-b": Schema.Number, note: Schema.optional(Schema.String), due: Schema.optionalKey(Schema.Number) });\n${own}`,
			),
		).toEqual([
			{ name: "id", optional: false },
			{ name: "a-b", optional: false },
			{ name: "note", optional: true },
			{ name: "due", optional: true },
		]);
		expect(input("const Input = Schema.Struct({});\n")).toEqual([]);
		for (const text of [
			`export const Input = Schema.Struct({ ...Base.fields });\n${own}`,
			"export const Input = Schema.Struct({ [KEY]: Schema.String });\n",
			"export const Input = Schema.Struct(FIELDS);\n",
			"export const Input = Schema.Union([A, B]);\n",
			"const Input = Schema.Struct({}), Input = Schema.Struct({});\n",
		]) {
			expect(input(text), text).toBeUndefined();
		}
	});

	test("undefined where they cannot be read for certain: no such type, two declarations of the name, an interface that extends, a type taking parameters, an alias that is no object type, an imported type re-exported, an index signature, a method, a computed key", () => {
		for (const text of [
			"export interface Other { id: string }\n",
			"interface Input { id: string }\ninterface Input { title: string }\n",
			"export interface Input extends Base { id: string }\n",
			"export interface Input<T> { id: T }\n",
			"export type Input = Base & { id: string };\n",
			'import type { Input } from "./input.ts";\nexport type { Input };\n',
			"export interface Input { id: string; [key: string]: unknown }\n",
			"export interface Input { id: string; read(): string }\n",
			"export interface Input { [KEY]: string }\n",
		]) {
			expect(input(text), text).toBeUndefined();
		}
	});
});

describe("waitsOf: the waits a flow's file lists, each with who may answer it", () => {
	const waits = (options: string, more = "") =>
		waitsOf(
			`export const definition = () =>\n\tflow(NAME, () => Effect.void, ${options});\n${more}`,
			"flow.ts",
		);

	test("the keys of waits in the third argument of the file's one call of flow, each with its answer, in order; none where it states no waits; read through as const", () => {
		expect(
			waits(
				'{ version: "1", waits: { approve: { answer: "starter" }, "a-report": { answer: "flow", more: 1 }, retry: { answer: "role:admin" } } }',
			),
		).toEqual([
			{ name: "approve", answer: "starter" },
			{ name: "a-report", answer: "flow" },
			{ name: "retry", answer: "role:admin" },
		]);
		expect(waits('{ version: "1" }')).toEqual([]);
		expect(waits('{ version: "1", waits: {} } as const')).toEqual([]);
		expect(
			waits(
				'{ version: "1", waits: { approve: { answer: "anyone" } as const } } as const',
			),
		).toEqual([{ name: "approve", answer: "anyone" }]);
	});

	test("undefined where they cannot be read for certain: no call of flow, two, a third argument that is a name or none, waits given by a name, a spread in the options or in waits, a computed key, a wait given by a name, an answer that is a name, a wait without one", () => {
		expect(waitsOf("export const NAME = 1;\n", "flow.ts")).toBeUndefined();
		expect(
			waits(
				'{ version: "1" }',
				'const other = flow(NAME, body, { version: "1" });\n',
			),
		).toBeUndefined();
		for (const options of [
			"OPTIONS",
			"",
			'{ version: "1", waits: WAITS }',
			'{ version: "1", ...rest }',
			'{ version: "1", waits: { ...listed } }',
			'{ version: "1", waits: { [APPROVE]: { answer: "starter" } } }',
			'{ version: "1", waits: { approve: STARTER } }',
			'{ version: "1", waits: { approve: { answer: who } } }',
			'{ version: "1", waits: { approve: {} } }',
		]) {
			expect(waits(options), options).toBeUndefined();
		}
	});
});

describe("exportsUnread: whether a file exports a name exportsOf does not read", () => {
	test("true for a re-export from another file, whole, as a namespace or by name, and for an exported declaration that binds by a pattern; false for declarations, a local specifier and an empty file; a file that does not parse throws", () => {
		const unread = (text: string) => exportsUnread(text, "samples.ts");
		expect(unread("export const a = 1;\nconst b = 2;\nexport { b };\n")).toBe(
			false,
		);
		expect(unread("export function a() {}\nexport type B = string;\n")).toBe(
			false,
		);
		expect(unread("")).toBe(false);
		expect(unread('export * from "./more.ts";\n')).toBe(true);
		expect(unread('export * as more from "./more.ts";\n')).toBe(true);
		expect(unread('export { a } from "./more.ts";\n')).toBe(true);
		expect(unread("export const { a, b } = both();\n")).toBe(true);
		expect(() => unread("export const = ;")).toThrow(Unparsable);
	});
});
