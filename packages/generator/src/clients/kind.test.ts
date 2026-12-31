import {
	mkdtempSync,
	readdirSync,
	readFileSync,
	rmSync,
	writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
	CLIENT_FORMS,
	FORM_RENDERS,
	type PageRender,
	readService,
	readTree,
} from "@psytogen/mapper";
import { afterEach, describe, expect, test, vi } from "vitest";
import { addClient } from "../add-client.js";
import { addEntity } from "../add-entity.js";
import { addFlow } from "../add-flow.js";
import { addModule } from "../add-module.js";
import { addPage, PAGE_NAME_MAX } from "../add-page.js";
import { addSeo } from "../add-seo.js";
import { BACKEND_PACKAGE, mergeBackendPackage } from "../backend-package.js";
import { newProject } from "../new-project.js";
import { readTemplates, templateDirectory } from "../templates.js";
import {
	type ClientKind,
	type ClientPlace,
	COMPOSE,
	chosenClient,
	clientDeclaration,
	clientFormProblem,
	clientVolume,
	forAgentType,
	KIND_FORMS,
	KINDS,
	kindOf,
	type PageInput,
	placeValues,
	SHARED_CLIENT,
	webProviderLines,
} from "./index.js";

vi.setConfig({ testTimeout: 30_000 });

const WEB: ClientPlace = { name: "web", base: "/", port: 5173 };

const made: string[] = [];
afterEach(() => {
	for (const dir of made.splice(0))
		rmSync(dir, { recursive: true, force: true });
});

function tree(dir: string): Record<string, string> {
	const out: [string, string][] = [];
	const walk = (prefix: string) => {
		for (const entry of readdirSync(join(dir, prefix), {
			withFileTypes: true,
		})) {
			const path = prefix === "" ? entry.name : `${prefix}/${entry.name}`;
			if (entry.isDirectory()) walk(path);
			else out.push([path, readFileSync(join(dir, path), "utf8")]);
		}
	};
	walk("");
	out.sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0));
	return Object.fromEntries(out);
}

