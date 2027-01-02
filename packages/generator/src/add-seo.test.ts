import {
	existsSync,
	mkdtempSync,
	readdirSync,
	readFileSync,
	rmSync,
	writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, test, vi } from "vitest";
import { addAgent } from "./add-agent.js";
import { addAgentType } from "./add-agent-type.js";
import { addClient } from "./add-client.js";
import { addEntity, samplesFile, samplesOf } from "./add-entity.js";
import { addFlow } from "./add-flow.js";
import { addModule } from "./add-module.js";
import { addSeo } from "./add-seo.js";
import { ENV_FILE, newProject } from "./new-project.js";
import { readTemplates, substitute, templateDirectory } from "./templates.js";

vi.setConfig({ testTimeout: 30_000 });

const made: string[] = [];
afterEach(() => {
	for (const dir of made.splice(0)) {
		rmSync(dir, { recursive: true, force: true });
	}
});

const fixture = (file: string): string =>
	readFileSync(new URL(`../fixtures/add-seo/${file}`, import.meta.url), "utf8");

const WITH_AUTH = fixture("expected-files.txt").trimEnd().split("\n");
const NO_AUTH = fixture("expected-files-no-auth.txt").trimEnd().split("\n");

type Section = {
	file: string;
	anchor: string;
	sorted: boolean;
	placed: boolean;
	lines: string[];
};

const SECTIONS: Section[] = (() => {
	const sections: Section[] = [];
	for (const line of fixture("expected-lines.txt").trimEnd().split("\n")) {
		if (line.startsWith("#")) continue;
		const head = /^== (\S+) (\S+)(?: \((sorted|placed)\))?$/.exec(line);
		if (head !== null) {
			sections.push({
				file: head[1] as string,
				anchor: head[2] as string,
				sorted: head[3] === "sorted",
				placed: head[3] === "placed",
				lines: [],
			});
			continue;
		}
		sections.at(-1)?.lines.push(line);
	}
	return sections;
})();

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

function scratch(): string {
	const dir = mkdtempSync(join(tmpdir(), "psytogen-seo-"));
	made.push(dir);
	return dir;
}

function project(auth: boolean): string {
	const dir = scratch();
	newProject(dir, {
		name: "demo",
		mapper: "link:/m",
		flow: "link:/f",
		runtime: "link:/r",
		cli: "link:/c",
		auth,
	});
	return dir;
}

function withSeo(auth: boolean, form: "ssr" | "spa" = "ssr"): string {
	const dir = project(auth);
	addModule(dir, { name: "Order" });
	addEntity(dir, { name: "Order" });
	addFlow(dir, {
		module: "Order",
		name: "ship",
		flow: "link:/f",
		runtime: "link:/r",
	});
	addClient(dir, { client: "web", form, base: "/" });
	return dir;
}

const anchorLine = (file: string, anchor: string): string =>
	file.endsWith(".md")
		? `<!-- psytogen:${anchor} -->`
		: `// psytogen:${anchor}`;

const RULE = "backend/src/modules/Order/rule.ts";
const ROUTES = "backend/src/modules/Order/routes.ts";
const SURFACES = "backend/src/modules/Order/surfaces.ts";
const APP = "backend/src/wiring/server/app.ts";
const INDEX = "backend/src/wiring/server/index.ts";
const SAMPLES = samplesOf("Order");
const TO_FILL =
	"by hand: list the site's fixed pages in PAGES of backend/src/modules/Order/seo.ts, and its entries in backend/src/modules/Order/services/entries.ts: /sitemap.xml answers 404 while both are empty";

