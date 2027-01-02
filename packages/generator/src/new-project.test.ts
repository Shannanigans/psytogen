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
import { afterEach, describe, expect, test } from "vitest";
import {
	addClient,
	briefingPath,
	DEFAULT_HARNESS,
	directoryProblem,
	HARNESSES,
	HOST_STEPS,
	NEXT_STEPS,
	type NewProjectOptions,
	nameProblem,
	newProject,
	PACKAGE_MANAGER,
	patchLine,
	projectFiles,
	readTemplates,
	substitute,
	templateDirectory,
} from "./index.js";
import { databasePort } from "./new-project.js";
import { SCHEMA_FILE } from "./prisma.js";

const FIXTURES = join(import.meta.dirname, "..", "fixtures", "new");
const EXPECTED = join(FIXTURES, "expected-files.txt");
const EXPECTED_NO_AUTH = join(FIXTURES, "expected-files-no-auth.txt");

const WITH_AUTH: NewProjectOptions = {
	name: "demo",
	mapper: "link:/somewhere/mapper",
	flow: "link:/somewhere/flow",
	runtime: "link:/r",
	cli: "link:/somewhere/cli",
};

const OPTIONS: NewProjectOptions = { ...WITH_AUTH, auth: false };

const NO_SERVER: NewProjectOptions = { ...OPTIONS, server: false };

const made: string[] = [];
afterEach(() => {
	for (const dir of made.splice(0)) {
		rmSync(dir, { recursive: true, force: true });
	}
});

function temporary(): string {
	const dir = mkdtempSync(join(tmpdir(), "psytogen-generator-"));
	made.push(dir);
	return dir;
}

function filesOn(dir: string, prefix = ""): string[] {
	const out: string[] = [];
	for (const entry of readdirSync(join(dir, prefix), { withFileTypes: true })) {
		const path = prefix === "" ? entry.name : `${prefix}/${entry.name}`;
		if (entry.isDirectory()) out.push(...filesOn(dir, path));
		else out.push(path);
	}
	return out.sort();
}

function contents(dir: string): Record<string, string> {
	return Object.fromEntries(
		filesOn(dir).map((f) => [f, readFileSync(join(dir, f), "utf8")]),
	);
}

function listIn(file: string): string[] {
	return readFileSync(file, "utf8")
		.split("\n")
		.filter((line) => line !== "");
}

function expectedList(): string[] {
	return listIn(EXPECTED_NO_AUTH);
}

function expectedWithAuth(): string[] {
	return listIn(EXPECTED);
}

function dependencyNames(text: string): string[] {
	const json = JSON.parse(text);
	return Object.keys({ ...json.dependencies, ...json.devDependencies });
}

function anchorsIn(text: string): string[] {
	return text
		.split("\n")
		.map((line) => line.trim())
		.filter((line) => line.startsWith("// psytogen:"))
		.map((line) => line.slice("// psytogen:".length));
}

function afterImports(text: string): string[] {
	const lines = text
		.split("\n")
		.map((line) => line.trim())
		.filter((line) => line !== "" && !line.startsWith("//"));
	let i = 0;
	while (i < lines.length && (lines[i] ?? "").startsWith("import ")) {
		while (i < lines.length && !(lines[i] ?? "").endsWith(";")) i++;
		i++;
	}
	return lines.slice(i);
}

const CHECK =
	"pnpm typecheck && pnpm test:unit && pnpm lint && pnpm psytogen check";

const ANCHORS_NO_AUTH: [string, string][] = [
	["backend/psytogen.ts", "modulePaths"],
	["backend/psytogen.ts", "include"],
	["backend/psytogen.ts", "external"],
	["backend/psytogen.ts", "layers"],
	["backend/psytogen.ts", "clients"],
	["backend/psytogen.ts", "unmanaged"],
	["backend/psytogen.ts", "settings"],
	["backend/src/wiring/trpc/appRouter.ts", "router-imports"],
	["backend/src/wiring/trpc/appRouter.ts", "routers"],
	["backend/src/providers/procedures/roles.ts", "roles"],
	["backend/src/providers/procedures/roles.ts", "role-list"],
	["backend/src/wiring/server/app.ts", "route-imports"],
	["backend/src/wiring/server/app.ts", "routes"],
	["backend/src/wiring/server/index.ts", "start-imports"],
	["backend/src/wiring/server/index.ts", "env-imports"],
	["backend/src/wiring/server/index.ts", "start"],
	["backend/src/wiring/server/index.ts", "worker"],
	["tsconfig.json", "references"],
	["backend/prisma/schema.prisma", "models"],
	["backend/src/wiring/worker/registrations.ts", "registration-imports"],
	["backend/src/wiring/worker/registrations.ts", "registrations"],
	["backend/prisma.config.ts", "prisma-config"],
	["backend/src/providers/env/env.ts", "config"],
	["backend/src/providers/procedures/trpc.ts", "builders"],
	["vitest.integrated.config.ts", "test-setup"],
];

const ANCHORS_WITH_AUTH: [string, string][] = [
	...ANCHORS_NO_AUTH,
	["backend/src/modules/Auth/auth.ts", "env-imports"],
	["backend/src/modules/Auth/auth.ts", "dev-servers"],
	["backend/src/modules/Auth/gateways/mail.ts", "imports"],
	["backend/src/modules/Auth/gateways/mail.ts", "adapters"],
	["backend/src/modules/Auth/router.ts", "offer-imports"],
	["backend/src/modules/Auth/router.ts", "builder-imports"],
	["backend/src/modules/Auth/router.ts", "imports"],
	["backend/src/modules/Auth/router.ts", "procedures"],
	["backend/src/modules/Auth/rule.ts", "rule-imports"],
	["backend/src/modules/Auth/rule.ts", "role-imports"],
	["backend/src/modules/Auth/rule.ts", "rules"],
	["backend/src/modules/Auth/surfaces.ts", "surfaces"],
];

function expectAnchors(
	files: Record<string, string>,
	anchors: [string, string][],
): void {
	for (const [path, name] of anchors) {
		const lines = (files[path] ?? "")
			.split("\n")
			.filter((line) => line.trim() === `// psytogen:${name}`);
		expect(lines, `${path} ${name}`).toHaveLength(1);
	}
	const all = Object.values(files)
		.join("\n")
		.match(/\/\/ psytogen:/g);
	expect(all).toHaveLength(anchors.length);
}

describe("newProject without auth", () => {
	test("writes exactly the hand-written file list, and the disk holds nothing else", () => {
		const dir = temporary();
		const result = newProject(dir, OPTIONS);
		expect(result.written).toEqual(expectedList());
		expect(result.skipped).toEqual([]);
		expect(filesOn(dir)).toEqual(expectedList());
	});

	test("a second run writes nothing and changes no byte", () => {
		const dir = temporary();
		newProject(dir, OPTIONS);
		const before = contents(dir);
		const again = newProject(dir, OPTIONS);
		expect(again.written).toEqual([]);
		expect(again.skipped).toEqual(expectedList());
		expect(contents(dir)).toEqual(before);
	});

	test("into a directory holding one of its files: writes the rest, skips that one, leaves it byte-equal", () => {
		const dir = temporary();
		const mine = '{ "name": "demo", "private": true }\n';
		writeFileSync(join(dir, "package.json"), mine);
		const result = newProject(dir, OPTIONS);
		expect(result.skipped).toEqual(["package.json"]);
		expect(result.written).toEqual(
			expectedList().filter((f) => f !== "package.json"),
		);
		expect(readFileSync(join(dir, "package.json"), "utf8")).toBe(mine);
	});

	test("never deletes what the directory already holds", () => {
		const dir = temporary();
		mkdirSync(join(dir, "backend", "src"), { recursive: true });
		writeFileSync(join(dir, "backend", "src", "extra.ts"), "export {};\n");
		newProject(dir, OPTIONS);
		expect(readFileSync(join(dir, "backend", "src", "extra.ts"), "utf8")).toBe(
			"export {};\n",
		);
	});

	test("substitutes every placeholder: the name, the package manager, the two specifiers", () => {
		const dir = temporary();
		newProject(dir, OPTIONS);
		const files = contents(dir);
		for (const [path, text] of Object.entries(files)) {
			expect(text, path).not.toMatch(/\{\{|\}\}/);
		}
		const root = JSON.parse(files["package.json"] ?? "");
		expect(root.name).toBe("demo");
		expect(root.packageManager).toBe(PACKAGE_MANAGER);
		expect(root.devDependencies["@psytogen/cli"]).toBe("link:/somewhere/cli");
		const server = JSON.parse(files["backend/package.json"] ?? "");
		expect(server.name).toBe("@demo/backend");
		expect(server.dependencies["@psytogen/mapper"]).toBe(
			"link:/somewhere/mapper",
		);
		expect(files["backend/psytogen.ts"]).toContain(
			'export const service = { name: "demo", path: "backend" };',
		);
	});

	test("a specifier holding a quote or a backslash stays a valid JSON string", () => {
		const dir = temporary();
		newProject(dir, { ...OPTIONS, mapper: 'link:C:\\odd "dir"' });
		const server = JSON.parse(
			readFileSync(join(dir, "backend", "package.json"), "utf8"),
		);
		expect(server.dependencies["@psytogen/mapper"]).toBe('link:C:\\odd "dir"');
	});

	test("the package manager is Psytogen's own pin", () => {
		const psytogen = JSON.parse(
			readFileSync(
				join(import.meta.dirname, "..", "..", "..", "package.json"),
				"utf8",
			),
		);
		expect(PACKAGE_MANAGER).toBe(psytogen.packageManager);
	});

	test("holds no auth: no auth provider, no auth test, no settings.access, no auth dependency", () => {
		const dir = temporary();
		newProject(dir, OPTIONS);
		const files = contents(dir);
		const paths = Object.keys(files);
		expect(paths.filter((p) => p.includes("providers/auth/"))).toEqual([]);
		expect(paths.filter((p) => p.endsWith("auth.test.ts"))).toEqual([]);
		expect(files["backend/psytogen.ts"]).not.toMatch(/\baccess\b/);
		for (const path of paths.filter((p) => p.endsWith("package.json"))) {
			const names = dependencyNames(files[path] ?? "");
			for (const banned of ["better-auth", "kysely", "auth"]) {
				expect(names, `${path} ${banned}`).not.toContain(banned);
			}
		}
	});

	test("reads .env and checks its map: index.ts refuses an inexact NODE_ENV, then calls loadEnv() before anything else, check runs four gates", () => {
		const dir = temporary();
		newProject(dir, OPTIONS);
		const files = contents(dir);
		expect(
			afterImports(files["backend/src/wiring/server/index.ts"] ?? "").slice(
				0,
				3,
			),
		).toEqual([
			"const { port, host, url } = await checkStart(async () => {",
			"requireEnvironment();",
			"loadEnv();",
		]);
		expect(files["backend/src/wiring/server/index.ts"]).toContain(
			'import {\n\tcheckStart,\n\tDATABASE_URL,\n\tHOST,\n\tlisteningOn,\n\tloadEnv,\n\tPORT,\n\treadConfig,\n\trequireAddress,\n\trequireEnvironment,\n\t// psytogen:env-imports\n} from "../../providers/env/env.ts";',
		);
		expect(JSON.parse(files["package.json"] ?? "").scripts.check).toBe(CHECK);
	});

	test("each anchor of the project without auth is written exactly once, as a whole line, in its file", () => {
		const dir = temporary();
		newProject(dir, OPTIONS);
		expectAnchors(contents(dir), ANCHORS_NO_AUTH);
	});
});

