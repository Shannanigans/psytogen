import {
	mkdtempSync,
	readdirSync,
	readFileSync,
	rmSync,
	writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { afterEach, describe, expect, test, vi } from "vitest";
import { addAgent } from "../add-agent.js";
import { addAgentType } from "../add-agent-type.js";
import { addClient } from "../add-client.js";
import { addEntity } from "../add-entity.js";
import { addFlow } from "../add-flow.js";
import { addModule } from "../add-module.js";
import { addPage } from "../add-page.js";
import { mergeBackendPackage } from "../backend-package.js";
import { newProject } from "../new-project.js";
import { SITE_ORIGIN, ssr } from "./ssr.js";

vi.setConfig({ testTimeout: 30_000 });

const made: string[] = [];
afterEach(() => {
	for (const dir of made.splice(0))
		rmSync(dir, { recursive: true, force: true });
});

const fixture = (file: string): string =>
	readFileSync(
		new URL(`../../fixtures/add-client/ssr/${file}`, import.meta.url),
		"utf8",
	);

const WITH_AUTH = fixture("expected-files.txt").trimEnd().split("\n");
const NO_AUTH = fixture("expected-files-no-auth.txt").trimEnd().split("\n");

type Section = {
	file: string;
	anchor: string;
	auth: boolean;
	lines: string[];
	kept: string[];
	keptWithAuth: string[];
};

const SECTIONS: Section[] = (() => {
	const sections: Section[] = [];
	for (const line of fixture("expected-lines.txt").trimEnd().split("\n")) {
		if (line.startsWith("#")) continue;
		const head = /^== (\S+) (\S+)( \(auth\))?$/.exec(line);
		if (head !== null) {
			sections.push({
				file: head[1] as string,
				anchor: head[2] as string,
				auth: head[3] !== undefined,
				lines: [],
				kept: [],
				keptWithAuth: [],
			});
			continue;
		}
		if (line.startsWith("=a ")) {
			sections.at(-1)?.keptWithAuth.push(line.slice(3));
		} else if (line.startsWith("= ")) sections.at(-1)?.kept.push(line.slice(2));
		else sections.at(-1)?.lines.push(line);
	}
	return sections;
})();

function project(auth: boolean): string {
	const dir = mkdtempSync(join(tmpdir(), "psytogen-ssr-"));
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

const anchorLine = (file: string, anchor: string): string =>
	file.endsWith(".md")
		? `<!-- psytogen:${anchor} -->`
		: file.endsWith(".yaml")
			? `# psytogen:${anchor}`
			: `// psytogen:${anchor}`;

function above(section: Section): string {
	const indent = /^\s*/.exec(section.lines[0] as string)?.[0] ?? "";
	const kept = section.kept.map((line) => `${line}\n`).join("");
	return `${section.lines.join("\n")}\n${kept}${indent}${anchorLine(section.file, section.anchor)}\n`;
}

for (const auth of [true, false]) {
	const expected = auth ? WITH_AUTH : NO_AUTH;
	const sections = SECTIONS.filter((s) => auth || !s.auth).map((s) => ({
		...s,
		kept: [...s.kept, ...(auth ? s.keptWithAuth : [])],
	}));
	describe(`addClient --kind ssr ${auth ? "with" : "without"} auth`, () => {
		test(`writes exactly the ${expected.length} hand-written files, ${expected.length - 6} under client/ and the web provider's 6 under backend/ (its purge adapter among them), and nothing else; .env.example given SITE_ORIGIN among written`, () => {
			const dir = project(auth);
			const before = tree(dir);
			const result = addClient(dir, { client: "web", form: "ssr", base: "/" });
			expect(result.written).toEqual([".env.example", ...expected]);
			expect(result.skipped).toEqual([]);
			expect(
				Object.keys(tree(dir)).filter((path) => !(path in before)),
			).toEqual(expected);
		});

		test("makes each insertion of the fixture directly above its anchor, in order, and no other edit", () => {
			const dir = project(auth);
			const before = tree(dir);
			const result = addClient(dir, { client: "web", form: "ssr", base: "/" });
			expect(
				result.insertions.map((i) => [i.file, i.anchor, i.outcome]),
			).toEqual(sections.map((s) => [s.file, s.anchor, "inserted"]));
			for (const section of sections) {
				expect(
					read(dir, section.file),
					`${section.file} ${section.anchor}`,
				).toContain(above(section));
			}
			const changed = Object.keys(before).filter(
				(path) => read(dir, path) !== before[path],
			);
			const files = [
				"CLAUDE.md",
				"compose.yaml",
				"backend/psytogen.ts",
				"backend/src/wiring/server/app.ts",
				"tsconfig.json",
			];
			expect(changed).toEqual(
				[".env.example", ...files, "backend/package.json"].sort(),
			);
			expect(read(dir, ".env.example")).toBe(
				`${before[".env.example"]}${SITE_ORIGIN.lines.join("\n")}\n`,
			);
			for (const file of files) {
				let text = read(dir, file);
				for (const section of sections.filter((s) => s.file === file)) {
					text = text.replace(`${section.lines.join("\n")}\n`, "");
				}
				expect(text, file).toBe(before[file]);
			}
		});
	});
}

describe("the back-end package", () => {
	test("on a project new wrote without the kind's patch, the dependencies are written into backend/package.json as pnpm writes them; the dev script, held in another text, is never changed and its line printed by hand", () => {
		const dir = project(true);
		const path = join(dir, "backend", "package.json");
		const before = readFileSync(path, "utf8");
		const result = addClient(dir, { client: "web", form: "ssr", base: "/" });
		expect(result.dependencies).toEqual([
			"@fastify/middie@9.3.6",
			"@fastify/static@10.1.12",
			"react@19.3.1",
			"react-dom@19.3.1",
			"react-router@8.5.3",
			"vite@8.3.7",
		]);
		expect(result.dependency).toBe(
			"pnpm --filter @demo/backend pkg set 'scripts.dev=NODE_ENV=development node --watch-path=src src/wiring/server/index.ts'",
		);
		const json = JSON.parse(before);
		json.dependencies = {
			...json.dependencies,
			"@fastify/middie": "9.3.6",
			"@fastify/static": "10.1.12",
			react: "19.3.1",
			"react-dom": "19.3.1",
			"react-router": "8.5.3",
		};
		json.devDependencies = { ...json.devDependencies, vite: "8.3.7" };
		json.exports = { ...json.exports, "./paths/web": "./src/paths/web.ts" };
		expect(readFileSync(path, "utf8")).toBe(
			mergeBackendPackage(before, {
				dependencies: {
					"@fastify/middie": "9.3.6",
					"@fastify/static": "10.1.12",
					react: "19.3.1",
					"react-dom": "19.3.1",
					"react-router": "8.5.3",
				},
				devDependencies: { vite: "8.3.7" },
				scripts: {},
				exports: { "./paths/web": "./src/paths/web.ts" },
			}),
		);
		expect(JSON.parse(readFileSync(path, "utf8"))).toEqual(json);
		json.scripts.dev =
			"NODE_ENV=development node --watch-path=src src/wiring/server/index.ts";
		writeFileSync(path, `${JSON.stringify(json, null, "\t")}\n`);
		const again = addClient(dir, { client: "web", form: "ssr", base: "/" });
		expect(again).not.toHaveProperty("dependency");
		expect(again).not.toHaveProperty("dependencies");
	});
});

describe("a project with no content-security policy's provider", () => {
	test("a project with no backend/src/providers/csp/csp.ts: add client --kind ssr is refused, nothing written", () => {
		for (const auth of [true, false]) {
			const dir = project(auth);
			rmSync(join(dir, "backend/src/providers/csp/csp.ts"));
			const before = tree(dir);
			expect(() =>
				addClient(dir, { client: "web", form: "ssr", base: "/" }),
			).toThrow(
				"add client is refused, nothing written: backend/src/providers/csp/csp.ts is absent, and what the kind writes imports it",
			);
			expect(tree(dir)).toEqual(before);
		}
	});
});

function withClient(auth: boolean): string {
	const dir = project(auth);
	addModule(dir, { name: "Order" });
	addEntity(dir, { name: "Order" });
	addFlow(dir, {
		module: "Order",
		name: "ship",
		flow: "link:/f",
		runtime: "link:/r",
	});
	addClient(dir, { client: "web", form: "ssr", base: "/" });
	return dir;
}

function page(file: string, values: Record<string, string>): string {
	let text = readFileSync(
		new URL(`../../templates/clients/ssr/page/${file}`, import.meta.url),
		"utf8",
	);
	for (const [key, value] of Object.entries(values)) {
		text = text.replaceAll(`{{${key}}}`, value);
	}
	return text;
}

describe("the ssr page writer", () => {
	test("a reads page: its module and its .server.ts the templates substituted, and each insertion's exact lines, in order", () => {
		const dir = withClient(true);
		const result = addPage(dir, {
			name: "order",
			path: "/orders/:id",
			reads: "Order",
			render: "server",
		});
		expect(result.written).toEqual([
			"clients/web/src/pages/OrderPage.server.ts",
			"clients/web/src/pages/OrderPage.tsx",
		]);
		const values = {
			name: "order",
			Name: "Order",
			key: "order",
			Entity: "Order",
			access: "signed-in",
		};
		expect(read(dir, "clients/web/src/pages/OrderPage.tsx")).toBe(
			page("server/reads/Page.tsx", values),
		);
		expect(read(dir, "clients/web/src/pages/OrderPage.server.ts")).toBe(
			page("server/reads/Page.server.ts", values),
		);
		expect(
			result.insertions.map((i) => [i.file, i.anchor, i.lines, i.outcome]),
		).toEqual([
			[
				"clients/web/src/routes.ts",
				"guarded-page-routes",
				['route(urls.order(":id"), "./pages/OrderPage.tsx"),'],
				"inserted",
			],
			[
				"backend/src/paths/web.ts",
				"page-urls",
				[`order: (id: string) => \`/orders/\${id}\`,`],
				"inserted",
			],
			[
				"backend/src/paths/web.test.ts",
				"page-urls",
				['expect(urls.order(":id")).toBe("/orders/:id");'],
				"inserted",
			],
			[
				"backend/src/providers/pages/pages.ts",
				"pages",
				[
					"export const webOrderPage = definePage({",
					'\tname: "order",',
					'\tclient: "web",',
					'\treads: ["Order"],',
					"\ttools: [],",
					"});",
				],
				"inserted",
			],
			[
				"clients/web/src/routes.test.tsx",
				"page-imports",
				['import * as OrderRoute from "./pages/OrderPage.tsx";'],
				"inserted",
			],
			[
				"clients/web/src/routes.test.tsx",
				"page-tests",
				[
					'test("the order page\'s loader reads through the caller", async () => {',
					"\tconst get = async ({ id }: { id: string }) => ({ state: { id }, seq: 1 });",
					"\tconst caller = { order: { get } };",
					"\tconst context = { get: () => caller };",
					'\tconst args = { context, params: { id: "one" } } as never;',
					"\tconst loaded = await OrderRoute.loader(args);",
					'\texpect(loaded).toEqual({ state: { id: "one" }, seq: 1 });',
					"});",
					"",
					'test("the order page renders the state its loader read", () => {',
					"\tconst Component = OrderRoute.default;",
					"\tconst Stub = createRoutesStub([",
					'\t\t{ id: "page", path: "*", Component, loader: () => null },',
					"\t]);",
					'\tconst loaderData = { page: { state: { id: "one" }, seq: 1 } };',
					"\tconst html = renderToString(<Stub hydrationData={{ loaderData }} />);",
					'\texpect(html).toContain("<h1>Order</h1>");',
					'\texpect(html).toContain("seq <!-- -->1");',
					"});",
					"",
					'test("the order page is a 404 for an entity never written", async () => {',
					"\tconst get = async () => ({ state: null, seq: 0 });",
					"\tconst context = { get: () => ({ order: { get } }) };",
					'\tconst args = { context, params: { id: "none" } } as never;',
					"\tconst thrown = await OrderRoute.loader(args).catch((e: unknown) => e);",
					"\texpect((thrown as Response).status).toBe(404);",
					"});",
					"",
					'test("the order page\'s meta and headers", () => {',
					'\tconst location = { pathname: "/", search: "" };',
					"\tconst tags = OrderRoute.meta({ location });",
					'\texpect(tags).toContainEqual({ title: "Order" });',
					'\texpect(OrderRoute.headers()).toEqual({ "Cache-Control": PRIVATE });',
					"});",
				],
				"inserted",
			],
		]);
	});

	test("a server page: its module the template with its --access, anyone's headers kept by a shared cache, a guarded page's by none (private, no-store); its meta and headers test after its heading", () => {
		const dir = withClient(true);
		const open = addPage(dir, {
			name: "about",
			path: "/about",
			render: "server",
			access: "anyone",
		});
		expect(read(dir, "clients/web/src/pages/AboutPage.tsx")).toBe(
			page("server/Page.tsx", {
				name: "about",
				Name: "About",
				access: "anyone",
			}),
		);
		const guarded = addPage(dir, {
			name: "team",
			path: "/team",
			render: "server",
		});
		expect(read(dir, "clients/web/src/pages/TeamPage.tsx")).toBe(
			page("server/Page.tsx", {
				name: "team",
				Name: "Team",
				access: "signed-in",
			}),
		);
		const tests = (name: string, Name: string, cached: boolean) => [
			`test("the ${name} page renders its heading", () => {`,
			`\tconst Component = ${Name}Route.default;`,
			'\tconst Stub = createRoutesStub([{ path: "*", Component }]);',
			`\texpect(renderToString(<Stub />)).toContain("<h1>${Name}</h1>");`,
			"});",
			"",
			`test("the ${name} page's meta and headers", () => {`,
			'\tconst location = { pathname: "/", search: "" };',
			`\tconst tags = ${Name}Route.meta({ location });`,
			`\texpect(tags).toContainEqual({ title: "${Name}" });`,
			...(cached
				? [`\texpect(${Name}Route.headers()).toHaveProperty("Cache-Control");`]
				: [
						`\texpect(${Name}Route.headers()).toEqual({ "Cache-Control": PRIVATE });`,
					]),
			"});",
		];
		expect(
			open.insertions.find((i) => i.anchor === "page-tests")?.lines,
		).toEqual(tests("about", "About", true));
		expect(
			guarded.insertions.find((i) => i.anchor === "page-tests")?.lines,
		).toEqual(tests("team", "Team", false));
	});

	test("a static page: its module, its urls call at // psytogen:prerender in clients/web/react-router.config.ts, the helper imported with the first static page alone, its route outside the guard; inside the guard it is refused, nothing written", () => {
		const dir = withClient(true);
		const before = tree(dir);
		expect(() =>
			addPage(dir, { name: "about", path: "/about", render: "static" }),
		).toThrow(
			"--render static needs --access anyone: a page rendered at build has no session, so it cannot sit inside the guard",
		);
		expect(tree(dir)).toEqual(before);
		const result = addPage(dir, {
			name: "about",
			path: "/about",
			render: "static",
			access: "anyone",
		});
		expect(result.written).toEqual(["clients/web/src/pages/AboutPage.tsx"]);
		expect(read(dir, "clients/web/src/pages/AboutPage.tsx")).toBe(
			page("static/Page.tsx", { name: "about", Name: "About" }),
		);
		expect(result.insertions.map((i) => [i.file, i.anchor, i.lines])).toEqual([
			[
				"clients/web/src/routes.ts",
				"page-routes",
				['route(urls.about(), "./pages/AboutPage.tsx"),'],
			],
			["backend/src/paths/web.ts", "page-urls", ['about: () => "/about",']],
			[
				"backend/src/paths/web.test.ts",
				"page-urls",
				['expect(urls.about()).toBe("/about");'],
			],
			[
				"clients/web/react-router.config.ts",
				"imports",
				['import { urls } from "@demo/backend/paths/web";'],
			],
			["clients/web/react-router.config.ts", "prerender", ["urls.about(),"]],
			[
				"backend/src/providers/pages/pages.ts",
				"pages",
				[
					"export const webAboutPage = definePage({",
					'\tname: "about",',
					'\tclient: "web",',
					"\treads: [],",
					"\ttools: [],",
					"});",
				],
			],
			[
				"clients/web/src/routes.test.tsx",
				"page-imports",
				['import * as AboutRoute from "./pages/AboutPage.tsx";'],
			],
			[
				"clients/web/src/routes.test.tsx",
				"page-tests",
				[
					'test("the about page renders its heading", () => {',
					"\tconst Component = AboutRoute.default;",
					'\tconst Stub = createRoutesStub([{ path: "*", Component }]);',
					'\texpect(renderToString(<Stub />)).toContain("<h1>About</h1>");',
					"});",
					"",
					'test("the about page\'s meta and headers", () => {',
					'\tconst location = { pathname: "/", search: "" };',
					"\tconst tags = AboutRoute.meta({ location });",
					'\texpect(tags).toContainEqual({ title: "About" });',
					"});",
				],
			],
		]);
		addPage(dir, {
			name: "terms",
			path: "/terms",
			render: "static",
			access: "anyone",
		});
		const config = read(dir, "clients/web/react-router.config.ts");
		expect(config).toMatch(
			/^import \{ urls \} from "@demo\/backend\/paths\/web";\nimport type \{ Config \} from "@react-router\/dev\/config";\n\/\/ psytogen:imports\n/,
		);
		expect(
			config.split('import { urls } from "@demo/backend/paths/web";'),
		).toHaveLength(2);
		expect(config).toContain(
			"\t\turls.about(),\n\t\turls.terms(),\n\t\t// psytogen:prerender\n",
		);
	});

	test("a chat page: rendered in the browser, ChatPanel.tsx, chat.ts and chat.test.ts written while absent, the page's tools in its declaration and none in its component, its tests the heading and the browser render", () => {
		const dir = withClient(false);
		const result = addPage(dir, {
			name: "chat",
			path: "/chat/:id",
			streams: "Order.ship",
			tools: ["get"],
			render: "client",
		});
		expect(result.written).toEqual([
			"clients/web/src/ChatPanel.tsx",
			"clients/web/src/chat.test.ts",
			"clients/web/src/chat.ts",
			"clients/web/src/pages/ChatPage.tsx",
		]);
		const chat = (file: string) =>
			readFileSync(
				new URL(`../../templates/clients/shared/chat/${file}`, import.meta.url),
				"utf8",
			);
		expect(read(dir, "clients/web/src/ChatPanel.tsx")).toBe(
			chat("ChatPanel.tsx"),
		);
		expect(read(dir, "clients/web/src/chat.ts")).toBe(chat("chat.ts"));
		expect(read(dir, "clients/web/src/chat.test.ts")).toBe(
			chat("chat.test.ts"),
		);
		expect(read(dir, "clients/web/src/pages/ChatPage.tsx")).toBe(
			page("client/streams/Page.tsx", {
				name: "chat",
				Name: "Chat",
				key: "order",
				flow: "ship",
				paths: "@demo/backend/paths/web",
			}),
		);
		expect(read(dir, "clients/web/src/pages/ChatPage.tsx")).not.toContain(
			"get",
		);
		const tests = result.insertions.find((i) => i.anchor === "page-tests");
		expect(tests?.lines).toEqual([
			'test("the chat page renders its heading", () => {',
			"\tconst Component = ChatRoute.default;",
			'\tconst Stub = createRoutesStub([{ path: "*", Component }]);',
			'\texpect(renderToString(<Stub />)).toContain("<h1>Chat</h1>");',
			"});",
			"",
			'test("the chat page is rendered in the browser", async () => {',
			'\texpect(ChatRoute).not.toHaveProperty("loader");',
			"\texpect(await ChatRoute.clientLoader()).toBeNull();",
			"\tconst Fallback = ChatRoute.HydrateFallback;",
			'\texpect(renderToString(<Fallback />)).toContain("loading");',
			'\tconst noindex = { name: "robots", content: "noindex" };',
			"\texpect(ChatRoute.meta()).toContainEqual(noindex);",
			"});",
		]);
		const second = addPage(dir, {
			name: "talk",
			path: "/talk/:id",
			streams: "Order.ship",
			render: "client",
		});
		expect(second.written).toEqual(["clients/web/src/pages/TalkPage.tsx"]);
		expect(second.skipped).toEqual([
			"clients/web/src/ChatPanel.tsx",
			"clients/web/src/chat.test.ts",
			"clients/web/src/chat.ts",
		]);
	});

	test("a chat page for an agent type: the flow's chat page with ConversationPanel for its body, AgentTypeFlow for FLOW and its send after its signal, naming no agent, its clientLoader, HydrateFallback and meta as a flow's; for a flow, the template substituted", () => {
		const dir = withClient(true);
		addAgent(dir, { now: new Date("2026-11-04T12:00:00Z") });
		addAgentType(dir, {
			module: "Order",
			name: "triage",
			flow: "link:/f",
			runtime: "link:/r",
			model: "link:/model",
		});
		addPage(dir, {
			name: "talk",
			path: "/talk/:id",
			streams: "Order.triage",
			render: "client",
		});
		const values = {
			name: "talk",
			Name: "Talk",
			key: "order",
			flow: "triage",
			path: "/talk/:id",
			paths: "@demo/backend/paths/web",
		};
		const plain = page("client/streams/Page.tsx", values);
		const flowDoc = "const FLOW: ChatFlow = {\n";
		const given = read(dir, "clients/web/src/pages/TalkPage.tsx");
		expect(given).toBe(
			plain
				.replace(flowDoc, "const FLOW: AgentTypeFlow = {\n")
				.replace(
					"\tsignal: flows.triageSignal,\n",
					"\tsignal: flows.triageSignal,\n\tsend: flows.triageSend,\n",
				)
				.replace(
					'import { type ChatFlow, ChatPanel } from "../ChatPanel.tsx";\n',
					'import {\n\ttype AgentTypeFlow,\n\tConversationPanel,\n} from "../ConversationPanel.tsx";\n',
				)
				.replace(
					"\treturn <ChatPanel title={TITLE} id={id} page={PAGE} flow={FLOW} />;\n",
					"\treturn <ConversationPanel title={TITLE} id={id} page={PAGE} flow={FLOW} />;\n",
				),
		);
		for (const kept of [
			"export async function clientLoader() {\n\treturn null;\n}\n",
			"export function HydrateFallback() {\n\treturn <p>loading</p>;\n}\n",
			'\treturn [{ title: "Talk" }, { name: "robots", content: "noindex" }];\n',
		]) {
			expect(given).toContain(kept);
		}
		const { files } = ssr.page.write({
			...values,
			client: { name: "web" },
			paths: "@demo/backend/paths/web",
			streams: "Order.triage",
			render: "client",
			guarded: true,
			access: "signed-in",
			auth: true,
			declaration: {
				file: "backend/src/providers/pages/pages.ts",
				anchor: "pages",
				lines: [],
			},
		});
		expect(files["clients/web/src/pages/TalkPage.tsx"]).toBe(plain);
	});

	test("each refusal, in its words, nothing written", () => {
		const dir = withClient(true);
		const before = tree(dir);
		const cases: [Parameters<typeof addPage>[1], string][] = [
			[
				{
					name: "order",
					path: "/orders/:id",
					reads: "Order",
					render: "static",
					access: "anyone",
				},
				"--render static refuses --reads: a page rendered at build has no request, so its loader cannot read through the caller; a page reading an entity takes --render server",
			],
			[
				{
					name: "chat",
					path: "/chat/:id",
					streams: "Order.ship",
					render: "static",
				},
				"--render static refuses --streams: a chat page streams in the browser and takes --render client",
			],
			[
				{ name: "about", path: "/about", render: "static" },
				"--render static needs --access anyone: a page rendered at build has no session, so it cannot sit inside the guard",
			],
			[
				{
					name: "order",
					path: "/orders/:id",
					reads: "Order",
					render: "client",
				},
				"--reads takes --render server: a page reading an entity is rendered on the server through the caller, so the first HTML holds its state",
			],
			[
				{
					name: "order",
					path: "/orders/:id",
					reads: "Order",
					render: "server",
					access: "anyone",
				},
				"--reads with --access anyone is refused: with auth the entity's get needs a session, so a page reading an entity is signed-in",
			],
			[
				{
					name: "chat",
					path: "/chat/:id",
					streams: "Order.ship",
					render: "server",
				},
				"--streams takes --render client: a chat page streams in the browser",
			],
			[
				{ name: "about", path: "/about" },
				'add page needs --render for a client of form "ssr": server, client, static',
			],
		];
		for (const [options, refusal] of cases) {
			expect(() => addPage(dir, options), options.name).toThrow(refusal);
		}
		expect(tree(dir)).toEqual(before);
	});
});

describe("the site's origin", () => {
	type Config = (env: { mode: string }) => {
		plugins: unknown[];
		define: Record<string, string>;
	};

	async function configOf(dir: string): Promise<Config> {
		const stubbed = join(dir, "clients", "web", "vite.config.stubbed.ts");
		writeFileSync(
			stubbed,
			read(dir, "clients/web/vite.config.ts")
				.replace(
					'import { reactRouter } from "@react-router/dev/vite";',
					'const reactRouter = () => "react-router";',
				)
				.replace(
					'import { defineConfig } from "vite";',
					"const defineConfig = <T>(config: T): T => config;",
				),
		);
		return ((await import(pathToFileURL(stubbed).href)) as { default: Config })
			.default;
	}

	const origin = (value: string) => ({
		"import.meta.env.SITE_ORIGIN": JSON.stringify(value),
	});

	test("the client's vite.config.ts requires SITE_ORIGIN to build and defines it; in development the server's own address on PORT, 3000 unless set; site.ts reads it, its own literal for a run with no define", async () => {
		const dir = project(false);
		addClient(dir, { client: "web", form: "ssr", base: "/" });
		const config = await configOf(dir);
		try {
			vi.stubEnv("SITE_ORIGIN", undefined);
			vi.stubEnv("PORT", undefined);
			expect(() => config({ mode: "production" })).toThrow(
				new Error(
					"pnpm build needs SITE_ORIGIN set: the site's public origin, as https://example.com",
				),
			);
			expect(config({ mode: "development" }).define).toEqual(
				origin("http://127.0.0.1:3000"),
			);
			vi.stubEnv("PORT", "4000");
			expect(config({ mode: "development" }).define).toEqual(
				origin("http://127.0.0.1:4000"),
			);
			vi.stubEnv("SITE_ORIGIN", "https://example.test/");
			expect(config({ mode: "production" })).toEqual({
				plugins: ["react-router"],
				define: origin("https://example.test"),
			});
		} finally {
			vi.unstubAllEnvs();
		}
		expect(read(dir, "clients/web/src/seo/site.ts")).toContain(
			'export const ORIGIN: string =\n\timport.meta.env.SITE_ORIGIN ?? "http://127.0.0.1:3000";\n',
		);
		expect(
			JSON.parse(read(dir, "clients/web/tsconfig.json")).compilerOptions.types,
		).toEqual(["node", "vite/client"]);
	});

	test("SITE_ORIGIN and PORT read from the shell, else from the root .env, the first holding more than spaces; a shell value empty or only spaces is the file's; nothing set on process.env", async () => {
		const dir = project(false);
		addClient(dir, { client: "web", form: "ssr", base: "/" });
		const config = await configOf(dir);
		const env = (text: string) => writeFileSync(join(dir, ".env"), text);
		try {
			vi.stubEnv("SITE_ORIGIN", undefined);
			vi.stubEnv("PORT", undefined);
			env("SITE_ORIGIN=https://file.test/\nPORT=4000\n");
			expect(config({ mode: "production" }).define).toEqual(
				origin("https://file.test"),
			);
			expect(process.env.SITE_ORIGIN).toBeUndefined();
			expect(process.env.PORT).toBeUndefined();
			env("PORT=4000\n");
			expect(config({ mode: "development" }).define).toEqual(
				origin("http://127.0.0.1:4000"),
			);
			vi.stubEnv("PORT", "4100");
			expect(config({ mode: "development" }).define).toEqual(
				origin("http://127.0.0.1:4100"),
			);
			vi.stubEnv("PORT", "");
			expect(config({ mode: "development" }).define).toEqual(
				origin("http://127.0.0.1:4000"),
			);
			vi.stubEnv("PORT", "  ");
			expect(config({ mode: "development" }).define).toEqual(
				origin("http://127.0.0.1:4000"),
			);
			env("SITE_ORIGIN=https://file.test\n");
			vi.stubEnv("SITE_ORIGIN", "");
			expect(config({ mode: "production" }).define).toEqual(
				origin("https://file.test"),
			);
			vi.stubEnv("SITE_ORIGIN", undefined);
			env("SITE_ORIGIN=\n");
			expect(() => config({ mode: "production" })).toThrow(
				"pnpm build needs SITE_ORIGIN set",
			);
		} finally {
			vi.unstubAllEnvs();
		}
	});
});
