import { existsSync, globSync, readFileSync } from "node:fs";
import { join, relative, sep } from "node:path";
import { placesTree } from "@psytogen/mapper";
import { describe, expect, test } from "vitest";
import { COMMANDS } from "./commands/index.js";
import { REFERENCE_DIRECTORY, referenceText } from "./reference.js";
import { run } from "./run.js";

const REPO = join(import.meta.dirname, "../../..");
const BRIEFING = join(REPO, "CLAUDE.md");

async function psytogen(...argv: string[]) {
	let stdout = "";
	let stderr = "";
	const code = await run(argv, {
		stdout: { write: (text: string) => (stdout += text) },
		stderr: { write: (text: string) => (stderr += text) },
		cwd: REPO,
	});
	return { code, stdout, stderr };
}

const files = (): string[] =>
	globSync("**/*.md", { cwd: REFERENCE_DIRECTORY })
		.map((path) => path.split("\\").join("/"))
		.sort();

const fileText = (path: string): string =>
	readFileSync(join(REFERENCE_DIRECTORY, path), "utf8");

const TOPICS = files()
	.filter((path) => path.startsWith("topics/"))
	.map((path) => path.slice("topics/".length, -".md".length));

const fileOf = (name: string) => `commands/${name.split(".").join("-")}.md`;

const SYNOPSES: Record<string, string[]> = {
	check: ["  psytogen check [root] [options]"],
	map: ["  psytogen map [root] [options]"],
	diff: ["  psytogen diff <ref-a> <ref-b> [root] [options]"],
	drift: ["  psytogen drift [root] [options]"],
	trace: ["  psytogen trace <flow id> [options]"],
	history: ["  psytogen history <flow id> [options]"],
	versions: [
		"  psytogen versions [root] [--database <url>] [--format text|json]",
	],
	end: ["  psytogen end <flow id> --reason <text> [options]"],
	resume: [
		"  psytogen resume <flow id>|<Module>.<agent type> [--by user:<id>] [options]",
	],
	migrate: [
		"  psytogen migrate <flow id>|<Module>.<flow>|--every",
		"       [--before <step>|--to <seq>] [--apply] [options]",
	],
	backfill: ["  psytogen backfill [--database <url>]"],
	refold: ["  psytogen refold [--apply] [--database <url>]"],
	reprice: ["  psytogen reprice [<flow id>] [options]"],
	plan: ["  psytogen plan [root] [--database <url>] [options]"],
	eval: [
		"  psytogen eval <Module>.<eval>[/<case>][:<point>] [--change <name>]",
		"       [--accept] [root]",
	],
	view: ["  psytogen view [root] [--port <n>] [--against <ref>] [options]"],
	board: ["  psytogen board [root]"],
	new: ["  psytogen new <name> [options]"],
	"add.module": ["  psytogen add module <Name> [root]"],
	"add.entity": ["  psytogen add entity <Module> [root]"],
	"add.service": [
		"  psytogen add service <Module>.<name> [--access role:<name>] [--stream] [root]",
	],
	"add.gateway": [
		"  psytogen add gateway <Module>.<name> --reaches <system> [options] [root]",
	],
	"add.surface": [
		"  psytogen add surface <Module>.<name> --binding <binding> [options] [root]",
	],
	"add.client": [
		"  psytogen add client <name> --kind <form> --base </p> [root]",
	],
	"add.page": [
		"  psytogen add page <name> --path </p> [--client <name>] [--reads <Entity>]",
		"      [--tools <name>] [--streams <M>.<flow>] [--render <r>] [options] [root]",
	],
	"add.ways-of-working": ["  psytogen add ways-of-working [root]"],
	"add.flow": [
		"  psytogen add flow <Module>.<name> [--start-only] [--on <kind>] [root]",
	],
	"add.eval": ["  psytogen add eval <Module>.<flow> [root]"],
	"add.migration": [
		"  psytogen add migration <Module>.<flow> --from <version> [root]",
	],
	"add.read-model": [
		"  psytogen add read-model <Module>.<name> --from <Entity>",
		"      --kept inline|after|on-read|snapshot [--tables <t>] [root]",
	],
	"add.seo": ["  psytogen add seo <Module> [root]"],
	"add.agent": ["  psytogen add agent [--access signed-in|role:<name>] [root]"],
	"add.corpus": [
		"  psytogen add corpus <Module> --read <form> --write <form> [--dims <n>] [root]",
	],
	"add.agent-type": [
		"  psytogen add agent-type <Module>.<name> [--model <name>] [root]",
	],
	"add.provisioning": ["  psytogen add provisioning [root]"],
	"add.files": ["  psytogen add files [root]"],
	"add.policies": ["  psytogen add policies [root]"],
	"add.gdpr": ["  psytogen add gdpr [root]"],
	"add.backup": ["  psytogen add backup [root]"],
	"add.deploy": ["  psytogen add deploy --target <provider> [root]"],
	"add.table": ["  psytogen add table <Module>.<name> [root]"],
	"add.port": ["  psytogen add port <Module>.<name> [root]"],
	"add.adapter": ["  psytogen add adapter <Module>.<port>.<name> [root]"],
	"add.template": ["  psytogen add template <Module>.<name> [root]"],
};

