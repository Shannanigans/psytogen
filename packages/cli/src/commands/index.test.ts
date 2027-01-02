import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, test, vi } from "vitest";
import { run } from "../run.js";
import { ADD_USAGE, COMMANDS } from "./index.js";
import {
	GLOBAL_OPTIONS,
	inWords,
	OPTION_NAMES,
	refuseForeign,
	UsageError,
} from "./parse.js";

vi.setConfig({ testTimeout: 30_000 });

type GuardOption = {
	name: string;
	flag?: true;
};

const OPTIONS: readonly GuardOption[] = [
	{ name: "service" },
	{ name: "include" },
	{ name: "external" },
	{ name: "reader" },
	{ name: "format" },
	{ name: "out" },
	{ name: "around" },
	{ name: "database" },
	{ name: "port" },
	{ name: "against" },
	{ name: "reason" },
	{ name: "since" },
	{ name: "until" },
	{ name: "adapter" },
	{ name: "seq" },
	{ name: "credits" },
	{ name: "by" },
	{ name: "dir" },
	{ name: "psytogen" },
	{ name: "no-auth", flag: true },
	{ name: "no-server", flag: true },
	{ name: "client" },
	{ name: "base" },
	{ name: "harness" },
	{ name: "target" },
	{ name: "binding" },
	{ name: "kind" },
	{ name: "method" },
	{ name: "path" },
	{ name: "access" },
	{ name: "offers" },
	{ name: "flow" },
	{ name: "stream", flag: true },
	{ name: "start-only", flag: true },
	{ name: "on" },
	{ name: "model" },
	{ name: "dims" },
	{ name: "read" },
	{ name: "write" },
	{ name: "from" },
	{ name: "kept" },
	{ name: "tables" },
	{ name: "reaches" },
	{ name: "delivers", flag: true },
	{ name: "receives" },
	{ name: "mcp" },
	{ name: "reads" },
	{ name: "tools" },
	{ name: "streams" },
	{ name: "render" },
	{ name: "policy" },
	{ name: "change" },
	{ name: "accept", flag: true },
	{ name: "accept-run" },
	{ name: "before" },
	{ name: "to" },
	{ name: "apply", flag: true },
	{ name: "every", flag: true },
	{ name: "leave-waiting" },
	{ name: "safe-change" },
	{ name: "stay-paused" },
	{ name: "why-failed", flag: true },
	{ name: "mark-undone", flag: true },
	{ name: "keep", flag: true },
	{ name: "help", flag: true },
	{ name: "all", flag: true },
	{ name: "version", flag: true },
];

type Head = { words: readonly string[]; positionals: readonly string[] };

const HEADS: readonly Head[] = [
	{ words: ["check"], positionals: [] },
	{ words: ["map"], positionals: [] },
	{ words: ["diff"], positionals: ["HEAD~1", "HEAD"] },
	{ words: ["drift"], positionals: [] },
	{ words: ["trace"], positionals: ["Orders.place:1"] },
	{ words: ["history"], positionals: ["Orders.place:1"] },
	{ words: ["versions"], positionals: [] },
	{ words: ["end"], positionals: ["Orders.place:1"] },
	{ words: ["resume"], positionals: ["Orders.place:1"] },
	{ words: ["migrate"], positionals: ["Orders.place:1"] },
	{ words: ["backfill"], positionals: [] },
	{ words: ["refold"], positionals: [] },
	{ words: ["reprice"], positionals: [] },
	{ words: ["plan"], positionals: [] },
	{ words: ["eval"], positionals: ["Orders.place:start"] },
	{ words: ["view"], positionals: [] },
	{ words: ["board"], positionals: [] },
	{ words: ["new"], positionals: ["shop"] },
	...(
		[
			["module", "Orders"],
			["entity", "Orders"],
			["service", "Orders.list"],
			["gateway", "Orders.rates"],
			["surface", "Orders.list"],
			["client", "web"],
			["page", "home"],
			["ways-of-working", undefined],
			["flow", "Orders.place"],
			["eval", "Orders.place"],
			["migration", "Orders.place"],
			["read-model", "Orders.totals"],
			["seo", "Orders"],
			["agent", undefined],
			["corpus", "Docs"],
			["agent-type", "Orders.triage"],
			["provisioning", undefined],
			["files", undefined],
			["policies", undefined],
			["gdpr", undefined],
			["backup", undefined],
			["deploy", undefined],
			["table", "Orders.note"],
			["port", "Orders.payments"],
			["adapter", "Orders.payments.card"],
			["template", "Orders.welcome"],
		] as const
	).map(
		([kind, name]): Head => ({
			words: ["add", kind],
			positionals: name === undefined ? [] : [name],
		}),
	),
];