function project(auth: boolean): string {
	const dir = mkdtempSync(join(tmpdir(), "psytogen-kind-"));
	made.push(dir);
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

const anchorLine = (anchor: string) =>
	new RegExp(
		`^\\s*(// psytogen:${anchor}|<!-- psytogen:${anchor} -->|\\{/\\* psytogen:${anchor} \\*/\\}|# psytogen:${anchor})$`,
		"m",
	);
const count = (text: string, anchor: string) =>
	text.split("\n").filter((line) => anchorLine(anchor).test(line)).length;

const FLOW_LINE = "const FLOW: ChatFlow = {\n";

const PANEL_IMPORT =
	'import { type ChatFlow, ChatPanel } from "../ChatPanel.tsx";\n';
const PANEL =
	"\treturn <ChatPanel title={TITLE} id={id} page={PAGE} flow={FLOW} />;\n";

const asAgentType = (page: string) =>
	page
		.replace(FLOW_LINE, "const FLOW: AgentTypeFlow = {\n")
		.replace(
			"\tsignal: flows.shipSignal,\n",
			"\tsignal: flows.shipSignal,\n\tsend: flows.shipSend,\n",
		)
		.replace(
			PANEL_IMPORT,
			'import {\n\ttype AgentTypeFlow,\n\tConversationPanel,\n} from "../ConversationPanel.tsx";\n',
		)
		.replace(
			PANEL,
			"\treturn <ConversationPanel title={TITLE} id={id} page={PAGE} flow={FLOW} />;\n",
		);

function chatPage(kind: ClientKind, conversation = false): string {
	const input: PageInput = {
		client: { name: "web" },
		paths: "@demo/backend/paths/web",
		name: "chat",
		Name: "Chat",
		path: "/orders/:id/chat",
		streams: "Order.ship",
		flow: "ship",
		key: "order",
		...(FORM_RENDERS[kind.form].length === 0 ? {} : { render: "client" }),
		...(conversation ? { conversation: true as const } : {}),
		guarded: true,
		access: "signed-in",
		auth: true,
		declaration: {
			file: "backend/src/providers/pages/pages.ts",
			anchor: "pages",
			lines: [],
		},
	};
	return kind.page.write(input).files[
		"clients/web/src/pages/ChatPage.tsx"
	] as string;
}

describe("a chat page for an agent type (forAgentType)", () => {
	const FIXTURE = readFileSync(
		new URL(
			"../../fixtures/add-page/streams/clients/web/src/pages/ChatPage.tsx",
			import.meta.url,
		),
		"utf8",
	);

	const PLAIN = chatPage(kindOf("spa") as ClientKind);

	test("the spa page for an agent type is the plain page with ConversationPanel for its body, AgentTypeFlow for FLOW and its send after its signal, every other line the plain page's, naming no agent; the plain page, byte-equal to fixtures/add-page/streams/, starts through the flow's start", () => {
		const spa = kindOf("spa") as ClientKind;
		expect(PLAIN).toBe(FIXTURE);
		expect(PLAIN).toContain("\tstart: flows.shipStart,\n");
		const given = chatPage(spa, true);
		expect(given).toBe(asAgentType(PLAIN));
		expect(given).not.toMatch(/agent(?!type)/i);
		for (const line of given.split("\n")) {
			expect(line.replaceAll("\t", "  ").length, line).toBeLessThanOrEqual(80);
		}
	});

	test("forAgentType on a text holding no first line of FLOW, no signal line of the flow, or not the panel's import or its line, throws naming the line", () => {
		expect(() => forAgentType(PLAIN, "triage")).toThrow(
			"signal: flows.triageSignal,",
		);
		expect(() => forAgentType(PLAIN.replace(FLOW_LINE, ""), "ship")).toThrow(
			"const FLOW: ChatFlow = {",
		);
		expect(() => forAgentType(PLAIN.replace(PANEL_IMPORT, ""), "ship")).toThrow(
			PANEL_IMPORT.trim(),
		);
		expect(() => forAgentType(PLAIN.replace(PANEL, ""), "ship")).toThrow(
			PANEL.trim(),
		);
	});
});

describe("the registry", () => {
	test("add page on a client declared with a form that has no kind is refused naming the forms, nothing written", () => {
		const dir = project(true);
		addModule(dir, { name: "Order" });
		addEntity(dir, { name: "Order" });
		addClient(dir, { client: "web", form: "spa", base: "/" });
		const path = join(dir, "backend/psytogen.ts");
		writeFileSync(
			path,
			readFileSync(path, "utf8").replace('form: "spa"', 'form: "nope"'),
		);
		const before = tree(dir);
		expect(() => addPage(dir, { name: "about", path: "/about" })).toThrow(
			'add page is refused: backend/psytogen.ts declares the client web with form "nope", which has no client kind here; the forms are spa, ssr',
		);
		expect(tree(dir)).toEqual(before);
	});
	test("addClient with a form that has no kind writes nothing", () => {
		const dir = project(true);
		const before = tree(dir);
		expect(() =>
			addClient(dir, {
				client: "web",
				form: "nope" as unknown as "spa",
				base: "/",
			}),
		).toThrow('add client: no such client form "nope"');
		expect(tree(dir)).toEqual(before);
	});
	test("each kind's form is one of the mapper's, once; the forms offered are the kinds', in order", () => {
		expect(KINDS.length).toBeGreaterThan(0);
		for (const kind of KINDS) expect(CLIENT_FORMS).toContain(kind.form);
		expect(new Set(KIND_FORMS).size).toBe(KINDS.length);
		expect(KIND_FORMS).toEqual(KINDS.map((k) => k.form));
		expect(KIND_FORMS).toEqual(["spa", "ssr"]);
	});
	test("kindOf finds a kind by form, none for another; the refusal names the forms", () => {
		expect(kindOf("spa")?.form).toBe("spa");
		expect(kindOf("nope")).toBeUndefined();
		expect(kindOf("ssr")?.form).toBe("ssr");
		expect(clientFormProblem("--client", "nope")).toBe(
			"--client nope: no such client form; the forms are spa, ssr",
		);
		expect(clientFormProblem("--kind", "spa")).toBeUndefined();
	});
	test("chosenClient reads the declared form; no client refused; a form with no kind refused naming the forms", () => {
		const dir = project(false);
		expect(() => chosenClient(dir, "add page", undefined)).toThrow(
			"add page needs a client: backend/psytogen.ts declares none",
		);
		addClient(dir, { client: "web", form: "spa", base: "/" });
		expect(chosenClient(dir, "add page", undefined).kind.form).toBe("spa");
		const path = join(dir, "backend/psytogen.ts");
		const text = readFileSync(path, "utf8");
		writeFileSync(path, text.replace('form: "spa"', 'form: "ssr"'));
		expect(chosenClient(dir, "add page", undefined).kind.form).toBe("ssr");
		writeFileSync(path, text.replace('form: "spa"', 'form: "nope"'));
		expect(() => chosenClient(dir, "add page", undefined)).toThrow(
			'backend/psytogen.ts declares the client web with form "nope", which has no client kind here; the forms are spa, ssr',
		);
	});
	test("add page's --render follows FORM_RENDERS: required naming the renders for a form that takes any, refused for one that takes none, nothing written", () => {
		for (const kind of KINDS) {
			const dir = project(true);
			addClient(dir, { client: "web", form: kind.form, base: "/" });
			const before = tree(dir);
			const renders = FORM_RENDERS[kind.form];
			const about = { name: "about", path: "/about", access: "anyone" };
			if (renders.length > 0) {
				expect(() => addPage(dir, about), kind.form).toThrow(
					`add page needs --render for a client of form "${kind.form}": ${renders.join(", ")}`,
				);
			} else {
				expect(() => addPage(dir, { ...about, render: "server" })).toThrow(
					`--render server is refused: a client of form "${kind.form}" takes no --render`,
				);
			}
			expect(tree(dir), kind.form).toEqual(before);
		}
	});
});

for (const kind of KINDS) {
	describe(`the kind contract: ${kind.form}`, () => {
		for (const auth of [true, false]) {
			test(`its sets exist, its server sets and its provider's too, the shared set first, no placeholder but the project's and the client's (auth ${auth})`, () => {
				const sets = kind.sets(auth);
				expect(sets[0]).toBe(SHARED_CLIENT);
				const values = [
					"name",
					"mapper",
					"runtime",
					...Object.keys(placeValues(WEB)),
				];
				for (const set of [
					...sets,
					...kind.server.sets(auth),
					...kind.server.web(auth),
				]) {
					const files = readTemplates(templateDirectory(set));
					expect(Object.keys(files).length, set).toBeGreaterThan(0);
					for (const [path, text] of Object.entries(files)) {
						for (const [, key] of text.matchAll(/\{\{([^}]*)\}\}/g)) {
							expect(values, `${set}/${path}`).toContain(key);
						}
					}
				}
			});

			test(`its lines name anchors new writes once, or its own server sets write once, the declaration naming its form (auth ${auth})`, () => {
				const dir = project(auth);
				const own: Record<string, string> = {};
				for (const set of kind.server.sets(auth)) {
					for (const [path, text] of Object.entries(
						readTemplates(templateDirectory(set)),
					)) {
						own[`backend/${path}`] = text;
					}
				}
				for (const line of kind.lines(auth, WEB)) {
					const text =
						own[line.file] ?? readFileSync(join(dir, line.file), "utf8");
					expect(count(text, line.anchor), `${line.file} ${line.anchor}`).toBe(
						1,
					);
				}
				expect(
					kind.lines(auth, WEB).find((l) => l.anchor === "clients")?.lines,
				).toEqual(clientDeclaration("web", kind.form));
			});

			test(`its files round-trip through the writer, every insertion made, the bullet inserted; again, nothing written, no byte changed (auth ${auth})`, () => {
				const dir = project(auth);
				const first = addClient(dir, {
					client: "web",
					form: kind.form,
					base: "/",
				});
				expect(first.written.length).toBeGreaterThan(0);
				expect(first.skipped).toEqual([]);
				for (const i of first.insertions)
					expect(i.outcome, i.anchor).toBe("inserted");
				const before = tree(dir);
				const again = addClient(dir, {
					client: "web",
					form: kind.form,
					base: "/",
				});
				expect(again.written).toEqual([]);
				expect(tree(dir)).toEqual(before);
			});
		}

		test("its compose lines: the client's volume first, each block at an anchor new writes once in compose.yaml, with or without auth, every line a list item; addClient makes each there, and again finds each present", () => {
			expect(kind.compose(WEB).slice(0, 2)).toEqual(clientVolume("web"));
			for (const auth of [true, false]) {
				const dir = project(auth);
				const text = readFileSync(join(dir, COMPOSE), "utf8");
				for (const { anchor, lines } of kind.compose(WEB)) {
					expect(count(text, anchor), `${COMPOSE} ${anchor}`).toBe(1);
					for (const line of lines) expect(line).toMatch(/^(- \S|\w+: ?)/);
				}
				const compose = (result: ReturnType<typeof addClient>) =>
					result.insertions
						.filter((i) => i.file === COMPOSE)
						.map((i) => [i.anchor, i.outcome]);
				expect(
					compose(
						addClient(dir, { client: "web", form: kind.form, base: "/" }),
					),
				).toEqual(kind.compose(WEB).map(({ anchor }) => [anchor, "inserted"]));
				expect(
					compose(
						addClient(dir, { client: "web", form: kind.form, base: "/" }),
					),
				).toEqual(kind.compose(WEB).map(({ anchor }) => [anchor, "present"]));
			}
		});

		test("its back-end package: on a project new wrote with the kind's patch, addClient writes and prints nothing; on one written without, it writes exactly the dependencies missing and prints only a script whose text differs", () => {
			const { dependencies, devDependencies, scripts } = kind.server;
			const patched = mkdtempSync(join(tmpdir(), "psytogen-kind-"));
			made.push(patched);
			newProject(patched, {
				name: "demo",
				mapper: "link:/m",
				flow: "link:/f",
				runtime: "link:/r",
				cli: "link:/c",
				backendPackage: kind.server,
			});
			const patchedResult = addClient(patched, {
				client: "web",
				form: kind.form,
				base: "/",
			});
			expect(patchedResult).not.toHaveProperty("dependency");
			expect(patchedResult).not.toHaveProperty("dependencies");
			const dir = project(true);
			const json = JSON.parse(readFileSync(join(dir, BACKEND_PACKAGE), "utf8"));
			const missing = (
				wanted: Readonly<Record<string, string>>,
				has: Record<string, string> | undefined,
			) => Object.entries(wanted).filter(([key]) => has?.[key] === undefined);
			const deps = missing(dependencies, json.dependencies);
			const dev = missing(devDependencies, json.devDependencies);
			const run = Object.entries(scripts).filter(
				([key, value]) => json.scripts?.[key] !== value,
			);
			const result = addClient(dir, {
				client: "web",
				form: kind.form,
				base: "/",
			});
			expect(result.dependencies ?? []).toEqual(
				[...deps, ...dev].map(([key, value]) => `${key}@${value}`),
			);
			const after = JSON.parse(
				readFileSync(join(dir, BACKEND_PACKAGE), "utf8"),
			);
			for (const [key, value] of deps) {
				expect(after.dependencies[key]).toBe(value);
			}
			for (const [key, value] of dev) {
				expect(after.devDependencies[key]).toBe(value);
			}
			const differing = run.filter(
				([key]) => json.scripts?.[key] !== undefined,
			);
			if (differing.length === 0) {
				expect(result.dependency).toBeUndefined();
			} else {
				for (const [key, value] of differing) {
					expect(result.dependency).toContain(`'scripts.${key}=${value}'`);
					expect(after.scripts[key]).toBe(json.scripts[key]);
				}
				expect(result.dependency).not.toContain(" add ");
			}
			const text = readFileSync(join(dir, BACKEND_PACKAGE), "utf8");
			expect(
				mergeBackendPackage(text, {
					dependencies: {},
					devDependencies: {},
					scripts: {},
				}),
			).toBe(text);
		});

		test("its web provider: its provider's sets hold web.ts exporting mountWeb, and its lines end with webProviderLines(place), with and without auth", () => {
			const web = webProviderLines(WEB);
			expect(web.length).toBeGreaterThan(0);
			for (const auth of [true, false]) {
				const files: Record<string, string> = {};
				for (const set of kind.server.web(auth)) {
					Object.assign(files, readTemplates(templateDirectory(set)));
				}
				expect(files["web.ts"], `auth ${auth}`).toMatch(
					/^export function mountWeb\(\s*app: FastifyInstance\b/m,
				);
				expect(
					kind.lines(auth, WEB).slice(-web.length),
					`auth ${auth}`,
				).toEqual(web);
			}
			const imported = webProviderLines({
				name: "abcdefghijkl",
				base: "/",
				port: 5173,
			}).find((each) => each.anchor === "route-imports");
			const line =
				'import { mountWeb as mountAbcdefghijklClient } from "../clients/abcdefghijkl/web.ts";';
			expect(imported?.lines).toEqual([line]);
			expect(line.length).toBe(85);
		});

		test("its web provider loads nothing by a computed specifier: every import( of its sets' code, with and without auth, is given a string, which the layer rule reads", () => {
			for (const auth of [true, false]) {
				const files: Record<string, string> = {};
				for (const set of kind.server.web(auth)) {
					Object.assign(files, readTemplates(templateDirectory(set)));
				}
				const computed = Object.entries(files)
					.filter(
						([path, text]) =>
							!/\.test\.tsx?$/.test(path) && /\bimport\((?!["`])/.test(text),
					)
					.map(([path]) => path);
				expect(computed, `auth ${auth}`).toEqual([]);
			}
		});

		test("its bullet is one block, its first line naming the client and the form", () => {
			const lines = kind.bullet("demo", WEB);
			expect(lines.length).toBeGreaterThan(0);
			expect(lines[0]).toMatch(/^- /);
			expect(lines[0]).toContain(`form \`${kind.form}\``);
			expect(lines[0]).toMatch(/^- The client `web`: `clients\/web\/`/);
			for (const line of lines.slice(1)) expect(line).toMatch(/^ {2}\S/);
		});

		test("its chat page for an agent type: the page of a flow with ConversationPanel for its body, AgentTypeFlow for FLOW and its send after its signal, nothing else moved; neither names an agent", () => {
			const plain = chatPage(kind);
			expect(plain).toContain(FLOW_LINE);
			expect(plain).toContain("\tstart: flows.shipStart,\n");
			expect(chatPage(kind, true)).toBe(asAgentType(plain));
			expect(chatPage(kind, true)).not.toMatch(/agent(?!type)/i);
		});

		for (const auth of [true, false]) {
			test(`its page writer: three pages, two with names of PAGE_NAME_MAX (a reading page's route under the guard the widest), each insertion at an anchor its own templates hold, every line of each file inserted into within 80 columns, each page sighted once by the map's rule for its form (auth ${auth})`, () => {
				const dir = project(auth);
				addModule(dir, { name: "Order" });
				addEntity(dir, { name: "Order" });
				addFlow(dir, {
					module: "Order",
					name: "ship",
					flow: "link:/f",
					runtime: "link:/r",
				});
				addClient(dir, { client: "web", form: kind.form, base: "/" });
				const name = `a${"b".repeat(PAGE_NAME_MAX - 1)}`;
				const reading = `o${"b".repeat(PAGE_NAME_MAX - 1)}`;
				const renders = FORM_RENDERS[kind.form];
				const render = (wanted: PageRender) =>
					renders.length === 0
						? {}
						: {
								render: (renders.includes(wanted)
									? wanted
									: renders.at(-1)) as string,
							};
				const pages = [
					{
						name,
						path: "/plain",
						...render("static"),
						...(renders.includes("static") ? { access: "anyone" } : {}),
					},
					{
						name: reading,
						path: "/orders/:id",
						reads: "Order",
						...render("server"),
					},
					{
						name: "chat",
						path: "/chat/:id",
						streams: "Order.ship",
						tools: ["get"],
						...render("client"),
					},
				];
				const touched = new Set<string>();
				for (const page of pages) {
					const result = addPage(dir, page);
					for (const i of result.insertions) touched.add(i.file);
					for (const i of result.insertions) {
						expect(i.outcome, `${page.name} ${i.file} ${i.anchor}`).toBe(
							"inserted",
						);
					}
				}
				for (const file of touched) {
					for (const line of readFileSync(join(dir, file), "utf8").split(
						"\n",
					)) {
						expect(
							line.replaceAll("\t", "  ").length,
							`${file}: ${line}`,
						).toBeLessThanOrEqual(80);
					}
				}
				const sighted = readService(
					dir,
					{
						clients: [{ name: "web", path: "clients/web", form: kind.form }],
					},
					readTree(dir, { packages: { "@demo/backend": "backend" } }),
				).pages.map((p) => p.path);
				for (const page of pages) {
					expect(
						sighted.filter((p) => p === page.path),
						page.path,
					).toHaveLength(1);
				}
			});
		}

		test("add seo, for a form a crawler reads no page of, is refused naming the form, nothing written", () => {
			if (kind.seo) return;
			const dir = project(true);
			addModule(dir, { name: "Order" });
			addEntity(dir, { name: "Order" });
			addFlow(dir, {
				module: "Order",
				name: "ship",
				flow: "link:/f",
				runtime: "link:/r",
			});
			addClient(dir, { client: "web", form: kind.form, base: "/" });
			const before = tree(dir);
			expect(() => addSeo(dir, { module: "Order" })).toThrow(
				`add seo writes nothing for a client of form "${kind.form}"`,
			);
			expect(tree(dir)).toEqual(before);
		});
	});
}