const entryLines = (entry: (typeof COMMANDS)[number]): string[] => [
	...(SYNOPSES[entry.name] ?? []),
	`      ${entry.summary}`,
];

const isAdd = (entry: (typeof COMMANDS)[number]) =>
	entry.name.startsWith("add.");

const ADD_ENTRY = [
	"  psytogen add <kind> [options] [root]",
	"      add to a project; psytogen add --help prints each kind's usage, of:",
];

const runtimeOf = (briefing: string): string => {
	const lines = briefing.split("\n");
	const start = lines.indexOf("## Runtime");
	return lines.slice(start, lines.indexOf("---", start)).join("\n");
};

describe("the reference's files", () => {
	test("the files are the package's reference/, beside src/ and dist/, and one that cannot be read is one line naming it", () => {
		expect(REFERENCE_DIRECTORY).toBe(
			join(import.meta.dirname, "../reference/"),
		);
		const missing = join(REFERENCE_DIRECTORY, "commands/none.md");
		expect(() => referenceText("commands/none.md")).toThrow(
			new Error(
				`the reference cannot be read: ${missing} is missing or unreadable`,
			),
		);
	});

	test("every registry name has its command file, its . written -, and every command file is a registry name", () => {
		expect(files().filter((path) => path.startsWith("commands/"))).toEqual(
			COMMANDS.map(
				(entry) => `commands/${entry.name.split(".").join("-")}.md`,
			).sort(),
		);
	});

	test("README.md's opening list and its Commands name every registry entry, in the registry's order, and its Topics link every topic", () => {
		const readme = fileText("README.md");
		const names = COMMANDS.map((entry) => entry.name.replace(".", " "));
		const list =
			/^`pnpm psytogen <command>` — the built `psytogen` binary \(([\s\S]*?);$/m.exec(
				readme,
			)?.[1] ?? "";
		expect(
			[...list.matchAll(/`([^`]+)`/g)].map(
				([, form]) =>
					/^(?:add )?[a-z-]+/.exec((form ?? "").replace(/\s+/g, " "))?.[0],
			),
		).toEqual(names);
		const linked = (directory: string) =>
			[...readme.matchAll(/^- \[[^\]]+\]\(([^)]+)\)/gm)]
				.map(([, path]) => path ?? "")
				.filter((path) => path.startsWith(directory));
		expect(linked("commands/")).toEqual(
			COMMANDS.map((entry) => fileOf(entry.name)),
		);
		expect(linked("topics/").sort()).toEqual(
			TOPICS.map((topic) => `topics/${topic}.md`).sort(),
		);
	});

	test("every topic a registry entry names with exists, and check, map and diff name mapping-options and settings", () => {
		for (const entry of COMMANDS) {
			for (const topic of entry.with ?? []) {
				expect(files(), `${entry.name} with ${topic}`).toContain(
					`topics/${topic}.md`,
				);
			}
		}
		expect(
			COMMANDS.filter((entry) => entry.with !== undefined).map((entry) => [
				entry.name,
				entry.with,
			]),
		).toEqual(
			["check", "map", "diff"].map((name) => [
				name,
				["mapping-options", "settings"],
			]),
		);
	});

	test("every psytogen line of the reference, the root's README.md, a generated project's and its deployment guide names a command or a topic there is, and only flags its command's Usage or its topics hold", () => {
		const templates = join(REPO, "packages/generator/templates");
		const texts = [
			...files().map((path) => join(REFERENCE_DIRECTORY, path)),
			join(REPO, "README.md"),
			join(templates, "project/README.md"),
			join(templates, "deploy/deploy/README.md"),
		];
		const names = COMMANDS.map((entry) => entry.name);
		const wrong = texts.flatMap((path) => {
			const text = readFileSync(path, "utf8");
			const typed = [
				...text.replace(/^ *```[\s\S]*?^ *```$/gm, "").matchAll(/`([^`]+)`/g),
				...text.matchAll(/^ *(pnpm psytogen .+)$/gm),
			].flatMap(([, code]) => {
				const line = (code ?? "").replace(/\s+/g, " ").trim();
				const after = /^(?:pnpm )?psytogen ([a-z].*)$/.exec(line)?.[1];
				return after === undefined ? [] : [after];
			});
			return typed.flatMap((line) => {
				const [first = "", second = ""] = line.split(" ");
				if (TOPICS.includes(first) || line.startsWith("add --help")) return [];
				const name = first === "add" ? `add.${second}` : first;
				const entry = COMMANDS.find((each) => each.name === name);
				if (entry === undefined)
					return names.some((n) => n.startsWith(`${first}.`)) && second === ""
						? []
						: [`${relative(REPO, path)}: psytogen ${line}`];
				const known = [
					fileText(fileOf(name)),
					...(entry.with ?? []).map((topic) => fileText(`topics/${topic}.md`)),
				].join("\n");
				return (line.match(/--[a-z][a-z-]*/g) ?? [])
					.filter((flag) => !["--help", "--all"].includes(flag))
					.filter((flag) => !known.includes(flag))
					.map((flag) => `${relative(REPO, path)}: psytogen ${line}: ${flag}`);
			});
		});
		expect(wrong).toEqual([]);
	});

	test("every line of every reference file is within 80 columns unless it holds no space, and no file holds \\r\\n", () => {
		for (const path of files()) {
			const text = fileText(path);
			expect(text.includes("\r\n"), path).toBe(false);
			for (const line of text.split("\n")) {
				if (line.includes(" ")) {
					expect([...line].length, `${path}: ${line}`).toBeLessThanOrEqual(80);
				}
			}
		}
	});

	test("the topic project's Where things live holds the places' tree, as placesTree() prints it", () => {
		const block =
			/^## Where things live\n[\s\S]*?^```text\n([\s\S]*?)\n```$/m.exec(
				fileText("topics/project.md"),
			)?.[1];
		expect(block).toBe(placesTree());
	});
});

