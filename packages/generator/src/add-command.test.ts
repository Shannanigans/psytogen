import {
	existsSync,
	mkdirSync,
	mkdtempSync,
	readdirSync,
	readFileSync,
	rmSync,
	statSync,
	writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, test, vi } from "vitest";
import {
	addCommand,
	COMMAND_RUNNER,
	COMMAND_SCRIPT,
	COMMAND_TYPES,
	commandBullet,
	commandFiles,
} from "./add-command.js";
import { addEntity } from "./add-entity.js";
import { addModule } from "./add-module.js";
import { addService, serviceAlias } from "./add-service.js";
import { fixtureTree } from "./fixtures.support.js";
import { newProject } from "./new-project.js";
import {
	LINE_WIDTH,
	readTemplates,
	TAB_WIDTH,
	templateDirectory,
} from "./templates.js";

vi.setConfig({ testTimeout: 30_000 });

const made: string[] = [];
afterEach(() => {
	for (const dir of made.splice(0)) {
		rmSync(dir, { recursive: true, force: true });
	}
});

const FIXTURE = join(import.meta.dirname, "..", "fixtures", "add-command");

const MODULE = "backend/src/modules/Order/module.ts";
const COMMANDS = "backend/src/modules/Order/commands";
const REGISTRY = `${COMMANDS}/index.ts`;
const RUNNER = "backend/src/wiring/command-runner/commands.ts";
const SERVICES = "backend/src/modules/Order/services";

const PROVIDER = [
	"backend/src/providers/command/command.ts",
	"backend/src/providers/command/module.ts",
	"backend/src/wiring/command-runner/commands.test.ts",
	RUNNER,
	"backend/src/wiring/command-runner/main.ts",
	"backend/src/wiring/command-runner/module.ts",
];

function tree(dir: string, prefix = ""): Record<string, string> {
	const out: Record<string, string> = {};
	for (const name of readdirSync(join(dir, prefix)).sort()) {
		const path = prefix === "" ? name : `${prefix}/${name}`;
		if (statSync(join(dir, path)).isDirectory()) {
			Object.assign(out, tree(dir, path));
		} else {
			out[path] = readFileSync(join(dir, path), "utf8");
		}
	}
	return out;
}

const read = (dir: string, path: string) =>
	readFileSync(join(dir, ...path.split("/")), "utf8");

const write = (dir: string, path: string, text: string) =>
	writeFileSync(join(dir, ...path.split("/")), text);

function project(...modules: string[]): string {
	const dir = mkdtempSync(join(tmpdir(), "psytogen-add-command-"));
	made.push(dir);
	newProject(dir, {
		name: "demo",
		mapper: "link:/m",
		flow: "link:/f",
		runtime: "link:/r",
		cli: "link:/c",
	});
	for (const name of modules.length === 0 ? ["Order"] : modules) {
		addModule(dir, { name });
		addEntity(dir, { name });
	}
	return dir;
}

function refusal(dir: string, module: string, name: string): unknown {
	try {
		addCommand(dir, { module, name });
	} catch (error) {
		return (error as Error).message;
	}
	return undefined;
}