function given(option: GuardOption, value: string): string[] {
	return option.flag === true
		? [`--${option.name}`]
		: [`--${option.name}`, value];
}

async function outcomeOf(argv: string[]): Promise<{
	code: number;
	stderr: string;
	ran: string[];
	handed: unknown[];
}> {
	const cwd = mkdtempSync(join(tmpdir(), "psytogen-parse-guard-"));
	const ran: string[] = [];
	const handed: unknown[] = [];
	const spies = COMMANDS.map((entry) =>
		vi.spyOn(entry, "run").mockImplementation((parsed) => {
			ran.push(entry.name);
			handed.push(parsed);
			return 7;
		}),
	);
	let stderr = "";
	try {
		const code = await run(argv, {
			stdout: { write: () => undefined },
			stderr: { write: (text: string) => (stderr += text) },
			cwd,
			env: {},
		});
		return { code, stderr, ran, handed };
	} finally {
		for (const spy of spies) spy.mockRestore();
		rmSync(cwd, { recursive: true, force: true });
	}
}

const refusalOf = async (argv: string[]): Promise<string> =>
	(await outcomeOf(argv)).stderr;

const wordsOf = (name: string): string[] => name.split(".");

describe("the registry's records", () => {
	test("each record's name is unique", () => {
		const names = COMMANDS.map((entry) => entry.name);
		expect(new Set(names).size).toBe(names.length);
	});

	test("the records with a usage are diff, trace, history, end, resume, migrate, eval, new and the add forms; each is quoted by the refusal of its words typed alone, or, for add ways-of-working, add agent, add provisioning, add files, add policies, add gdpr and add deploy, whose words alone refuse no usage, by add's", async () => {
		const quoting = COMMANDS.filter((entry) => entry.usage !== undefined);
		expect(quoting.map((entry) => entry.name)).toEqual([
			"diff",
			"trace",
			"history",
			"end",
			"resume",
			"migrate",
			"eval",
			"new",
			...COMMANDS.filter((entry) => entry.name.startsWith("add.")).map(
				(entry) => entry.name,
			),
		]);
		const add = await refusalOf(["add"]);
		const ownRefusal: string[] = [];
		for (const entry of quoting) {
			const usage = entry.usage as string;
			const own = await refusalOf(wordsOf(entry.name));
			if (own.includes(usage)) ownRefusal.push(entry.name);
			else expect(add, entry.name).toContain(usage);
		}
		expect(
			quoting
				.map((entry) => entry.name)
				.filter((name) => !ownRefusal.includes(name)),
		).toEqual([
			"add.ways-of-working",
			"add.agent",
			"add.provisioning",
			"add.files",
			"add.policies",
			"add.gdpr",
			"add.backup",
			"add.deploy",
		]);
	});

	test("ADD_USAGE is the add records' usages joined by ' | ', in the line's order, and quoted whole by add's refusals", async () => {
		const adds = COMMANDS.filter((entry) => entry.name.startsWith("add."));
		expect(ADD_USAGE.split(" | ").sort()).toEqual(
			adds.map((entry) => entry.usage).sort(),
		);
		expect(ADD_USAGE).toBe(
			"psytogen add module <Name> [root] | psytogen add entity <Module> [root] | psytogen add service <Module>.<name> [--access role:<name>] [--stream] [root] | psytogen add gateway <Module>.<name> --reaches <system> [options] [root] | psytogen add surface <Module>.<name> --binding <binding> [options] [root] | psytogen add client <name> --kind <form> --base </p> [root] | psytogen add ways-of-working [root] | psytogen add page <name> --path </p> [--client <name>] [--reads <Entity>] [--tools <name>] [--streams <Module>.<flow>] [--policy <name>] [--render server|client|static] [--access <access>] [root] | psytogen add flow <Module>.<name> [--start-only] [--on <kind>] [root] | psytogen add eval <Module>.<flow> [root] | psytogen add migration <Module>.<flow> --from <version> [root] | psytogen add read-model <Module>.<name> --from <Entity> --kept inline|after|on-read|snapshot [--tables <t>] [root] | psytogen add seo <Module> [root] | psytogen add agent [--access signed-in|role:<name>] [root] | psytogen add corpus <Module> --read <form> --write <form> [--dims <n>] [root] | psytogen add agent-type <Module>.<name> [--model <name>] [root] | psytogen add provisioning [root] | psytogen add files [root] | psytogen add policies [root] | psytogen add gdpr [root] | psytogen add backup [root] | psytogen add deploy --target <provider> [root] | psytogen add table <Module>.<name> [root] | psytogen add port <Module>.<name> [root] | psytogen add adapter <Module>.<port>.<name> [root] | psytogen add template <Module>.<name> [root]",
		);
		expect(await refusalOf(["add"])).toBe(
			`psytogen: add needs a kind: ${ADD_USAGE}\n`,
		);
		expect(await refusalOf(["add", "bogus"])).toBe(
			`psytogen: unknown kind "bogus"; ${ADD_USAGE}\n`,
		);
	});
});

