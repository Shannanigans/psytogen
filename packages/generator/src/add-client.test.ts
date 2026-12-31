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
import { addClient, clientFiles } from "./add-client.js";
import { SITE_ORIGIN } from "./clients/ssr.js";
import { newProject } from "./new-project.js";

vi.setConfig({ testTimeout: 30_000 });

const made: string[] = [];
afterEach(() => {
	for (const dir of made.splice(0)) {
		rmSync(dir, { recursive: true, force: true });
	}
});

const fixture = (file: string): string =>
	readFileSync(
		new URL(`../fixtures/add-client/${file}`, import.meta.url),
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

function project(auth?: boolean, name = "demo"): string {
	const dir = mkdtempSync(join(tmpdir(), "psytogen-add-client-"));
	made.push(dir);
	newProject(dir, {
		name,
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

const dependencies = (json: {
	dependencies?: Record<string, string>;
	devDependencies?: Record<string, string>;
}) => ({ ...json.dependencies, ...json.devDependencies });

describe("the fixture", () => {
	test("holds the seven insertions, four more and the web provider's three, the pages' module's path and its pages with their import, none for the guard, with auth its dev server among the trusted origins, the client's four in compose.yaml, its volume, its volume's name, its port's variable and its port, and the briefing's bullet", () => {
		expect(SECTIONS.map((s) => [s.file, s.anchor, s.auth])).toEqual([
			["tsconfig.json", "references", false],
			["backend/psytogen.ts", "include", false],
			["backend/psytogen.ts", "layers", false],
			["backend/psytogen.ts", "clients", false],
			["backend/psytogen.ts", "modulePaths", false],
			["backend/psytogen.ts", "modulePaths", false],
			["backend/src/providers/pages/pages.ts", "pages-imports", false],
			["backend/src/providers/pages/pages.ts", "pages", false],
			["backend/src/providers/pages/pages.ts", "pages", true],
			["backend/src/providers/pages/pages.ts", "pages", true],
			["backend/src/providers/pages/pages.ts", "pages", true],
			["backend/src/providers/pages/pages.ts", "pages", true],
			["backend/src/providers/pages/urls.ts", "client-urls-imports", false],
			["backend/src/providers/pages/urls.ts", "client-urls", false],
			["backend/src/providers/env/env.ts", "config", true],
			["backend/src/modules/Auth/auth.ts", "env-imports", true],
			["backend/src/modules/Auth/auth.ts", "dev-servers", true],
			["backend/psytogen.ts", "modulePaths", false],
			["backend/src/wiring/server/app.ts", "route-imports", false],
			["backend/src/wiring/server/app.ts", "routes", false],
			["compose.yaml", "client-volumes", false],
			["compose.yaml", "client-volume-names", false],
			["compose.yaml", "client-environment", false],
			["compose.yaml", "client-ports", false],
			["CLAUDE.md", "runtime", false],
		]);
	});
});

for (const auth of [true, false]) {
	const expected = auth ? WITH_AUTH : NO_AUTH;
	const sections = SECTIONS.filter((s) => auth || !s.auth).map((s) => ({
		...s,
		kept: [...s.kept, ...(auth ? s.keptWithAuth : [])],
	}));

	describe(`addClient on a new project ${auth ? "with" : "without"} auth`, () => {
		test(`writes exactly the ${expected.length} hand-written files under clients/web/ and the web provider's three, and nothing else; .env.example given WEB_PORT among written`, () => {
			const dir = project(auth);
			const before = tree(dir);
			const result = addClient(dir, { client: "web", form: "spa", base: "/" });
			expect(result.written).toEqual([".env.example", ...expected]);
			expect(result.skipped).toEqual([]);
			const after = tree(dir);
			expect(Object.keys(after).filter((path) => !(path in before))).toEqual(
				expected,
			);
		});

		test("makes each insertion of the fixture directly above its anchor, and no other edit", () => {
			const dir = project(auth);
			const before = tree(dir);
			const result = addClient(dir, { client: "web", form: "spa", base: "/" });
			expect(
				result.insertions.map((i) => [i.file, i.anchor, i.outcome]),
			).toEqual(sections.map((s) => [s.file, s.anchor, "inserted"]));
			for (const section of sections) {
				const text = read(dir, section.file);
				expect(text, `${section.file} ${section.anchor}`).toContain(
					above(section),
				);
			}
			const changed = Object.keys(before).filter(
				(path) => read(dir, path) !== before[path],
			);
			const registered = [
				"CLAUDE.md",
				"compose.yaml",
				"backend/psytogen.ts",
				"backend/src/wiring/server/app.ts",
				"tsconfig.json",
				...(auth
					? [
							"backend/src/modules/Auth/auth.ts",
							"backend/src/providers/env/env.ts",
						]
					: []),
			];
			expect(changed).toEqual(
				[...registered, ".env.example", "backend/package.json"].sort(),
			);
			expect(result.dependencies).toEqual(["@fastify/static@10.1.12"]);
			expect(
				JSON.parse(read(dir, "backend/package.json")).dependencies,
			).toMatchObject({ "@fastify/static": "10.1.12" });
			for (const file of registered) {
				let text = read(dir, file);
				for (const section of sections.filter((s) => s.file === file)) {
					text = text.replace(`${section.lines.join("\n")}\n`, "");
				}
				expect(text, file).toBe(before[file]);
			}
		});

		test("a second run writes nothing, skips every file, finds every insertion present, changes no byte", () => {
			const dir = project(auth);
			addClient(dir, { client: "web", form: "spa", base: "/" });
			const before = tree(dir);
			const again = addClient(dir, { client: "web", form: "spa", base: "/" });
			expect(again.written).toEqual([]);
			expect(again.skipped).toEqual(expected);
			expect(again.insertions.map((i) => i.outcome)).toEqual(
				sections.map(() => "present"),
			);
			expect(tree(dir)).toEqual(before);
		});

		test("the client's package: @demo/web, the server by workspace:*, the server's own mapper and run time specifiers, versions exact", () => {
			const dir = project(auth);
			addClient(dir, { client: "web", form: "spa", base: "/" });
			const json = JSON.parse(read(dir, "clients/web/package.json"));
			expect(json.name).toBe("@demo/web");
			expect(json.type).toBe("module");
			expect(json.dependencies["@demo/backend"]).toBe("workspace:*");
			const server = JSON.parse(read(dir, "backend/package.json"));
			for (const dependency of ["@psytogen/mapper", "@psytogen/runtime"]) {
				expect(json.dependencies[dependency]).toBe(
					server.dependencies[dependency],
				);
			}
			expect(dependencies(json)).toEqual({
				"@demo/backend": "workspace:*",
				"@psytogen/mapper": "link:/m",
				"@psytogen/runtime": "link:/r",
				"@trpc/client": "11.19.0",
				...(auth ? { "better-auth": "1.7.16" } : {}),
				react: "19.3.1",
				"react-dom": "19.3.1",
				"react-router": "8.5.3",
				"@types/react": "19.3.0",
				"@types/react-dom": "19.3.0",
				"@vitejs/plugin-react": "6.1.2",
				vite: "8.3.7",
			});
			expect(Object.keys(json.devDependencies).sort()).toEqual([
				"@types/react",
				"@types/react-dom",
				"@vitejs/plugin-react",
				"vite",
			]);
			expect(json.scripts).toEqual({
				dev: "vite",
				build: "vite build",
				typecheck: "tsc -b",
				"test:unit": "vitest run --config ../../vitest.config.ts",
			});
		});

		test("pages.ts declares each page, no access: the map reads it from the guard its route sits under", () => {
			const dir = project(auth);
			addClient(dir, { client: "web", form: "spa", base: "/" });
			const pages = read(dir, "backend/src/providers/pages/pages.ts");
			const declared = [
				...pages.matchAll(
					/definePage\(\{\n\tname: "([^"]*)",\n\tclient: "web",\n\treads: \[\],\n\ttools: \[\],\n\}\)/g,
				),
			].map((m) => m[1]);
			expect(declared).toEqual(
				auth
					? ["home", "signIn", "signUp", "verifyEmail", "resetPassword"]
					: ["home"],
			);
			expect(pages).not.toContain("access:");
		});

		test("the paths are imported from the back end's package, which exports the client's paths file by name; no test writes a <Route>; trpc.ts types the client from the server's ./router export", () => {
			const dir = project(auth);
			addClient(dir, { client: "web", form: "spa", base: "/" });
			const files = tree(join(dir, "clients", "web"));
			for (const [path, text] of Object.entries(files)) {
				expect(text, path).not.toMatch(/from "[^"]*urls(\.ts)?"/);
				if (/\.test\.tsx?$/.test(path)) {
					expect(text, path).not.toMatch(/<Route\b/);
				}
			}
			expect(files["src/app-routes.tsx"]).toContain(
				'import { urls } from "@demo/backend/paths/web";',
			);
			expect(JSON.parse(read(dir, "backend/package.json")).exports).toEqual({
				"./router": "./src/api/router/router.ts",
				"./paths/web": "./src/paths/web.ts",
			});
			expect(files["src/trpc.ts"]).toContain(
				'import type { AppRouter } from "@demo/backend/router";',
			);
			expect(files["src/trpc.ts"]).toContain(
				"export const trpc: TRPCClient<AppRouter> = createTRPCClient<AppRouter>({\n\tlinks: linksFor(),\n});",
			);
			expect(files["src/trpc.ts"]).toContain(
				'condition: (op) => op.type === "subscription",',
			);
		});
	});
}

describe("auth only where the project has it", () => {
	test("without auth: no guard, no sign-in page, no auth.ts, no better-auth, no access insertion", () => {
		const dir = project(false);
		const result = addClient(dir, { client: "web", form: "spa", base: "/" });
		for (const path of [
			"clients/web/src/components/AuthRequiredRoute.tsx",
			"clients/web/src/pages/SignInPage.tsx",
			"clients/web/src/auth.ts",
		]) {
			expect(result.written).not.toContain(path);
		}
		const all = Object.values(tree(join(dir, "clients", "web"))).join("\n");
		expect(all).not.toMatch(/better-auth|AuthRequiredRoute|signIn/);
		expect(result.insertions.map((i) => i.anchor)).not.toContain("access");
		expect(read(dir, "backend/psytogen.ts")).not.toContain("AuthRequiredRoute");
	});

	test("with auth: the guard wraps the home route, the sign-in page outside it", () => {
		const dir = project(true);
		addClient(dir, { client: "web", form: "spa", base: "/" });
		const routes = read(dir, "clients/web/src/app-routes.tsx");
		expect(routes).toMatch(
			/<Route path=\{urls\.signIn\(\)\} element=\{<SignInPage \/>\} \/>\n\t+<Route path=\{urls\.signUp\(\)\} element=\{<SignUpPage \/>\} \/>\n\t+<Route path=\{urls\.verifyEmail\(\)\} element=\{<VerifyEmailPage \/>\} \/>\n\t+<Route path=\{urls\.resetPassword\(\)\} element=\{<ResetPasswordPage \/>\} \/>\n\t+\{\/\* psytogen:page-routes \*\/\}\n\t+<Route element=\{<AuthRequiredRoute \/>\}>\n\t+<Route path=\{urls\.home\(\)\} element=\{<HomePage \/>\} \/>\n\t+\{\/\* psytogen:guarded-page-routes \*\/\}\n\t+<\/Route>/,
		);
		expect(read(dir, "clients/web/src/auth.ts")).toContain(
			'import { createAuthClient } from "better-auth/react";',
		);
	});
});

describe("no access line for the guard", () => {
	for (const form of ["spa", "ssr"] as const) {
		test(`add client --kind ${form} with auth inserts no line into backend/psytogen.ts for access: its insertions there are include, layers, clients, the ssr build's external and modulePaths alone`, () => {
			const dir = project(true);
			const result = addClient(dir, { client: "web", form, base: "/" });
			expect(
				result.insertions
					.filter((i) => i.file === "backend/psytogen.ts")
					.map((i) => i.anchor),
			).toEqual([
				"include",
				"layers",
				"clients",
				"modulePaths",
				...(form === "ssr" ? ["external", "modulePaths"] : []),
				"modulePaths",
				"modulePaths",
			]);
			const declaration = read(dir, "backend/psytogen.ts");
			expect(declaration).not.toContain("AuthRequiredRoute");
			expect(declaration).not.toContain("access");
		});
	}
});

describe("the spa kind's web provider", () => {
	test("serves the build only where environment() is production, registers no .get( or .all( route of its own, its fallback in setNotFoundHandler, /trpc, /api/, /mcp and /assets/ excluded", () => {
		const dir = project(true);
		addClient(dir, { client: "web", form: "spa", base: "/" });
		const web = read(dir, "backend/src/wiring/clients/web/web.ts");
		expect(web).toContain('if (environment() !== "production") return;');
		expect(web).not.toMatch(/\.(get|all|route)\(/);
		expect(web).toContain("scope.setNotFoundHandler(");
		expect(web).toContain("wildcard: false");
		expect(web).toContain(
			`const NOT_PAGES = ["/trpc", "/api/", "/mcp", \`\${PREFIX}/assets/\`];`,
		);
		expect(web).toContain("run pnpm build");
		expect(read(dir, "backend/src/wiring/server/app.ts")).toContain(
			"\tmountWebClient(app);\n",
		);
	});
});

describe("clientFiles", () => {
	test("is the template set with client-auth written over it, under clients/web/, substituted", () => {
		const auth = clientFiles({
			name: "demo",
			mapper: "link:/m",
			runtime: "link:/r",
			auth: true,
			form: "spa",
			place: { name: "web", base: "/", port: 5173 },
		});
		const plain = clientFiles({
			name: "demo",
			mapper: "link:/m",
			runtime: "link:/r",
			auth: false,
			form: "spa",
			place: { name: "web", base: "/", port: 5173 },
		});
		const under = (paths: string[]) =>
			paths.filter((path) => path.startsWith("clients/web/"));
		expect(Object.keys(auth)).toEqual(under(WITH_AUTH));
		expect(Object.keys(plain)).toEqual(under(NO_AUTH));
		for (const text of [...Object.values(auth), ...Object.values(plain)]) {
			expect(text).not.toMatch(/\{\{/);
		}
		expect(auth["clients/web/src/pages/HomePage.tsx"]).toBe(
			plain["clients/web/src/pages/HomePage.tsx"],
		);
		expect(auth["clients/web/src/app-routes.tsx"]).not.toBe(
			plain["clients/web/src/app-routes.tsx"],
		);
	});

	test("the server's type import stands apart from @trpc/client's, so Biome's order holds whatever the name sorts as", () => {
		for (const name of ["demo", "zeta", "a"]) {
			const files = clientFiles({
				name,
				mapper: "link:/m",
				runtime: "link:/r",
				auth: true,
				form: "spa",
				place: { name: "web", base: "/", port: 5173 },
			});
			const lines = (files["clients/web/src/trpc.ts"] as string).split("\n");
			const at = lines.indexOf(
				`import type { AppRouter } from "@${name}/backend/router";`,
			);
			expect(at, name).toBeGreaterThan(0);
			expect(lines[at - 1], name).toBe("");
			expect(lines[at + 1], name).toBe("");
			expect(
				lines.slice(0, at - 1).some((l) => l.startsWith("import ")),
				name,
			).toBe(true);
		}
	});
});

describe("refusals, before anything is written", () => {
	const cases: [string, (dir: string) => void, RegExp][] = [
		[
			"no backend/psytogen.ts",
			(dir) => rmSync(join(dir, "backend", "psytogen.ts")),
			/backend\/psytogen\.ts/,
		],
		[
			"no backend/package.json",
			(dir) => rmSync(join(dir, "backend", "package.json")),
			/backend\/package\.json/,
		],
		[
			"a back-end package not named @<name>/backend",
			(dir) => {
				const path = join(dir, "backend", "package.json");
				const json = JSON.parse(readFileSync(path, "utf8"));
				json.name = "server";
				writeFileSync(path, JSON.stringify(json));
			},
			/@<name>\/backend/,
		],
		[
			"a back-end package with no @psytogen/mapper dependency",
			(dir) => {
				const path = join(dir, "backend", "package.json");
				const json = JSON.parse(readFileSync(path, "utf8"));
				delete json.dependencies["@psytogen/mapper"];
				writeFileSync(path, JSON.stringify(json));
			},
			/@psytogen\/mapper/,
		],
		[
			"a back-end package with no @psytogen/runtime dependency",
			(dir) => {
				const path = join(dir, "backend", "package.json");
				const json = JSON.parse(readFileSync(path, "utf8"));
				delete json.dependencies["@psytogen/runtime"];
				writeFileSync(path, JSON.stringify(json));
			},
			/@psytogen\/runtime/,
		],
		[
			"a back-end package that is not JSON",
			(dir) => writeFileSync(join(dir, "backend", "package.json"), "{"),
			/backend\/package\.json/,
		],
	];
	for (const [name, damage, says] of cases) {
		test(name, () => {
			const dir = project(true);
			damage(dir);
			const before = tree(dir);
			expect(() =>
				addClient(dir, { client: "web", form: "spa", base: "/" }),
			).toThrow(says);
			expect(tree(dir)).toEqual(before);
		});
	}
});

describe("an absent anchor", () => {
	test("refused, naming the file and the marker; nothing written, no client and no dependency", () => {
		const dir = project(true);
		const path = join(dir, "backend", "psytogen.ts");
		writeFileSync(
			path,
			readFileSync(path, "utf8").replace("// psytogen:clients\n", ""),
		);
		const before = tree(dir);
		expect(() =>
			addClient(dir, { client: "web", form: "spa", base: "/" }),
		).toThrow(
			"add client is refused, nothing written: backend/psytogen.ts holds no single // psytogen:clients",
		);
		expect(tree(dir)).toEqual(before);
	});
});

describe("clients, each under its name", () => {
	test("a second client beside the first, each its own directory, package, provider, pages and compose lines; the spa client's dev server takes the next port", () => {
		const dir = project(true);
		addClient(dir, { client: "web", form: "ssr", base: "/" });
		addClient(dir, { client: "ops", form: "spa", base: "/ops" });
		const second = addClient(dir, {
			client: "admin",
			form: "spa",
			base: "/admin",
		});
		expect(second.written).toContain("clients/admin/package.json");
		expect(second.written).toContain("backend/src/wiring/clients/admin/web.ts");
		const declaration = read(dir, "backend/psytogen.ts");
		for (const [name, form] of [
			["web", "ssr"],
			["ops", "spa"],
			["admin", "spa"],
		]) {
			expect(declaration).toContain(
				`export const ${name} = psytogen.defineClient({\n\tname: "${name}",\n\tpath: "clients/${name}",\n\tlayer: "client",\n\tform: "${form}",\n});`,
			);
		}
		expect(declaration.split("export const client = ")).toHaveLength(2);
		expect(read(dir, "clients/admin/package.json")).toContain(
			'"name": "@demo/admin"',
		);
		expect(read(dir, "backend/src/wiring/clients/admin/web.ts")).toContain(
			'export const BASE: string = "/admin";',
		);
		expect(JSON.parse(read(dir, "backend/package.json")).exports).toEqual({
			"./router": "./src/api/router/router.ts",
			"./paths/web": "./src/paths/web.ts",
			"./paths/ops": "./src/paths/ops.ts",
			"./paths/admin": "./src/paths/admin.ts",
		});
		expect(read(dir, "backend/src/paths/admin.ts")).toContain(
			'home: () => "/admin",\n\tsignIn: () => "/admin/sign-in",',
		);
		expect(read(dir, "clients/admin/vite.config.ts")).toContain(
			'base: "/admin/",',
		);
		const pages = read(dir, "backend/src/providers/pages/pages.ts");
		for (const page of [
			"webHomePage",
			"opsHomePage",
			"adminHomePage",
			"adminSignInPage",
		]) {
			expect(pages.split(`export const ${page} = `), page).toHaveLength(2);
		}
		const compose = read(dir, "compose.yaml");
		expect(compose).toContain(
			`- "127.0.0.1:\${OPS_PORT:-5173}:\${OPS_PORT:-5173}"`,
		);
		expect(compose).toContain(
			`- "127.0.0.1:\${ADMIN_PORT:-5174}:\${ADMIN_PORT:-5174}"`,
		);
		expect(compose).toContain("  client_admin_node_modules:\n");
		expect(read(dir, ".env.example")).toContain("# ADMIN_PORT=5174");
		const app = read(dir, "backend/src/wiring/server/app.ts");
		for (const mount of [
			"mountWebClient",
			"mountOpsClient",
			"mountAdminClient",
		])
			expect(app.split(`\t${mount}(app);`), mount).toHaveLength(2);
		expect(read(dir, "backend/src/modules/Auth/auth.ts")).toContain(
			"const DEV_SERVERS: readonly Config.Config<number>[] = [\n\tADMIN_PORT,\n\tOPS_PORT,\n\t// psytogen:dev-servers\n];\n",
		);
	});

	test("refused, naming why, nothing written: the client of another form or base, a base another client holds or nesting with one, a second ssr client or one off the root, a name the declaration holds otherwise or one reserved, a client of an older form, another client's base unread", () => {
		const dir = project(true);
		addClient(dir, { client: "web", form: "spa", base: "/" });
		addClient(dir, { client: "admin", form: "spa", base: "/staff/admin" });
		const atRoot =
			'a client of form "ssr" is served at the site\'s root, /, alone, so a project holds one';
		for (const [options, says] of [
			[
				{ client: "web", form: "ssr", base: "/" },
				'backend/psytogen.ts declares the client web with form "spa", not "ssr"',
			],
			[
				{ client: "web", form: "spa", base: "/web" },
				"the client web is served at /, not /web",
			],
			[
				{ client: "site", form: "ssr", base: "/" },
				`--base / is refused: the client web is served there; ${atRoot}`,
			],
			[
				{ client: "docs", form: "ssr", base: "/docs" },
				`--base /docs is refused: ${atRoot}`,
			],
			[
				{ client: "ops", form: "spa", base: "/staff/admin/ops" },
				"--base /staff/admin/ops is refused: it lies under /staff/admin, where the client admin is served",
			],
			[
				{ client: "ops", form: "spa", base: "/staff" },
				"--base /staff is refused: the client admin is served at /staff/admin, under it",
			],
			[
				{ client: "db", form: "spa", base: "/db" },
				'the client name "db" is refused: backend/psytogen.ts already declares db',
			],
			[
				{ client: "compose", form: "spa", base: "/compose" },
				'the client name "compose" is refused: backend, client, compose, modulePaths name other things of the project',
			],
			[
				{ client: "api", form: "spa", base: "/api" },
				"--base /api is refused: the server answers /api itself",
			],
		] as const) {
			const before = tree(dir);
			expect(() => addClient(dir, options), options.client).toThrow(
				`add client is refused, nothing written: ${says}`,
			);
			expect(tree(dir)).toEqual(before);
		}
		const web = join(dir, "backend/src/wiring/clients/admin/web.ts");
		const provider = readFileSync(web, "utf8");
		writeFileSync(web, provider.replace("BASE: string =", "BASE ="));
		const unread = tree(dir);
		expect(() =>
			addClient(dir, { client: "ops", form: "spa", base: "/ops" }),
		).toThrow(
			'backend/src/wiring/clients/admin/web.ts states no base for the client admin in its one form, a line export const BASE: string = "</p>";',
		);
		expect(tree(dir)).toEqual(unread);
		writeFileSync(web, provider);
		const path = join(dir, "backend", "psytogen.ts");
		const text = readFileSync(path, "utf8");
		for (const older of [
			text.replace('\tpath: "clients/web",', '\tpath: "client",'),
			text.replace('\tform: "spa",\n', ""),
		]) {
			writeFileSync(path, older);
			const before = tree(dir);
			expect(() =>
				addClient(dir, { client: "admin", form: "spa", base: "/admin" }),
			).toThrow("lives at clients/<name>/ and states its form");
			expect(tree(dir)).toEqual(before);
		}
	});

	test("a client declaration the engineer reformatted (its fields on one line, a comment) is the client: the same form again writes nothing and the edit stays", () => {
		const dir = project(true);
		addClient(dir, { client: "web", form: "spa", base: "/" });
		const path = join(dir, "backend", "psytogen.ts");
		const text = readFileSync(path, "utf8");
		const edited = text.replace(
			'export const web = psytogen.defineClient({\n\tname: "web",\n\tpath: "clients/web",\n\tlayer: "client",\n\tform: "spa",\n});',
			'// the web client, mine\nexport const web = psytogen.defineClient({ name: "web", path: "clients/web", layer: "client", form: "spa" });',
		);
		expect(edited).not.toBe(text);
		writeFileSync(path, edited);
		const before = tree(dir);
		const again = addClient(dir, { client: "web", form: "spa", base: "/" });
		expect(again.written).toEqual([]);
		expect(again.insertions.every((i) => i.outcome === "present")).toBe(true);
		expect(tree(dir)).toEqual(before);
	});

	test("a project whose include names the client's files its own way (clients/web/src/**/*.{ts,tsx}): the same form again adds the generated glob beside it, the include known by that glob alone, and makes no other insertion", () => {
		for (const form of ["spa", "ssr"] as const) {
			const dir = project(true);
			addClient(dir, { client: "web", form, base: "/" });
			const path = join(dir, "backend", "psytogen.ts");
			const text = readFileSync(path, "utf8");
			const older = text.replace(
				'"clients/web/src/**/*.{ts,tsx,js,jsx,mjs,cjs,mts,cts}",',
				'"clients/web/src/**/*.{ts,tsx}",',
			);
			expect(older).not.toBe(text);
			writeFileSync(path, older);
			const again = addClient(dir, { client: "web", form, base: "/" });
			expect(again.written).toEqual([]);
			expect(
				again.insertions
					.filter((i) => i.outcome !== "present")
					.map((i) => [i.file, i.anchor, i.outcome]),
			).toEqual([["backend/psytogen.ts", "include", "inserted"]]);
			expect(readFileSync(path, "utf8")).toContain(
				'"clients/web/src/**/*.{ts,tsx}",\n\t\t"clients/web/src/**/*.{ts,tsx,js,jsx,mjs,cjs,mts,cts}",',
			);
		}
	});
});

describe("the briefing's bullet", () => {
	const bullet = SECTIONS.find((s) => s.file === "CLAUDE.md") as Section;

	test("with --harness agents: inserted in AGENTS.md above its anchor, once; no CLAUDE.md", () => {
		const dir = mkdtempSync(join(tmpdir(), "psytogen-add-client-"));
		made.push(dir);
		newProject(dir, {
			name: "demo",
			mapper: "link:/m",
			flow: "link:/f",
			runtime: "link:/r",
			cli: "link:/c",
			harness: "agents",
		});
		const result = addClient(dir, { client: "web", form: "spa", base: "/" });
		expect(result.insertions.at(-1)).toEqual({
			file: "AGENTS.md",
			anchor: "runtime",
			lines: bullet.lines,
			outcome: "inserted",
		});
		const text = read(dir, "AGENTS.md");
		expect(text).toContain(above({ ...bullet, file: "AGENTS.md" }));
		expect(text.split(bullet.lines[0] as string)).toHaveLength(2);
		expect(readdirSync(dir)).not.toContain("CLAUDE.md");
	});

	test("the project's name in the bullet is the back-end package's", () => {
		const dir = project(true, "shop");
		addClient(dir, { client: "web", form: "spa", base: "/" });
		expect(read(dir, "CLAUDE.md")).toContain(
			"(`@shop/web`), form `spa` at `/`",
		);
	});

	test("a second anchor line in the briefing: the bullet absent, the briefing byte-equal", () => {
		const dir = project(true);
		const path = join(dir, "CLAUDE.md");
		writeFileSync(
			path,
			`${readFileSync(path, "utf8")}\n<!-- psytogen:runtime -->\n`,
		);
		const before = readFileSync(path, "utf8");
		const result = addClient(dir, { client: "web", form: "spa", base: "/" });
		expect(result.insertions.at(-1)).toEqual({
			file: "CLAUDE.md",
			anchor: "runtime",
			lines: bullet.lines,
			outcome: "absent",
		});
		expect(readFileSync(path, "utf8")).toBe(before);
	});

	test("two table files each holding the anchor once: absent, neither written", () => {
		const dir = project(true);
		const claude = readFileSync(join(dir, "CLAUDE.md"), "utf8");
		writeFileSync(join(dir, "AGENTS.md"), claude);
		const result = addClient(dir, { client: "web", form: "spa", base: "/" });
		expect(result.insertions.at(-1)?.outcome).toBe("absent");
		expect(read(dir, "CLAUDE.md")).toBe(claude);
		expect(read(dir, "AGENTS.md")).toBe(claude);
	});

	test("the briefing renamed to a path outside the table: not found, absent, nothing inserted", () => {
		const dir = project(true);
		const claude = readFileSync(join(dir, "CLAUDE.md"), "utf8");
		rmSync(join(dir, "CLAUDE.md"));
		writeFileSync(join(dir, "BRIEFING.md"), claude);
		const result = addClient(dir, { client: "web", form: "spa", base: "/" });
		expect(result.insertions.at(-1)).toEqual({
			file: "CLAUDE.md",
			anchor: "runtime",
			lines: bullet.lines,
			outcome: "absent",
		});
		expect(read(dir, "BRIEFING.md")).toBe(claude);
		expect(readdirSync(dir)).not.toContain("CLAUDE.md");
	});
});

describe("the client's variables in .env.example", () => {
	test("--kind ssr: SITE_ORIGIN written commented at the end, beneath its comment, the file among written; again, nothing; --kind spa writes none", () => {
		const dir = project(true);
		const before = read(dir, ".env.example");
		const result = addClient(dir, { client: "web", form: "ssr", base: "/" });
		expect(SITE_ORIGIN.lines).toEqual([
			"# pnpm build, and pnpm start once add seo wrote the crawl files: the site's",
			"# public origin; set, it is the development origin too.",
			"# SITE_ORIGIN=https://example.com",
		]);
		expect(read(dir, ".env.example")).toBe(
			`${before}${SITE_ORIGIN.lines.join("\n")}\n`,
		);
		expect(result.written).toContain(".env.example");
		expect(result.byHand).toBeUndefined();
		const again = addClient(dir, { client: "web", form: "ssr", base: "/" });
		expect(again.written).toEqual([]);
		expect(read(dir, ".env.example").match(/SITE_ORIGIN=/g)).toHaveLength(1);
		const spa = project(true);
		const untouched = read(spa, ".env.example");
		expect(
			addClient(spa, { client: "web", form: "spa", base: "/" }).written,
		).toContain(".env.example");
		expect(read(spa, ".env.example")).toBe(
			`${untouched}# Development: the port the client web's Vite dev server keeps,\n# 5173 unless set; it stops when the port is taken.\n# WEB_PORT=5173\n`,
		);
		expect(read(spa, ".env.example")).not.toContain("SITE_ORIGIN");
	});

	test("a line assigning SITE_ORIGIN, commented or not, is the variable; with no .env.example nothing is created and its lines come back to add by hand", () => {
		for (const held of ["SITE_ORIGIN=https://mine.test", "  #  SITE_ORIGIN="]) {
			const dir = project(true);
			const text = `${read(dir, ".env.example")}${held}\n`;
			writeFileSync(join(dir, ".env.example"), text);
			const result = addClient(dir, { client: "web", form: "ssr", base: "/" });
			expect(result.written, held).not.toContain(".env.example");
			expect(read(dir, ".env.example"), held).toBe(text);
		}
		const none = project(true);
		rmSync(join(none, ".env.example"));
		const result = addClient(none, { client: "web", form: "ssr", base: "/" });
		expect(result.byHand).toEqual([
			"add by hand to .env.example (no such file):",
			...SITE_ORIGIN.lines.map((line) => `  ${line}`),
		]);
		expect(readdirSync(none)).not.toContain(".env.example");
	});
});

describe("the client's lines in compose.yaml", () => {
	const VOLUME = {
		file: "compose.yaml",
		anchor: "client-volumes",
		lines: [
			"- client_web_node_modules:/app/clients/web/node_modules",
			"- ./clients/web/node_modules/.compose:/keep/clients/web",
		],
		mark: "# psytogen:client-volumes",
	};
	const NAME = {
		file: "compose.yaml",
		anchor: "client-volume-names",
		lines: ["client_web_node_modules:"],
		mark: "# psytogen:client-volume-names",
	};
	const VARIABLE = {
		file: "compose.yaml",
		anchor: "client-environment",
		lines: [`WEB_PORT: \${WEB_PORT:-5173}`],
		mark: "# psytogen:client-environment",
	};
	const PORT = {
		file: "compose.yaml",
		anchor: "client-ports",
		lines: [`- "127.0.0.1:\${WEB_PORT:-5173}:\${WEB_PORT:-5173}"`],
		mark: "# psytogen:client-ports",
	};
	for (const [form, lines] of [
		["spa", [VOLUME, NAME, VARIABLE, PORT]],
		["ssr", [VOLUME, NAME]],
	] as const) {
		test(`--kind ${form} on a compose file without the anchors: no byte of it changes and its ${lines.length} insertion${(lines.length as number) === 1 ? " comes" : "s come"} back absent, named by # psytogen:<anchor>, every other made; with no compose file, none is created`, () => {
			for (const held of ["no anchor", "no file"] as const) {
				const dir = project(true);
				const file = join(dir, "compose.yaml");
				const older = read(dir, "compose.yaml")
					.split("\n")
					.filter((line) => !line.trim().startsWith("# psytogen:"))
					.join("\n");
				if (held === "no anchor") writeFileSync(file, older);
				else rmSync(file);
				const result = addClient(dir, { client: "web", form, base: "/" });
				const compose = result.insertions.filter(
					(i) => i.file === "compose.yaml",
				);
				expect(compose, held).toEqual(
					lines.map((line) => ({ ...line, outcome: "absent" })),
				);
				for (const other of result.insertions.filter(
					(i) => i.file !== "compose.yaml",
				)) {
					expect(other.outcome, `${held}: ${other.file} ${other.anchor}`).toBe(
						"inserted",
					);
				}
				if (held === "no anchor") expect(read(dir, "compose.yaml")).toBe(older);
				else expect(readdirSync(dir)).not.toContain("compose.yaml");
			}
		});
	}
});

type SpaServer = {
	host?: string;
	port: number;
	strictPort: boolean;
	cors: boolean;
	proxy: object;
};

async function spaConfig(dir: string): Promise<() => { server: SpaServer }> {
	const stubbed = join(dir, "clients", "web", "vite.config.stubbed.ts");
	writeFileSync(
		stubbed,
		read(dir, "clients/web/vite.config.ts")
			.replace(
				'import react from "@vitejs/plugin-react";',
				'const react = () => "react";',
			)
			.replace(
				'import { defineConfig } from "vite";',
				"const defineConfig = <T>(config: T): T => config;",
			),
	);
	return (
		(await import(pathToFileURL(stubbed).href)) as {
			default: () => { server: SpaServer };
		}
	).default;
}

describe("the spa client's dev server", () => {
	test("keeps its port strictly, WEB_PORT from the shell, else the root .env, 5173 unless set, one that is no port refused, and sends /trpc and /api/, as the server keeps them from pages, to the server on PORT, read the same way, 3000 unless set", async () => {
		const dir = project(true);
		addClient(dir, { client: "web", form: "spa", base: "/" });
		const config = await spaConfig(dir);
		const proxy = (port: string) => ({
			"/trpc": `http://127.0.0.1:${port}`,
			"/api/": `http://127.0.0.1:${port}`,
		});
		try {
			vi.stubEnv("PORT", undefined);
			vi.stubEnv("WEB_PORT", undefined);
			vi.stubEnv("HOST", undefined);
			expect(config().server).toEqual({
				port: 5173,
				strictPort: true,
				cors: false,
				proxy: proxy("3000"),
			});
			writeFileSync(join(dir, ".env"), "PORT=4000\n");
			expect(config().server.proxy).toEqual(proxy("4000"));
			vi.stubEnv("PORT", "4100");
			expect(config().server.proxy).toEqual(proxy("4100"));
			writeFileSync(join(dir, ".env"), "WEB_PORT=5200\n");
			expect(config().server.port).toBe(5200);
			expect(config().server.strictPort).toBe(true);
			vi.stubEnv("WEB_PORT", "5300");
			expect(config().server.port).toBe(5300);
			vi.stubEnv("WEB_PORT", "");
			expect(config().server.port).toBe(5200);
			vi.stubEnv("WEB_PORT", "  ");
			expect(config().server.port).toBe(5200);
			for (const stated of ["abc", "0", "70000", "51.5"]) {
				vi.stubEnv("WEB_PORT", stated);
				expect(config, stated).toThrow(
					`WEB_PORT must be a port, 1 to 65535: ${stated}`,
				);
			}
		} finally {
			vi.unstubAllEnvs();
		}
	});

	test("listens on HOST when it is set, from the shell, else the root .env, the first holding more than spaces; a shell value empty or only spaces is the file's; unset, the option is left out and Vite listens on its own localhost", async () => {
		const dir = project(true);
		addClient(dir, { client: "web", form: "spa", base: "/" });
		const config = await spaConfig(dir);
		try {
			vi.stubEnv("HOST", undefined);
			expect(config().server).not.toHaveProperty("host");
			writeFileSync(join(dir, ".env"), "HOST=127.0.0.1\n");
			expect(config().server.host).toBe("127.0.0.1");
			vi.stubEnv("HOST", "0.0.0.0");
			expect(config().server.host).toBe("0.0.0.0");
			vi.stubEnv("HOST", "");
			expect(config().server.host).toBe("127.0.0.1");
			vi.stubEnv("HOST", "  ");
			expect(config().server.host).toBe("127.0.0.1");
		} finally {
			vi.unstubAllEnvs();
		}
	});
});