describe("addCommand", () => {
	test("the first command: the nine files, the service of its name and package.json written, the nine insertions inserted in order, the script by key", () => {
		const dir = project();
		const result = addCommand(dir, { module: "Order", name: "hello" });
		expect(result.written).toEqual([
			`${COMMANDS}/hello.test.ts`,
			`${COMMANDS}/hello.ts`,
			REGISTRY,
			`${SERVICES}/hello.ts`,
			...PROVIDER,
			"package.json",
		]);
		expect(result.skipped).toEqual([]);
		expect(result.insertions.map((i) => [i.file, i.anchor, i.outcome])).toEqual(
			[
				["backend/psytogen.ts", "modulePaths", "inserted"],
				["backend/psytogen.ts", "modulePaths", "inserted"],
				[RUNNER, "registry-imports", "inserted"],
				[RUNNER, "registries", "inserted"],
				[REGISTRY, "command-imports", "inserted"],
				[REGISTRY, "command-entries", "inserted"],
				["CLAUDE.md", "runtime", "inserted"],
			],
		);
		expect(result.byHand).toEqual([]);
		expect(JSON.parse(read(dir, "package.json")).scripts.command).toBe(
			COMMAND_SCRIPT,
		);
		const declaration = read(dir, "backend/psytogen.ts");
		expect(declaration).toContain(
			`\t"${COMMAND_TYPES}",\n\t"${COMMAND_RUNNER}",\n\t// psytogen:modulePaths\n`,
		);
		expect(declaration).toContain(
			"export const unmanaged = {\n\tmodules: [\n\t\t// psytogen:unmanaged\n\t],\n\tfiles: [],\n};\n",
		);
		const briefing = read(dir, "CLAUDE.md");
		const bullet = `${commandBullet().join("\n")}\n`;
		expect(briefing.split(bullet)).toHaveLength(2);
		expect(briefing).toContain(`${bullet}<!-- psytogen:runtime -->\n`);
	});

	test("the files written are byte-equal to the fixture's four; the two modules' other five equal their templates", () => {
		const dir = project();
		addCommand(dir, { module: "Order", name: "hello" });
		const expected = fixtureTree(FIXTURE, dir);
		expect(Object.keys(expected)).toEqual([
			`${COMMANDS}/hello.test.ts`,
			`${COMMANDS}/hello.ts`,
			REGISTRY,
			RUNNER,
		]);
		for (const [path, text] of Object.entries(expected)) {
			expect(read(dir, path), path).toBe(text);
		}
		const templates = readTemplates(templateDirectory("command-provider"));
		for (const file of ["command.ts", "module.ts"]) {
			expect(read(dir, `${COMMAND_TYPES}/${file}`), file).toBe(
				templates[`command/${file}`],
			);
		}
		for (const file of ["commands.test.ts", "module.ts"]) {
			expect(read(dir, `${COMMAND_RUNNER}/${file}`), file).toBe(
				templates[`command-runner/${file}`],
			);
		}
		expect(read(dir, `${COMMAND_RUNNER}/main.ts`)).toBe(
			templates["command-runner/auth/main.ts"],
		);
		expect(existsSync(join(dir, ...COMMAND_RUNNER.split("/"), "auth"))).toBe(
			false,
		);
	});

	test("a project written --no-auth: the runner's main.ts the form reading no user, which refuses --as, and nothing of Auth imported", () => {
		const dir = mkdtempSync(join(tmpdir(), "psytogen-add-command-"));
		made.push(dir);
		newProject(dir, {
			name: "demo",
			mapper: "link:/m",
			flow: "link:/f",
			runtime: "link:/r",
			cli: "link:/c",
			auth: false,
		});
		addModule(dir, { name: "Order" });
		addEntity(dir, { name: "Order" });
		addCommand(dir, { module: "Order", name: "hello" });
		const templates = readTemplates(templateDirectory("command-provider"));
		const main = read(dir, `${COMMAND_RUNNER}/main.ts`);
		expect(main).toBe(templates["command-runner/main.ts"]);
		expect(main).not.toContain("Auth");
		expect(templates["command-runner/auth/main.ts"]).toContain(
			'import { callerStatement, userOf } from "../../modules/Auth/repository.ts";',
		);
	});

	test("--offers list: the command offers the service under its alias, as its own caller through perform and runService; its test the offer's; its entry and runner as any command's", () => {
		const dir = project();
		addService(dir, { module: "Order", name: "list" });
		const result = addCommand(dir, {
			module: "Order",
			name: "listed",
			offers: "list",
		});
		expect(result.written).toEqual([
			REGISTRY,
			`${COMMANDS}/listed.test.ts`,
			`${COMMANDS}/listed.ts`,
			...PROVIDER,
			"package.json",
		]);
		const command = read(dir, `${COMMANDS}/listed.ts`);
		expect(command).toContain(
			'import { list as orderList } from "../services/list.ts";\n',
		);
		expect(command).toContain(
			'export const command: Command = {\n\tname: "order.listed",\n\trun: (io) =>\n\t\tperform(io, orderList, (input, calling, store) =>\n\t\t\trunService(orderList, input, calling, store),\n\t\t),\n};\n',
		);
		expect(read(dir, `${COMMANDS}/listed.test.ts`)).toContain(
			'import { command } from "./listed.ts";\n',
		);
	});

	test("--offers naming no service of the module, or on a project without the offers: refused, naming what is missing, nothing written", () => {
		const dir = project();
		const before = tree(dir);
		expect(() =>
			addCommand(dir, { module: "Order", name: "listed", offers: "list" }),
		).toThrow(
			"--offers list names no service of Order: no backend/src/modules/Order/services/list.ts (add it with psytogen add service Order.list)",
		);
		expect(tree(dir)).toEqual(before);
		addService(dir, { module: "Order", name: "list" });
		rmSync(join(dir, "backend/src/providers/offers/offers.ts"));
		const without = tree(dir);
		expect(() =>
			addCommand(dir, { module: "Order", name: "listed", offers: "list" }),
		).toThrow(
			"add surface is refused, nothing written: backend/src/providers/offers/offers.ts is absent",
		);
		expect(tree(dir)).toEqual(without);
		expect(() => addCommand(dir, { module: "Order", name: "hello" })).toThrow(
			"add surface is refused, nothing written: backend/src/providers/offers/offers.ts is absent",
		);
		expect(tree(dir)).toEqual(without);
		expect(() =>
			addCommand(dir, { module: "Order", name: "listed", offers: "List" }),
		).toThrow('the service name "List"');
	});

	test("a repeat writes nothing: nine skipped, every insertion present, no byte changed", () => {
		const dir = project();
		addCommand(dir, { module: "Order", name: "hello" });
		const before = tree(dir);
		const again = addCommand(dir, { module: "Order", name: "hello" });
		expect(again.written).toEqual([]);
		expect(again.skipped).toEqual([
			`${COMMANDS}/hello.test.ts`,
			`${COMMANDS}/hello.ts`,
			REGISTRY,
			...PROVIDER,
		]);
		expect(new Set(again.insertions.map((i) => i.outcome))).toEqual(
			new Set(["present"]),
		);
		expect(again.byHand).toEqual([]);
		expect(tree(dir)).toEqual(before);
	});

	test("a second command in the module: its two files; its import and entry by sort among the first's; the runner, backend/psytogen.ts, the briefing, package.json and module.ts untouched", () => {
		const dir = project();
		addCommand(dir, { module: "Order", name: "hello" });
		const untouched = [
			RUNNER,
			"backend/psytogen.ts",
			"CLAUDE.md",
			"package.json",
			MODULE,
		];
		const before = untouched.map((path) => read(dir, path));
		const result = addCommand(dir, { module: "Order", name: "bye" });
		expect(result.written).toEqual([
			`${COMMANDS}/bye.test.ts`,
			`${COMMANDS}/bye.ts`,
			`${SERVICES}/bye.ts`,
		]);
		expect(read(dir, REGISTRY)).toContain(
			[
				'import { command as byeCommand } from "./bye.ts";',
				'import { command as helloCommand } from "./hello.ts";',
				"// psytogen:command-imports",
				"",
				"export const COMMANDS: readonly Command[] = [",
				"\tbyeCommand,",
				"\thelloCommand,",
				"\t// psytogen:command-entries",
				"];",
			].join("\n"),
		);
		expect(untouched.map((path) => read(dir, path))).toEqual(before);
	});

	test("a command in a second module: the runner gains its registry's import by sort and its spread after the first's; the two modules' six files skipped", () => {
		const dir = project();
		addCommand(dir, { module: "Order", name: "hello" });
		addModule(dir, { name: "Billing" });
		addEntity(dir, { name: "Billing" });
		const result = addCommand(dir, { module: "Billing", name: "close" });
		expect(result.skipped).toEqual(PROVIDER);
		expect(result.written).toEqual([
			"backend/src/modules/Billing/commands/close.test.ts",
			"backend/src/modules/Billing/commands/close.ts",
			"backend/src/modules/Billing/commands/index.ts",
			"backend/src/modules/Billing/services/close.ts",
		]);
		const runner = read(dir, RUNNER);
		expect(runner).toContain(
			[
				'import { COMMANDS as billingCommands } from "../../modules/Billing/commands/index.ts";',
				'import { COMMANDS as orderCommands } from "../../modules/Order/commands/index.ts";',
				'import type { Command } from "../../providers/command/command.ts";',
				"// psytogen:registry-imports",
			].join("\n"),
		);
		expect(runner).toContain(
			"\t...orderCommands,\n\t...billingCommands,\n\t// psytogen:registries\n",
		);
	});

	test("a package.json holding command in another text is left alone, its line by hand", () => {
		const dir = project();
		const text = read(dir, "package.json").replace(
			'"psytogen": "psytogen"',
			'"psytogen": "psytogen",\n\t\t"command": "node other.ts"',
		);
		write(dir, "package.json", text);
		const result = addCommand(dir, { module: "Order", name: "hello" });
		expect(read(dir, "package.json")).toBe(text);
		expect(result.written).not.toContain("package.json");
		expect(result.byHand).toEqual([
			'add by hand to package.json (scripts): "command": "node backend/src/wiring/command-runner/main.ts"',
		]);
	});

	test("a package.json kept in CRLF gets the script, every line CRLF", () => {
		const dir = project();
		write(
			dir,
			"package.json",
			read(dir, "package.json").split("\n").join("\r\n"),
		);
		addCommand(dir, { module: "Order", name: "hello" });
		const text = read(dir, "package.json");
		expect(text).toContain(`\t\t"command": "${COMMAND_SCRIPT}"\r\n`);
		expect(text.replaceAll("\r\n", "")).not.toContain("\n");
		expect(text.endsWith("}\r\n")).toBe(true);
	});

	test("a briefing without the anchor: the bullet's insertion absent, everything else written", () => {
		const dir = project();
		write(dir, "CLAUDE.md", "# demo\n");
		const result = addCommand(dir, { module: "Order", name: "hello" });
		expect(result.insertions.map((i) => i.outcome)).toEqual([
			...Array(6).fill("inserted"),
			"absent",
		]);
		expect(result.insertions.at(-1)?.file).toBe("CLAUDE.md");
		expect(read(dir, "CLAUDE.md")).toBe("# demo\n");
		expect(existsSync(join(dir, ...RUNNER.split("/")))).toBe(true);
	});

	test.each([
		["with no --offers, a service of its name", undefined],
		["offering list", "list"],
	])(
		"the longest names, a module of 16 and a command of 32, %s: every line holding a name within 80 columns, a tab two, but the single-specifier imports, which Biome never breaks; the bullet's lines within 100",
		(_, offers) => {
			const module = "Abcdefghijklmnop";
			const name = "a".repeat(32);
			const service = offers ?? name;
			const dir = project(module);
			if (offers !== undefined) addService(dir, { module, name: offers });
			addCommand(dir, { module, name, offers });
			const imports = [
				`import { command as ${name}Command } from "./${name}.ts";`,
				`import { COMMANDS as abcdefghijklmnopCommands } from "../../modules/${module}/commands/index.ts";`,
				`import { ${service} as ${serviceAlias(module, service)} } from "../services/${service}.ts";`,
			];
			const paths = [
				...Object.keys(commandFiles(module, name, { service }, "auth")),
				`backend/src/modules/${module}/module.ts`,
				"backend/psytogen.ts",
			];
			let held = 0;
			for (const path of paths) {
				for (const line of read(dir, path).split("\n")) {
					if (!line.includes(name) && !/[Aa]bcdefghijklmnop/.test(line))
						continue;
					held++;
					if (imports.includes(line)) continue;
					expect(
						line.replaceAll("\t", " ".repeat(TAB_WIDTH)).length,
						`${path}: ${line}`,
					).toBeLessThanOrEqual(LINE_WIDTH);
				}
			}
			expect(held).toBeGreaterThan(imports.length);
			for (const line of commandBullet()) {
				expect(line.length, line).toBeLessThanOrEqual(100);
			}
		},
	);
});