test("the vocabulary holds each word once, in alphabetical order, and each entry links to files there are, at least one", () => {
	const entries = fileText("topics/vocabulary.md").split(/^## /m).slice(1);
	const words = entries.map((entry) => entry.split("\n")[0] ?? "");
	expect(words).toEqual(
		[...new Set(words)].sort((a, b) => a.localeCompare(b, "en")),
	);
	for (const [index, entry] of entries.entries()) {
		const links = [...entry.matchAll(/\]\(([^)#]+)[^)]*\)/g)].map(([, path]) =>
			join("topics", path ?? ""),
		);
		expect(links.length, words[index]).toBeGreaterThan(0);
		for (const link of links) expect(files(), words[index]).toContain(link);
	}
});

describe("CLAUDE.md, the briefing", () => {
	test("it is at most 4,000 words and no line of it is longer than 1,200 characters", () => {
		const briefing = readFileSync(BRIEFING, "utf8");
		const words = briefing.split(/\s+/).filter((word) => word !== "");
		expect(words.length, "CLAUDE.md's words").toBeLessThanOrEqual(4000);
		for (const line of briefing.split("\n")) {
			expect(
				[...line].length,
				`CLAUDE.md: ${line.slice(0, 60)}…`,
			).toBeLessThanOrEqual(1200);
		}
	});

	test("its Runtime links each registry entry's command file, and every relative link in it resolves to a file that ships, none under docs/", () => {
		const briefing = readFileSync(BRIEFING, "utf8");
		const runtime = runtimeOf(briefing);
		for (const entry of COMMANDS) {
			const file = `packages/cli/reference/commands/${entry.name.split(".").join("-")}.md`;
			expect(runtime, entry.name).toContain(`](${file})`);
		}
		for (const match of briefing.matchAll(/\]\(([^)\s]+)\)/g)) {
			const target = match[1] ?? "";
			if (/^[a-z]+:/.test(target) || target.startsWith("#")) continue;
			const path = target.split("#")[0] ?? target;
			expect(existsSync(join(REPO, path)), `CLAUDE.md links ${target}`).toBe(
				true,
			);
			expect(
				relative(REPO, join(REPO, path)).split(sep)[0],
				`CLAUDE.md links ${target}`,
			).not.toBe("docs");
		}
	});
});

describe("the help, built from the registry and the files", () => {
	const opening = (): string => {
		const readme = fileText("README.md");
		const start = readme.indexOf("```text\n") + "```text\n".length;
		return readme.slice(start, readme.indexOf("\n```\n", start));
	};
	const HELP_LINE =
		"  psytogen <command|topic> --help  print a command's usage or a topic";
	const ALL_LINE =
		"  psytogen <command> --help --all  print a command's whole reference";
	const VERSION_LINE =
		"  psytogen --version               print the version; in a checkout, its commit";
	const ADD_LINES = [
		"  psytogen add <kind> --help        print an add command's usage",
		"  psytogen add <kind> --help --all  print an add command's whole reference",
	];

	test("psytogen --help and -h: the opening README.md holds, each entry's synopsis and its summary of at most 74 characters indented six spaces in the registry's order, the add commands one entry naming every kind in that order, then Topics: and every topic by name, then how to ask for one and the line for --version; at most 80 lines, each within 80 columns, exit 0", async () => {
		expect(opening().split("\n")).toHaveLength(4);
		expect(opening().endsWith("\n\nUsage:")).toBe(true);
		for (const argv of [["--help"], ["-h"]]) {
			const { code, stdout, stderr } = await psytogen(...argv);
			expect(code).toBe(0);
			expect(stderr).toBe("");
			const lines = stdout.split("\n");
			expect(lines.pop()).toBe("");
			expect(lines.length).toBeLessThanOrEqual(80);
			for (const line of lines) {
				expect([...line].length, line).toBeLessThanOrEqual(80);
			}
			const topicsAt = lines.indexOf("Topics:");
			const first = COMMANDS.findIndex(isAdd);
			const addAt = lines.indexOf(ADD_ENTRY[0] ?? "");
			const kinds = lines
				.slice(addAt + ADD_ENTRY.length, topicsAt - 1)
				.map((line) => {
					expect(line.startsWith("      ")).toBe(true);
					return line.trim();
				})
				.join(" ")
				.split(", ");
			expect(kinds).toEqual(
				COMMANDS.filter(isAdd).map((entry) => entry.name.slice("add.".length)),
			);
			expect(lines.slice(0, addAt)).toEqual([
				...opening().split("\n"),
				...COMMANDS.slice(0, first).flatMap(entryLines),
			]);
			expect(lines.slice(addAt, addAt + ADD_ENTRY.length)).toEqual(ADD_ENTRY);
			expect(lines[topicsAt - 1]).toBe("");
			expect(COMMANDS.slice(first).every(isAdd)).toBe(true);
			const end = lines.indexOf("", topicsAt);
			const named = lines
				.slice(topicsAt + 1, end)
				.map((line) => {
					expect(line.startsWith("  ")).toBe(true);
					return line.trim();
				})
				.join(" ")
				.split(", ");
			expect(named).toEqual(TOPICS);
			expect(lines.slice(end)).toEqual(["", HELP_LINE, ALL_LINE, VERSION_LINE]);
		}
		for (const entry of COMMANDS) {
			expect(entry.summary.trim(), entry.name).toBe(entry.summary);
			expect(entry.summary.length, entry.name).toBeGreaterThan(0);
			expect(entry.summary.length, entry.name).toBeLessThanOrEqual(74);
		}
	});

	test("every command file opens with its title, ## Usage and one text block holding an exit line, then ## Reference; psytogen <command> --help prints the block, a blank line and the line naming --help --all, at most 40 lines and 250 words, exit 0, whatever follows the command's words, and -h the same", async () => {
		for (const entry of COMMANDS) {
			const lines = fileText(fileOf(entry.name)).split("\n");
			const words = entry.name.split(".");
			const end = lines.indexOf("```", 5);
			expect(lines.slice(0, 5), entry.name).toEqual([
				`# \`psytogen ${words.join(" ")}\``,
				"",
				"## Usage",
				"",
				"```text",
			]);
			expect(lines.slice(end, end + 3), entry.name).toEqual([
				"```",
				"",
				"## Reference",
			]);
			const block = lines.slice(5, end);
			expect(
				block.some((line) => /^ {2}exit \d/.test(line)),
				`${entry.name}: a line of exit codes`,
			).toBe(true);
			const page = [
				...block,
				"",
				`psytogen ${words.join(" ")} --help --all prints the whole reference.`,
			];
			expect(page.length, entry.name).toBeLessThanOrEqual(40);
			expect(
				page
					.join("\n")
					.split(/\s+/)
					.filter((word) => word !== "").length,
				entry.name,
			).toBeLessThanOrEqual(250);
			for (const argv of [
				[...words, "--help"],
				[...words, "-h"],
				[...words, "a", "b", "--help"],
			]) {
				expect(await psytogen(...argv), argv.join(" ")).toEqual({
					code: 0,
					stdout: `${page.join("\n")}\n`,
					stderr: "",
				});
			}
		}
	});

	test("psytogen <command> --help --all, for each registry entry: its file, then the topics its entry names, nothing else, exit 0; whatever follows the command's words, and -h the same", async () => {
		for (const entry of COMMANDS) {
			const expected = [
				fileOf(entry.name),
				...(entry.with ?? []).map((topic) => `topics/${topic}.md`),
			]
				.map(fileText)
				.join("\n");
			const words = entry.name.split(".");
			for (const argv of [
				[...words, "--help", "--all"],
				[...words, "-h", "--all"],
				[...words, "a", "--all", "b", "--help"],
			]) {
				const { code, stdout, stderr } = await psytogen(...argv);
				expect(code, argv.join(" ")).toBe(0);
				expect(stderr, argv.join(" ")).toBe("");
				expect(stdout, argv.join(" ")).toBe(expected);
			}
		}
	});

	test("--all goes with --help: without it, refused in one line, exit 2; with psytogen --help, add --help, a topic's or an unknown command's, it answers what --help answers", async () => {
		for (const argv of [
			["--all"],
			["check", "--all"],
			["add", "flow", "Orders.place", "--all"],
			["--version", "--all"],
		]) {
			expect(await psytogen(...argv), argv.join(" ")).toEqual({
				code: 2,
				stdout: "",
				stderr:
					"psytogen: --all goes with --help: psytogen <command> --help --all prints its whole reference\n",
			});
		}
		for (const argv of [
			["--help"],
			["add", "--help"],
			["readers", "--help"],
			["nonsense", "--help"],
		]) {
			expect(await psytogen(...argv, "--all"), argv.join(" ")).toEqual(
				await psytogen(...argv),
			);
		}
	});

	test("psytogen add flow --help --all prints add flow's file and no other command's: not add corpus's section, nor any other's title or section", async () => {
		const { stdout } = await psytogen("add", "flow", "--help", "--all");
		expect(stdout).toContain(fileText(fileOf("add.flow")));
		expect(stdout).not.toContain("\nadd corpus:\n");
		for (const entry of COMMANDS.filter((e) => e.name !== "add.flow")) {
			const words = entry.name.split(".").join(" ");
			expect(stdout, entry.name).not.toContain(`# \`psytogen ${words}\``);
			expect(stdout, entry.name).not.toContain(`\n${words}:\n`);
		}
	});

	test("psytogen add --help, which the short help's add entry names: each add command's synopsis and summary, then psytogen add <kind> --help and --help --all; a word naming no add agent-type prints the same, exit 0", async () => {
		const short = (await psytogen("--help")).stdout;
		const adds = COMMANDS.filter(isAdd);
		const expected = `${[...adds.flatMap(entryLines), "", ...ADD_LINES].join("\n")}\n`;
		expect(short).toContain(ADD_ENTRY.join("\n"));
		for (const argv of [
			["add", "--help"],
			["add", "-h"],
			["add", "bogus", "--help"],
			["add", "bogus", "x", "--help"],
		]) {
			expect(await psytogen(...argv), argv.join(" ")).toEqual({
				code: 0,
				stdout: expected,
				stderr: "",
			});
		}
	});

	test("psytogen <topic> --help prints the topic's file, exit 0; psytogen <topic> alone is the unknown-command line, exit 2, and so is a path reaching outside topics/ with --help", async () => {
		expect(TOPICS.length).toBeGreaterThan(0);
		for (const topic of TOPICS) {
			expect(await psytogen(topic, "--help"), topic).toEqual({
				code: 0,
				stdout: fileText(`topics/${topic}.md`),
				stderr: "",
			});
			expect(await psytogen(topic), topic).toEqual({
				code: 2,
				stdout: "",
				stderr: `psytogen: unknown command "${topic}"; try psytogen --help\n`,
			});
		}
		for (const outside of [
			"../README",
			"../commands/check",
			join(REFERENCE_DIRECTORY, "topics/readers"),
			"readers\0",
		]) {
			expect((await psytogen(outside, "--help")).code, outside).toBe(2);
		}
	});
});

test("each topic or command whose help a generated project names is one, and its upgrade is project-upgrade's", () => {
	const root = join(REPO, "packages/generator/templates");
	const names = [
		...TOPICS,
		...COMMANDS.map((command) => command.name.split(".")[0]),
	];
	for (const path of globSync("**/*.md", { cwd: root })) {
		const text = readFileSync(join(root, path), "utf8");
		for (const [, name] of text.matchAll(/psytogen ([a-z][a-z-]*) --help/g))
			expect(names, path).toContain(name);
		for (const [, name] of text.matchAll(
			/to upgrade, `pnpm psytogen (\S+) --help`/g,
		))
			expect(name, path).toBe("project-upgrade");
	}
});
