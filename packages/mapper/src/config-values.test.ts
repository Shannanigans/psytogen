import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, describe, expect, test } from "vitest";
import { gatewayConfig, readConfigValues } from "./config-values.js";
import type { Manifest } from "./manifest.js";
import { readTree } from "./tree.js";

const made: string[] = [];
afterEach(() => {
	for (const dir of made.splice(0))
		rmSync(dir, { recursive: true, force: true });
});

function root(files: Record<string, string>): string {
	const dir = mkdtempSync(join(tmpdir(), "psytogen-config-"));
	made.push(dir);
	for (const [path, text] of Object.entries(files)) {
		const file = join(dir, path);
		mkdirSync(dirname(file), { recursive: true });
		writeFileSync(file, text);
	}
	return dir;
}

const manifest = (modules: { name: string; path: string }[]): Manifest => ({
	version: 3,
	service: { name: "demo", path: "backend" },
	layers: [],
	clients: [],
	stores: [],
	modules: modules.map((m) => ({
		kind: "module",
		name: m.name,
		path: m.path,
		layer: "domain",
		pages: [],
		tables: [],
		entities: [],
		surfaces: [],
	})),
	unmanaged: { modules: [], files: [] },
});

const read = (dir: string, modules: { name: string; path: string }[] = []) =>
	readConfigValues(dir, "backend", readTree(dir), manifest(modules));

const ENV = [
	'export const DATABASE_URL = Config.Redacted("DATABASE_URL").pipe(',
	"\tinDevelopment(Config.succeed(Redacted.make(COMPOSE_DATABASE))),",
	");",
	'export const PORT = Config.Port("PORT").pipe(Config.withDefault(3000));',
	'export const HOST = Config.String("HOST").pipe(Config.withDefault("127.0.0.1"));',
	'export const TRUST_PROXY = Config.String("TRUST_PROXY").pipe(',
	'\tConfig.withDefault("false"),',
	");",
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
	"export const GOOGLE_GENERATIVE_AI_API_KEY = Config.Redacted(",
	'\t"GOOGLE_GENERATIVE_AI_API_KEY",',
	").pipe(",
	"\tConfig.map(Option.some),",
	"\tinDevelopment(Config.succeed(Option.none<Redacted.Redacted<string>>())),",
	");",
	"export const ORDER_LINE_SMS_REPLY_GATEWAY_HOOK_WEBHOOK_SECRET =",
	"\tConfig.option(",
	'\t\tConfig.Redacted("ORDER_LINE_SMS_REPLY_GATEWAY_HOOK_WEBHOOK_SECRET"),',
	"\t);",
].join("\n");

const env = "backend/src/providers/env/env.ts";