const FOREIGN =
	/^psytogen: --([a-z-]+) does not apply to ([a-z -]+); it applies to (.+)\n$/;

describe("an option a command does not take", () => {
	test("the option table is every record's options and --help, --all and --version: each option a record lists is in the table, once in its list, and each of the table but those three is listed by some record", () => {
		expect(OPTIONS.map((option) => option.name)).toEqual(OPTION_NAMES);
		const listed = new Set<string>();
		for (const entry of COMMANDS) {
			expect(new Set(entry.options).size, entry.name).toBe(
				entry.options.length,
			);
			for (const option of entry.options) {
				expect(OPTION_NAMES as readonly string[], entry.name).toContain(option);
				listed.add(option);
			}
		}
		expect(
			OPTION_NAMES.filter(
				(option) => !(GLOBAL_OPTIONS as readonly string[]).includes(option),
			),
		).toEqual(OPTION_NAMES.filter((option) => listed.has(option)));
		expect(GLOBAL_OPTIONS.every((option) => !listed.has(option))).toBe(true);
	});

	test("names are joined as a sentence lists them: one alone, two by 'and', more by ', ' and a last 'and'", () => {
		expect(inWords([])).toBe("");
		expect(inWords(["diff"])).toBe("diff");
		expect(inWords(["add surface", "add client"])).toBe(
			"add surface and add client",
		);
		expect(inWords(["check", "map", "diff", "trace", "versions"])).toBe(
			"check, map, diff, trace and versions",
		);
	});

	test("the sentence names the option, the command as typed and every command whose record lists the option, in the registry's order: one, two and many", async () => {
		expect(await refusalOf(["check", "--around", "x"])).toBe(
			"psytogen: --around does not apply to check; it applies to map\n",
		);
		expect(await refusalOf(["trace", "a:1", "--kind", "spa"])).toBe(
			"psytogen: --kind does not apply to trace; it applies to new, add surface and add client\n",
		);
		expect(await refusalOf(["new", "shop", "--format", "json"])).toBe(
			"psytogen: --format does not apply to new; it applies to check, map, diff, drift, trace, versions, resume, migrate, refold, reprice and plan\n",
		);
		expect(
			await refusalOf(["add", "flow", "Orders.place", "--database", "x"]),
		).toBe(
			"psytogen: --database does not apply to add flow; it applies to trace, history, versions, end, resume, migrate, backfill, refold, reprice, plan and view\n",
		);
	});

	test("of two options the command does not take, the first typed is named, whatever the command", async () => {
		const first = async (argv: string[]) =>
			FOREIGN.exec(await refusalOf(argv))?.[1];
		expect(
			await first(["trace", "a:1", "--service", "s", "--binding", "b"]),
		).toBe("service");
		expect(
			await first(["trace", "a:1", "--binding", "b", "--service", "s"]),
		).toBe("binding");
		expect(await first(["new", "p", "--service", "s", "--binding", "b"])).toBe(
			"service",
		);
		expect(await first(["new", "p", "--binding", "b", "--service", "s"])).toBe(
			"binding",
		);
		expect(
			await first(["new", "p", "--dir", "d", "--around", "x", "--out", "o"]),
		).toBe("around");
	});

	test("add with no kind, or a kind naming no record, takes no option, and is named add", async () => {
		const says =
			"psytogen: --path does not apply to add; it applies to add surface and add page\n";
		expect(await refusalOf(["add", "--path", "/p"])).toBe(says);
		expect(await refusalOf(["add", "bogus", "--path", "/p"])).toBe(says);
	});

	test("an option is refused before any of the command's arguments is read", async () => {
		expect(await refusalOf(["diff", "--around", "x"])).toBe(
			"psytogen: --around does not apply to diff; it applies to map\n",
		);
		expect(await refusalOf(["add", "module", "--psytogen", "x"])).toBe(
			"psytogen: --psytogen does not apply to add module; it applies to drift and new\n",
		);
	});

	test("every record, given each option of the table but --help, --all and --version alone, refuses it by the rule exactly when its options do not list it", async () => {
		for (const entry of COMMANDS) {
			const head = HEADS.find((h) => h.words.join(".") === entry.name);
			if (head === undefined) throw new Error(`no head for ${entry.name}`);
			const typed = [...head.words, ...head.positionals];
			for (const option of OPTIONS) {
				if ((GLOBAL_OPTIONS as readonly string[]).includes(option.name))
					continue;
				const stderr = await refusalOf([...typed, ...given(option, "v")]);
				const what = `${entry.name} --${option.name}`;
				if ((entry.options as readonly string[]).includes(option.name)) {
					expect(FOREIGN.test(stderr), what).toBe(false);
					continue;
				}
				const takers = COMMANDS.filter((other) =>
					(other.options as readonly string[]).includes(option.name),
				).map((other) => wordsOf(other.name).join(" "));
				expect(stderr, what).toBe(
					`psytogen: --${option.name} does not apply to ${wordsOf(entry.name).join(" ")}; it applies to ${inWords(takers)}\n`,
				);
			}
		}
	});

	test("every record runs its own runner on its words and what it needs, and refuses two positionals more, exit 2, running nothing", async () => {
		const needs: Record<string, string[]> = {
			end: ["--reason", "wrong order"],
			new: ["--psytogen", "releases/0.1.0"],
			"add.surface": ["--binding", "trpc"],
			"add.client": ["--kind", "spa", "--base", "/"],
			"add.page": ["--path", "/"],
			"add.migration": ["--from", "1"],
			"add.read-model": ["--from", "Order", "--kept", "inline"],
			"add.gateway": ["--reaches", "git"],
		};
		for (const entry of COMMANDS) {
			const head = HEADS.find((h) => h.words.join(".") === entry.name);
			if (head === undefined) throw new Error(`no head for ${entry.name}`);
			const typed = [
				...head.words,
				...head.positionals,
				...(needs[entry.name] ?? []),
			];
			const parsed = await outcomeOf(typed);
			expect([parsed.code, parsed.ran], entry.name).toEqual([7, [entry.name]]);
			const more = await outcomeOf([...typed, "a", "b"]);
			expect([more.code, more.ran], entry.name).toEqual([2, []]);
			expect(more.stderr, entry.name).toMatch(/^psytogen: [^\n]+\n$/);
		}
	});

	test("--stream, --start-only, --on and --receives reach their runners as typed: add service's stream, add flow's startOnly, each kind --on names, in order, and the scheme --receives names", async () => {
		const cases: [string[], unknown][] = [
			[
				["add", "service", "Orders.list", "--stream"],
				{ service: expect.objectContaining({ stream: true }) },
			],
			[["add", "flow", "Orders.place", "--start-only"], { startOnly: true }],
			[
				[
					...["add", "flow", "Orders.note", "--on", "OrderPlaced"],
					...["--on", "message_received"],
				],
				{ on: ["OrderPlaced", "message_received"] },
			],
			...(
				[
					[["--receives", "standard"], "standard"],
					[["--receives", "stripe"], "stripe"],
					[["--receives=github"], "github"],
				] as const
			).map(([flags, scheme]): [string[], unknown] => [
				["add", "gateway", "Orders.rates", "--reaches", "git", ...flags],
				{ gateway: expect.objectContaining({ receives: scheme }) },
			]),
		];
		for (const [argv, handed] of cases) {
			expect(await outcomeOf(argv), argv.join(" ")).toMatchObject({
				code: 7,
				handed: [handed],
			});
		}
	});

	test("--receives naming no scheme, or another, is refused, exit 2, running nothing", async () => {
		const gateway = ["add", "gateway", "Orders.rates", "--reaches", "git"];
		for (const [flags, said] of [
			[
				["--receives"],
				"--receives needs a scheme, one of standard, stripe, github",
			],
			[
				["--receives", "--delivers"],
				"--receives needs a scheme, one of standard, stripe, github",
			],
			[
				["--receives=svix"],
				'--receives must be one of standard, stripe, github, got "svix"',
			],
		] as const) {
			expect(await outcomeOf([...gateway, ...flags])).toMatchObject({
				code: 2,
				ran: [],
				stderr: `psytogen: ${said}\n`,
			});
		}
	});

	test("refuseForeign: nothing for options the command lists; else the first typed it does not list, by the records given", () => {
		const records = [
			{ name: "one", options: ["a"] },
			{ name: "two.x", options: ["a", "b"] },
		];
		expect(() => refuseForeign(["a"], "one", ["a"], records)).not.toThrow();
		expect(() => refuseForeign(["a", "b"], "one", ["a"], records)).toThrow(
			new UsageError("--b does not apply to one; it applies to two x"),
		);
		expect(() => refuseForeign(["b", "a"], "zero", [], records)).toThrow(
			new UsageError("--b does not apply to zero; it applies to two x"),
		);
		expect(() => refuseForeign(["a", "b"], "zero", [], records)).toThrow(
			new UsageError("--a does not apply to zero; it applies to one and two x"),
		);
	});
});
