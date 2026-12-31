import { createHash } from "node:crypto";
import { existsSync, readFileSync, statSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { formOf, requiredTables } from "@psytogen/flow/schema";
import { place } from "@psytogen/mapper";
import { MODULES } from "./add-module.js";
import {
	BACKEND_PACKAGE,
	type BackendPackagePatch,
	EFFECT_VERSION,
	mergeBackendPackage,
} from "./backend-package.js";
import {
	engineModels,
	FIRST_MIGRATION,
	laterMigrations,
	MODELS_ANCHOR,
	migrationSql,
	SCHEMA_FILE,
} from "./prisma.js";
import {
	fitted,
	readTemplates,
	substitute,
	type TemplateValues,
	tablesLines,
	templateDirectory,
} from "./templates.js";
import {
	by,
	insertLine,
	linesOf,
	type WriteResult,
	writeTree,
} from "./write.js";

export const HARNESSES = {
	claude: "CLAUDE.md",
	agents: "AGENTS.md",
	gemini: "GEMINI.md",
	copilot: ".github/copilot-instructions.md",
} as const;

export type Harness = keyof typeof HARNESSES;

export const DEFAULT_HARNESS: Harness = "claude";

const BRIEFING_TEMPLATE = "CLAUDE.md";

export const ENV_FILE = place("env");

const AUTH_CONFIG = [
	'export const BETTER_AUTH_SECRET = Config.Redacted("BETTER_AUTH_SECRET").pipe(',
	"\tConfig.map(Option.some),",
	"\tinDevelopment(Config.succeed(Option.none<Redacted.Redacted<string>>())),",
	");",
	'export const BETTER_AUTH_URL = Config.String("BETTER_AUTH_URL").pipe(',
	`\tinDevelopment(PORT.pipe(Config.map((port) => \`http://127.0.0.1:\${port}\`))),`,
	");",
	"export const BETTER_AUTH_TRUSTED_ORIGINS = Config.option(",
	'\tConfig.String("BETTER_AUTH_TRUSTED_ORIGINS"),',
	");",
	'export const AUTH_MAIL = Config.String("AUTH_MAIL").pipe(',
	'\tinDevelopment(Config.succeed("development")),',
	");",
	'export const RESEND_API_KEY = Config.Redacted("RESEND_API_KEY").pipe(',
	'\treadBy(AUTH_MAIL, "resend"),',
	");",
	'export const MAIL_FROM = Config.String("MAIL_FROM").pipe(',
	'\treadBy(AUTH_MAIL, "resend"),',
	");",
];

export const PROCEDURES_FILE = place("procedures");

const SESSION_BUILDER = [
	"export const NOT_SIGNED_IN =",
	'\t"you are not signed in, or your session has ended; next: sign in, then try again";',
	"",
	"export const protectedProcedure = t.procedure.use(({ ctx, next }) => {",
	"\tif (ctx.session === null)",
	'\t\tthrow new TRPCError({ code: "UNAUTHORIZED", message: NOT_SIGNED_IN });',
	"\treturn next({ ctx: { session: ctx.session, signIn: true } });",
	"});",
];

export const FLOWS_PROVIDER = `${MODULES}/Journal`;

const UNOWNED = "\ttables: [],\n";

export const BRIEFING_ANCHOR = "runtime";

export const NEXT_STEPS = [
	"cp .env.example .env",
	"docker compose up -d --wait",
] as const;

export const HOST_STEPS = [
	"cp .env.example .env",
	"docker compose up -d --wait db",
	"pnpm install",
	"pnpm --filter ./backend db:deploy",
	"pnpm dev",
] as const;

export const NO_SERVER_STEPS = ["pnpm install", "pnpm check"] as const;

const WORKSPACE = "pnpm-workspace.yaml";

const NO_SERVER_KEPT = [
	".gitignore",
	".node-version",
	"backend/src/providers/env/",
	"biome.json",
	"docs/",
	"tsconfig.base.json",
	"tsconfig.json",
];

export function harnessProblem(harness: string): string | undefined {
	return Object.hasOwn(HARNESSES, harness)
		? undefined
		: `--harness must be one of ${Object.keys(HARNESSES).join(", ")}, got "${harness}"`;
}

function isFile(root: string, path: string): boolean {
	const at = join(root, ...path.split("/"));
	return existsSync(at) && statSync(at).isFile();
}

export function briefingPath(root: string): string | undefined {
	const anchor = `<!-- psytogen:${BRIEFING_ANCHOR} -->`;
	const found = Object.values(HARNESSES).filter(
		(path) =>
			isFile(root, path) &&
			readFileSync(join(root, ...path.split("/")), "utf8")
				.split("\n")
				.filter((line) => line.trim() === anchor).length === 1,
	);
	return found.length === 1 ? found[0] : undefined;
}

export function briefingNamed(root: string): string {
	const existing = Object.values(HARNESSES).filter((path) =>
		isFile(root, path),
	);
	return existing.length === 1
		? (existing[0] as string)
		: HARNESSES[DEFAULT_HARNESS];
}

export function briefingsHolding(root: string, line: string): string[] {
	return Object.values(HARNESSES).filter(
		(path) =>
			isFile(root, path) &&
			linesOf(readFileSync(join(root, ...path.split("/")), "utf8")).includes(
				line,
			),
	);
}

export const PACKAGE_MANAGER = "pnpm@11.23.0";

export type NewProjectOptions = {
	name: string;
	mapper: string;
	flow: string;
	runtime: string;
	cli: string;
	vendored?: boolean;
	packageManager?: string;
	auth?: boolean;
	server?: boolean;
	harness?: Harness;
	backendPackage?: BackendPackagePatch;
};

const MAX_NAME = 214 - "@/backend".length;

export function nameProblem(name: string): string | undefined {
	if (name === "") return "the project name is empty";
	if (name.length > MAX_NAME) {
		return `the project name is ${name.length} characters; at most ${MAX_NAME}`;
	}
	if (!/^[a-z0-9][a-z0-9._-]*$/.test(name)) {
		return `the project name "${name}" must be lower-case letters, digits, "-", "." and "_", starting with a letter or a digit`;
	}
	if (name === "node_modules") {
		return `the project name "${name}" is refused: the project's own layout uses it`;
	}
	return undefined;
}

export function directoryProblem(
	root: string,
	name: string,
	shown: string = root,
): string | undefined {
	const absolute = resolve(root);
	let at = absolute;
	while (!existsSync(at)) {
		const up = dirname(at);
		if (up === at) return undefined;
		at = up;
	}
	if (!statSync(at).isDirectory()) {
		return `${join(shown, relative(absolute, at))} is a file`;
	}
	const manifest = join(absolute, "package.json");
	if (!existsSync(manifest)) return undefined;
	const where = join(shown, "package.json");
	const give = `give an empty directory, or the directory of the project ${name}`;
	let json: unknown;
	try {
		json = JSON.parse(readFileSync(manifest, "utf8"));
	} catch {
		return `${where} does not parse; ${give}`;
	}
	if (json === null || typeof json !== "object" || Array.isArray(json)) {
		return `${where} does not parse; ${give}`;
	}
	const named = (json as { name?: unknown }).name;
	if (typeof named !== "string") return `${where} names no package; ${give}`;
	if (named !== name) {
		return `${where} is the package "${named}", not "${name}"; ${give}`;
	}
	return undefined;
}

const MAX_DATABASE = 63;

export function databasePort(name: string): number {
	const n = createHash("sha256").update(name, "utf8").digest().readUInt32BE(0);
	return 15432 + (n % 10000);
}

function compare(a: string, b: string): number {
	return a < b ? -1 : a > b ? 1 : 0;
}

export function projectFiles(
	options: NewProjectOptions,
): Record<string, string> {
	const problem =
		nameProblem(options.name) ??
		harnessProblem(options.harness ?? DEFAULT_HARNESS);
	if (problem !== undefined) throw new Error(problem);
	const values: TemplateValues = {
		name: options.name,
		packageManager: options.packageManager ?? PACKAGE_MANAGER,
		mapper: options.mapper,
		cli: options.cli,
		flow: options.flow,
		runtime: options.runtime,
		effect: EFFECT_VERSION,
		database: options.name.slice(0, MAX_DATABASE),
		port: String(databasePort(options.name)),
	};
	const server = options.server !== false;
	const project = readTemplates(templateDirectory("project"));
	const templates = server
		? {
				...project,
				...(options.auth === false
					? {}
					: readTemplates(templateDirectory("auth"))),
			}
		: {
				...Object.fromEntries(
					Object.entries(project).filter(([path]) =>
						NO_SERVER_KEPT.some((kept) =>
							kept.endsWith("/") ? path.startsWith(kept) : path === kept,
						),
					),
				),
				...readTemplates(templateDirectory("no-server")),
			};
	const files: Record<string, string> = {};
	for (const path of Object.keys(templates).sort(compare)) {
		files[path] = fitted(
			substitute(templates[path] ?? "", values),
			options.name,
		);
	}
	if (options.vendored === true) {
		files[WORKSPACE] = (files[WORKSPACE] ?? "").replace(
			/^( {2}'@psytogen\/([a-z]+)': ).*$/gm,
			`$1file:${place("vendor")}/psytogen-$2.tgz`,
		);
	}
	const backend = files[BACKEND_PACKAGE];
	if (options.backendPackage !== undefined && backend !== undefined) {
		files[BACKEND_PACKAGE] = mergeBackendPackage(
			backend,
			options.backendPackage,
		);
	}
	if (!server) return inOrder(files, options.harness);
	const tables = Object.values(requiredTables);
	const schema = insertLine(
		files[SCHEMA_FILE] ?? "",
		MODELS_ANCHOR,
		engineModels(tables),
	);
	if (schema.outcome !== "inserted") {
		throw new Error(`template ${SCHEMA_FILE}: no single // psytogen:models`);
	}
	files[SCHEMA_FILE] = schema.text;
	if (options.auth !== false) {
		const config = insertLine(
			files[ENV_FILE] ?? "",
			"config",
			AUTH_CONFIG,
			by.declared("BETTER_AUTH_SECRET"),
			ENV_FILE,
		);
		if (config.outcome !== "inserted") {
			throw new Error(`template ${ENV_FILE}: no single // psytogen:config`);
		}
		files[ENV_FILE] = config.text;
		const builder = insertLine(
			files[PROCEDURES_FILE] ?? "",
			"builders",
			SESSION_BUILDER,
			by.declared("protectedProcedure"),
			PROCEDURES_FILE,
		);
		if (builder.outcome !== "inserted") {
			throw new Error(
				`template ${PROCEDURES_FILE}: no single // psytogen:builders`,
			);
		}
		files[PROCEDURES_FILE] = builder.text;
	}
	files[FIRST_MIGRATION] = migrationSql(
		tables
			.filter((table) => table.added === undefined)
			.map((table) => formOf(table, 1)),
	);
	for (const [path, sql] of laterMigrations(tables)) {
		files[path] = sql;
	}
	const journal = `${FLOWS_PROVIDER}/module.ts`;
	const owned = (files[journal] ?? "").split(UNOWNED);
	if (owned.length !== 2) {
		throw new Error(`template ${journal}: no single ${UNOWNED.trim()}`);
	}
	files[journal] = owned.join(
		`${tablesLines(tables.map((table) => table.name)).join("\n")}\n`,
	);
	return inOrder(files, options.harness);
}

function inOrder(
	files: Record<string, string>,
	harness: Harness | undefined,
): Record<string, string> {
	const briefing = HARNESSES[harness ?? DEFAULT_HARNESS];
	if (briefing !== BRIEFING_TEMPLATE) {
		files[briefing] = files[BRIEFING_TEMPLATE] ?? "";
		delete files[BRIEFING_TEMPLATE];
	}
	return Object.fromEntries(
		Object.keys(files)
			.sort(compare)
			.map((path) => [path, files[path] ?? ""]),
	);
}

export function newProject(
	root: string,
	options: NewProjectOptions,
): WriteResult {
	const files = projectFiles(options);
	const problem = directoryProblem(root, options.name);
	if (problem !== undefined) {
		throw new Error(`new is refused, nothing written: ${problem}`);
	}
	return writeTree(root, files);
}