const EVALS = "vitest run --config vitest.evals.config.ts";

describe("newProject with no server", () => {
	test("writes the workspace, the declaration, the Env provider, the briefing and docs/: no server, database, journal, worker or auth, whatever auth says", () => {
		const docs = Object.keys(projectFiles(OPTIONS)).filter((path) =>
			path.startsWith("docs/"),
		);
		const files = projectFiles({ ...WITH_AUTH, server: false });
		expect(Object.keys(files)).toEqual([
			".env.example",
			".gitignore",
			".node-version",
			"CLAUDE.md",
			"README.md",
			"backend/package.json",
			"backend/psytogen.ts",
			"backend/src/providers/env/env.test.ts",
			"backend/src/providers/env/env.ts",
			"backend/src/providers/env/module.ts",
			"backend/tsconfig.json",
			"biome.json",
			...docs,
			"package.json",
			"pnpm-workspace.yaml",
			"tsconfig.base.json",
			"tsconfig.json",
			"vitest.config.ts",
		]);
		expect(files["backend/psytogen.ts"]).not.toContain("defineStore");
		expect(Object.values(files).join("\n")).not.toContain("{{");
	});
});

describe("newProject: the evals script and configs", () => {
	for (const [overlay, options] of [
		["with auth", WITH_AUTH],
		["without auth", OPTIONS],
	] as const) {
		test(`${overlay}: package.json holds the evals script after test:integrated, and vitest.evals.config.ts is among the files`, () => {
			const dir = temporary();
			const { written } = newProject(dir, options);
			const scripts = JSON.parse(
				readFileSync(join(dir, "package.json"), "utf8"),
			).scripts;
			expect(scripts.evals).toBe(EVALS);
			const keys = Object.keys(scripts);
			expect(keys.indexOf("evals")).toBe(keys.indexOf("test:integrated") + 1);
			expect(scripts.check).toBe(CHECK);
			expect(written).toContain("vitest.evals.config.ts");
			expect(readFileSync(join(dir, "vitest.evals.config.ts"), "utf8")).toBe(
				readTemplates(templateDirectory("project"))["vitest.evals.config.ts"],
			);
			for (const path of ["vitest.config.ts", "vitest.integrated.config.ts"]) {
				expect(readFileSync(join(dir, path), "utf8"), path).toContain(
					'exclude: [...configDefaults.exclude, "**/evals/**"],',
				);
			}
			expect(
				JSON.parse(readFileSync(join(dir, "biome.json"), "utf8")).files
					.includes,
			).toContain("!**/evals/**/*.json");
		});
	}

	test("the auth overlay's schema is the project's, then better-auth's four models and ApiKey after // psytogen:models", () => {
		const project =
			readTemplates(templateDirectory("project"))[SCHEMA_FILE] ?? "";
		const auth = readTemplates(templateDirectory("auth"))[SCHEMA_FILE] ?? "";
		expect(project.endsWith("// psytogen:models\n")).toBe(true);
		expect(auth.startsWith(project)).toBe(true);
		expect(
			[...auth.slice(project.length).matchAll(/^model (\w+) \{$/gm)].map(
				(match) => match[1],
			),
		).toEqual(["User", "Session", "Account", "Verification", "ApiKey"]);
	});
});

const AUTH_ADDS = [
	"backend/prisma/migrations/00000000000001_auth/migration.sql",
	"backend/src/modules/Auth/activity.ts",
	"backend/src/modules/Auth/day.ts",
	"backend/src/modules/Auth/auth.test.ts",
	"backend/src/modules/Auth/auth.ts",
	"backend/src/modules/Auth/confirm.ts",
	"backend/src/modules/Auth/generate.ts",
	"backend/src/modules/Auth/handler.test.ts",
	"backend/src/modules/Auth/handler.ts",
	"backend/src/modules/Auth/hooks.test.ts",
	"backend/src/modules/Auth/hooks.ts",
	"backend/src/modules/Auth/letters.ts",
	"backend/src/modules/Auth/library.ts",
	"backend/src/modules/Auth/adapters/mail/development/index.test.ts",
	"backend/src/modules/Auth/adapters/mail/development/index.ts",
	"backend/src/modules/Auth/adapters/mail/resend/index.test.ts",
	"backend/src/modules/Auth/adapters/mail/resend/index.ts",
	"backend/src/modules/Auth/gateways/mail.ts",
	"backend/src/modules/Auth/ports/mail.ts",
	"backend/src/modules/Auth/services/endAccess.ts",
	"backend/src/modules/Auth/services/sendMail.ts",
	"backend/src/modules/Auth/turns.ts",
	"backend/src/modules/Auth/module.ts",
	"backend/src/modules/Auth/keys.ts",
	"backend/src/modules/Auth/repository.test.ts",
	"backend/src/modules/Auth/repository.ts",
	"backend/src/modules/Auth/router.ts",
	"backend/src/modules/Auth/rule.ts",
	"backend/src/modules/Auth/services/markActive.ts",
	"backend/src/modules/Auth/services/me.ts",
	"backend/src/modules/Auth/sessions.test.ts",
	"backend/src/modules/Auth/sessions.ts",
	"backend/src/modules/Auth/surfaces.ts",
	"backend/src/modules/Journal/migrations.test.ts",
	"backend/src/modules/Journal/migrations.ts",
	"backend/test/integrated/auth.test.ts",
	"backend/test/integrated/mail.test.ts",
	"backend/test/integrated/reset.test.ts",
	"backend/test/served.ts",
	"backend/test/signedUp.ts",
];
const AUTH_REPLACES = [
	".env.example",
	"CLAUDE.md",
	"backend/psytogen.ts",
	"backend/package.json",
	"backend/prisma/schema.prisma",
	"backend/src/wiring/server/app.ts",
	"backend/src/wiring/server/index.ts",
	"backend/src/wiring/trpc/appRouter.ts",
	"backend/src/wiring/server/security.test.ts",
	"backend/src/wiring/server/security.ts",
	"backend/test/environment.ts",
	"backend/test/users.ts",
	"backend/test/server.ts",
];

describe("newProject with auth, the default", () => {
	test("writes exactly the hand-written file list, and the disk holds nothing else", () => {
		const dir = temporary();
		const result = newProject(dir, WITH_AUTH);
		expect(result.written).toEqual(expectedWithAuth());
		expect(result.skipped).toEqual([]);
		expect(filesOn(dir)).toEqual(expectedWithAuth());
	});

	test("auth: true writes the same tree as the default", () => {
		const one = temporary();
		const two = temporary();
		newProject(one, WITH_AUTH);
		newProject(two, { ...WITH_AUTH, auth: true });
		expect(contents(two)).toEqual(contents(one));
	});

	test("the list with auth is the list without it and the files auth adds", () => {
		expect(expectedWithAuth()).toEqual(
			[...expectedList(), ...AUTH_ADDS].sort(),
		);
	});

	test("the overlay: a path in templates/auth is written instead of the same path in templates/project, every other file byte-equal", () => {
		const auth = readTemplates(templateDirectory("auth"));
		expect(Object.keys(auth)).toEqual([...AUTH_ADDS, ...AUTH_REPLACES].sort());
		const withAuth = temporary();
		const without = temporary();
		newProject(withAuth, WITH_AUTH);
		newProject(without, OPTIONS);
		const a = contents(withAuth);
		const b = contents(without);
		for (const path of Object.keys(b)) {
			if (AUTH_REPLACES.includes(path)) {
				expect(a[path], path).not.toBe(b[path]);
			} else if (path === "backend/src/providers/env/env.ts") {
				expect(a[path], path).toContain("export const BETTER_AUTH_SECRET");
				expect(b[path], path).not.toContain("BETTER_AUTH_SECRET");
			} else if (path === "backend/src/providers/procedures/trpc.ts") {
				expect(a[path], path).toContain("export const protectedProcedure");
				expect(b[path], path).not.toContain("protectedProcedure");
			} else {
				expect(a[path], path).toBe(b[path]);
			}
		}
	});

	test("a second run writes nothing and changes no byte", () => {
		const dir = temporary();
		newProject(dir, WITH_AUTH);
		const before = contents(dir);
		const again = newProject(dir, WITH_AUTH);
		expect(again.written).toEqual([]);
		expect(again.skipped).toEqual(expectedWithAuth());
		expect(contents(dir)).toEqual(before);
	});

	test("substitutes every placeholder", () => {
		const dir = temporary();
		newProject(dir, WITH_AUTH);
		const files = contents(dir);
		for (const [path, text] of Object.entries(files)) {
			expect(text, path).not.toMatch(/\{\{|\}\}/);
		}
		const root = JSON.parse(files["package.json"] ?? "");
		expect(root.name).toBe("demo");
		expect(root.packageManager).toBe(PACKAGE_MANAGER);
		expect(root.devDependencies["@psytogen/cli"]).toBe("link:/somewhere/cli");
		const server = JSON.parse(files["backend/package.json"] ?? "");
		expect(server.name).toBe("@demo/backend");
		expect(server.dependencies["@psytogen/mapper"]).toBe(
			"link:/somewhere/mapper",
		);
	});

	test("pins better-auth and the schema command at their recorded versions, better-auth and auth equal, no kysely, no root auth script", () => {
		const dir = temporary();
		newProject(dir, WITH_AUTH);
		const server = JSON.parse(
			readFileSync(join(dir, "backend", "package.json"), "utf8"),
		);
		expect(server.dependencies["better-auth"]).toBe("1.7.16");
		expect(server.dependencies.kysely).toBeUndefined();
		expect(server.devDependencies.auth).toBe("1.7.16");
		expect(server.devDependencies.auth).toBe(
			server.dependencies["better-auth"],
		);
		expect(server.scripts["auth:generate"]).toBe(
			"NODE_ENV=development node src/modules/Auth/generate.ts && prisma format",
		);
		expect(server.scripts["auth:migrate"]).toBeUndefined();
		const root = JSON.parse(readFileSync(join(dir, "package.json"), "utf8"));
		expect(
			Object.keys(root.scripts).filter((name) => name.startsWith("auth:")),
		).toEqual([]);
		expect(dependencyNames(JSON.stringify(root))).not.toContain("better-auth");
	});

	test("builds no auth instance on import: no file exports one, index.ts refuses an inexact NODE_ENV, then calls loadEnv before anything else and builds its own, check runs four gates", () => {
		const dir = temporary();
		newProject(dir, WITH_AUTH);
		const files = contents(dir);
		const exporting = Object.keys(files).filter((path) =>
			/^export const auth\b/m.test(files[path] ?? ""),
		);
		expect(exporting).toEqual([]);
		const index = files["backend/src/wiring/server/index.ts"] ?? "";
		expect(afterImports(index).slice(0, 3)).toEqual([
			"const { port, host, url } = await checkStart(async () => {",
			"requireEnvironment();",
			"loadEnv();",
		]);
		expect(index).toContain("createAuth(prismaClient(pool))");
		const generate = files["backend/src/modules/Auth/generate.ts"] ?? "";
		const started = generate.indexOf("checkStart(");
		const loaded = generate.indexOf("loadEnv();");
		const created = generate.indexOf("createAuth(");
		expect(started).toBeGreaterThanOrEqual(0);
		expect(loaded).toBeGreaterThan(started);
		expect(created).toBeGreaterThan(loaded);
		expect(JSON.parse(files["package.json"] ?? "").scripts.check).toBe(CHECK);
	});

	test("authOptions sets baseURL from BETTER_AUTH_URL, its default the server's own address on PORT; .env.example names it commented, at that default", () => {
		const dir = temporary();
		newProject(dir, WITH_AUTH);
		const env = readFileSync(join(dir, ".env.example"), "utf8");
		expect(env).not.toMatch(/^BETTER_AUTH_URL=/m);
		const url = /^# BETTER_AUTH_URL=(.*)$/m.exec(env)?.[1];
		expect(url).toBe("http://127.0.0.1:3000");
		const auth = readFileSync(
			join(dir, "backend", "src", "modules", "Auth", "auth.ts"),
			"utf8",
		);
		expect(auth).toContain(
			"export function baseUrl(): string {\n\tconst url = readConfig(BETTER_AUTH_URL);\n",
		);
		expect(auth).toContain("\t\tbaseURL: baseUrl(),\n");
	});

	test("with auth env.ts holds the three exports at // psytogen:config, without none; no file of modules/Auth reads process.env", () => {
		const marker = "// psytogen:config\n";
		const env =
			projectFiles(WITH_AUTH)["backend/src/providers/env/env.ts"] ?? "";
		const at = env.indexOf(marker);
		expect(at).toBeGreaterThan(0);
		const above = env.slice(0, at);
		for (const name of [
			"BETTER_AUTH_SECRET",
			"BETTER_AUTH_URL",
			"BETTER_AUTH_TRUSTED_ORIGINS",
		]) {
			expect(above, name).toContain(`export const ${name} =`);
			expect(env.slice(at + marker.length), name).not.toContain(
				`export const ${name} =`,
			);
		}
		const without =
			projectFiles(OPTIONS)["backend/src/providers/env/env.ts"] ?? "";
		expect(without).toContain(marker);
		expect(without).not.toContain("BETTER_AUTH_SECRET");
		expect(without).not.toContain("BETTER_AUTH_URL");
		expect(without).not.toContain("BETTER_AUTH_TRUSTED_ORIGINS");
		for (const [path, text] of Object.entries(projectFiles(WITH_AUTH))) {
			if (!path.includes("/modules/Auth/")) continue;
			expect(text, path).not.toMatch(/process\.env/);
		}
	});

	test("trustedOrigins() is one list, read when called: authOptions gives better-auth what it answers and the session reader compares each write's origin with it; its development default the clients' dev servers, none until a client is added", () => {
		const dir = temporary();
		newProject(dir, WITH_AUTH);
		const env = readFileSync(join(dir, ".env.example"), "utf8");
		expect(env).not.toMatch(/^BETTER_AUTH_TRUSTED_ORIGINS=/m);
		const auth = readFileSync(
			join(dir, "backend", "src", "modules", "Auth", "auth.ts"),
			"utf8",
		);
		expect(auth).toContain(
			"const DEV_SERVERS: readonly Config.Config<number>[] = [\n\t// psytogen:dev-servers\n];\n",
		);
		expect(auth).toContain(
			"export function trustedOrigins(devServers = DEV_SERVERS): string[] {\n",
		);
		expect(auth).not.toContain("localhost:5173");
		expect(auth).toContain("\t\ttrustedOrigins: trustedOrigins(),\n");
		expect(auth).not.toContain("TRUSTED_ORIGINS =");
		const sessions = readFileSync(
			join(dir, "backend", "src", "modules", "Auth", "sessions.ts"),
			"utf8",
		);
		expect(sessions).toContain(
			'import { type Auth, trustedOrigins } from "./auth.ts";\n',
		);
		expect(sessions).toContain("!trustedOrigins().includes(origin)");
	});

	test("auth.ts configures no plugin but the project's own, by which an address is confirmed, and holds no anchor for one", () => {
		const auth =
			projectFiles(WITH_AUTH)["backend/src/modules/Auth/auth.ts"] ?? "";
		expect(auth.match(/plugins.*/g)).toEqual(["plugins: [confirmEmail],"]);
		expect(auth).not.toContain("psytogen:auth-");
		expect(auth).toContain(
			"\t\temailAndPassword: {\n\t\t\tenabled: true,\n\t\t\trequireEmailVerification: true,\n",
		);
	});

	test("Journal and Auth are modules new writes, declared at // psytogen:modulePaths in the modules layer: Journal owning facts, the Prisma client the provider Database's, Auth better-auth's four tables beside its code, the handler's two routes declared with their name, module and wraps alone; the plumbing modules too, in the layers below and above the modules, the router's type alone in the layer api above them, the bottom layer paths importing nothing and imported by every other, and nothing unmanaged; without auth, Journal alone of the two", () => {
		const files = projectFiles(WITH_AUTH);
		const psytogen = files["backend/psytogen.ts"] ?? "";
		const PLUMBING =
			'\t"backend/src/wiring/server",\n\t"backend/src/wiring/worker",\n\t"backend/src/wiring/trpc",\n\t"backend/src/providers/procedures",\n\t"backend/src/providers/offers",\n\t"backend/src/providers/env",\n\t"backend/src/providers/csp",\n\t"backend/src/providers/database",\n\t"backend/src/api/router",\n';
		expect(psytogen).toContain(
			`export const modulePaths = [\n\t"backend/src/modules/Auth",\n\t"backend/src/modules/Journal",\n${PLUMBING}\t// psytogen:modulePaths\n];\n`,
		);
		expect(psytogen).toContain(
			"\tmodules: [\n\t\t// psytogen:unmanaged\n\t],\n\tfiles: [],\n",
		);
		expect(psytogen).toContain(
			'export const modules = psytogen.defineLayer({\n\tname: "modules",\n\tmayImport: ["providers", "paths"],\n});\n\nexport const providers = psytogen.defineLayer({\n\tname: "providers",\n\tmayImport: ["paths"],\n});\n\nexport const paths = psytogen.defineLayer({\n\tname: "paths",\n\tmayImport: [],\n});\n\nexport const wiring = psytogen.defineLayer({\n\tname: "wiring",\n\tmayImport: ["modules", "providers", "paths"],\n});\n\nexport const api = psytogen.defineLayer({\n\tname: "api",\n\tmayImport: ["wiring"],\n});\n\n// psytogen:layers\n',
		);
		for (const [path, name, layer] of [
			["backend/src/wiring/server", "Server", "wiring"],
			["backend/src/wiring/worker", "Worker", "wiring"],
			["backend/src/wiring/trpc", "Trpc", "wiring"],
			["backend/src/providers/procedures", "Procedures", "providers"],
			["backend/src/providers/offers", "Offers", "providers"],
			["backend/src/providers/env", "Env", "providers"],
			["backend/src/providers/csp", "Csp", "providers"],
			["backend/src/providers/database", "Database", "providers"],
			["backend/src/api/router", "Router", "api"],
		] as const) {
			expect(files[`${path}/module.ts`], path).toContain(
				`defineModule({\n\tname: "${name}",\n\tpath: "${path}",\n\tlayer: "${layer}",\n\tpages: [],\n\ttables: [],\n});\n`,
			);
		}
		expect(files["backend/src/wiring/server/surfaces.ts"]).toContain(
			'defineSurface({\n\tname: "GET /health",\n\tmodule: "Server",\n});\n',
		);
		expect(files["backend/src/wiring/trpc/surfaces.ts"]).toBeUndefined();
		expect(files["backend/src/modules/Auth/surfaces.ts"]).toContain(
			'export const meSurface = defineSurface({\n\tname: "auth.me",\n\tmodule: "Auth",\n});\n',
		);
		expect(files["backend/src/wiring/trpc/appRouter.ts"]).toContain(
			"\tauth: authRouter,\n\t// psytogen:routers\n",
		);
		expect(files["backend/src/modules/Journal/module.ts"]).toContain(
			'defineModule({\n\tname: "Journal",\n\tpath: "backend/src/modules/Journal",\n\tlayer: "modules",\n\tpages: [],\n\ttables: [\n\t\t"facts",\n\t\t"instances",\n\t\t"open_requests",\n\t\t"person_streams",\n\t\t"person_marks",\n\t\t"model_costs",\n\t],\n});\n',
		);
		expect(files["backend/src/providers/database/client.ts"]).toContain(
			"export function prismaClient(",
		);
		expect(files["backend/src/modules/Journal/client.ts"]).toBeUndefined();
		expect(files["backend/src/modules/Auth/module.ts"]).toContain(
			'defineModule({\n\tname: "Auth",\n\tpath: "backend/src/modules/Auth",\n\tlayer: "modules",\n\tpages: [],\n\ttables: ["user", "session", "account", "verification", "apiKey"],\n});\n',
		);
		for (const [surface, method] of [
			["authGetSurface", "GET"],
			["authPostSurface", "POST"],
		]) {
			expect(files["backend/src/modules/Auth/surfaces.ts"]).toContain(
				`export const ${surface} = defineSurface({\n\tname: "${method} /api/auth/*",\n\tmodule: "Auth",\n});\n`,
			);
		}
		expect(files["backend/src/modules/Auth/generate.ts"]).toContain(
			'import { prismaClient } from "../../providers/database/client.ts";\n',
		);
		const providers = (all: Record<string, string>) =>
			Object.keys(all)
				.filter(
					(path) =>
						path.startsWith("backend/src/providers/") ||
						path.startsWith("backend/src/wiring/trpc/") ||
						path.startsWith("backend/src/api/"),
				)
				.sort();
		const TRPC = [
			"backend/src/api/router/module.ts",
			"backend/src/api/router/router.ts",
			"backend/src/providers/csp/csp.test.ts",
			"backend/src/providers/csp/csp.ts",
			"backend/src/providers/csp/module.ts",
			"backend/src/providers/database/client.ts",
			"backend/src/providers/database/module.ts",
			"backend/src/providers/env/env.test.ts",
			"backend/src/providers/env/env.ts",
			"backend/src/providers/env/module.ts",
			"backend/src/providers/offers/module.ts",
			"backend/src/providers/offers/offers.test.ts",
			"backend/src/providers/offers/offers.ts",
			"backend/src/providers/offers/request.test.ts",
			"backend/src/providers/offers/request.ts",
			"backend/src/providers/procedures/module.ts",
			"backend/src/providers/procedures/roles.ts",
			"backend/src/providers/procedures/trpc.ts",
			"backend/src/wiring/trpc/appRouter.ts",
			"backend/src/wiring/trpc/module.ts",
		];
		expect(providers(files)).toEqual(TRPC);
		const without = projectFiles(OPTIONS);
		expect(without["backend/psytogen.ts"]).toContain(
			`export const modulePaths = [\n\t"backend/src/modules/Journal",\n${PLUMBING}\t// psytogen:modulePaths\n];\n`,
		);
		expect(without["backend/src/wiring/trpc/surfaces.ts"]).toBeUndefined();
		expect(
			Object.keys(without).filter((path) => path.includes("/Auth/")),
		).toEqual([]);
		expect(without["backend/src/modules/Journal/module.ts"]).toBe(
			files["backend/src/modules/Journal/module.ts"],
		);
		expect(providers(without)).toEqual(TRPC);
	});

	test("neither Auth nor Journal unmanaged; backend/psytogen.ts holds no access and no psytogen:access, the map reading access from the builders, hooks and guard", () => {
		const dir = temporary();
		newProject(dir, WITH_AUTH);
		const text = readFileSync(join(dir, "backend", "psytogen.ts"), "utf8");
		expect(text).not.toContain('name: "auth"');
		expect(text).not.toContain('name: "prisma"');
		expect(text).not.toMatch(/\baccess\b/);
		expect(text).not.toContain("psytogen:access");
		expect(text).not.toContain("publicProcedure");
		expect(text).not.toContain("requireSession");
	});

	test("names BETTER_AUTH_SECRET and BETTER_AUTH_URL in .env.example, and auth:generate and the trusted origins in CLAUDE.md", () => {
		const dir = temporary();
		newProject(dir, WITH_AUTH);
		const env = readFileSync(join(dir, ".env.example"), "utf8");
		expect(env).toMatch(/^DATABASE_URL=/m);
		expect(env).toMatch(/^# BETTER_AUTH_SECRET=$/m);
		expect(env).toMatch(/^# BETTER_AUTH_URL=/m);
		expect(env).toMatch(
			/^# BETTER_AUTH_TRUSTED_ORIGINS=http:\/\/localhost:5173$/m,
		);
		const briefing = readFileSync(join(dir, "CLAUDE.md"), "utf8").replace(
			/\n {2}/g,
			" ",
		);
		expect(briefing).toContain("`pnpm --filter ./backend auth:generate`");
		expect(briefing).toContain(
			"only from a trusted origin (`BETTER_AUTH_TRUSTED_ORIGINS`)",
		);
	});

	test("the Auth bullet names the provisioning command, says sign-up is open and names disableSignUp", () => {
		const files = projectFiles(WITH_AUTH);
		const briefing = (files["CLAUDE.md"] ?? "").replace(/\n {2}/g, " ");
		for (const words of [
			"`pnpm command auth.provision role <email> <role>`",
			"`psytogen add provisioning`",
			"Email sign-up is open",
			"`emailAndPassword.disableSignUp`",
		]) {
			expect(briefing, words).toContain(words);
		}
	});

	test("the example sets no sign-in secret, base URL or trusted origins, each commented at its development value beneath the rule", () => {
		const env = projectFiles(WITH_AUTH)[".env.example"] ?? "";
		const lines = env.split("\n");
		expect(lines.slice(4, 7)).toEqual([
			"# A variable unset or blank takes its development value under",
			"# NODE_ENV=development alone, as pnpm dev sets it; under any other NODE_ENV,",
			"# unset or misspelt among them, a process refuses to start without it.",
		]);
		for (const name of [
			"BETTER_AUTH_SECRET",
			"BETTER_AUTH_URL",
			"BETTER_AUTH_TRUSTED_ORIGINS",
		]) {
			expect(env, name).not.toMatch(new RegExp(`^${name}=`, "m"));
			expect(env, name).toMatch(new RegExp(`^# ${name}=`, "m"));
		}
		expect(lines).toContain("# BETTER_AUTH_SECRET=");
		for (const line of lines) {
			expect(line.length, line).toBeLessThanOrEqual(80);
		}
	});

	test("authOptions reads the visitor's address from x-client-ip alone, which the auth handler sets from the request's address; its URL Fastify's scheme and host", () => {
		const files = projectFiles(WITH_AUTH);
		const auth = files["backend/src/modules/Auth/auth.ts"] ?? "";
		expect(auth).toContain('export const CLIENT_IP = "x-client-ip";');
		expect(auth).toContain(
			"\t\t\tipAddress: { ipAddressHeaders: [CLIENT_IP] },\n",
		);
		expect(auth).toContain("return betterAuth(authOptions(prisma, settings));");
		const handler = files["backend/src/modules/Auth/handler.ts"] ?? "";
		expect(handler).toContain("const address = ipOf(request);");
		expect(handler).toContain("headers.set(CLIENT_IP, address);");
		expect(handler).toContain("const url = requestUrl(request);");
		expect(handler).not.toContain("request.headers.host");
	});

	test("each anchor of the project with auth is written exactly once, as a whole line, in its file", () => {
		const dir = temporary();
		newProject(dir, WITH_AUTH);
		const files = contents(dir);
		expectAnchors(files, ANCHORS_WITH_AUTH);
		expect(anchorsIn(files["backend/psytogen.ts"] ?? "")).toEqual([
			"modulePaths",
			"include",
			"external",
			"settings",
			"layers",
			"clients",
			"unmanaged",
		]);
	});
});

describe("nameProblem", () => {
	test("accepts a lower-case package name", () => {
		for (const name of ["demo", "my-app", "a.b_c", "x1"]) {
			expect(nameProblem(name), name).toBeUndefined();
		}
	});

	test("names the rule a bad name breaks", () => {
		for (const name of [
			"",
			"Demo",
			"my app",
			".hidden",
			"_under",
			"-dash",
			"@scope/x",
			"a/b",
			"x".repeat(206),
		]) {
			expect(nameProblem(name), name).toMatch(/name/);
		}
	});

	test("newProject refuses a bad name and writes nothing", () => {
		const dir = temporary();
		expect(() => newProject(dir, { ...OPTIONS, name: "Bad Name" })).toThrow(
			/name/,
		);
		expect(filesOn(dir)).toEqual([]);
	});

	test("node_modules, which npm refuses as a package name and the install writes, is refused; server, client and docs, the names of the project's own directories, are taken", () => {
		expect(nameProblem("node_modules")).toBe(
			'the project name "node_modules" is refused: the project\'s own layout uses it',
		);
		for (const name of ["backend", "client", "docs"]) {
			expect(nameProblem(name), name).toBeUndefined();
		}
	});
});

describe("directoryProblem: whose directory new writes into", () => {
	const give = "give an empty directory, or the directory of the project demo";

	test("a directory absent, empty, holding files but no package.json, or holding the project's own package.json: none", () => {
		const dir = temporary();
		expect(directoryProblem(join(dir, "a", "b"), "demo")).toBeUndefined();
		expect(directoryProblem(dir, "demo")).toBeUndefined();
		writeFileSync(join(dir, "notes.md"), "mine\n");
		expect(directoryProblem(dir, "demo")).toBeUndefined();
		writeFileSync(join(dir, "package.json"), '{ "name": "demo" }\n');
		expect(directoryProblem(dir, "demo")).toBeUndefined();
	});

	test("a package.json naming another package, naming none, or not a JSON object: each named, the path as the caller gave it", () => {
		const dir = temporary();
		const manifest = join(dir, "package.json");
		for (const [text, says] of [
			[
				'{"name":"other"}',
				'out/package.json is the package "other", not "demo"',
			],
			["{}", "out/package.json names no package"],
			['{ "name": 7 }', "out/package.json names no package"],
			["not JSON", "out/package.json does not parse"],
			["[]", "out/package.json does not parse"],
			["null", "out/package.json does not parse"],
		] as const) {
			writeFileSync(manifest, text);
			expect(directoryProblem(dir, "demo", "out"), text).toBe(
				`${says}; ${give}`,
			);
		}
	});

	test("a file where the directory is, or above it: the file named, as the caller gave the directory", () => {
		const dir = temporary();
		const file = join(dir, "afile");
		writeFileSync(file, "x\n");
		expect(directoryProblem(file, "demo", "afile")).toBe("afile is a file");
		expect(directoryProblem(join(file, "sub"), "demo", "afile/sub")).toBe(
			"afile is a file",
		);
		expect(directoryProblem(join(file, "sub", "deeper"), "demo")).toBe(
			`${file} is a file`,
		);
	});

	test("newProject into another package's directory, or onto a file: refused, nothing written", () => {
		const dir = temporary();
		writeFileSync(join(dir, "package.json"), '{"name":"other"}\n');
		expect(() => newProject(dir, OPTIONS)).toThrow(
			new Error(
				`new is refused, nothing written: ${join(dir, "package.json")} is the package "other", not "demo"; ${give}`,
			),
		);
		expect(filesOn(dir)).toEqual(["package.json"]);
		const file = join(dir, "afile");
		writeFileSync(file, "x\n");
		expect(() => newProject(file, OPTIONS)).toThrow(
			new Error(`new is refused, nothing written: ${file} is a file`),
		);
		expect(filesOn(dir)).toEqual(["afile", "package.json"]);
	});
});

const RUNTIME = "<!-- psytogen:runtime -->";

const LAST_RUNTIME_LINE = "  Detail: `pnpm psytogen project --help`.";

describe("the harness table", () => {
	test("four rows, the default claude", () => {
		expect(HARNESSES).toEqual({
			claude: "CLAUDE.md",
			agents: "AGENTS.md",
			gemini: "GEMINI.md",
			copilot: ".github/copilot-instructions.md",
		});
		expect(DEFAULT_HARNESS).toBe("claude");
	});

	for (const auth of [true, false]) {
		const expected = () => (auth ? expectedWithAuth() : expectedList());
		for (const [harness, path] of Object.entries(HARNESSES)) {
			test(`${auth ? "with" : "without"} auth, --harness ${harness}: the briefing is ${path}, no other row's path is written, the count unchanged`, () => {
				const dir = temporary();
				const result = newProject(dir, {
					...WITH_AUTH,
					auth,
					harness: harness as keyof typeof HARNESSES,
				});
				const list = expected()
					.map((p) => (p === "CLAUDE.md" ? path : p))
					.sort();
				expect(result.written).toEqual(list);
				expect(filesOn(dir)).toEqual(list);
				for (const other of Object.values(HARNESSES)) {
					if (other !== path) expect(filesOn(dir), other).not.toContain(other);
				}
				const plain = temporary();
				newProject(plain, { ...WITH_AUTH, auth });
				expect(readFileSync(join(dir, ...path.split("/")), "utf8")).toBe(
					readFileSync(join(plain, "CLAUDE.md"), "utf8"),
				);
			});
		}
	}

	test("no harness is the default: the same files as --harness claude", () => {
		expect(projectFiles({ ...WITH_AUTH, harness: "claude" })).toEqual(
			projectFiles(WITH_AUTH),
		);
	});

	test("a name outside the table is refused, naming the four, and nothing is written", () => {
		const dir = temporary();
		expect(() =>
			newProject(dir, {
				...WITH_AUTH,
				harness: "other" as keyof typeof HARNESSES,
			}),
		).toThrow("claude, agents, gemini, copilot");
		expect(filesOn(dir)).toEqual([]);
	});
});

describe("the briefing's anchor", () => {
	for (const set of ["project", "auth"] as const) {
		test(`templates/${set}/CLAUDE.md ends its Runtime list with the anchor, once, at column 0, before the blank line and the ---`, () => {
			const lines = (
				readTemplates(templateDirectory(set))["CLAUDE.md"] ?? ""
			).split("\n");
			const at = lines.flatMap((line, i) =>
				line.trim() === RUNTIME ? [i] : [],
			);
			expect(at).toHaveLength(1);
			const i = at[0] as number;
			expect(lines[i]).toBe(RUNTIME);
			expect(lines[i - 1]).toBe(LAST_RUNTIME_LINE);
			expect(lines.slice(i + 1, i + 3)).toEqual(["", "---"]);
			expect(lines.lastIndexOf("## Runtime")).toBeLessThan(i);
			expect(lines.filter((line) => line.includes("psytogen:"))).toEqual([
				RUNTIME,
			]);
		});
	}
});

describe("briefingPath", () => {
	const write = (dir: string, path: string, text: string) => {
		const target = join(dir, ...path.split("/"));
		mkdirSync(join(target, ".."), { recursive: true });
		writeFileSync(target, text);
	};

	test("the one table path holding the anchor once, for each row", () => {
		for (const path of Object.values(HARNESSES)) {
			const dir = temporary();
			write(dir, path, `# Briefing\n\n- a\n${RUNTIME}\n`);
			expect(briefingPath(dir), path).toBe(path);
		}
	});

	test("a project newProject wrote: its harness's path", () => {
		const dir = temporary();
		newProject(dir, { ...WITH_AUTH, harness: "gemini" });
		expect(briefingPath(dir)).toBe("GEMINI.md");
	});

	test("undefined: no briefing; the anchor twice; two files holding it; one only outside the table; a table file without it", () => {
		const none = temporary();
		expect(briefingPath(none)).toBeUndefined();
		const twice = temporary();
		write(twice, "CLAUDE.md", `${RUNTIME}\n${RUNTIME}\n`);
		expect(briefingPath(twice)).toBeUndefined();
		const two = temporary();
		write(two, "CLAUDE.md", `${RUNTIME}\n`);
		write(two, "AGENTS.md", `${RUNTIME}\n`);
		expect(briefingPath(two)).toBeUndefined();
		const outside = temporary();
		write(outside, "BRIEFING.md", `${RUNTIME}\n`);
		expect(briefingPath(outside)).toBeUndefined();
		const bare = temporary();
		write(bare, "AGENTS.md", "# Briefing\n");
		expect(briefingPath(bare)).toBeUndefined();
	});

	test("one table file holding it and another without: the one holding it", () => {
		const dir = temporary();
		write(dir, "CLAUDE.md", "# Mine\n");
		write(dir, "AGENTS.md", `${RUNTIME}\n`);
		expect(briefingPath(dir)).toBe("AGENTS.md");
	});
});

describe("newProject: the integrated run's global setup", () => {
	for (const [overlay, options] of [
		["with auth", WITH_AUTH],
		["without auth", OPTIONS],
	] as const) {
		test(`${overlay}: backend/test/setup.ts is written and vitest.integrated.config.ts names it as its global setup`, () => {
			const dir = temporary();
			const { written } = newProject(dir, options);
			expect(written).toContain("backend/test/setup.ts");
			expect(
				readFileSync(join(dir, "vitest.integrated.config.ts"), "utf8"),
			).toContain(
				'\t\tglobalSetup: [\n\t\t\tfileURLToPath(new URL("./backend/test/setup.ts", import.meta.url)),\n\t\t],\n',
			);
		});

		test(`${overlay}: vitest.integrated.config.ts bounds a test at 20 000 ms, as Psytogen's own config does`, () => {
			const dir = temporary();
			newProject(dir, options);
			expect(
				readFileSync(join(dir, "vitest.integrated.config.ts"), "utf8"),
			).toContain("\t\ttestTimeout: 20_000,\n");
		});

		test(`${overlay}: a test database's name starts with the project's own prefix, and the setup drops by that prefix alone, never another project's on a shared server nor a name of another form`, () => {
			const dir = temporary();
			newProject(dir, { ...options, name: "my-shop.v2" });
			const read = (path: string) => readFileSync(join(dir, path), "utf8");
			const database = read("backend/test/database.ts");
			expect(database).toContain('const NAME = "my-shop.v2";');
			expect(database).toContain(
				`export const PREFIX = \`test_\${NAME.replace(/[^a-z0-9_]/g, "_").slice(0, 24)}\`;`,
			);
			expect(database).toContain(
				`const name = \`\${PREFIX}_\${await serverStamp(client)}_\${randomBytes(8).toString("hex")}\`;`,
			);
			const setup = read("backend/test/setup.ts");
			expect(setup).toContain(
				'import { IN_USE, PREFIX, serverStamp } from "./database.ts";',
			);
			expect(setup).toContain("\tprefix = PREFIX,\n");
			expect(setup).not.toContain('prefix = "test"');
			expect(setup).not.toContain("[0-9a-f]{32}");
		});
	}
});

const DATABASE_BULLET = [
	"- The database: `docker compose up -d --wait db` starts the Postgres service in `compose.yaml` alone;",
	"  `DATABASE_URL` in `.env` names its database. A port is changed where `compose.yaml`'s comment",
	"  says, never here.",
	"  Detail: `pnpm psytogen project --help`.",
].join("\n");

describe("newProject: the database bullet in the briefing", () => {
	test("the CLAUDE.md written with auth and without holds the same database bullet, naming compose.yaml and DATABASE_URL and no port, pointing at the project topic", () => {
		const bullet = (options: NewProjectOptions): string => {
			const dir = temporary();
			newProject(dir, options);
			const text = readFileSync(join(dir, "CLAUDE.md"), "utf8");
			const start = text.indexOf("- The database: ");
			return text.slice(start, text.indexOf("\n- ", start));
		};
		const withAuth = bullet(WITH_AUTH);
		expect(withAuth).toBe(DATABASE_BULLET);
		expect(bullet(OPTIONS)).toBe(withAuth);
	});
});

describe("newProject: the compose viewer", () => {
	test("the compose viewer is jaegertracing/jaeger:2.22.0, its health check on 13133", () => {
		for (const options of [WITH_AUTH, OPTIONS]) {
			const compose = projectFiles(options)["compose.yaml"] ?? "";
			const lines = compose.split("\n");
			expect(lines).toContain("    image: jaegertracing/jaeger:2.22.0");
			expect(lines).toContain(
				'      test: ["CMD", "wget", "-q", "-O", "/dev/null", "http://localhost:13133/status"]',
			);
			expect(lines).toContain('      - "127.0.0.1:16686:16686"');
			expect(lines).toContain('      - "127.0.0.1:4318:4318"');
			expect(compose).not.toContain("all-in-one");
			expect(compose).not.toContain("14269");
		}
	});

	test("the port's comment names every file the project reads the port from, beside .env: each file new writes holding the port, but a test, the compose file, .env.example and a Markdown file, which describe it", () => {
		for (const options of [WITH_AUTH, OPTIONS]) {
			const files = projectFiles(options);
			const port = String(databasePort(options.name));
			const comment =
				(files["compose.yaml"] ?? "")
					.split("\n")
					.find((line) => line.trim().startsWith("# Port taken?")) ?? "";
			expect(comment).toContain("in .env");
			const holders = Object.keys(files).filter(
				(path) =>
					(files[path] ?? "").includes(port) &&
					!path.endsWith(".test.ts") &&
					!path.endsWith(".md") &&
					path !== "compose.yaml" &&
					path !== ".env.example",
			);
			expect(holders).toEqual(["backend/src/providers/env/env.ts"]);
			for (const path of holders) expect(comment, path).toContain(path);
		}
	});
});

describe("newProject: compose runs the project", () => {
	const PORT = `\${PORT:-3000}`;
	const WEB_PORT = `\${WEB_PORT:-5173}`;

	const keysOf = (text: string, block: string): string[] => {
		const lines = text.split("\n");
		const from = lines.indexOf(`${block}:`);
		const to = lines.findIndex((line, i) => i > from && /^\S/.test(line));
		return lines
			.slice(from + 1, to < 0 ? undefined : to)
			.flatMap((line) => /^ {2}([a-z_]+):$/.exec(line)?.[1] ?? []);
	};

	for (const form of [undefined, "spa", "ssr"] as const) {
		for (const [overlay, options] of [
			["with auth", WITH_AUTH],
			["without auth", OPTIONS],
		] as const) {
			test(`${form === undefined ? "no client" : `--client ${form}`}, ${overlay}: the head, db, jaeger, setup and app, the five volumes, each anchor once with the client's lines directly above it, the database's name in DATABASE_URL, production's last step backend's start script by exec node, no {{, no \${ but the two ports'`, () => {
				const dir = temporary();
				newProject(dir, options);
				if (form !== undefined)
					addClient(dir, { client: "web", form, base: "/" });
				const text = readFileSync(join(dir, "compose.yaml"), "utf8");
				expect(text).not.toContain("{{");
				expect(keysOf(text, "services")).toEqual([
					"db",
					"jaeger",
					"setup",
					"app",
				]);
				expect(text.match(/^ {4}profiles: .*$/gm)).toEqual([
					'    profiles: ["tracing"]',
				]);
				expect(text).toContain(
					`      POSTGRES_PASSWORD: postgres\n      POSTGRES_DB: "demo"\n    ports:\n`,
				);
				expect(keysOf(text, "volumes")).toEqual([
					"db",
					"node_modules",
					"backend_node_modules",
					...(form === undefined ? [] : ["client_web_node_modules"]),
					"pnpm",
				]);
				const head = text.slice(0, text.indexOf("\nservices:\n"));
				for (const line of [
					"x-node: &node",
					"  image: node:24.22.3-bookworm",
					"  working_dir: /app",
					"    - .:/app",
					"    - node_modules:/app/node_modules",
					"    - ./node_modules/.compose:/keep/root",
					"    - backend_node_modules:/app/backend/node_modules",
					"    - ./backend/node_modules/.compose:/keep/backend",
					"    - pnpm:/pnpm",
					"    DATABASE_URL: postgres://postgres:postgres@db/demo",
					"    HOST: 0.0.0.0",
					`    PORT: ${PORT}`,
					'    CI: "true"',
					"    COREPACK_HOME: /pnpm/corepack",
					"    pnpm_config_store_dir: /pnpm/store",
					'    PRISMA_HIDE_UPDATE_MESSAGE: "1"',
				]) {
					expect(head.split("\n"), line).toContain(line);
				}
				for (const anchor of [
					"    # psytogen:client-volumes\n",
					"    # psytogen:client-environment\n",
					"      # psytogen:client-ports\n",
					"  # psytogen:client-volume-names\n",
					"    # psytogen:environment\n",
					"  # psytogen:services\n",
					"  # psytogen:volume-names\n",
				]) {
					expect(text.split(anchor), anchor).toHaveLength(2);
				}
				const volumes =
					form === undefined
						? ""
						: "    - client_web_node_modules:/app/clients/web/node_modules\n    - ./clients/web/node_modules/.compose:/keep/clients/web\n";
				expect(text).toContain(
					`    - ./backend/node_modules/.compose:/keep/backend\n${volumes}    # psytogen:client-volumes\n    - pnpm:/pnpm`,
				);
				const variable = form === "spa" ? `    WEB_PORT: ${WEB_PORT}\n` : "";
				expect(text).toContain(
					`    PORT: ${PORT}\n${variable}    # psytogen:client-environment\n`,
				);
				const name = form === undefined ? "" : "  client_web_node_modules:\n";
				expect(text).toContain(
					`  backend_node_modules:\n${name}  # psytogen:client-volume-names\n  # psytogen:volume-names\n  pnpm:\n`,
				);
				const port =
					form === "spa" ? `      - "127.0.0.1:${WEB_PORT}:${WEB_PORT}"\n` : "";
				expect(text).toContain(
					`    ports:\n      - "127.0.0.1:${PORT}:${PORT}"\n${port}      # psytogen:client-ports\n    depends_on:\n      setup:\n        condition: service_completed_successfully\n`,
				);
				expect(text).toContain(
					'  setup:\n    <<: *node\n    command: >-\n      sh -c "corepack enable && pnpm install --no-frozen-lockfile\n      && pnpm --filter ./backend db:deploy"\n    depends_on:\n      db:\n        condition: service_healthy\n',
				);
				expect(text).toContain(
					'  app:\n    <<: *node\n    command: sh -c "corepack enable && pnpm dev"\n',
				);
				expect(text).toContain(
					"      interval: 2s\n      timeout: 5s\n      retries: 30\n",
				);
				for (const said of [
					'.readFileSync("/proc/mounts", "utf8")',
					'["node_modules", "backend/node_modules"]',
					'.concat(clients.map((name) => "clients/" + name + "/node_modules"))',
					"const own = (dir) => mounts.includes(path.resolve(dir));",
					"fs.existsSync(dir) && !own(dir)",
					`": no longer the container's own: docker compose restart app"`,
					`fetch("http://127.0.0.1:${PORT}/health")`,
				]) {
					expect(text, said).toContain(said);
				}
				expect(
					text.replaceAll(PORT, "").replaceAll(WEB_PORT, ""),
				).not.toContain("$");
				for (const key of ["user:", "build:"]) {
					expect(text, key).not.toMatch(new RegExp(`^\\s*${key}`, "m"));
				}
				expect(text.match(/^ *restart:.*$/gm)).toEqual([
					"    restart: unless-stopped",
				]);
				expect(text).toContain(
					"  db:\n    image: postgres:17.6\n    restart: unless-stopped\n",
				);
			});
		}
	}
});

const DATABASE_FILES = [
	"backend/src/providers/env/env.ts",
	"backend/src/providers/env/env.test.ts",
];

const BUILT_URL = `\`postgres://postgres:postgres@localhost:\${COMPOSE_PORT}/\${NAME}\``;

function databasesIn(
	files: Record<string, string>,
): Record<string, { port: string; database: string }> {
	const found = (path: string, pattern: RegExp): RegExpMatchArray => {
		const match = (files[path] ?? "").match(pattern);
		expect(match, `${path}: ${pattern}`).not.toBeNull();
		return match as RegExpMatchArray;
	};
	const compose = (pattern: RegExp) => found("compose.yaml", pattern)[1] ?? "";
	const url = found(
		".env.example",
		/^DATABASE_URL=postgres:\/\/postgres:postgres@localhost:([0-9]+)\/(.+)$/m,
	);
	const byFile: Record<string, { port: string; database: string }> = {
		"compose.yaml": {
			port: compose(/^ {6}- "127\.0\.0\.1:([0-9]+):5432"$/m),
			database: compose(/^ {6}POSTGRES_DB: "(.+)"$/m),
		},
		".env.example": { port: url[1] ?? "", database: url[2] ?? "" },
	};
	for (const path of DATABASE_FILES) {
		expect(files[path], path).toContain(BUILT_URL);
		byFile[path] = {
			port: found(path, /^const COMPOSE_PORT = "([0-9]+)";$/m)[1] ?? "",
			database: found(path, /^const NAME = "(.+)";$/m)[1] ?? "",
		};
	}
	return byFile;
}

describe("newProject: a database of its own", () => {
	test("databasePort is 15432 + the SHA-256's first four bytes, big-endian, % 10000: demo 25284, probe 20775, other-name 18875", () => {
		expect(databasePort("demo")).toBe(25284);
		expect(databasePort("probe")).toBe(20775);
		expect(databasePort("other-name")).toBe(18875);
	});

	test("every port lies from 15432 to 25431, a whole number, never 5432; one name gives one port", () => {
		const names = Array.from({ length: 2000 }, (_, i) => `project-${i}`);
		for (const name of [...names, "a", "x".repeat(205)]) {
			const port = databasePort(name);
			expect(Number.isInteger(port), name).toBe(true);
			expect(port, name).toBeGreaterThanOrEqual(15432);
			expect(port, name).toBeLessThanOrEqual(25431);
			expect(databasePort(name), name).toBe(port);
		}
	});

	for (const [overlay, options] of [
		["with auth", WITH_AUTH],
		["without auth", OPTIONS],
	] as const) {
		test(`${overlay}: compose.yaml, .env.example and the two TypeScript files name one port and one database, the name's; the briefing names neither, only compose.yaml and DATABASE_URL; no file names 5432/postgres`, () => {
			const dir = temporary();
			newProject(dir, options);
			const files = contents(dir);
			const expected = { port: "25284", database: "demo" };
			const byFile = databasesIn(files);
			expect(Object.keys(byFile)).toHaveLength(4);
			for (const [path, found] of Object.entries(byFile)) {
				expect(found, path).toEqual(expected);
			}
			expect(files["CLAUDE.md"]).not.toContain("25284");
			expect(files["CLAUDE.md"]).not.toContain("demo");
			expect(files["CLAUDE.md"]).toContain(
				"  `DATABASE_URL` in `.env` names its database.",
			);
			for (const [path, text] of Object.entries(files)) {
				expect(text, path).not.toContain("5432/postgres");
				expect(text, path).not.toContain('"5432:5432"');
			}
		});
	}

	test("two names give two ports and two databases; one name, written twice, one port", () => {
		const of = (name: string) => {
			const dir = temporary();
			newProject(dir, { ...WITH_AUTH, name });
			return databasesIn(contents(dir))["compose.yaml"];
		};
		const alpha = of("alpha");
		const beta = of("beta");
		expect(alpha).toEqual({
			port: String(databasePort("alpha")),
			database: "alpha",
		});
		expect(beta).toEqual({
			port: String(databasePort("beta")),
			database: "beta",
		});
		expect(alpha?.port).not.toBe(beta?.port);
		expect(of("alpha")).toEqual(alpha);
	});

	test("a name of 1, 4, 63 and 205 characters: each constant line of the two files one line of 80 columns or fewer; the database the name's first 63 characters everywhere, the port the whole name's", () => {
		const long = `p${"0123456789abcdef.-_".repeat(11)}`.slice(0, 205);
		for (const name of ["a", "demo", long.slice(0, 63), long]) {
			expect(nameProblem(name), name).toBeUndefined();
			const dir = temporary();
			newProject(dir, { ...WITH_AUTH, name });
			const files = contents(dir);
			for (const [path, found] of Object.entries(databasesIn(files))) {
				expect(found, `${name.length}: ${path}`).toEqual({
					port: String(databasePort(name)),
					database: name.slice(0, 63),
				});
			}
			for (const path of DATABASE_FILES) {
				const lines = (files[path] ?? "")
					.split("\n")
					.filter(
						(line) =>
							line.startsWith("const COMPOSE_PORT = ") ||
							line.startsWith("const NAME = "),
					);
				expect(lines, `${name.length}: ${path}`).toHaveLength(2);
				for (const line of lines) {
					expect(line, `${name.length}: ${path}`).toMatch(
						/^const (COMPOSE_PORT|NAME) = "[^"]*";$/,
					);
					expect(line.length, `${name.length}: ${path}`).toBeLessThanOrEqual(
						80,
					);
				}
			}
		}
		expect(databasePort(long)).not.toBe(databasePort(long.slice(0, 63)));
	});
});

describe("newProject: a client kind's back-end package", () => {
	const PATCH = {
		dependencies: {
			"@fastify/middie": "9.3.6",
			"@fastify/static": "10.1.12",
			react: "19.3.1",
			"react-dom": "19.3.1",
			"react-router": "8.5.3",
		},
		devDependencies: { vite: "8.3.7" },
		scripts: {
			dev: "NODE_ENV=development node --watch-path=src src/wiring/server/index.ts",
		},
	};

	test("the patch merged as pnpm writes it: each script set in place, the dependencies merged in code-unit order, tabs, a final newline", () => {
		const dir = temporary();
		newProject(dir, {
			...WITH_AUTH,
			mapper: "link:/m",
			flow: "link:/f",
			backendPackage: PATCH,
		});
		expect(readFileSync(join(dir, "backend", "package.json"), "utf8")).toBe(
			readFileSync(join(FIXTURES, "backend-package-ssr.json"), "utf8"),
		);
	});

	test("patchLine: a script whose name pnpm's dot path cannot carry is set by its bracketed key", () => {
		const dir = temporary();
		newProject(dir, { ...WITH_AUTH, mapper: "link:/m", flow: "link:/f" });
		expect(
			patchLine(dir, {
				dependencies: {},
				devDependencies: {},
				scripts: { "db:seed": "node src/seed.ts", seed: "node src/seed.ts" },
			}),
		).toBe(
			`pnpm --filter @demo/backend pkg set 'scripts["db:seed"]=node src/seed.ts' 'scripts.seed=node src/seed.ts'`,
		);
	});

	test("a backendPackage absent, or patching nothing, leaves every file's bytes as they are without one", () => {
		for (const options of [WITH_AUTH, OPTIONS]) {
			const today = contents(
				(() => {
					const dir = temporary();
					newProject(dir, options);
					return dir;
				})(),
			);
			for (const backendPackage of [
				undefined,
				{ dependencies: {}, devDependencies: {}, scripts: {} },
			]) {
				const dir = temporary();
				newProject(dir, {
					...options,
					...(backendPackage === undefined ? {} : { backendPackage }),
				});
				expect(contents(dir)).toEqual(today);
			}
		}
	});
});

describe("build and start", () => {
	for (const options of [WITH_AUTH, OPTIONS]) {
		const auth = options.auth !== false;
		test(`the root's dev, build and start, the server's start under NODE_ENV=production (auth ${auth})`, () => {
			const files = projectFiles(options);
			const root = JSON.parse(files["package.json"] ?? "").scripts;
			expect(root.dev).toBe("pnpm -r --parallel --if-present dev");
			expect(root.build).toBe("pnpm -r --if-present build");
			expect(root.start).toBe("pnpm --filter @demo/backend start");
			const server = JSON.parse(files["backend/package.json"] ?? "").scripts;
			expect(server.start).toBe(
				"NODE_ENV=production node src/wiring/server/index.ts",
			);
			expect(server.dev).toBe(
				"NODE_ENV=development node --watch src/wiring/server/index.ts",
			);
		});

		test(`.env.example names the production variables, index.ts requires them before the server is built (auth ${auth})`, () => {
			const files = projectFiles(options);
			const env = files[".env.example"] ?? "";
			expect(env).toContain("NODE_ENV=production");
			expect(env).toMatch(/^# PORT=3000$/m);
			expect(env).toMatch(/^# HOST=127\.0\.0\.1$/m);
			expect(env).toMatch(/^# TRUST_PROXY=127\.0\.0\.1$/m);
			for (const line of env.split("\n")) {
				expect(line.length, line).toBeLessThanOrEqual(80);
			}
			const index = files["backend/src/wiring/server/index.ts"] ?? "";
			const lines = index.split("\n");
			const start = lines.indexOf("\t// psytogen:start");
			const built = lines.findIndex((line) => line.includes("buildApp("));
			const reads = [
				"\tconst address = readConfig(DATABASE_URL);",
				"\trequireAddress(address);",
				...(auth ? ["\tawait requireAuthConfig();"] : []),
			];
			expect(start).toBeGreaterThan(-1);
			expect(built).toBeGreaterThan(-1);
			for (const read of reads) {
				const at = lines.indexOf(read);
				expect(at, read).toBeGreaterThan(-1);
				expect(at, read).toBeLessThan(start);
				expect(at, read).toBeLessThan(built);
			}
			const prose = env.replace(/\n# /g, " ");
			expect(prose).toContain(
				auth
					? "DATABASE_URL, BETTER_AUTH_SECRET, BETTER_AUTH_URL and AUTH_MAIL, with its adapter's settings, are required there."
					: "DATABASE_URL is required there.",
			);
			if (auth) expect(prose).toContain("the public origin a browser opens");
			expect(prose).toContain(
				"a client's Vite config (its build and its dev server) read it, a variable the shell sets winning unless it is empty or only spaces.",
			);
			expect(prose).toContain(
				"a client's development proxy and its development origin follow PORT.",
			);
		});

		test(`index.ts sets the store before it listens, with auth handing Auth's caller statement, and a store that will not open exits 1 before any listen (auth ${auth})`, () => {
			const index =
				projectFiles(options)["backend/src/wiring/server/index.ts"] ?? "";
			expect(index).toContain(
				[
					"try {",
					"\tawait mountStore(registrations, {",
					"\t\turl,",
					`\t\tsessions: ${auth},`,
					...(auth ? ["\t\tcallerStatement,"] : []),
					'\t\tclosing: (stop) => app.addHook("onClose", stop),',
					"\t\tstopping,",
					"\t\tclose: () => app.close(),",
					"\t\t// psytogen:worker",
					"\t});",
					...(auth ? ["\tawait tellOfUnproved();"] : []),
					"} catch (error) {",
					"\tawait new Promise<void>((written) => {",
					`\t\tprocess.stderr.write(\`\${storeOpenFailure(error)}\\n\`, () => written());`,
					"\t});",
					...(auth ? ["\tawait pool.end();"] : []),
					"\tprocess.exit(1);",
					"}",
					"await app.listen({ port, host });",
					"",
				].join("\n"),
			);
			expect(index.match(/mountStore\(/g)).toHaveLength(1);
			expect(index.match(/\.listen\(/g)).toHaveLength(1);
			if (!auth) expect(index).not.toContain("callerStatement");
		});
	}
});

describe("newProject: the composition", () => {
	test("backend/src/wiring/worker/registrations.ts is written empty, importing nothing, its two anchors whole lines; the module Server's; no registration before a flow", () => {
		for (const options of [WITH_AUTH, OPTIONS]) {
			const dir = temporary();
			newProject(dir, options);
			const files = contents(dir);
			const composition =
				files["backend/src/wiring/worker/registrations.ts"] ?? "";
			expect(composition).toContain(
				"\n// psytogen:registration-imports\n\nexport const registrations = [\n\t// psytogen:registrations\n];\n",
			);
			expect(composition).not.toMatch(/^import /m);
			expect(files["backend/psytogen.ts"]).toContain(
				'\t"backend/src/wiring/server",\n',
			);
			expect(files["backend/psytogen.ts"]).toContain("\tfiles: [],\n");
			expect(files["backend/src/wiring/server/module.ts"]).toContain(
				'\tpath: "backend/src/wiring/server",\n',
			);
			expect(
				Object.keys(files).filter((path) => path.endsWith("registration.ts")),
			).toEqual([]);
		}
	});
});

function inOrder(text: string, lines: readonly string[]): boolean {
	let from = 0;
	for (const line of lines) {
		const at = text.indexOf(line, from);
		if (at < 0) return false;
		from = at + line.length;
	}
	return true;
}

function installBullet(briefing: string): string {
	const start = briefing.indexOf("\n- Install");
	expect(start).toBeGreaterThanOrEqual(0);
	return briefing.slice(start, briefing.indexOf("\n- ", start + 1));
}

describe("newProject: Psytogen's packages", () => {
	test("pnpm-workspace.yaml overrides each of Psytogen's packages, each directory of packages/ holding a package.json, in name order, after allowBuilds, with the command line's version, or, vendored, its tarball in vendor/psytogen/, the one file that differs; then Prisma's config's effect and mysql2 at 3.25.0; no .npmrc is written and .gitignore ignores nothing the vendor directory holds", () => {
		const packages = join(import.meta.dirname, "..", "..");
		const names = readdirSync(packages)
			.filter((dir) => existsSync(join(packages, dir, "package.json")))
			.sort();
		for (const options of [WITH_AUTH, OPTIONS, NO_SERVER]) {
			const held = projectFiles(options);
			const vendored = projectFiles({ ...options, vendored: true });
			const server = options !== NO_SERVER;
			for (const [files, from] of [
				[held, () => options.cli],
				[
					vendored,
					(name: string) => `file:vendor/psytogen/psytogen-${name}.tgz`,
				],
			] as const)
				expect(files["pnpm-workspace.yaml"]).toBe(
					[
						"packages:",
						"  - backend",
						...(server
							? [
									"  - clients/*",
									"allowBuilds:",
									"  '@prisma/engines': false",
									"  prisma: false",
								]
							: []),
						"overrides:",
						...names.map((name) => `  '@psytogen/${name}': ${from(name)}`),
						...(server
							? ["  '@prisma/config>effect': 3.22.6", "  mysql2: 3.25.0"]
							: []),
						"",
					].join("\n"),
				);
			expect({ ...vendored, "pnpm-workspace.yaml": "" }).toEqual({
				...held,
				"pnpm-workspace.yaml": "",
			});
			expect(held).not.toHaveProperty([".npmrc"]);
			expect(held[".gitignore"]).not.toMatch(/vendor|\.tgz|^\*$/m);
		}
	});
});

describe("newProject: the server's security", () => {
	test("writes the server's security: backend/src/wiring/server/security.ts and its test, mounted in app.ts after the count of requests alone, the module Server's, @fastify/cors 11.4.2 in backend/package.json; with auth the allowed origins are the trusted ones, without auth none; the content-security policy in its provider, backend/src/providers/csp/, which security.ts imports", () => {
		for (const [options, allowed] of [
			[WITH_AUTH, "trustedOrigins().includes(origin)"],
			[OPTIONS, "const ALLOWED: readonly string[] = [];"],
		] as const) {
			const dir = temporary();
			const result = newProject(dir, options);
			expect(result.written).toContain(
				"backend/src/wiring/server/security.test.ts",
			);
			expect(result.written).toContain("backend/src/wiring/server/security.ts");
			const files = contents(dir);
			const app = files["backend/src/wiring/server/app.ts"] ?? "";
			expect(app).toContain("\tmountSecurity(app);\n\tmountHooks(app);\n");
			expect(app.slice(app.indexOf("Fastify({"))).toMatch(
				/^Fastify\(\{\n(?:\t\t[^\n]*\n)*\t\}\);\n\tconst sessions = countedSessions\([^;]*;\n\tapp\.decorate\("sessions", sessions\);\n\tconst \{ arriving, countPassedOn \} = countedOnArrival\(sessions\);\n\tapp\.decorate\("countPassedOn", countPassedOn\);\n\tmountTelemetry\(app\);\n\tapp\.addHook\("onRequest", countArrival\(arriving\)\);\n\tapp\.addHook\("preHandler", refuseWhilePaused\(\)\);\n\tapp\.addHook\("preHandler", countBatch\(sessions\)\);\n(?:\tapp\.addHook\("onSend", sendRenewed\);\n)?\tmountSecurity\(app\);\n/,
			);
			expect(app).toContain('import { mountSecurity } from "./security.ts";\n');
			expect(files["backend/psytogen.ts"]).toContain(
				'\t"backend/src/wiring/server",\n',
			);
			expect(
				JSON.parse(files["backend/package.json"] ?? "").dependencies,
			).toMatchObject({ "@fastify/cors": "11.4.2" });
			expect(files["backend/src/wiring/server/security.ts"]).toContain(allowed);
			for (const file of ["csp.ts", "csp.test.ts", "module.ts"]) {
				expect(result.written).toContain(`backend/src/providers/csp/${file}`);
			}
			expect(files["backend/psytogen.ts"]).toContain(
				'\t"backend/src/providers/csp",\n',
			);
			expect(files["backend/src/providers/csp/module.ts"]).toContain(
				'layer: "providers"',
			);
			expect(files["backend/src/wiring/server/security.ts"]).toContain(
				'import { contentSecurityPolicy } from "../../providers/csp/csp.ts";\n',
			);
			expect(files["backend/src/wiring/server/security.ts"]).not.toContain(
				"export function contentSecurityPolicy",
			);
		}
	});
});

describe("newProject: what to do next", () => {
	test("NEXT_STEPS is the two commands after cd, in order, compose running the whole project; HOST_STEPS the five of the server run on this machine, compose starting the database alone", () => {
		expect(NEXT_STEPS).toEqual([
			"cp .env.example .env",
			"docker compose up -d --wait",
		]);
		expect(HOST_STEPS).toEqual([
			"cp .env.example .env",
			"docker compose up -d --wait db",
			"pnpm install",
			"pnpm --filter ./backend db:deploy",
			"pnpm dev",
		]);
	});

	test("the README is one template of the project set, written with auth and without, holding the name, every step of each way in order under its heading, what compose runs and where it serves, a deployment's one command, the five gates and where they run, Psytogen's packages and their upgrade, the briefing and docs/, under a hundred lines", () => {
		const project = readTemplates(templateDirectory("project"));
		const auth = readTemplates(templateDirectory("auth"));
		expect(auth["README.md"]).toBeUndefined();
		const readme = project["README.md"] ?? "";
		expect(
			inOrder(readme, [
				"## First run",
				...NEXT_STEPS,
				"## The server on this machine",
				...HOST_STEPS,
				"## A deployment",
				"```sh\npnpm psytogen add deploy\n```",
				"`deploy/README.md`",
				"## Gates",
			]),
		).toBe(true);
		const firstRun = readme
			.slice(readme.indexOf("## First run"), readme.indexOf("## The server"))
			.replace(/\n/g, " ");
		for (const said of [
			"(`setup`, which ends)",
			"`pnpm dev`",
			"(`app`)",
			"`http://127.0.0.1:3000`",
			"`http://localhost:<port>`, its port `<NAME>_PORT` in `.env` (5173 for the first)",
			"`docker compose logs -f app`",
			"`docker compose logs setup`",
			"`docker compose down`",
			"`package.json`",
			"`docker compose up -d --wait --force-recreate`",
		]) {
			expect(firstRun, said).toContain(said);
		}
		const gates = readme
			.slice(readme.indexOf("## Gates"), readme.indexOf("## Psytogen's"))
			.replace(/\n/g, " ");
		for (const said of [
			"They run on this machine after `pnpm install`, beside the containers or without them",
			"after a `node_modules` is removed here, `docker compose restart app` gives them theirs back",
		]) {
			expect(gates, said).toContain(said);
		}
		expect(readme.trimEnd().split("\n").length).toBeLessThan(100);
		expect(
			inOrder(readme, [
				"## Psytogen's packages",
				"`overrides:` of `pnpm-workspace.yaml`",
				"`pnpm psytogen --version`",
				"replaying the recipe,\n`psytogen-recipe.txt`",
				"`pnpm psytogen project-upgrade --help`",
				"## Where things are",
			]),
		).toBe(true);
		for (const gate of [
			"pnpm typecheck",
			"pnpm test:unit",
			"pnpm test:integrated",
			"pnpm lint",
			"pnpm psytogen check",
		]) {
			expect(readme, gate).toContain(gate);
		}
		for (const options of [WITH_AUTH, OPTIONS]) {
			const written = projectFiles(options)["README.md"] ?? "";
			expect(written.startsWith("# demo\n")).toBe(true);
			expect(written).toContain("`CLAUDE.md`");
			expect(written).toContain("`docs/`");
			expect(written).toBe(substitute(readme, { name: "demo" }));
		}
	});

	test("the briefing's install bullet, with auth and without, holds every step in order, that compose runs pnpm dev, and that the gates run outside the containers after pnpm install", () => {
		for (const set of ["project", "auth"] as const) {
			const briefing = readTemplates(templateDirectory(set))["CLAUDE.md"] ?? "";
			const bullet = installBullet(briefing).replace(/\n {2}/g, " ");
			expect(inOrder(bullet, NEXT_STEPS), set).toBe(true);
			expect(bullet, set).toContain("`README.md`");
			expect(bullet, set).toContain("runs `pnpm dev` in containers");
			expect(bullet, set).toContain(
				"The gates run outside them, after `pnpm install`.",
			);
		}
	});

	test("every variable a generated file reads through process.env or import.meta.env, NODE_ENV, Vite's PROD and the env test's own PSYTOGEN_LOADED and PSYTOGEN_NO_FALLBACK aside, is assigned, commented or not, in .env.example: the tree new and add client --kind ssr write with auth", () => {
		const dir = temporary();
		newProject(dir, WITH_AUTH);
		addClient(dir, { client: "web", form: "ssr", base: "/" });
		const files = contents(dir);
		const read = new Set<string>();
		for (const [path, text] of Object.entries(files)) {
			if (!/\.(ts|tsx)$/.test(path)) continue;
			for (const match of text.matchAll(
				/\b(?:process\.env|import\.meta\.env)\.([A-Za-z_][A-Za-z0-9_]*)/g,
			)) {
				read.add(match[1] as string);
			}
			for (const match of text.matchAll(
				/\bConfig\.[A-Za-z]+\("([A-Z_][A-Z0-9_]*)"/g,
			)) {
				read.add(match[1] as string);
			}
		}
		read.delete("NODE_ENV");
		read.delete("PROD");
		read.delete("PSYTOGEN_LOADED");
		read.delete("PSYTOGEN_NO_FALLBACK");
		expect(read.size).toBeGreaterThan(0);
		const env = files[".env.example"] ?? "";
		const missing = [...read]
			.sort()
			.filter((name) => !new RegExp(`^\\s*#?\\s*${name}=`, "m").test(env));
		expect(missing).toEqual([]);
	});

	for (const [overlay, options] of [
		["with auth", WITH_AUTH],
		["without auth", OPTIONS],
	] as const) {
		test(`${overlay}: index.ts's last three statements are the listen, the address its socket is bound to and the line naming it; with auth, the migration check and better-auth's own check of its options stand before buildApp(`, () => {
			const index =
				projectFiles(options)["backend/src/wiring/server/index.ts"] ?? "";
			expect(afterImports(index).slice(-3)).toEqual([
				"await app.listen({ port, host });",
				"const address = listeningOn(app.server.address());",
				`process.stdout.write(\`demo server listening on \${address}\\n\`);`,
			]);
			const check = "await requireMigrations(pool, url);";
			if (options.auth === false) {
				expect(index).not.toContain("requireMigrations");
			} else {
				expect(index.split("\n")).toContain(check);
				expect(index.indexOf(check)).toBeLessThan(index.indexOf("buildApp("));
				expect(index).toContain(
					'import { requireMigrations } from "../../modules/Journal/migrations.ts";\n',
				);
				const built = "const auth = createAuth(prismaClient(pool));";
				const asked = "const problem = await authProblem(auth);";
				expect(index.indexOf(check)).toBeLessThan(index.indexOf(built));
				expect(index.indexOf(built)).toBeLessThan(index.indexOf(asked));
				expect(index.indexOf(asked)).toBeLessThan(index.indexOf("buildApp("));
				expect(index).toContain(
					`\t\tprocess.stderr.write(\`auth: \${problem}\\n\`, () => written());\n`,
				);
				expect(index).toContain("\tawait pool.end();\n\tprocess.exit(1);\n");
			}
		});
	}
});