describe("config values", () => {
	test("the generator's shapes are values, four secret, one broken after its name; an export off the form is one line and no value", () => {
		const off = 'export const PORT_TWO = Config.Port("SERVER_PORT");';
		const got = read(root({ [env]: `${ENV}\n${off}\n` }));
		expect(got.unread).toEqual([
			{
				file: env,
				text: `a config value is exported as export const <NAME> = Config.<Kind>("<NAME>"): ${off}`,
			},
		]);
		expect(got.values.map((v) => [v.name, v.secret])).toEqual([
			["DATABASE_URL", true],
			["PORT", false],
			["HOST", false],
			["TRUST_PROXY", false],
			["BETTER_AUTH_SECRET", true],
			["BETTER_AUTH_URL", false],
			["BETTER_AUTH_TRUSTED_ORIGINS", false],
			["GOOGLE_GENERATIVE_AI_API_KEY", true],
			["ORDER_LINE_SMS_REPLY_GATEWAY_HOOK_WEBHOOK_SECRET", true],
		]);
		const single = read(root({ [env]: ENV.replaceAll('"', "'") }));
		expect(single).toEqual({ values: got.values, unread: [] });
	});

	test("readers are covering modules, each once, and a test's import is not", () => {
		const got = read(
			root({
				[env]: [
					'export const DATABASE_URL = Config.Redacted("DATABASE_URL");',
					'export const PORT = Config.Port("PORT");',
				].join("\n"),
				"backend/src/modules/Order/a.ts":
					'import { DATABASE_URL, PORT } from "../../providers/env/env.ts";\n',
				"backend/src/modules/Order/b.ts":
					'import { DATABASE_URL } from "../../providers/env/env.ts";\n',
				"backend/src/modules/Database/db.ts":
					'import { DATABASE_URL } from "../../providers/env/env.ts";\n',
				"backend/src/modules/Order/a.test.ts":
					'import { DATABASE_URL } from "../../providers/env/env.ts";\n',
				"scripts/loose.ts":
					'import { PORT } from "../backend/src/providers/env/env.ts";\n',
			}),
			[
				{ name: "Order", path: "backend/src/modules/Order" },
				{ name: "Database", path: "backend/src/modules/Database" },
			],
		);
		expect(got.unread).toEqual([]);
		expect(got.values).toEqual([
			{
				name: "DATABASE_URL",
				secret: true,
				readBy: ["Database", "Order"],
			},
			{
				name: "PORT",
				secret: false,
				readBy: ["Order", "scripts/loose.ts"],
			},
		]);
	});

	test("the other forms, one line each; a type, a test, the provider and a model provider's factory given its key are none, one given none is a line; with no provider, nothing", () => {
		const line = (text: string) =>
			`config is read with readConfig(<export>), an export of the Env provider's env.ts: ${text}`;
		const got = read(
			root({
				[env]: 'export const DATABASE_URL = Config.Redacted("DATABASE_URL");\n',
				"backend/src/modules/Order/process.ts":
					"export const a = process.env.A;\n",
				"backend/src/modules/Order/meta.ts":
					"export const b = import.meta.env.B;\n",
				"backend/src/modules/Order/effect.ts":
					'import { Config } from "effect";\n',
				"backend/src/modules/Order/star.ts":
					'import * as Env from "../../providers/env/env.ts";\n',
				"backend/src/modules/Order/sdk.ts":
					'import { google } from "@ai-sdk/google";\n',
				"backend/src/modules/Order/keyed.ts":
					'import { createMistral, type MistralProvider } from "@ai-sdk/mistral";\nexport const m = (apiKey: string): MistralProvider => createMistral({ apiKey });\n',
				"backend/src/modules/Order/keyless.ts":
					'import { createXai } from "@ai-sdk/xai";\nexport const x = createXai({ baseURL: "a" });\n',
				"backend/src/modules/Order/passed.ts":
					'import { createXai as make } from "@ai-sdk/xai";\nexport const x = [make].map((each) => each());\n',
				"backend/src/modules/Order/typed.ts":
					'import { type Config } from "effect";\nimport type { Config as C } from "effect";\n',
				"backend/src/modules/Order/bad.test.ts":
					'import { Config } from "effect";\nexport const a = process.env.A;\n',
				"backend/src/providers/env/other.ts":
					"export const a = process.env.A;\n",
			}),
		);
		expect(got.unread).toEqual([
			{
				file: "backend/src/modules/Order/effect.ts",
				text: line('import { Config } from "effect";'),
			},
			{
				file: "backend/src/modules/Order/keyless.ts",
				text: line('createXai({ baseURL: "a" })'),
			},
			{
				file: "backend/src/modules/Order/meta.ts",
				text: line("import.meta.env"),
			},
			{
				file: "backend/src/modules/Order/passed.ts",
				text: line("make"),
			},
			{
				file: "backend/src/modules/Order/process.ts",
				text: line("process.env"),
			},
			{
				file: "backend/src/modules/Order/sdk.ts",
				text: line('import { google } from "@ai-sdk/google";'),
			},
			{
				file: "backend/src/modules/Order/star.ts",
				text: line('import * as Env from "../../providers/env/env.ts";'),
			},
		]);
		expect(
			read(root({ "backend/src/app.ts": "export const a = process.env.A;\n" })),
		).toEqual({ values: [], unread: [] });
	});

	test("a gateway reads the values it imports by name and those a file of a module, its own or another, it imports a value from imports so; a file's that imports none and a type's are not its", () => {
		const modules = [
			{ name: "Order", path: "backend/src/modules/Order" },
			{ name: "Models", path: "backend/src/providers/models" },
			{ name: "Env", path: "backend/src/providers/env" },
		];
		const gateway = (name: string) =>
			`backend/src/modules/Order/gateways/${name}.ts`;
		const dir = root({
			[env]: [
				'export const SITE_ORIGIN = Config.String("SITE_ORIGIN");',
				'export const KEY = Config.Redacted("KEY");',
				'export const PAYMENTS = Config.String("PAYMENTS");',
				"export const readConfig = () => undefined;",
			].join("\n"),
			"backend/src/providers/models/models.ts":
				'import { KEY } from "../env/env.ts";\nexport const key = () => KEY;\n',
			"backend/src/providers/models/names.ts": 'export const NAMES = ["a"];\n',
			"backend/src/modules/Order/payments.ts":
				'import { PAYMENTS } from "../../providers/env/env.ts";\nexport const pay = PAYMENTS;\n',
			[gateway("origin")]:
				'import { readConfig, SITE_ORIGIN } from "../../../providers/env/env.ts";\n',
			[gateway("embed")]:
				'import { key } from "../../../providers/models/models.ts";\n',
			[gateway("own")]: 'import { pay } from "../payments.ts";\n',
			[gateway("listed")]:
				'import { NAMES } from "../../../providers/models/names.ts";\n',
			"backend/src/providers/models/gateways/embed.ts":
				'import { key } from "../models.ts";\n',
			[gateway("typed")]:
				'import type { key } from "../../../providers/models/models.ts";\nimport { type key as k } from "../../../providers/models/models.ts";\n',
		});
		const tree = readTree(dir);
		const { values } = readConfigValues(
			dir,
			"backend",
			tree,
			manifest(modules),
		);
		expect(
			[
				...["origin", "embed", "own", "listed", "typed"].map(gateway),
				"backend/src/providers/models/gateways/embed.ts",
			].map((file) =>
				gatewayConfig(dir, "backend", tree, manifest(modules), values, file),
			),
		).toEqual([["SITE_ORIGIN"], ["KEY"], ["PAYMENTS"], [], [], ["KEY"]]);
	});
});
