import {
	existsSync,
	mkdirSync,
	mkdtempSync,
	readdirSync,
	readFileSync,
	rmSync,
	writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
	BACKEND_LAYOUT,
	DECLARATION_FILES,
	GENERATED_PARTS,
	generatedPurpose,
	isPlatform,
	SERVICE_DECLARATION,
} from "@psytogen/mapper";
import { parseSync } from "oxc-parser";
import { afterEach, describe, expect, test } from "vitest";
import { FIRST_PORT } from "./add-client.js";
import { COMPOSER, SOURCE } from "./add-module.js";
import { definePageImport, PAGES, placeValues } from "./clients/kind.js";
import {
	filesUnder,
	templateCopies,
	templateMatching,
} from "./fixtures.support.js";
import {
	COMMAND_TEMPLATE_KEYS,
	CORPUS_TEMPLATE_KEYS,
	FLOW_TEMPLATE_KEYS,
	fitted,
	LINE_WIDTH,
	MODULE_TEMPLATE_KEYS,
	PAGE_TEMPLATE_KEYS,
	READ_MODEL_TEMPLATE_KEYS,
	readTemplates,
	SEO_TEMPLATE_KEYS,
	substitute,
	TAB_WIDTH,
	TEMPLATE_KEYS,
	type TemplateSet,
	type TemplateValues,
	templateDirectory,
} from "./templates.js";

const VALUES: TemplateValues = {
	name: "demo",
	packageManager: "pnpm@11.23.0",
	mapper: "link:/m",
	flow: "link:/f",
	runtime: "link:/r",
	cli: "link:/c",
	database: "demo",
	port: "25284",
	effect: "4.0.5",
};

const made: string[] = [];
afterEach(() => {
	for (const dir of made.splice(0)) {
		rmSync(dir, { recursive: true, force: true });
	}
});

const PLACED = [
	"name",
	"mapper",
	"runtime",
	...Object.keys(placeValues({ name: "web", base: "/", port: FIRST_PORT })),
];

describe("substitute", () => {
	test("replaces each key, as often as it appears", () => {
		expect(
			substitute(
				'{"a":"{{name}}","b":"{{name}}/{{cli}}","c":"{{mapper}}","d":"{{packageManager}}"}',
				VALUES,
			),
		).toBe('{"a":"demo","b":"demo/link:/c","c":"link:/m","d":"pnpm@11.23.0"}');
	});

	test("escapes a value as a JSON string's contents", () => {
		expect(substitute('"{{cli}}"', { ...VALUES, cli: 'a"b\\c' })).toBe(
			'"a\\"b\\\\c"',
		);
	});

	test("refuses an unknown placeholder", () => {
		expect(() => substitute("{{nmae}}", VALUES)).toThrow(/nmae/);
	});

	test("takes the values of the set it substitutes; a key not among them is an error", () => {
		expect(substitute('"{{Name}}Created"', { Name: "Order" })).toBe(
			'"OrderCreated"',
		);
		expect(() => substitute('"{{name}}"', { Name: "Order" })).toThrow(
			/\{\{name\}\}/,
		);
		expect(() => substitute('"{{Name}}"', VALUES)).toThrow(/\{\{Name\}\}/);
		expect(() => substitute('"{{toString}}"', { Name: "Order" })).toThrow(
			/toString/,
		);
	});

	test("the module set's one key is Name", () => {
		expect([...MODULE_TEMPLATE_KEYS]).toEqual(["Name"]);
	});

	test("the flow set's keys are Module, flow and retryAnswer, and a reaction's on, kind and entity", () => {
		expect([...FLOW_TEMPLATE_KEYS]).toEqual([
			"Module",
			"flow",
			"retryAnswer",
			"on",
			"kind",
			"entity",
		]);
	});

	test("the keys are the name, the package manager, the mapper and the CLI, then database and port, then the engine's specifier, the run time's and effect's pin", () => {
		expect([...TEMPLATE_KEYS]).toEqual([
			"name",
			"packageManager",
			"mapper",
			"cli",
			"database",
			"port",
			"flow",
			"runtime",
			"effect",
		]);
	});
});