describe("addCommand refuses, writing nothing", () => {
	const cases: [string, (dir: string) => void, string, string, string][] = [
		[
			"a refused module name",
			() => {},
			"order",
			"hello",
			'the module name "order" must start with an upper-case letter and hold only letters and digits',
		],
		[
			"a command name refused by its pattern",
			() => {},
			"Order",
			"Hello",
			'the command name "Hello" must start with a lower-case letter and hold only letters and digits',
		],
		[
			"a command name of 33 characters",
			() => {},
			"Order",
			"a".repeat(33),
			`the command name "${"a".repeat(33)}" is longer than 32 characters`,
		],
		[
			"the command name index",
			() => {},
			"Order",
			"index",
			'the command name "index" is refused: its file would be the module\'s registry, commands/index.ts',
		],
		[
			"no backend/psytogen.ts",
			(dir) => rmSync(join(dir, "backend", "psytogen.ts")),
			"Order",
			"hello",
			"add surface needs backend/psytogen.ts under the root, as psytogen new writes it",
		],
		[
			"a module not added",
			() => {},
			"Billing",
			"hello",
			'the module "Billing" is not in this project: no backend/src/modules/Billing/module.ts (add it with psytogen add module Billing)',
		],
		[
			"package.json absent",
			(dir) => rmSync(join(dir, "package.json")),
			"Order",
			"hello",
			"add surface needs package.json under the root, as psytogen new writes it, to write its script",
		],
		[
			"package.json not JSON",
			(dir) => write(dir, "package.json", "{\n"),
			"Order",
			"hello",
			"add surface cannot write its script: package.json is not JSON",
		],
		[
			"commands/hello.ts there, its registry not listing it",
			(dir) => {
				mkdirSync(join(dir, ...COMMANDS.split("/")), { recursive: true });
				write(dir, `${COMMANDS}/hello.ts`, "export {};\n");
			},
			"Order",
			"hello",
			`the command "hello" is refused: ${COMMANDS}/hello.ts is already there and ${REGISTRY} does not list it`,
		],
		[
			"backend/psytogen.ts without // psytogen:modulePaths",
			(dir) =>
				write(
					dir,
					"backend/psytogen.ts",
					read(dir, "backend/psytogen.ts").replace(
						"\t// psytogen:modulePaths\n",
						"",
					),
				),
			"Order",
			"hello",
			"add surface is refused, nothing written: backend/psytogen.ts holds no single // psytogen:modulePaths",
		],
		[
			"commands/index.ts without its two anchors (one line naming both)",
			(dir) => {
				addCommand(dir, { module: "Order", name: "bye" });
				write(
					dir,
					REGISTRY,
					read(dir, REGISTRY)
						.replace("// psytogen:command-imports\n", "")
						.replace("\t// psytogen:command-entries\n", ""),
				);
			},
			"Order",
			"hello",
			`add surface is refused, nothing written: ${REGISTRY} holds no single // psytogen:command-imports; ${REGISTRY} holds no single // psytogen:command-entries`,
		],
		[
			"the runner's commands.ts without its two anchors",
			(dir) => {
				addCommand(dir, { module: "Order", name: "bye" });
				write(
					dir,
					RUNNER,
					read(dir, RUNNER)
						.replace("// psytogen:registry-imports\n", "")
						.replace("\t// psytogen:registries\n", ""),
				);
			},
			"Order",
			"hello",
			`add surface is refused, nothing written: ${RUNNER} holds no single // psytogen:registry-imports; ${RUNNER} holds no single // psytogen:registries`,
		],
	];
	test.each(cases)(
		"%s: its exact line, the tree equal before and after",
		(_, plant, module, name, line) => {
			const dir = project();
			plant(dir);
			const before = tree(dir);
			expect(refusal(dir, module, name)).toBe(line);
			expect(tree(dir)).toEqual(before);
		},
	);
});

describe("addCommand: the module's name where the project's formatter runs", () => {
	test("formatted: a command of a module of 25 is written; where no formatter runs, refused naming the install; a command name of 33 refused either way", () => {
		const module = "AVeryLongModuleNameIndeed";
		const dir = project("Order");
		addModule(dir, { name: module, formatted: true });
		addEntity(dir, { name: module, formatted: true });
		expect(refusal(dir, module, "hello")).toBe(
			`the module name "${module}" is longer than 16 characters: its entity's decide.ts would pass the project's 80 columns, which its lint refuses; run pnpm install first and the name is taken`,
		);
		expect(() =>
			addCommand(dir, { module, name: "a".repeat(33), formatted: true }),
		).toThrow(
			`the command name "${"a".repeat(33)}" is longer than 32 characters`,
		);
		const result = addCommand(dir, { module, name: "hello", formatted: true });
		expect(result.written).toContain(
			`backend/src/modules/${module}/commands/hello.ts`,
		);
	});
});