describe("addSeo", () => {
	test("each refusal, in order, in its words, nothing written", () => {
		const cases: [() => string, string, string][] = [
			[
				() => project(true),
				"order",
				'the module name "order" must start with an upper-case letter',
			],
			[
				() => scratch(),
				"Order",
				"add seo needs backend/psytogen.ts under the root, as psytogen new writes it",
			],
			[
				() => project(true),
				"Order",
				'the module "Order" is not in this project: no backend/src/modules/Order/module.ts (add it with psytogen add module Order)',
			],
			[
				() => {
					const dir = project(true);
					addModule(dir, { name: "Order" });
					addEntity(dir, { name: "Order" });
					return dir;
				},
				"Order",
				"add seo needs backend/src/providers/pages/pages.ts under the root (add the client with psytogen add client --kind ssr)",
			],
			[
				() => {
					const dir = project(true);
					addModule(dir, { name: "Order" });
					addEntity(dir, { name: "Order" });
					addFlow(dir, {
						module: "Order",
						name: "ship",
						flow: "link:/f",
						runtime: "link:/r",
					});
					addAgent(dir, { now: new Date("2026-11-04T12:00:00Z") });
					addAgentType(dir, {
						module: "Order",
						name: "assist",
						flow: "link:/f",
						runtime: "link:/r",
						model: "link:/model",
					});
					return dir;
				},
				"Order",
				"add seo needs a client: backend/psytogen.ts declares none (add one with psytogen add client <name> --kind <form> --base </p>)",
			],
			[
				() => withSeo(true, "spa"),
				"Order",
				'add seo writes nothing for a client of form "spa": its pages are rendered in the browser, so a crawler reads no page\'s content; add seo is for a client of form ssr',
			],
			[
				() => {
					const dir = project(false);
					addModule(dir, { name: "Order" });
					addEntity(dir, { name: "Order" });
					addClient(dir, { client: "web", form: "ssr", base: "/" });
					return dir;
				},
				"Order",
				"add seo needs the flow worker, whose store the purge follower wraps: add a flow first (psytogen add flow Order.<name>)",
			],
			[
				() => {
					const dir = withSeo(true);
					addModule(dir, { name: "Shop" });
					addEntity(dir, { name: "Shop" });
					writeFileSync(
						join(dir, "backend/src/modules/Shop/surfaces.ts"),
						'export const sitemapSurface = defineSurface({\n\tname: "GET /sitemap.xml",\n});\n',
					);
					return dir;
				},
				"Order",
				"add seo is once a project: backend/src/modules/Shop/surfaces.ts declares GET /sitemap.xml; list another module's entries in that module's services/entries.ts by hand",
			],
			[
				() => {
					const dir = withSeo(true);
					const text = read(dir, SURFACES).replace(
						"// psytogen:surfaces",
						'export const robotsSurface = defineSurface({\n\tname: "order.robots",\n});\n// psytogen:surfaces',
					);
					writeFileSync(join(dir, SURFACES), text);
					return dir;
				},
				"Order",
				'the surface name "robots" is refused: Order declares it with binding trpc',
			],
			[
				() => {
					const dir = withSeo(true);
					const text = read(dir, SURFACES).replace(
						"// psytogen:surfaces",
						'export const robotsSurface = defineSurface({\n\tname: "GET /robots.txt",\n\tmodule: "Order",\n\tbinding: "http",\n});\n// psytogen:surfaces',
					);
					writeFileSync(join(dir, SURFACES), text);
					return dir;
				},
				"Order",
				`${SURFACES} declares robotsSurface stating binding, which the map reads from the code and no declaration states`,
			],
			[
				() => {
					const dir = withSeo(true);
					const text = read(dir, SURFACES).replace(
						"// psytogen:surfaces",
						'export const robotsSurface = defineSurface({\n\tname: "GET /robots.txt",\n\tmodule: "Order",\n\twrites: [],\n});\n// psytogen:surfaces',
					);
					writeFileSync(join(dir, SURFACES), text);
					return dir;
				},
				"Order",
				`${SURFACES} declares robotsSurface stating writes, which the map reads from the code and no declaration states: remove that line from the declaration by hand`,
			],
		];
		for (const [setup, module, refusal] of cases) {
			const dir = setup();
			const before = tree(dir);
			expect(() => addSeo(dir, { module }), refusal).toThrow(refusal);
			expect(tree(dir), refusal).toEqual(before);
		}
	});

	for (const auth of [true, false]) {
		const expected = auth ? WITH_AUTH : NO_AUTH;
		test(`${auth ? "with" : "without"} auth: writes exactly the ${expected.length} hand-written files, skips surfaces.ts, and makes each insertion of the fixture in order`, () => {
			const dir = withSeo(auth);
			const before = tree(dir);
			const result = addSeo(dir, { module: "Order" });
			expect(result.written).toEqual(expected);
			expect(result.skipped).toEqual([SURFACES]);
			expect(
				Object.keys(tree(dir)).filter((path) => !(path in before)),
			).toEqual(expected);
			expect(
				result.insertions.map((i) => [i.file, i.anchor, i.outcome]),
			).toEqual(
				SECTIONS.map((s) => [
					s.file,
					s.anchor,
					s.sorted ? "present" : "inserted",
				]),
			);
			const runs: Section[] = [];
			for (const section of SECTIONS) {
				const last = runs.at(-1);
				if (
					last !== undefined &&
					!section.sorted &&
					!last.sorted &&
					!section.placed &&
					!last.placed &&
					last.file === section.file &&
					last.anchor === section.anchor
				) {
					last.lines = [...last.lines, ...section.lines];
				} else runs.push({ ...section, lines: [...section.lines] });
			}
			for (const run of runs) {
				const text = read(dir, run.file);
				if (run.sorted || run.placed) {
					expect(text, run.file).toContain(`${run.lines.join("\n")}\n`);
					continue;
				}
				const indent = /^\s*/.exec(run.lines[0] as string)?.[0] ?? "";
				expect(text, `${run.file} ${run.anchor}`).toContain(
					`${run.lines.join("\n")}\n${indent}${anchorLine(run.file, run.anchor)}\n`,
				);
			}
			const changed = Object.keys(before).filter(
				(path) => read(dir, path) !== before[path],
			);
			expect(changed).toEqual([
				"CLAUDE.md",
				RULE,
				SURFACES,
				ENV_FILE,
				APP,
				INDEX,
			]);
			for (const file of changed) {
				let text = read(dir, file);
				for (const section of SECTIONS.filter(
					(s) => s.file === file && !s.sorted,
				)) {
					text = text.replace(`${section.lines.join("\n")}\n`, "");
				}
				expect(text, file).toBe(before[file]);
			}
		});
	}

	test("each file is its template substituted with the module's name, its router key and the project's name", () => {
		const module = readTemplates(templateDirectory("seo"));
		const values = { Module: "Order", key: "order", name: "demo" };
		for (const auth of [true, false]) {
			const dir = withSeo(auth);
			addSeo(dir, { module: "Order" });
			for (const [path, text] of Object.entries(module)) {
				const file = path.replace(/^module\//, "");
				expect(read(dir, `backend/src/modules/Order/${file}`), file).toBe(
					substitute(text, values),
				);
			}
		}
	});

	test("again on the same module: nothing written, every file skipped, every insertion present, no byte changed", () => {
		const dir = withSeo(true);
		addSeo(dir, { module: "Order" });
		const before = tree(dir);
		const again = addSeo(dir, { module: "Order" });
		expect(again.written).toEqual([]);
		expect(again.skipped).toEqual([...WITH_AUTH, SURFACES].sort());
		expect(again.insertions.map((i) => i.outcome)).toEqual(
			SECTIONS.map(() => "present"),
		);
		expect(tree(dir)).toEqual(before);
	});

	test("a module written before its samples: samples.ts written as add entity writes it, listed as written; again, in neither list", () => {
		const dir = withSeo(true);
		rmSync(join(dir, ...SAMPLES.split("/")));
		const first = addSeo(dir, { module: "Order" });
		expect(first.written).toContain(SAMPLES);
		expect(first.skipped).not.toContain(SAMPLES);
		expect(read(dir, SAMPLES)).toBe(samplesFile("Order")[SAMPLES]);
		const again = addSeo(dir, { module: "Order" });
		expect([...again.written, ...again.skipped]).not.toContain(SAMPLES);
	});

	test("a module whose decide takes no create and that holds no samples.ts: none is written and one line says so, naming add seo; with the module's own samples there, no such line", () => {
		const DECIDE = "backend/src/modules/Order/decide.ts";
		const renamed = () => {
			const dir = withSeo(true);
			const text = read(dir, DECIDE);
			expect(text).toContain('type: "create"');
			writeFileSync(
				join(dir, ...DECIDE.split("/")),
				text.replaceAll('"create"', '"open"'),
			);
			return dir;
		};
		const dir = renamed();
		rmSync(join(dir, ...SAMPLES.split("/")));
		const result = addSeo(dir, { module: "Order" });
		expect(existsSync(join(dir, ...SAMPLES.split("/")))).toBe(false);
		expect([...result.written, ...result.skipped]).not.toContain(SAMPLES);
		expect(result.byHand).toEqual([
			`by hand: ${SAMPLES} is not written: ${DECIDE} takes no create command, which the samples add seo writes send; the tests it wrote read sampleFacts from that file, so write the module's samples before pnpm typecheck (for a corpus's module, psytogen add corpus Order again writes its own)`,
			TO_FILL,
		]);
		const held = addSeo(renamed(), { module: "Order" });
		expect(held.byHand).toEqual([TO_FILL]);
	});

	test("a module holding samples.ts the engineer changed: the file is left byte for byte and in neither list", () => {
		const dir = withSeo(true);
		const mine = "// the engineer's samples\n";
		writeFileSync(join(dir, ...SAMPLES.split("/")), mine);
		const result = addSeo(dir, { module: "Order" });
		expect([...result.written, ...result.skipped]).not.toContain(SAMPLES);
		expect(read(dir, SAMPLES)).toBe(mine);
	});

	test("the engineer's edits (a route reflowed, a declaration on one line): again writes nothing and loses nothing; a declaration naming another route is refused naming both", () => {
		const dir = withSeo(true);
		addSeo(dir, { module: "Order" });
		const edit = (path: string, from: string | RegExp, to: string) => {
			const text = read(dir, path);
			const next = text.replace(from, to);
			expect(next, path).not.toBe(text);
			writeFileSync(join(dir, path), next);
		};
		edit(
			ROUTES,
			/\tapp\.route\(\{\n\t\tmethod: "GET",\n\t\turl: "\/robots\.txt",\n[^}]*\}\);/,
			'\tapp.route({ method: "GET", url: "/robots.txt", handler: handle(orderRobots, TEXT) }); // mine',
		);
		edit(
			SURFACES,
			/export const robotsSurface = defineSurface\(\{[^}]*\}\);/,
			'export const robotsSurface = defineSurface({ name: "GET /robots.txt", module: "Order" }); // mine',
		);
		const before = tree(dir);
		const again = addSeo(dir, { module: "Order" });
		expect(again.written).toEqual([]);
		expect(again.insertions.map((i) => i.outcome)).toEqual(
			SECTIONS.map(() => "present"),
		);
		expect(tree(dir)).toEqual(before);
		edit(SURFACES, '"GET /robots.txt"', '"GET /robots"');
		const named = tree(dir);
		expect(() => addSeo(dir, { module: "Order" })).toThrow(
			new Error(
				`the surface name "robots" is refused: ${SURFACES} declares robotsSurface with the name "GET /robots", not "GET /robots.txt"`,
			),
		);
		expect(tree(dir)).toEqual(named);
	});

	test("a second module is refused once the first holds the sitemap, nothing written", () => {
		const dir = withSeo(true);
		addModule(dir, { name: "Shop" });
		addEntity(dir, { name: "Shop" });
		addSeo(dir, { module: "Order" });
		const before = tree(dir);
		expect(() => addSeo(dir, { module: "Shop" })).toThrow(
			`add seo is once a project: ${SURFACES} declares GET /sitemap.xml; list another module's entries in that module's services/entries.ts by hand`,
		);
		expect(tree(dir)).toEqual(before);
	});
});

describe("addSeo: the module's name where the project's formatter runs", () => {
	test("formatted: the routes from a module of 25 are written; where no formatter runs, refused naming the install, nothing written", () => {
		const dir = project(true);
		const module = "AVeryLongModuleNameIndeed";
		addModule(dir, { name: module, formatted: true });
		addEntity(dir, { name: module, formatted: true });
		addFlow(dir, {
			module,
			name: "ship",
			flow: "link:/f",
			runtime: "link:/r",
			formatted: true,
		});
		addClient(dir, { client: "web", form: "ssr", base: "/" });
		const before = tree(dir);
		expect(() => addSeo(dir, { module })).toThrow(
			new Error(
				`the module name "${module}" is longer than 16 characters: its entity's decide.ts would pass the project's 80 columns, which its lint refuses; run pnpm install first and the name is taken`,
			),
		);
		expect(tree(dir)).toEqual(before);
		const result = addSeo(dir, { module, formatted: true });
		expect(result.written).toContain(`backend/src/modules/${module}/purge.ts`);
	});
});