test("no refusal a template words names a source file or a cap's setting to whoever is refused", () => {
	const root = join(templateDirectory("module"), "..");
	const named = readdirSync(root, { recursive: true, encoding: "utf8" })
		.filter((path) => path.endsWith(".ts") && !path.endsWith(".test.ts"))
		.flatMap((path) => {
			const text = readFileSync(join(root, path), "utf8");
			return [
				...text.matchAll(
					/(?:\breason:|\bnext:|\brefuse\(|\brefuseAndTell\(\s*(?:"[^"]*"|`[^`]*`|\w+\(\w+\)),)(?:\s*\([^)]*\) =>)?\s*(["'`])(.*?)\1,?\s*(?:(["'`])(.*?)\3)?/g,
				),
			]
				.map((found) => `${found[2]} ${found[4] ?? ""}`)
				.filter((words) => /\w\.ts\b|\b(?:MAX|MOST)_[A-Z]/.test(words))
				.map((words) => `${path}: ${words}`);
		});
	expect(named).toEqual([]);
});

describe("readTemplates", () => {
	test("reads a directory recursively, dot files included, sorted, forward slashes", () => {
		const dir = mkdtempSync(join(tmpdir(), "psytogen-templates-"));
		made.push(dir);
		mkdirSync(join(dir, "z", "y"), { recursive: true });
		writeFileSync(join(dir, "z", "y", "f.ts"), "f");
		writeFileSync(join(dir, ".dot"), "d");
		writeFileSync(join(dir, "B.md"), "b");
		expect(readTemplates(dir)).toEqual({
			".dot": "d",
			"B.md": "b",
			"z/y/f.ts": "f",
		});
	});

	test("refuses a file name holding a placeholder", () => {
		const dir = mkdtempSync(join(tmpdir(), "psytogen-templates-"));
		made.push(dir);
		writeFileSync(join(dir, "{{name}}.ts"), "");
		expect(() => readTemplates(dir)).toThrow(/placeholder/);
	});

	test("the project and auth templates use only the known placeholders", () => {
		for (const set of ["project", "auth"] as const) {
			const files = readTemplates(templateDirectory(set));
			expect(Object.keys(files).length, set).toBeGreaterThan(0);
			for (const [path, text] of Object.entries(files)) {
				for (const [, key] of text.matchAll(/\{\{([^}]*)\}\}/g)) {
					expect(TEMPLATE_KEYS, `${set}/${path}: {{${key}}}`).toContain(key);
				}
			}
		}
	});

	test("the module templates are its declaration, router and a rule.ts of anchors alone; the entity templates its core's seven files; both use only Name", () => {
		const sets = {
			module: ["module.ts", "router.ts", "rule.ts"],
			entity: [
				"core.test.ts",
				"decide.ts",
				"entities.ts",
				"facts.ts",
				"repository.ts",
				"samples.ts",
				"state.ts",
			],
		} as const;
		for (const [set, paths] of Object.entries(sets)) {
			const files = readTemplates(
				templateDirectory(set as "module" | "entity"),
			);
			expect(Object.keys(files), set).toEqual(paths);
			for (const [path, text] of Object.entries(files)) {
				for (const [, key] of text.matchAll(/\{\{([^}]*)\}\}/g)) {
					expect(MODULE_TEMPLATE_KEYS, `${set}/${path}: {{${key}}}`).toContain(
						key,
					);
				}
			}
		}
		expect(readTemplates(templateDirectory("module"))["rule.ts"]).toBe(
			"// psytogen:imports\n// psytogen:rules\n",
		);
	});

	test("the module's create is stated by its decide.ts and samples.ts alone, and no read model's test names a fact kind: each builds its facts from the module's samples", () => {
		const creating: string[] = [];
		for (const set of ["module", "entity", "read-model", "seo"] as const) {
			for (const [path, text] of Object.entries(
				readTemplates(templateDirectory(set)),
			)) {
				if (text.includes('type: "create"')) creating.push(`${set}/${path}`);
			}
		}
		expect(creating).toEqual(["entity/decide.ts", "entity/samples.ts"]);
		const kinds = Object.entries(readTemplates(templateDirectory("read-model")))
			.filter(([, text]) => /Created['"]/.test(text))
			.map(([path]) => path);
		expect(kinds).toEqual([]);
	});

	test("no flow or agent type template names the module's first fact by the module's name: each test builds its facts from the module's samples", () => {
		const named: string[] = [];
		for (const set of ["flow", "agent-type"] as const) {
			for (const [path, text] of Object.entries(
				readTemplates(templateDirectory(set)),
			)) {
				if (text.includes(`\${MODULE}Created`)) named.push(`${set}/${path}`);
			}
		}
		expect(named).toEqual([]);
	});

	test("no flow or agent type template states the module's create command: the flow's first step runs the service make, and the first flow's start sends the one the module's samples give", () => {
		const creating: string[] = [];
		for (const set of ["flow", "agent-type"] as const) {
			for (const [path, text] of Object.entries(
				readTemplates(templateDirectory(set)),
			)) {
				if (text.includes('type: "create"')) creating.push(`${set}/${path}`);
			}
		}
		expect(creating).toEqual([]);
		const flow = readTemplates(templateDirectory("flow"));
		expect(flow["flows/flow.ts"]).toContain(
			'import { make } from "../services/make.ts";\n',
		);
		expect(flow["flows/flow.ts"]).toContain(
			"inStep(make, { id: input.id }, roleOf),\n",
		);
		const start = flow["create/service.ts"];
		expect(start).toContain('import { sampleCreate } from "../samples.ts";\n');
		expect(start).toContain(
			"try: () => decide(record.state, sampleCreate(id, caller.user?.id)),\n",
		);
	});

	test("the mcp templates are the module Mcp's declaration and surfaces, the tools file, the server, its unit test and, with auth, its integrated test and Auth's three key services, with no placeholder", () => {
		const files = readTemplates(templateDirectory("mcp"));
		expect(Object.keys(files)).toEqual([
			"auth/integrated/mcp.test.ts",
			"auth/keys/issueKey.ts",
			"auth/keys/listKeys.ts",
			"auth/keys/revokeKey.ts",
			"mcp.test.ts",
			"mcp.ts",
			"module.ts",
			"surfaces.ts",
			"tools.ts",
		]);
		for (const [path, text] of Object.entries(files)) {
			expect(text, `mcp/${path}`).not.toMatch(/\{\{/);
		}
		expect(files["tools.ts"]).toContain(
			"export const tools: Tool[] = [\n\t// psytogen:tools\n];\n",
		);
		expect(files["tools.ts"]).toContain(
			'import type { ToolAnnotations } from "@modelcontextprotocol/server";\nimport type {\n\tAgentToolOptions,\n\tSends,\n\tService,\n\tServiceInput,\n\tServiceNeeds,\n\tWhole,\n\tWrites,\n} from "@psytogen/flow";\n// psytogen:imports\n',
		);
		expect(files["tools.ts"]).toContain(
			"readonly service: Whole<S, O, R>;\n\t} & Approval<R>,\n): Tool {",
		);
		for (const server of ["mcp.ts"]) {
			expect(files[server], server).not.toContain("appRouter");
			expect(files[server], server).not.toContain("createCaller");
			expect(files[server], server).toMatch(
				/inputSchema: tool\.service\s*\.input as unknown as StandardSchemaWithJSON,/,
			);
			expect(files[server], server).toContain(
				"annotations: annotationsOf(tool)",
			);
		}
		expect(files["module.ts"]).toContain(
			'name: "Mcp",\n\tpath: "backend/src/wiring/mcp",\n\tlayer: "wiring",',
		);
		expect(files["surfaces.ts"]).toContain(
			'export const mcpSurface = defineSurface({\n\tname: "POST /mcp",\n\tmodule: "Mcp",\n});\n\n// psytogen:surfaces\n',
		);
		expect(files["mcp.ts"]).toContain(
			'app.route({\n\t\tmethod: "POST",\n\t\turl: "/mcp",\n\t\t// psytogen:hooks\n\t\thandler: async (request, reply) => {',
		);
		expect(files["mcp.ts"]).toContain(
			"const session = await request.server.sessions.getSession(request);",
		);
		expect(files["mcp.ts"]).not.toContain("auth.api.getSession");
		expect(files["mcp.ts"]).not.toContain("better-auth");
		expect(files["mcp.ts"]).not.toContain("requireSession");
	});

	test("the surface templates are a module's first surfaces.ts, routes.ts, router.test.ts and routes.test.ts, the auth copies of the tests at auth/router.test.ts and auth/routes.test.ts, with no placeholder", () => {
		const files = readTemplates(templateDirectory("surface"));
		expect(Object.keys(files)).toEqual([
			"auth/router.test.ts",
			"auth/routes.test.ts",
			"router.test.ts",
			"routes.test.ts",
			"routes.ts",
			"surfaces.ts",
		]);
		for (const [path, text] of Object.entries(files)) {
			expect(text, `surface/${path}`).not.toMatch(/\{\{/);
			expect(text, `surface/${path}`).not.toMatch(/biome-ignore/);
		}
		expect(files["surfaces.ts"]).toBe(
			'import { defineSurface } from "@psytogen/mapper/declare";\n\n// psytogen:surfaces\n',
		);
	});

	test("the client templates, clients/shared/client's then clients/spa/client's, and the client-auth overlay, clients/shared/client-auth's then clients/spa/client-auth's: the files listed, using only name, mapper and runtime", () => {
		const shared = readTemplates(templateDirectory("clients/shared/client"));
		const own = readTemplates(templateDirectory("clients/spa/client"));
		const client = { ...shared, ...own };
		const sharedAuth = readTemplates(
			templateDirectory("clients/shared/client-auth"),
		);
		const ownAuth = readTemplates(templateDirectory("clients/spa/client-auth"));
		const overlay = { ...sharedAuth, ...ownAuth };
		expect(Object.keys(shared)).toEqual([
			"public/style.css",
			"src/live.test.ts",
			"src/live.ts",
			"src/trpc.test.ts",
			"src/trpc.ts",
		]);
		expect(Object.keys(sharedAuth).sort()).toEqual([
			"src/AnotherLink.tsx",
			"src/ResetPassword.tsx",
			"src/SignUp.tsx",
			"src/VerifyEmail.tsx",
			"src/auth.test.ts",
			"src/auth.ts",
		]);
		expect(Object.keys(ownAuth)).toEqual([
			"package.json",
			"src/app-routes.test.tsx",
			"src/app-routes.tsx",
			"src/components/AuthRequiredRoute.tsx",
			"src/pages/ResetPasswordPage.tsx",
			"src/pages/SignInPage.tsx",
			"src/pages/SignUpPage.tsx",
			"src/pages/VerifyEmailPage.tsx",
		]);
		expect(Object.keys(client).sort()).toEqual([
			"index.html",
			"package.json",
			"public/style.css",
			"src/app-routes.test.tsx",
			"src/app-routes.tsx",
			"src/live.test.ts",
			"src/live.ts",
			"src/main.tsx",
			"src/pages/HomePage.tsx",
			"src/trpc.test.ts",
			"src/trpc.ts",
			"tsconfig.json",
			"vite.config.ts",
		]);
		expect(Object.keys(overlay).sort()).toEqual([
			"package.json",
			"src/AnotherLink.tsx",
			"src/ResetPassword.tsx",
			"src/SignUp.tsx",
			"src/VerifyEmail.tsx",
			"src/app-routes.test.tsx",
			"src/app-routes.tsx",
			"src/auth.test.ts",
			"src/auth.ts",
			"src/components/AuthRequiredRoute.tsx",
			"src/pages/ResetPasswordPage.tsx",
			"src/pages/SignInPage.tsx",
			"src/pages/SignUpPage.tsx",
			"src/pages/VerifyEmailPage.tsx",
		]);
		for (const [set, files] of [
			["client", client],
			["client-auth", overlay],
		] as const) {
			for (const [path, text] of Object.entries(files)) {
				for (const [, key] of text.matchAll(/\{\{([^}]*)\}\}/g)) {
					expect(PLACED, `${set}/${path}: {{${key}}}`).toContain(key);
				}
			}
		}
		expect(client["index.html"]).not.toMatch(/\{\{/);
		const style = shared["public/style.css"] ?? "";
		const selectors = style.split("\n").filter((line) => /[{,]$/.test(line));
		expect(selectors.filter((line) => /[.#[]/.test(line))).toEqual([]);
		expect(style).not.toMatch(/@import|url\(/);
		expect(client["index.html"]).toContain(
			'<link rel="stylesheet" href="/style.css" />',
		);
		expect(client["src/trpc.ts"]).toContain(
			'condition: (op) => op.type === "subscription",',
		);
		expect(client["src/trpc.ts"]).toContain(
			"export const trpc: TRPCClient<AppRouter> = createTRPCClient<AppRouter>({\n\tlinks: linksFor(),\n});\n",
		);
		for (const line of [
			"export const MAX_URL_LENGTH = 5000;",
			"condition: (op) => !(alone(op).length <= longest),",
			"true: httpLink(over),",
			"false: httpBatchLink({ ...over, maxURLLength: longest }),",
		]) {
			expect(client["src/trpc.ts"]).toContain(line);
		}
		expect(client["src/trpc.test.ts"]).toContain("const LONGEST = 400;");
		expect(client["src/trpc.test.ts"]).not.toContain("MAX_URL_LENGTH");
		expect(client["src/trpc.test.ts"]?.match(/linksFor\(/g)).toHaveLength(3);
		expect(client["src/trpc.test.ts"]).toContain("\t\tLONGEST,\n\t),\n});");
		expect(client["src/trpc.test.ts"]).toContain(
			"links: linksFor({ fetch: answering }, LONGEST),",
		);
		expect(client["src/live.ts"]).toContain(
			"\t\tconst stop = reload(subscribe, onEvent, onTrouble);\n",
		);
		for (const path of [
			"src/live.ts",
			"src/live.test.ts",
			"src/trpc.test.ts",
		]) {
			expect(client[path], path).not.toMatch(/\{\{/);
		}
		expect(client["package.json"]).not.toContain("better-auth");
		expect(overlay["package.json"]).toContain('"better-auth": "1.7.16"');
		const once = (text: string | undefined, line: string) =>
			(text ?? "").split("\n").filter((l) => l === line).length;
		for (const [set, files] of [
			["client", client],
			["client-auth", overlay],
		] as const) {
			for (const [path, line] of [
				["src/app-routes.tsx", "// psytogen:page-imports"],
				["src/app-routes.tsx", "\t\t\t{/* psytogen:page-routes */}"],
				["src/app-routes.test.tsx", "// psytogen:page-tests"],
			] as const) {
				expect(once(files[path], line), `${set}/${path}: ${line}`).toBe(1);
			}
		}
		expect(
			once(
				overlay["src/app-routes.tsx"],
				"\t\t\t\t{/* psytogen:guarded-page-routes */}",
			),
		).toBe(1);
		expect(
			once(overlay["src/app-routes.test.tsx"], "// psytogen:page-imports"),
		).toBe(1);
		expect(client["src/app-routes.test.tsx"]).not.toContain(
			"psytogen:page-imports",
		);
		expect(client["src/app-routes.tsx"]).not.toContain("guarded-page-routes");
	});

	test("the pages' set, clients/shared/pages: the module Pages in the layer providers, a pages.ts declaring none and a urls.ts naming no client, its anchors each once", () => {
		const pages = readTemplates(templateDirectory("clients/shared/pages"));
		expect(Object.keys(pages)).toEqual([
			"src/providers/pages/module.ts",
			"src/providers/pages/pages.ts",
			"src/providers/pages/urls.ts",
		]);
		expect(pages["src/providers/pages/module.ts"]).toContain(
			'layer: "providers",',
		);
		const lines = (pages["src/providers/pages/pages.ts"] ?? "").split("\n");
		for (const anchor of ["// psytogen:pages-imports", "// psytogen:pages"]) {
			expect(lines.filter((line) => line === anchor)).toHaveLength(1);
		}
		const urls = (pages["src/providers/pages/urls.ts"] ?? "").split("\n");
		for (const anchor of [
			"// psytogen:client-urls-imports",
			"\t// psytogen:client-urls",
		]) {
			expect(urls.filter((line) => line === anchor)).toHaveLength(1);
		}
		expect(pages["src/providers/pages/pages.ts"]).not.toMatch(/^import /m);
	});

	test("the paths' sets: clients/shared/paths, the module Paths in the layer paths; clients/shared/client-paths and its auth set, a client's paths.ts and its test, the url anchor once, using only the client's keys", () => {
		const module = readTemplates(templateDirectory("clients/shared/paths"));
		expect(Object.keys(module)).toEqual(["src/paths/module.ts"]);
		expect(module["src/paths/module.ts"]).toContain(
			'\tpath: "backend/src/paths",\n\tlayer: "paths",\n',
		);
		for (const set of [
			"clients/shared/client-paths",
			"clients/shared/client-paths-auth",
		] as const) {
			const files = readTemplates(templateDirectory(set));
			expect(Object.keys(files), set).toEqual(["paths.test.ts", "paths.ts"]);
			const lines = (files["paths.ts"] ?? "").split("\n");
			expect(
				lines.filter((l) => l === "\t// psytogen:page-urls"),
				set,
			).toHaveLength(1);
			expect(files["paths.ts"], set).not.toMatch(/^import /m);
			for (const text of Object.values(files)) {
				for (const [, key] of text.matchAll(/\{\{([^}]*)\}\}/g)) {
					expect(
						[
							"client",
							"home",
							"signIn",
							"signUp",
							"verifyEmail",
							"resetPassword",
						],
						`${set}: {{${key}}}`,
					).toContain(key);
				}
			}
		}
	});

	test("the ssr kind's four sets: clients/ssr/client's nineteen, clients/ssr/client-auth's ten, clients/ssr/backend's three and clients/ssr/web's five, using only the project's and the client's keys", () => {
		const sets = {
			"clients/ssr/client": [
				".gitignore",
				"biome.json",
				"package.json",
				"react-router.config.ts",
				"src/context.test.tsx",
				"src/context.ts",
				"src/entry.client.tsx",
				"src/entry.server.tsx",
				"src/pages/HomePage.tsx",
				"src/root.test.tsx",
				"src/root.tsx",
				"src/routes.test.tsx",
				"src/routes.ts",
				"src/seo/http.test.ts",
				"src/seo/http.ts",
				"src/seo/site.test.ts",
				"src/seo/site.ts",
				"tsconfig.json",
				"vite.config.ts",
			],
			"clients/ssr/client-auth": [
				"package.json",
				"src/components/AuthRequiredRoute.tsx",
				"src/pages/HomePage.server.ts",
				"src/pages/HomePage.tsx",
				"src/pages/ResetPasswordPage.tsx",
				"src/pages/SignInPage.tsx",
				"src/pages/SignUpPage.tsx",
				"src/pages/VerifyEmailPage.tsx",
				"src/routes.test.tsx",
				"src/routes.ts",
			],
			"clients/ssr/backend": [
				"src/providers/purge/module.ts",
				"src/providers/purge/purge.test.ts",
				"src/providers/purge/purge.ts",
			],
			"clients/ssr/web": [
				"caller.test.ts",
				"caller.ts",
				"module.ts",
				"web.test.ts",
				"web.ts",
			],
		} as const;
		for (const [set, paths] of Object.entries(sets)) {
			const files = readTemplates(templateDirectory(set as TemplateSet));
			expect(Object.keys(files), set).toEqual(paths);
			for (const [path, text] of Object.entries(files)) {
				for (const [, key] of text.matchAll(/\{\{([^}]*)\}\}/g)) {
					expect(PLACED, `${set}/${path}: {{${key}}}`).toContain(key);
				}
			}
		}
		const client = readTemplates(templateDirectory("clients/ssr/client"));
		expect(JSON.parse(client["package.json"] as string).scripts).toEqual({
			build: "react-router build",
			typecheck: "tsc -b",
			"test:unit": "vitest run --config ../../vitest.config.ts",
		});
		expect(client["src/context.ts"]).toContain(
			"export const callerContext: RouterContext<Caller> = createContext<Caller>();",
		);
		expect(client["src/context.ts"]).toContain(
			'type ServerContext = Exclude<\n\tParameters<AppRouter["createCaller"]>[0],\n\t(...args: never[]) => unknown\n>;\n',
		);
		expect(client["src/context.ts"]).toContain(
			"export type Session = ServerContext extends { readonly session: infer S }\n\t? S\n\t: null;\n",
		);
		expect(client["src/context.ts"]).toContain(
			"export const sessionContext: RouterContext<Session> = createContext<Session>();",
		);
		expect(client["src/entry.server.tsx"]).toContain(
			'export { callerContext, nonceContext, sessionContext } from "./context.ts";',
		);
		expect(client["react-router.config.ts"]).toContain("// psytogen:prerender");
		const pinOf = (text: string | undefined) =>
			JSON.parse(text ?? "{}").dependencies["better-auth"];
		expect(
			pinOf(
				readTemplates(templateDirectory("clients/ssr/client-auth"))[
					"package.json"
				],
			),
		).toBe(
			pinOf(readTemplates(templateDirectory("auth"))["backend/package.json"]),
		);
	});

	test("the seo set: its ten under module/, the four crawl files' services and the entries service among them, using only Module, key and name", () => {
		const files = readTemplates(templateDirectory("seo"));
		expect(Object.keys(files)).toEqual([
			"module/gateways/origin.ts",
			"module/purge.test.ts",
			"module/purge.ts",
			"module/seo.test.ts",
			"module/seo.ts",
			"module/services/entries.ts",
			"module/services/feed.ts",
			"module/services/robots.ts",
			"module/services/sitemap.ts",
			"module/services/sitemapFile.ts",
		]);
		expect(SEO_TEMPLATE_KEYS).toEqual(["Module", "key", "name"]);
		for (const [path, text] of Object.entries(files)) {
			for (const [, key] of text.matchAll(/\{\{([^}]*)\}\}/g)) {
				expect(SEO_TEMPLATE_KEYS, `seo/${path}: {{${key}}}`).toContain(key);
			}
		}
		expect(files["module/seo.ts"]).toContain(
			"export const MAX_URLS = 50_000;\nexport const MAX_BYTES = 52_428_800;\nexport const MAX_FILES = 50_000;",
		);
	});

	test("the ssr kind's page set: eight files, one per render and the reads, policy and chat forms, using only the page keys; the reads loader in its .server.ts, the client render's fallback and noindex", () => {
		const page = readTemplates(templateDirectory("clients/ssr/page"));
		expect(Object.keys(page)).toEqual([
			"client/Page.tsx",
			"client/streams/Page.tsx",
			"server/Page.tsx",
			"server/policy/Page.server.ts",
			"server/policy/Page.tsx",
			"server/reads/Page.server.ts",
			"server/reads/Page.tsx",
			"static/Page.tsx",
		]);
		for (const [path, text] of Object.entries(page)) {
			for (const [, key] of text.matchAll(/\{\{([^}]*)\}\}/g)) {
				expect(PAGE_TEMPLATE_KEYS, `ssr/page/${path}: {{${key}}}`).toContain(
					key,
				);
			}
		}
		for (const path of [
			"client/Page.tsx",
			"server/Page.tsx",
			"static/Page.tsx",
		]) {
			expect(page[path], path).not.toMatch(/\{\{(key|Entity|flow|path)\}\}/);
			expect(page[path], path).not.toContain("loader(");
		}
		for (const path of ["client/Page.tsx", "client/streams/Page.tsx"]) {
			expect(page[path], path).toContain(
				"export async function clientLoader()",
			);
			expect(page[path], path).toContain("export function HydrateFallback()");
			expect(page[path], path).toContain(
				'return [{ title: "{{Name}}" }, { name: "robots", content: "noindex" }];',
			);
		}
		expect(page["server/reads/Page.server.ts"]).toContain(
			"return context.get(callerContext).{{key}}.get({ id });",
		);
		expect(page["server/reads/Page.tsx"]).toContain(
			'import { type Answer, load{{Name}} } from "./{{Name}}Page.server.ts";',
		);
		expect(page["client/streams/Page.tsx"]).not.toContain("TOOLS");
	});

	test("the page templates are Page.tsx, policy/Page.tsx, reads/Page.tsx and streams/ (the chat page, its body ChatPanel.tsx, an agent type's body ConversationPanel.tsx, its inbox InboxPanel.tsx and what waits WaitingPanel.tsx, its view chat.ts and its test), using only name, Name, key, Entity, flow and path; clients/spa/page's four and clients/shared/chat's six", () => {
		const chat = readTemplates(templateDirectory("clients/shared/chat"));
		expect(Object.keys(chat)).toEqual([
			"ChatPanel.tsx",
			"ConversationPanel.tsx",
			"InboxPanel.tsx",
			"WaitingPanel.tsx",
			"chat.test.ts",
			"chat.ts",
		]);
		const page: Record<string, string> = {
			...readTemplates(templateDirectory("clients/spa/page")),
			"streams/ChatPanel.tsx": chat["ChatPanel.tsx"] as string,
			"streams/ConversationPanel.tsx": chat["ConversationPanel.tsx"] as string,
			"streams/InboxPanel.tsx": chat["InboxPanel.tsx"] as string,
			"streams/WaitingPanel.tsx": chat["WaitingPanel.tsx"] as string,
			"streams/chat.test.ts": chat["chat.test.ts"] as string,
			"streams/chat.ts": chat["chat.ts"] as string,
		};
		expect(Object.keys(page)).toEqual([
			"Page.tsx",
			"policy/Page.tsx",
			"reads/Page.tsx",
			"streams/Page.tsx",
			"streams/ChatPanel.tsx",
			"streams/ConversationPanel.tsx",
			"streams/InboxPanel.tsx",
			"streams/WaitingPanel.tsx",
			"streams/chat.test.ts",
			"streams/chat.ts",
		]);
		for (const [path, text] of Object.entries(page)) {
			for (const [, key] of text.matchAll(/\{\{([^}]*)\}\}/g)) {
				expect(PAGE_TEMPLATE_KEYS, `page/${path}: {{${key}}}`).toContain(key);
			}
		}
		expect(PAGE_TEMPLATE_KEYS).toEqual([
			"name",
			"Name",
			"key",
			"Entity",
			"flow",
			"paths",
			"access",
			"policy",
		]);
		expect(page["Page.tsx"]).not.toMatch(/\{\{(key|Entity)\}\}/);
		expect(page["reads/Page.tsx"]).toContain("const entity = trpc.{{key}};");
		expect(page["reads/Page.tsx"]).toContain(
			"useReload(subscribe, load, setTrouble);",
		);
		expect(page["streams/Page.tsx"]).toContain(
			"<ChatPanel title={TITLE} id={id} page={PAGE} flow={FLOW} />",
		);
		expect(page["streams/ChatPanel.tsx"]).toContain(
			"conversation ? { page } : { page, entity: id }",
		);
		expect(page["streams/ChatPanel.tsx"]).toContain(
			"if (none && told !== undefined && refused(told.error)) setMissing(true);",
		);
		expect(page["streams/ChatPanel.tsx"]).not.toMatch(/\{\{/);
		expect(page["streams/Page.tsx"]).not.toContain("TOOLS");
		expect(page["streams/ChatPanel.tsx"]).not.toContain("tools");
		expect(page["streams/chat.ts"]).not.toMatch(/\{\{/);
		expect(page["streams/chat.test.ts"]).not.toMatch(/\{\{/);
		for (const file of [
			"ChatPanel.tsx",
			"ConversationPanel.tsx",
			"InboxPanel.tsx",
			"WaitingPanel.tsx",
			"chat.ts",
			"chat.test.ts",
		]) {
			expect(chat[file]).not.toMatch(/["'`/]navigate\b|\bnavigate["'`]/);
			expect(chat[file]).not.toContain("dangerouslySetInnerHTML");
		}
		expect(chat["chat.ts"]).toContain(
			'import type {\n\tAgentTypeEnding,\n\tFollowEvent,\n\tFollowState,\n} from "@psytogen/runtime";',
		);
		for (const [file, erased] of [
			["ChatPanel.tsx", "line.erased"],
			["InboxPanel.tsx", "message.erased"],
		] as const) {
			expect(chat[file]).toContain(`erasedOn("This message", ${erased})`);
		}
		for (const file of ["ChatPanel.tsx", "chat.ts"]) {
			for (const [line] of (chat[file] as string).matchAll(
				/^import [^;]*from "@psytogen\/runtime[^"]*";$/gms,
			)) {
				expect(
					line.startsWith("import type ") ||
						line.endsWith('from "@psytogen/runtime/conversation";'),
					`${file}: ${line}`,
				).toBe(true);
			}
		}
		for (const file of ["ChatPanel.tsx", "chat.ts"]) {
			for (const kind of [
				"flow_started",
				"step_started",
				"step_completed",
				"step_failed",
				"wait_started",
				"wait_ended",
				"flow_held",
				"flow_resumed",
				"flow_completed",
				"flow_failed",
				"model_answered",
				"tool_called",
			]) {
				expect(chat[file], `${file}: ${kind}`).not.toContain(kind);
			}
		}
	});

	test("the module's deps.ts: no placeholder, its four anchors each once, pause in Deps, deps and testDeps", () => {
		const text = readTemplates(templateDirectory("flow"))[
			"module/deps.ts"
		] as string;
		expect(text).not.toContain("{{");
		for (const anchor of ["deps-imports", "deps", "deps-values", "test-deps"]) {
			expect(
				text
					.split("\n")
					.filter((line) => line.trim() === `// psytogen:${anchor}`),
				anchor,
			).toHaveLength(1);
		}
		expect(text).toContain(
			'import type { Duration } from "effect";\n// psytogen:deps-imports\n',
		);
		expect(text).toContain(
			"export interface Deps {\n\treadonly pause: Duration.Input;\n\t// psytogen:deps\n}\n",
		);
		expect(text).toContain(
			'export const deps: Deps = {\n\tpause: "1 second",\n\t// psytogen:deps-values\n};\n',
		);
		expect(text).toContain(
			'export const testDeps = (given: Partial<Deps> = {}): Deps => ({\n\tpause: "1 millis",\n\t// psytogen:test-deps\n\t...given,\n});\n',
		);
		expect(
			text.split("\n").filter((line) => line.startsWith("import ")),
		).toEqual(['import type { Duration } from "effect";']);
	});

	test("the flow templates are the five files of flows/ and test/, the module's flows.ts skeleton, module/, the start procedure's test in two variants and each start service with its test, the first flow's create/ and a later flow's start/, each start's test alone, create/only/ and start/only/, the entity's test in two variants, entity/, each the one case that the module's router reaches its flow or its entity, the module's facts gate, module/facts.test.ts, and a reaction's flow, test and service, reaction/, and use only their keys", () => {
		const files = readTemplates(templateDirectory("flow"));
		expect(Object.keys(files)).toEqual([
			"create/auth/start.test.ts",
			"create/only/auth/start.test.ts",
			"create/only/start.test.ts",
			"create/service.test.ts",
			"create/service.ts",
			"create/start.test.ts",
			"entity/auth/entity.test.ts",
			"entity/entity.test.ts",
			"flows/biome.json",
			"flows/flow.test.ts",
			"flows/flow.ts",
			"module/deps.ts",
			"module/facts.test.ts",
			"module/flows.ts",
			"module/registration.ts",
			"module/services/flowFollow.ts",
			"module/services/flowList.ts",
			"module/services/follow.ts",
			"module/services/get.ts",
			"module/services/make.ts",
			"module/services/signal.ts",
			"reaction/flow.test.ts",
			"reaction/flow.ts",
			"reaction/service.ts",
			"start/auth/start.test.ts",
			"start/only/auth/start.test.ts",
			"start/only/start.test.ts",
			"start/service.test.ts",
			"start/service.ts",
			"start/start.test.ts",
			"test/kill.test.ts",
			"test/worker.ts",
		]);
		const registration = files["module/registration.ts"] as string;
		expect(registration).not.toContain("{{");
		for (const anchor of [
			"registration-imports",
			"flows",
			"projections",
			"followers",
			"derived-tables",
			"rebuilds",
			"repositories",
		]) {
			expect(
				registration
					.split("\n")
					.filter((line) => line.trim() === `// psytogen:${anchor}`),
				anchor,
			).toHaveLength(1);
		}
		expect(registration).toContain(
			'import type { Rebuild, Registration } from "@psytogen/runtime";\n// psytogen:registration-imports\n',
		);
		expect(registration).toContain(
			"\tinline: [\n\t\t// psytogen:projections\n\t],\n",
		);
		for (const path of ["start/auth/start.test.ts", "start/start.test.ts"]) {
			expect(files[path], path).toContain(
				"beforeEach(() => useFlows(registration.flows));\n",
			);
		}
		for (const path of [
			"entity/auth/entity.test.ts",
			"entity/entity.test.ts",
			"module/facts.test.ts",
		]) {
			const keys = [...(files[path] as string).matchAll(/\{\{([^}]*)\}\}/g)];
			expect([...new Set(keys.map(([, key]) => key))], path).toEqual([
				"Module",
			]);
		}
		for (const path of [
			"entity/auth/entity.test.ts",
			"entity/entity.test.ts",
			"start/auth/start.test.ts",
			"start/start.test.ts",
		]) {
			expect(files[path], path).not.toContain("UNAUTHORIZED");
			expect(files[path], path).toContain(
				'from "../../providers/offers/offers.ts";',
			);
		}
		for (const path of ["entity/entity.test.ts", "start/start.test.ts"]) {
			expect(files[path], path).not.toContain("FORBIDDEN");
		}
		expect(files["start/auth/start.test.ts"]).toContain(
			'for (const user of ["user", "other"]) {\n\t\t\tconst session = signedIn(user);\n',
		);
		expect(files["start/auth/start.test.ts"]).toContain(
			'if (mayFollow(calling, { starter: "user:user" })) {\n',
		);
		expect(files["entity/auth/entity.test.ts"]).toContain(
			'for (const user of ["owner", "other"]) {\n',
		);
		expect(files["entity/auth/entity.test.ts"]).toContain(
			'if (mayRead(calling(user), { owner: "owner" })) {\n',
		);
		for (const path of [
			"entity/auth/entity.test.ts",
			"start/auth/start.test.ts",
		]) {
			expect(files[path], path).not.toContain("admin");
		}
		for (const [path, text] of Object.entries(files)) {
			for (const [, key] of text.matchAll(/\{\{([^}]*)\}\}/g)) {
				expect(FLOW_TEMPLATE_KEYS, `flow/${path}: {{${key}}}`).toContain(key);
			}
		}
		for (const path of ["start/auth/start.test.ts", "start/start.test.ts"]) {
			expect(files[path], path).toContain('const FLOW = "{{flow}}";\n');
			for (const procedure of ["START", "FOLLOW", "SIGNAL"]) {
				const suffix = `${procedure.slice(0, 1)}${procedure.slice(1).toLowerCase()}`;
				expect(files[path], path).toContain(
					`const ${procedure} = \`\${FLOW}${suffix}\` as const;\n`,
				);
			}
			expect(files[path], path).not.toContain(" as unknown as ");
		}
		expect(files["start/start.test.ts"]).toContain(
			'const MODULE = "{{Module}}";\n',
		);
		expect(files["start/start.test.ts"]).toContain(
			`url: \`/trpc/\${KEY}.\${START}\`,`,
		);
		expect(files["flows/flow.ts"]).toContain(
			'export const NAME = "{{Module}}.{{flow}}";\n',
		);
		expect(files["flows/flow.ts"]).not.toContain("const MODULE");
		expect(files["flows/flow.ts"]).not.toContain("const FLOW");
		expect(files["module/flows.ts"]).toBe(
			[
				'import { defineFlow } from "@psytogen/mapper/declare";',
				"",
				"// psytogen:flow-declarations",
				"",
			].join("\n"),
		);
		expect(files["start/start.test.ts"]).not.toContain("UNAUTHORIZED");
		const following = files["module/services/flowFollow.ts"] as string;
		expect(following).toContain(
			'import { FOLLOW_REFUSED, mayFollow } from "../rule.ts";\n',
		);
		expect(following).toContain(
			'import { starterAt, watchFlow } from "../../Journal/follow.ts";\n',
		);
		expect(following).toContain(
			"\t\t\tif (!mayFollow(caller, { starter: started?.by })) {\n",
		);
		expect(following).toContain('const FLOW = "{{Module}}.{{flow}}";\n');
		expect(following).toContain(
			"\tinput: Schema.Struct({\n\t\tid: Schema.String,\n\t\tlastEventId: Schema.optional(Schema.String),\n\t}),\n",
		);
		expect(following).toContain(
			"\t\t\tconst from = yield* starterAt(lastEventId);\n\t\t\tconst after = mayFollow(caller, { starter: from?.by })\n\t\t\t\t? lastEventId\n\t\t\t\t: undefined;\n",
		);
		expect(following).toContain(
			"\t\t\t\tyield* watchFlow(FLOW, id, after),\n\t\t\t\t({ starter, events }) =>\n\t\t\t\t\tmayFollow(caller, { starter })\n",
		);
		expect(following).not.toContain("TRPCError");
		for (const name of ["get", "follow"]) {
			const service = files[`module/services/${name}.ts`] as string;
			expect(service, name).toContain(
				"if (!mayRead(yield* Caller, { owner: yield* ownerOf(id) })) {\n",
			);
			expect(service, name).toContain(
				'import { mayRead, REFUSED } from "../rule.ts";\n',
			);
		}
	});

	test("the eval template set is eval.ts, using only Module and flow, each alone in a top-level const or an import's source, and evals.ts, the declaration's skeleton, no placeholder, its one anchor", () => {
		const files = readTemplates(templateDirectory("eval"));
		expect(Object.keys(files)).toEqual(["eval.ts", "evals.ts"]);
		const skeleton = files["evals.ts"] as string;
		expect(skeleton).not.toContain("{{");
		expect(skeleton).toContain(
			'import { defineEval } from "@psytogen/mapper/declare";\n',
		);
		expect(skeleton.endsWith("\n// psytogen:evals\n")).toBe(true);
		const text = files["eval.ts"] as string;
		const keys = [...text.matchAll(/\{\{([^}]*)\}\}/g)].map(([, key]) => key);
		expect(keys).toEqual(["flow", "Module", "flow"]);
		for (const key of keys) expect(FLOW_TEMPLATE_KEYS).toContain(key);
		const holding = text.split("\n").filter((line) => line.includes("{{"));
		expect(holding).toEqual([
			'import { definition, NAME } from "../../flows/{{flow}}.ts";',
			'const MODULE = "{{Module}}";',
			'const EVAL = "{{flow}}";',
		]);
	});

	test("the project's evals config collects only *.eval.ts under a src/ evals/, fails on none, and keeps Vitest's default excludes", () => {
		const files = readTemplates(templateDirectory("project"));
		const config = files["vitest.evals.config.ts"] as string;
		expect(config).toContain('include: ["**/src/**/evals/**/*.eval.ts"],');
		expect(config).toContain("passWithNoTests: false,");
		expect(config).toContain('reporters: ["verbose"],');
		expect(config).not.toMatch(/^\s*exclude:/m);
		for (const path of ["vitest.config.ts", "vitest.integrated.config.ts"]) {
			expect(files[path], path).toContain(
				'\t\texclude: [...configDefaults.exclude, "**/evals/**"],\n',
			);
			expect(files[path], path).toMatch(
				/^import \{ configDefaults, defineConfig \} from "vitest\/config";$/m,
			);
		}
		expect(JSON.parse(files["biome.json"] as string).files.includes).toContain(
			"!**/evals/**/*.json",
		);
	});

	test("the flow-provider templates are the worker's twelve files, the project's caps in limits.ts and a start's bounded from with its test, the server's test of the address a request through it is counted under, and the journal's tests of its procedures and its entity reads in two forms, with sessions and without, on a flow and a module of each file's own, with no placeholder and importing no module", () => {
		const files = readTemplates(templateDirectory("flow-provider"));
		expect(Object.keys(files)).toEqual([
			"auth/procedures.test.ts",
			"follow.ts",
			"from.test.ts",
			"from.ts",
			"limits.ts",
			"procedures.test.ts",
			"server/address.test.ts",
			"services/signal.ts",
			"test/schema.test.ts",
			"worker.test.ts",
			"worker.ts",
		]);
		for (const [path, text] of Object.entries(files)) {
			expect(text, `flow-provider/${path}`).not.toMatch(/\{\{/);
			expect(text, `flow-provider/${path}`).not.toMatch(
				/from "\.\.\/[A-Z][A-Za-z0-9]*\//,
			);
		}
		const registry = readTemplates(templateDirectory("project"))[
			"backend/src/modules/Journal/registry.ts"
		] as string;
		expect(
			readTemplates(templateDirectory("project"))[
				"backend/src/providers/offers/offers.ts"
			],
		).toContain(
			" is registered: list its module's registration in backend/src/wiring/worker/registrations.ts`",
		);
		for (const set of ["project"] as const) {
			expect(
				readTemplates(templateDirectory(set))[
					"backend/src/providers/offers/offers.ts"
				],
				set,
			).toContain(
				"\t\t\traw.append(writes, {\n\t\t\t\t...options,\n\t\t\t\tinline: [...inline, ...(options?.inline ?? [])],\n",
			);
		}
		expect(registry).toContain(
			'import { registeredFlow } from "../../providers/offers/offers.ts";\n',
		);
		expect(registry).toContain(
			"\t\t\tstageStart(\n\t\t\t\tregisteredFlow(flow) as Flow<I, unknown, unknown>,\n",
		);
		expect(registry).toContain(
			"\t\t\t\tmore.at ?? flowOn(flow, input.id),\n\t\t\t\tinput,\n\t\t\t\t{ from: more.from, cut: more.cut, by },\n\t\t\t),",
		);
		expect(files["services/signal.ts"]).toContain(
			'import { holding, send } from "../registry.ts";\n',
		);
		expect(files["services/signal.ts"]).toContain(
			"\t\t\treturn yield* admitSignal(input, {\n\t\t\t\tmaxBytes: MAX_SIGNAL_BYTES,\n\t\t\t\tholding,\n\t\t\t\tsend,\n\t\t\t});\n",
		);
		expect(files["services/signal.ts"]).not.toMatch(/refuse|Caller|catchTag/);
		expect(files["worker.ts"]).toContain(
			'import { mountWorker as mount, type Registration } from "@psytogen/runtime";\n',
		);
		expect(files["worker.ts"]).toContain(
			"\t\t\topenStore(host.url, registrations, {\n\t\t\t\tserver: true,\n\t\t\t\tcallerStatement: host.callerStatement,\n\t\t\t\trequired,\n\t\t\t\tserved,\n\t\t\t}),\n",
		);
		expect(files["worker.ts"]).toContain(
			'import * as limits from "../../modules/Journal/limits.ts";\n',
		);
		expect(files["worker.ts"]).toContain("\t\tlimits,\n");
		for (const gone of ["register", "capped", "STEP_TIMEOUT"]) {
			expect(files["worker.ts"], gone).not.toContain(gone);
		}
		expect(files["follow.ts"]).toContain(
			'import { followSegments, type Segment, segmentAt } from "@psytogen/runtime";\n',
		);
		expect(files["follow.ts"]).toContain(
			"\t\t\t\t{ holdingIn, definitionOf: registeredFlow, navigate, navigationOf },\n\t\t\t\tafter,\n",
		);
		expect(files["follow.ts"]).toContain(
			"\t\t\tconst store: StoreReads = yield* JournalStore;\n",
		);
		expect(files["follow.ts"]).toContain(
			'import { holdingIn } from "./registry.ts";\n',
		);
		for (const gone of [
			"flowStore",
			"TRPCError",
			"./access.ts",
			"holderOf(",
			"eventsOf",
			"FollowEvent",
			"mayFollow",
		]) {
			expect(files["follow.ts"], gone).not.toContain(gone);
		}
		expect(registry).toContain(
			"\treturn heldFrom(store, flow, flowOn(flow, id));\n",
		);
		expect(files["follow.ts"]).toContain(
			"export const watchFlow = repository(\n\t(flow: string, id: string, after?: string | undefined) =>\n",
		);
		expect(files["follow.ts"]).toContain(
			'import { navigate, navigationOf } from "../../providers/pages/navigate.ts";\n',
		);
		for (const path of ["auth/procedures.test.ts", "procedures.test.ts"]) {
			const text = files[path] as string;
			expect(text, path).toContain('const MODULE = "Sample";\n');
			expect(text, path).not.toContain("registration");
			expect(text, path).toContain(
				'} from "../../providers/procedures/trpc.ts";\n',
			);
			expect(text, path).toContain("const moduleRouter = router({\n");
		}
		for (const path of ["auth/procedures.test.ts", "procedures.test.ts"]) {
			const text = files[path] as string;
			expect(text, path).toContain('const FLOW = "sample";\n');
			expect(text, path).toContain(
				"beforeEach(() => {\n\tuseFlows([sample]);\n\tuseSignalBytes({ maxBytes: BYTES });\n});\n",
			);
			expect(text, path).toContain(
				'import { watchFlow } from "./follow.ts";\n',
			);
			expect(text, path).toContain(
				"\t\t.input(sampleFollow.input)\n\t\t.subscription(serveStream(sampleFollow)),\n",
			);
			expect(text, path).toContain("const BYTES = 1024;\n");
			expect(text, path).toContain(
				"\t\t.input(sampleSignal.input)\n\t\t.mutation(serve(sampleSignal)),\n",
			);
			expect(text, path).toMatch(
				/^import (\{ MAX_SIGNAL_BYTES, NONE \}|\* as limits) from "\.\/limits\.ts";$/m,
			);
		}
		expect(files["auth/procedures.test.ts"]).toContain(
			"is answered by signed-in, and nobody is signed in`,\n",
		);
		expect(files["auth/procedures.test.ts"]).toContain(
			'\t\tinput: Schema.Struct({ id: Schema.String }),\n\t\twaits: { retry: { answer: "role:admin" } },\n',
		);
		expect(files["procedures.test.ts"]).toContain(
			'\t\tinput: Schema.Struct({ id: Schema.String }),\n\t\twaits: { retry: { answer: "anyone" } },\n',
		);
		for (const path of ["procedures.test.ts", "auth/procedures.test.ts"]) {
			expect(files[path], path).toContain(
				"\t\t\t\tconst started = yield* begin(NAME, { id }, partyOf(caller), {\n",
			);
			expect(files[path], path).not.toContain("providerStart");
		}
		expect(files["procedures.test.ts"]).not.toContain("buildApp");
	});

	test("the read-model templates are the module's readModels.ts skeleton and each kind's read model and test, using only Module, name, Name, Entity and table", () => {
		expect([...READ_MODEL_TEMPLATE_KEYS]).toEqual([
			"Module",
			"name",
			"Name",
			"Entity",
			"table",
		]);
		const files = readTemplates(templateDirectory("read-model"));
		expect(Object.keys(files)).toEqual([
			"after/integrated.test.ts",
			"after/readModel.test.ts",
			"after/readModel.ts",
			"after/rebuild.test.ts",
			"inline/integrated.test.ts",
			"inline/readModel.test.ts",
			"inline/readModel.ts",
			"inline/rebuild.test.ts",
			"module/readModels.ts",
			"on-read/readModel.test.ts",
			"on-read/readModel.ts",
			"provider/erased.test.ts",
			"provider/erased.ts",
			"provider/rebuild.ts",
			"service/list.test.ts",
			"service/list.ts",
			"service/rebuild.test.ts",
			"service/rebuild.ts",
			"snapshot/integrated.test.ts",
			"snapshot/readModel.test.ts",
			"snapshot/readModel.ts",
			"snapshot/rebuild.test.ts",
		]);
		for (const [path, text] of Object.entries(files)) {
			for (const [, key] of text.matchAll(/\{\{([^}]*)\}\}/g)) {
				expect(
					READ_MODEL_TEMPLATE_KEYS,
					`read-model/${path}: {{${key}}}`,
				).toContain(key);
			}
		}
		for (const kind of ["after", "inline", "on-read", "snapshot"]) {
			const used = new Set(
				[
					...(files[`${kind}/readModel.ts`] as string).matchAll(
						/\{\{([^}]*)\}\}/g,
					),
				].map(([, key]) => key),
			);
			expect([...used].sort(), kind).toEqual(
				kind === "on-read" ? ["Name"] : ["Name", "name", "table"],
			);
			expect(files[`${kind}/readModel.test.ts`], kind).toContain(
				kind === "inline"
					? 'import { type Held, next } from "../repository.ts";\n'
					: 'from "./{{name}}.ts";\n',
			);
		}
		for (const kind of ["after", "inline", "snapshot"]) {
			const text = files[`${kind}/readModel.ts`] as string;
			expect(text, kind).not.toContain("CREATE TABLE");
			expect(text, kind).toContain(
				`sql\`INSERT INTO "{{table}}" \${sql.insert(columns)} ON CONFLICT (id) DO UPDATE SET \${sql.update(columns, ["id"])} WHERE "{{table}}".seq < EXCLUDED.seq\``,
			);
			expect(text, kind).toContain(
				"export type Row = Prisma.{{Name}}UncheckedCreateInput;",
			);
			expect(files[`${kind}/integrated.test.ts`], kind).toContain(
				'const TABLE = "{{table}}";\n',
			);
			expect(text, kind).not.toMatch(
				/(INTO|FROM|JOIN|TABLE IF NOT EXISTS) \$\{/,
			);
			expect(text, kind).not.toMatch(/[.\w]sql(<\w+>)?`/);
		}
		expect(files["module/readModels.ts"]).toBe(
			[
				'import * as psytogen from "@psytogen/mapper/declare";',
				"",
				"// psytogen:read-model-declarations",
				"",
			].join("\n"),
		);
	});

	test("the module template keeps its tables at // psytogen:module-tables, and both declarations end settings at // psytogen:settings, the auth one holding no access", () => {
		expect(readTemplates(templateDirectory("module"))["module.ts"]).toContain(
			"\ttables: [\n\t\t// psytogen:module-tables\n\t],\n",
		);
		expect(
			readTemplates(templateDirectory("project"))["backend/psytogen.ts"],
		).toContain('\treader: "fastify-trpc",\n\t// psytogen:settings\n};\n');
		expect(
			readTemplates(templateDirectory("auth"))["backend/psytogen.ts"],
		).toContain('\treader: "fastify-trpc",\n\t// psytogen:settings\n};\n');
	});

	test("the flow set's door is Psytogen's override on packages/flow/test/fixtures/flows/**, its messages free of the model's numbers", () => {
		const psytogen = JSON.parse(
			readFileSync(
				join(import.meta.dirname, "..", "..", "..", "biome.json"),
				"utf8",
			),
		) as {
			$schema: string;
			overrides: { includes: string[]; linter?: unknown }[];
		};
		const override = psytogen.overrides.find(
			(o) => o.includes.join() === "packages/flow/test/fixtures/flows/**",
		);
		expect(override?.linter).toBeDefined();
		const door = JSON.parse(
			readTemplates(templateDirectory("flow"))["flows/biome.json"] as string,
		);
		expect(Object.keys(door)).toEqual(["$schema", "root", "extends", "linter"]);
		expect(door.$schema).toBe(psytogen.$schema);
		expect(door.root).toBe(false);
		expect(door.extends).toBe("//");
		const free = JSON.parse(
			JSON.stringify(override?.linter).replaceAll(/ \(model [^)]*\)/g, ""),
		);
		expect(JSON.stringify(free)).not.toMatch(/model/);
		expect(door.linter).toEqual(free);
	});

	test("the auth templates hold no biome.json, so Psytogen's own lint reads them", () => {
		const paths = Object.keys(readTemplates(templateDirectory("auth")));
		expect(paths.filter((p) => p.endsWith("biome.json"))).toEqual([]);
	});
});

describe("the compose file", () => {
	test("Psytogen's root compose.yaml, its pgvector service aside, is byte-equal to the project template's db and jaeger services and its db volume, rendered with the database postgres on port 5432", () => {
		const template = readFileSync(
			join(templateDirectory("project"), "compose.yaml"),
			"utf8",
		);
		expect(template).toContain('      POSTGRES_DB: "{{database}}"\n');
		expect(template).toContain('      - "127.0.0.1:{{port}}:5432"\n');
		const rendered = substitute(template, {
			...VALUES,
			database: "postgres",
			port: "5432",
		}).split("\n");
		const root: string[] = [];
		let dropping = false;
		let volumes = false;
		for (const line of rendered.slice(rendered.indexOf("services:"))) {
			if (/^ {0,2}\S/.test(line)) {
				dropping = /^ {2}(setup|app|production):$/.test(line);
			}
			if (/^\S/.test(line)) volumes = line === "volumes:";
			if (dropping || (volumes && /^ {2}\S/.test(line) && line !== "  db:")) {
				continue;
			}
			root.push(line);
		}
		const file = readFileSync(
			join(import.meta.dirname, "..", "..", "..", "compose.yaml"),
			"utf8",
		).split("\n");
		const from = file.indexOf("  pgvector:");
		const to = file.indexOf("volumes:");
		expect(from).toBeGreaterThan(0);
		const comments = file
			.slice(0, from)
			.reverse()
			.findIndex((line) => !line.startsWith("  #"));
		expect(
			[...file.slice(0, from - comments), ...file.slice(to)].join("\n"),
		).toBe(root.join("\n"));
	});
});

describe("the command sets", () => {
	test("the command set is its three files, module/index.ts and the offer's offer.ts and offer.test.ts, using only key, name, the service and its alias, each a placeholder of the lines below; the registry's skeleton exports COMMANDS and holds its two anchors", () => {
		const files = readTemplates(templateDirectory("command"));
		expect(Object.keys(files)).toEqual([
			"module/index.ts",
			"offer.test.ts",
			"offer.ts",
		]);
		for (const [path, text] of Object.entries(files)) {
			for (const [, key] of text.matchAll(/\{\{([^}]*)\}\}/g)) {
				expect(COMMAND_TEMPLATE_KEYS, `command/${path}: {{${key}}}`).toContain(
					key,
				);
			}
		}
		const holding = Object.values(files).flatMap((text) =>
			text.split("\n").filter((line) => line.includes("{{")),
		);
		expect(holding).toEqual([
			'import { command } from "./{{name}}.ts";',
			'import { {{service}} as {{alias}} } from "../services/{{service}}.ts";',
			'\tname: "{{key}}.{{name}}",',
			"\t\tperform(io, {{alias}}, (input, calling, store) =>",
			"\t\t\trunService({{alias}}, input, calling, store),",
		]);
		const registry = files["module/index.ts"] as string;
		expect(registry).not.toContain("{{");
		expect(registry).toContain(
			"// psytogen:command-imports\n\nexport const COMMANDS: readonly Command[] = [\n\t// psytogen:command-entries\n];\n",
		);
	});

	test("the command-provider set is the module Command (the types) and the module CommandRunner (the runner's three files, its main.ts in three forms), each with its module.ts, with no placeholder, its commands.ts holding its two anchors, each main.ts of a server's project setting the journal's store with the modules' inline read models kept, the auth form alone reading the user --as names through Auth's userOf, the no-server form handing every command noJournal and opening no store", () => {
		const files = readTemplates(templateDirectory("command-provider"));
		expect(Object.keys(files)).toEqual([
			"command-runner/auth/main.ts",
			"command-runner/commands.test.ts",
			"command-runner/commands.ts",
			"command-runner/main.ts",
			"command-runner/module.ts",
			"command-runner/no-server/main.ts",
			"command/command.ts",
			"command/module.ts",
		]);
		for (const text of Object.values(files)) expect(text).not.toContain("{{");
		expect(files["command/module.ts"]).toContain(
			'name: "Command",\n\tpath: "backend/src/providers/command",\n\tlayer: "providers",',
		);
		expect(files["command-runner/module.ts"]).toContain(
			'name: "CommandRunner",\n\tpath: "backend/src/wiring/command-runner",\n\tlayer: "wiring",',
		);
		const runner = files["command-runner/commands.ts"] as string;
		expect(runner).toContain(
			'import { type CommandIo, describeFailure, shown } from "@psytogen/flow";\nimport type { Command } from "../../providers/command/command.ts";\n// psytogen:registry-imports\n',
		);
		expect(runner).toContain(
			"export const commands: readonly Command[] = [\n\t// psytogen:registries\n];\n",
		);
		for (const main of [
			"command-runner/main.ts",
			"command-runner/auth/main.ts",
		]) {
			expect(files[main], main).toContain("openStore(url, registrations");
			expect(files[main], main).not.toContain("useFlowStore(");
			expect(files[main], main).not.toContain("useFlows(");
		}
		expect(files["command-runner/auth/main.ts"]).toContain(
			"openStore(url, registrations, { callerStatement })",
		);
		expect(files["command-runner/main.ts"]).not.toContain("Auth");
		expect(files["command-runner/auth/main.ts"]).toContain(
			"userOf(id).pipe(Effect.provideService(JournalStore, raw))",
		);
		const bare = files["command-runner/no-server/main.ts"] as string;
		expect(bare).toContain("store: noJournal,");
		expect(bare).not.toContain("openStore");
		expect(bare).not.toContain("DATABASE_URL");
	});
});

describe("the agent set", () => {
	test("the agent set is twenty-one files (the command configure and its test, module/ fourteen, its three admin services among them, prisma/ two, signed-in/ one, test/ two) using only ROLE, the provider's name of the role, in rule.ts's import, its rule and its words, its form under signed-in naming no role but the admin its rebuild admits and admitting every signed-in person, the two alike in who may talk with an agent; each service asks the rule; listAgents keeps every row, each with the word standingOf gives it, and never its persona; the schema's two notes; the migration's two foreign keys, each a child's agent_id onto agents", () => {
		const files = readTemplates(templateDirectory("agent"));
		expect(Object.keys(files)).toEqual([
			"command.test.ts",
			"command.ts",
			"module/admin.test.ts",
			"module/configuration.test.ts",
			"module/configuration.ts",
			"module/core.test.ts",
			"module/decide.ts",
			"module/entity.test.ts",
			"module/facts.ts",
			"module/readModels/agents.test.ts",
			"module/readModels/agents.ts",
			"module/rule.ts",
			"module/services/configure.ts",
			"module/services/list.ts",
			"module/services/retire.ts",
			"module/state.ts",
			"prisma/migration.sql",
			"prisma/schema.prisma",
			"signed-in/rule.ts",
			"test/Agent.agents.rebuild.test.ts",
			"test/Agent.agents.test.ts",
		]);
		const holding = Object.entries(files).flatMap(([path, text]) =>
			text
				.split("\n")
				.filter((line) => line.includes("{{"))
				.map((line) => `${path}: ${line}`),
		);
		expect(holding).toEqual([
			"module/rule.ts: \t{{ROLE}},",
			"module/rule.ts: export const admits = rule(hasRole({{ROLE}}));",
			"module/rule.ts: \t\t`the agents are for a person holding the role {{held}}`,",
		]);
		const signedIn = files["signed-in/rule.ts"] as string;
		expect(signedIn).toContain("export const admits = rule(signedIn);\n");
		expect(signedIn).not.toContain("{{ROLE}}");
		expect(signedIn).toContain(
			"export const mayRebuild = rule(hasRole(ADMIN));\n",
		);
		const talking = (text: string) =>
			text.slice(text.indexOf("export const mayTalk"));
		expect(talking(signedIn)).toBe(talking(files["module/rule.ts"] as string));
		for (const [path, imported] of [
			[
				"module/admin.test.ts",
				'import { admits, REFUSED } from "./rule.ts";\n',
			],
			[
				"module/entity.test.ts",
				'import { admits, mayRead, REFUSED } from "./rule.ts";\n',
			],
			...["configure", "retire", "list"].map(
				(name) =>
					[
						`module/services/${name}.ts`,
						'import { admits, REFUSED } from "../rule.ts";\n',
					] as const,
			),
		] as const) {
			expect(files[path], path).toContain(imported);
		}
		const listed = files["module/readModels/agents.ts"] as string;
		expect(listed).toContain("standing: standingOf(state),");
		expect(listed).not.toContain(".filter(");
		expect(
			listed.slice(listed.indexOf("export const listAgents")),
		).not.toContain("persona");
		const schema = files["prisma/schema.prisma"] as string;
		expect(schema).toContain("  /// relation: User\n  by        String\n");
		expect(schema).toContain("  /// relation: Agents\n  delegate_id String\n");
		const keys = (files["prisma/migration.sql"] as string)
			.split("\n")
			.filter((line) => line.includes("FOREIGN KEY"));
		expect(keys).toEqual([
			'ALTER TABLE "agent_tools" ADD CONSTRAINT "agent_tools_agent_id_fkey" FOREIGN KEY ("agent_id") REFERENCES "agents"("id") ON DELETE CASCADE ON UPDATE CASCADE;',
			'ALTER TABLE "agent_delegates" ADD CONSTRAINT "agent_delegates_agent_id_fkey" FOREIGN KEY ("agent_id") REFERENCES "agents"("id") ON DELETE CASCADE ON UPDATE CASCADE;',
		]);
	});
});

describe("the agent-type set", () => {
	test("the agent-type set is twenty-eight files (agent/ seven, the agents' delegate, talk, its test, send, available, its test and the server's log; auth/ four, the person's answer, inbox, markRead and waiting; eval/ one, flows/ three, journal/ one, the person's inbox, module/ five, its resume, run, send, start and stop, offer/ two, the tests of an offer of the module's get, pages/ three, start/ one, test/ one) using only Module, flow, retryAnswer and, in offer/, Records and records; its tools delegate and navigate, no service of its module, navigate the pages' tool, handed the declared pages by the turn's ask alone; the flow one call of @psytogen/runtime's agentType stating its tools, models, rates, caps, turns, who answers each wait, its agent and its pages; the package's loop offering its tools and priced, its waits listed, its configuration read once and named in reads, its child started by started, never from.tools; its models the project's provider's; the declared pages at their client's url of their name, each export of pages.ts typed a page", () => {
		const files = readTemplates(templateDirectory("agent-type"));
		expect(Object.keys(files)).toEqual([
			"agent/available.test.ts",
			"agent/delegate.ts",
			"agent/gateways/unanswered.ts",
			"agent/services/available.ts",
			"agent/services/send.ts",
			"agent/services/talk.ts",
			"agent/talk.test.ts",
			"auth/services/answer.ts",
			"auth/services/inbox.ts",
			"auth/services/markRead.ts",
			"auth/services/waiting.ts",
			"eval/eval.ts",
			"flows/agent-type.test.ts",
			"flows/agent-type.tools.ts",
			"flows/agent-type.ts",
			"journal/inbox.ts",
			"module/services/resume.ts",
			"module/services/run.ts",
			"module/services/send.ts",
			"module/services/start.ts",
			"module/services/stop.ts",
			"offer/get.test.ts",
			"offer/reads.test.ts",
			"pages/declared.ts",
			"pages/navigate.test.ts",
			"pages/navigate.ts",
			"start/agent-type.start.test.ts",
			"test/starts.test.ts",
		]);
		const keys = new Set(
			Object.values(files).flatMap((text) =>
				[...text.matchAll(/\{\{([A-Za-z]+)\}\}/g)].map((m) => m[1]),
			),
		);
		expect([...keys].sort()).toEqual([
			"Module",
			"Records",
			"flow",
			"records",
			"retryAnswer",
		]);
		const tools = files["flows/agent-type.tools.ts"] as string;
		expect(tools).toContain(
			'import { navigate } from "../../../providers/pages/navigate.ts";\nimport { delegate } from "../../Agent/delegate.ts";\n// psytogen:imports\n',
		);
		expect(tools).toContain(
			"export const TOOLS = [\n\tdelegate,\n\tnavigate,\n\t// psytogen:tools\n];\n",
		);
		const navigate = files["pages/navigate.ts"] as string;
		expect(navigate).toContain(
			'import type { DeclaredPage } from "./declared.ts";\n',
		);
		expect(navigate).not.toContain("declaredPages");
		const loop = readFileSync(
			new URL("../../runtime/src/agent-type.ts", import.meta.url),
			"utf8",
		);
		expect(files["flows/agent-type.ts"]).toContain(
			"\t\tpages: deps.pages,\n\t\tdestinations: Destinations,\n",
		);
		expect(loop.match(/provideService\(options\.destinations/g)).toHaveLength(
			1,
		);
		const agentType = files["flows/agent-type.ts"] as string;
		expect(agentType).toContain('export const NAME = "{{Module}}.{{flow}}";\n');
		expect(agentType).toContain(
			'\t\ttools: TOOLS,\n\t\tmodels: deps.models,\n\t\trates: RATES,\n\t\tlimits,\n\t\tturns: 4,\n\t\tactsFor: "sender",\n',
		);
		expect(agentType).toContain(
			'\t\tanswers: {\n\t\t\tend: "starter",\n\t\t\treply: "flow",\n\t\t\tretry: "{{retryAnswer}}",\n\t\t},\n',
		);
		expect(loop).toContain(
			'\t\t\t\t\tversion,\n\t\t\t\t\tinput: AgentTypeInput,\n\t\t\t\t\t...(options.migrations === undefined\n\t\t\t\t\t\t? {}\n\t\t\t\t\t\t: { migrations: options.migrations }),\n\t\t\t\t\tmay: (input) =>\n\t\t\t\t\t\tEffect.gen(function* () {\n\t\t\t\t\t\t\tconst { id } = yield* FlowContext;\n\t\t\t\t\t\t\tif (!atItsParty(id, input.agent)) {\n\t\t\t\t\t\t\t\treturn yield* talks(input.agent);\n\t\t\t\t\t\t\t}\n\t\t\t\t\t\t\treturn yield* standing(input.agent);\n\t\t\t\t\t\t}),\n\t\t\t\t\twaits: {\n\t\t\t\t\t\tmessage: { answer: "flow", payload: TakenMessage },\n\t\t\t\t\t\tend: { answer: answers.end, payload: Schema.Struct({}) },\n\t\t\t\t\t\t[REQUEST_WAIT]: { answer: "flow", payload: Answered },\n\t\t\t\t\t\t[RENEW_WAIT]: { answer: "flow", payload: Renewal },\n\t\t\t\t\t\treply: { answer: answers.reply, payload: AgentTypeReply },\n\t\t\t\t\t\tretry: { answer: answers.retry },\n',
		);
		expect(loop).toContain(
			"\t\tconst reads = [kit.agent.entityId(input.agent)];\n",
		);
		expect(loop).toContain("\t\treturn { result: configuration, reads };\n");
		expect(loop).toContain("\t\t\t\t\t\t\t\t\tyield* started(\n");
		expect(loop).not.toContain('type: "flow_started"');
		expect(loop).not.toContain("from.tools");
		expect(files["agent/delegate.ts"]).toContain("\tapproval: true,\n");
		expect(agentType).toContain(
			'import { RATES } from "../../../providers/models/models.ts";\n',
		);
		const declared = files["pages/declared.ts"] as string;
		expect(declared).toContain(
			'import * as pages from "./pages.ts";\nimport { URLS } from "./urls.ts";\n',
		);
		expect(declared).toContain(
			"const exported: Readonly<Record<string, Page>> = pages;\n",
		);
		expect(declared).toContain('\treturn url(":id");\n');
	});
});

describe("the models set: the project's models, one provider every agent type and corpus imports", () => {
	test("the port, its two adapters, the keys, models.ts, its test, module.ts and names.ts, the live tests and the root's live config, with no placeholder; the module Models in the layer providers at backend/src/providers/models; one name, default, in each of the two lists, each list holding its anchor once; ModelName read from MODEL_NAMES, which names.ts holds and imports nothing; each name priced by its adapter", () => {
		const files = readTemplates(templateDirectory("models"));
		expect(Object.keys(files)).toEqual([
			"adapters/model/google/index.ts",
			"adapters/model/xai/index.ts",
			"keys.ts",
			"live/Models.model.google.test.ts",
			"live/Models.model.xai.test.ts",
			"live/models.test.ts",
			"models.test.ts",
			"models.ts",
			"module.ts",
			"names.ts",
			"ports/model.ts",
			"rates.ts",
			"vitest.live.config.ts",
		]);
		for (const [path, text] of Object.entries(files)) {
			expect(text, path).not.toContain("{{");
		}
		const module = files["module.ts"] as string;
		expect(module).toContain('\tname: "Models",\n');
		expect(module).toContain('\tpath: "backend/src/providers/models",\n');
		expect(module).toContain('\tlayer: "providers",\n');
		const names = files["names.ts"] as string;
		expect(names).toContain(
			'export const MODEL_NAMES = [\n\t"default",\n\t// psytogen:model-names\n] as const;\n',
		);
		expect(names).not.toContain("import");
		const models = files["models.ts"] as string;
		expect(models).toContain(
			'import type { MODEL_NAMES } from "./names.ts";\n',
		);
		expect(models).toContain(
			"export type ModelName = (typeof MODEL_NAMES)[number];\n",
		);
		expect(models).toContain(
			'export const TEST_MODEL: ModelName = "default";\n',
		);
		expect(models).toContain(
			"export const MODELS: Readonly<Record<ModelName, Model<Error>>> = {\n\tdefault: on(google, DEFAULT_MODEL),\n\t// psytogen:model-adapters\n};\n",
		);
		expect(models).toContain("export const RATES: Rates = ratesOf(MODELS);\n");
		for (const [text, anchor] of [
			[names, "model-names"],
			[models, "model-adapters"],
		] as const) {
			expect(text.split(`// psytogen:${anchor}\n`), anchor).toHaveLength(2);
		}
	});
});

describe("the corpus set", () => {
	test("the corpus set uses only its ten keys, CORPUS_TEMPLATE_KEYS: Module, key, readModel, index, chunk, dims, retryAnswer, roleOf, read and write", () => {
		expect([...CORPUS_TEMPLATE_KEYS]).toEqual([
			"Module",
			"key",
			"readModel",
			"index",
			"chunk",
			"dims",
			"retryAnswer",
			"roleOf",
			"read",
			"write",
		]);
		const files = readTemplates(templateDirectory("corpus"));
		expect(Object.keys(files).length).toBeGreaterThan(0);
		for (const [path, text] of Object.entries(files)) {
			for (const [, key] of text.matchAll(/\{\{([^}]*)\}\}/g)) {
				expect(CORPUS_TEMPLATE_KEYS, `corpus/${path}: {{${key}}}`).toContain(
					key,
				);
			}
		}
	});
});

describe("the kill tests", () => {
	test("each kill test ends its workers in a finally, bounds the second worker's exit and sends the signals it lists", () => {
		const flow = readTemplates(templateDirectory("flow"));
		const corpus = readTemplates(templateDirectory("corpus"));
		for (const [path, text] of [
			["flow/test/kill.test.ts", flow["test/kill.test.ts"]],
			["corpus/test/ingest.kill.test.ts", corpus["test/ingest.kill.test.ts"]],
		] as const) {
			expect(text, path).toBeDefined();
			const body = text as string;
			const after = body.slice(body.lastIndexOf("} finally {"));
			const loop = after.indexOf("for (const { child, exit } of workers) {");
			const kill = after.indexOf('child.kill("SIGKILL");', loop);
			const awaited = after.indexOf("await exit;", kill);
			expect(
				[loop, kill, awaited].map((at) => at >= 0),
				path,
			).toEqual([true, true, true]);
			expect(body, path).toContain("await exited(second.exit, SIGN_MS)");
			expect(body, path).not.toContain("await second.exit");
			expect(body, path).toContain("of SIGNALS)");
			expect(body, path).toContain("SIGN_MS * 2 + 20_000");
			const resumed = body.indexOf('worker(url, "w2", "resume")');
			const sending = body.indexOf("const sending = answer(url, () => over);");
			expect(sending, path).toBeGreaterThan(0);
			expect([resumed >= 0, sending > resumed], path).toEqual([true, true]);
		}
		expect(flow["test/worker.ts"]).toContain('by: "user:ada",');
		expect(corpus["test/ingest.worker.ts"]).toContain(
			'user: { id: "ada", role: ADMIN }',
		);
	});
});

describe("an entity's stored id", () => {
	test("an entity's stored id is formed in its module's facts.ts alone", () => {
		const files = readTemplates(join(templateDirectory("project"), ".."));
		const formed = /(?:\{\{Name\}\}|\{\{Module\}\}|\bAgent|\$\{MODULE\}):\$\{/;
		const literal = /entityId: ["'`](?:\{\{Name\}\}|\{\{Module\}\}|Agent):/;
		const found = Object.entries(files).flatMap(([path, text]) =>
			text
				.split("\n")
				.filter((line) => formed.test(line) || literal.test(line))
				.map((line) => `${path}: ${line.trim()}`),
		);
		expect(found).toEqual([
			`agent/module/facts.ts: export const entityId = (id: string): string => \`Agent:\${id}\`;`,
			`corpus/module/facts.ts: export const entityId = (id: string): string => \`{{Module}}:\${id}\`;`,
			`entity/facts.ts: export const entityId = (id: string): string => \`{{Name}}:\${id}\`;`,
		]);
	});
});

describe("fitted: a statement the project's name makes wider than the formatter's line is written as the formatter breaks it", () => {
	const service = (name: string) =>
		`export const service = { name: "${name}", path: "backend" };`;
	const listening = (name: string) =>
		`process.stdout.write(\`${name} server listening on \${address}\\n\`);`;
	const site = (name: string) => `export const SITE_NAME = "${name}";`;
	const a = (length: number) => "a".repeat(length);
	const file = (line: string) => `const x = 1;\n${line}\nconst y = 2;\n`;

	test("each statement is whole while it fits 80 columns and broken from the first name that passes them: the listening line from 23 characters, the service's declaration from 28, the site's name from 53", () => {
		expect(fitted(file(listening(a(22))), a(22))).toBe(file(listening(a(22))));
		expect(fitted(file(listening(a(23))), a(23))).toBe(
			file(
				`process.stdout.write(\n\t\`${a(23)} server listening on \${address}\\n\`,\n);`,
			),
		);
		expect(fitted(file(service(a(27))), a(27))).toBe(file(service(a(27))));
		expect(fitted(file(service(a(28))), a(28))).toBe(
			file(
				`export const service = {\n\tname: "${a(28)}",\n\tpath: "backend",\n};`,
			),
		);
		expect(fitted(file(site(a(52))), a(52))).toBe(file(site(a(52))));
		expect(fitted(file(site(a(53))), a(53))).toBe(
			file(`export const SITE_NAME =\n\t"${a(53)}";`),
		);
	});

	test("the templates hold each statement on a line of its own, so the forms above are the ones written", () => {
		const project = readTemplates(templateDirectory("project"));
		const auth = readTemplates(templateDirectory("auth"));
		const seo = readTemplates(templateDirectory("seo"));
		const lines = (text: string | undefined) => (text ?? "").split("\n");
		for (const set of [project, auth]) {
			expect(lines(set["backend/psytogen.ts"])).toContain(service("{{name}}"));
			expect(lines(set["backend/src/wiring/server/index.ts"])).toContain(
				listening("{{name}}"),
			);
		}
		expect(lines(seo["module/seo.ts"])).toContain(site("{{name}}"));
	});

	test("the server's start-up ends its pool when the app closes, as on each failure", () => {
		const start = readTemplates(templateDirectory("auth"))[
			"backend/src/wiring/server/index.ts"
		];
		expect(start?.split("\n")).toContain(
			'app.addHook("onClose", () => pool.end());',
		);
	});

	test("at the names' limits before pnpm install, a module or a corpus of 16 characters and a flow and an agent type of 26, the signal service, the agent type's reads test, the corpus's tests and the seo set hold every line that carries a name within 80 columns, but a form Biome prints whole at any width: a comment, a string alone on its line, an import of one name", () => {
		const values = {
			Module: "Fulfilmentcentre",
			key: "fulfilmentcentre",
			name: "demo",
			flow: "abcdefghijklmnopqrstuvwxyz",
		};
		expect([values.Module.length, values.flow.length]).toEqual([16, 26]);
		const whole = (line: string) =>
			/^\s*(\/\/|\/\*|\*)/.test(line) ||
			/^\s*("[^"]*"|`[^`]*`),?$/.test(line) ||
			/^import \{ \w+( as \w+)? \} from "[^"]+";$/.test(line);
		const width = (line: string) =>
			line.replaceAll("\t", " ".repeat(TAB_WIDTH)).length;
		const corpus = readTemplates(templateDirectory("corpus"));
		const templates = {
			signal: readTemplates(templateDirectory("flow"))[
				"module/services/signal.ts"
			],
			reads: readTemplates(templateDirectory("agent-type"))[
				"test/reads.test.ts"
			],
			bench: corpus["flows/bench.test.ts"],
			retrieval: corpus["module/retrieval.test.ts"],
			writes: corpus["module/auth/writes.test.ts"],
			corpusReads: corpus["test/auth/reads.test.ts"],
			...Object.fromEntries(
				Object.entries(readTemplates(templateDirectory("seo"))).map(
					([path, text]) => [`seo/${path}`, text],
				),
			),
		};
		const over: string[] = [];
		for (const [file, text = ""] of Object.entries(templates)) {
			const held = text.split("\n");
			for (const [at, line] of substitute(text, values).split("\n").entries()) {
				if (
					held[at]?.includes("{{") &&
					!whole(line) &&
					width(line) > LINE_WIDTH
				) {
					over.push(`${file}:${at + 1}: ${line}`);
				}
			}
		}
		expect(over).toEqual([]);
	});

	test("at the shortest names before pnpm install, every name a letter, no template breaks over lines a named import or a property before its string that Biome would print on one line", () => {
		const NAMES = new Set([
			"Module",
			"Name",
			"name",
			"flow",
			"Entity",
			"table",
			"alias",
			"service",
		]);
		const named = (text: string) =>
			[...text.matchAll(/\{\{(\w+)\}\}/g)].some(([, key = ""]) =>
				NAMES.has(key),
			);
		const width = (line: string) =>
			line.replaceAll("\t", " ".repeat(TAB_WIDTH)).length;
		const all = readTemplates(join(templateDirectory("project"), ".."));
		const joined: string[] = [];
		for (const [path, text] of Object.entries(all)) {
			if (!/\.tsx?$/.test(path)) continue;
			const held = text.split("\n");
			const lines = text
				.replace(/\{\{(\w+)\}\}/g, (whole, key: string) =>
					NAMES.has(key)
						? key[0] === key[0]?.toUpperCase()
							? "A"
							: "a"
						: whole,
				)
				.split("\n");
			for (const [at, line] of lines.entries()) {
				const next = lines[at + 1] ?? "";
				if (/^import (type )?\{$/.test(line)) {
					const end = lines.findIndex(
						(each, i) => i > at && each.startsWith("} from "),
					);
					const names = lines.slice(at + 1, end).map((each) => each.trim());
					const one = `${line} ${names.join(" ").replace(/,$/, "")} ${lines[end]}`;
					if (
						named(held.slice(at, end + 1).join("\n")) &&
						width(one) <= LINE_WIDTH
					)
						joined.push(`${path}:${at + 1}: ${one}`);
				} else if (/^\s*\w+:$/.test(line) && /^\s*"[^"]*",?$/.test(next)) {
					const one = `${line} ${next.trim()}`;
					if (named(`${held[at]}${held[at + 1]}`) && width(one) <= LINE_WIDTH)
						joined.push(`${path}:${at + 1}: ${one}`);
				}
			}
		}
		expect(joined).toEqual([]);
	});
});

describe("a template imports the declaration helpers alone", () => {
	test("every import of @psytogen/mapper in a template is @psytogen/mapper/declare, the migration script's its frame alone, never the package's main entry", () => {
		const files = readTemplates(join(templateDirectory("project"), ".."));
		const specifier = /["'](@psytogen\/mapper(?:\/[^"']*)?)["']/g;
		const importing: string[] = [];
		const other: string[] = [];
		for (const [path, text] of Object.entries(files)) {
			if (!/\.(ts|tsx|js|mjs)$/.test(path)) continue;
			const found = [...text.matchAll(specifier)].map((m) => m[1]);
			if (found.length > 0) importing.push(path);
			for (const name of found) {
				if (
					name !==
					(path.endsWith("backend/migrate.ts")
						? "@psytogen/mapper/migration-frame"
						: "@psytogen/mapper/declare")
				)
					other.push(`${path}: ${name}`);
			}
		}
		expect(other).toEqual([]);
		expect(importing).toContain("read-model/module/readModels.ts");
		expect(importing).toContain(
			"clients/shared/pages/src/providers/pages/module.ts",
		);
		expect(importing).toContain("agent-type/pages/declared.ts");
	});

	test("the pages' file imports definePage from @psytogen/mapper/declare, by the insertion made with its first page", () => {
		expect(definePageImport([]).lines).toEqual([
			'import { definePage } from "@psytogen/mapper/declare";',
		]);
	});
});

describe("the layout the generator shares with the map", () => {
	const files = readTemplates(join(templateDirectory("project"), ".."));
	const named = (path: string) => {
		const name = path.slice(path.lastIndexOf("/") + 1);
		return (
			name === SERVICE_DECLARATION ||
			(DECLARATION_FILES as readonly string[]).includes(name)
		);
	};

	test("a template named as a declaration file holds declarations alone: imports of @psytogen/mapper/declare and exported consts, nothing else", () => {
		const declarations = Object.keys(files).filter(named).sort();
		expect(declarations.length).toBeGreaterThan(0);
		const other: string[] = [];
		for (const path of declarations) {
			const { program, errors } = parseSync(path, files[path] as string);
			expect(errors, path).toEqual([]);
			for (const statement of program.body) {
				const declares =
					(statement.type === "ImportDeclaration" &&
						statement.importKind !== "type" &&
						statement.source.value === "@psytogen/mapper/declare") ||
					(statement.type === "ExportNamedDeclaration" &&
						statement.declaration?.type === "VariableDeclaration" &&
						statement.declaration.kind === "const");
				if (!declares) {
					other.push(`${path}: ${statement.type} at ${statement.start}`);
				}
			}
		}
		expect(other).toEqual([]);
	});

	test("the generator writes the reader's files where the mapper's layout puts them: the composer, the procedures and the pages, each a template at that path under the server's source root", () => {
		expect(COMPOSER).toBe(`${SOURCE}/${BACKEND_LAYOUT.composer}`);
		expect(PAGES).toBe(`${SOURCE}/${BACKEND_LAYOUT.pages}`);
		const written = (path: string) =>
			Object.keys(files).filter((t) => t.endsWith(`/${path}`));
		expect(written(`src/${BACKEND_LAYOUT.composer}`).sort()).toEqual([
			"auth/backend/src/wiring/trpc/appRouter.ts",
			"project/backend/src/wiring/trpc/appRouter.ts",
		]);
		expect(written(`src/${BACKEND_LAYOUT.procedures}`).sort()).toEqual([
			"project/backend/src/providers/procedures/trpc.ts",
		]);
		expect(written(`src/${BACKEND_LAYOUT.pages}`)).toEqual([
			"clients/shared/pages/src/providers/pages/pages.ts",
		]);
	});

	test("every provider and wiring part a template declares has Psytogen's purpose, and every purpose Psytogen holds is a template's", () => {
		const field = (text: string, name: string) =>
			new RegExp(`\\b${name}: "([^"]*)"`).exec(text)?.[1] ?? "";
		const parts = Object.entries(files)
			.filter(([path]) => path.endsWith("/module.ts"))
			.map(([, text]) => ({
				name: field(text, "name").replace("{{Client}}", "Web"),
				layer: field(text, "layer"),
				path: field(text, "path").replace("{{client}}", "web"),
			}))
			.filter(isPlatform);
		expect(
			parts
				.filter((p) => generatedPurpose(p, "backend") === undefined)
				.map((p) => p.name),
		).toEqual([]);
		const rows = new Set(
			parts.map((p) => generatedPurpose(p, "backend") as string),
		);
		expect(
			GENERATED_PARTS.filter(
				(row) => !rows.has(row.purpose.replaceAll("<client>", "web")),
			).map((row) => row.name),
		).toEqual([]);
	});
});

describe("fixtures that stand for a template", () => {
	const FIXTURES = join(import.meta.dirname, "..", "fixtures");
	const TEMPLATES = join(import.meta.dirname, "..", "templates");

	test("each names a template that exists and holds no file of its own", () => {
		for (const [path, template] of Object.entries(templateCopies())) {
			expect(existsSync(join(FIXTURES, path)), path).toBe(false);
			expect(existsSync(join(TEMPLATES, template)), template).toBe(true);
		}
	});

	test("no fixture file is a byte copy of a template: pnpm fixtures names such a file in template-copies.json instead", () => {
		const templateOf = templateMatching();
		expect(
			filesUnder(FIXTURES).filter(
				(path) => templateOf(readFileSync(join(FIXTURES, path))) !== undefined,
			),
		).toEqual([]);
	});
});
