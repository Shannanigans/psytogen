import { spawnSync } from "node:child_process";
import {
	mkdirSync,
	mkdtempSync,
	readFileSync,
	rmSync,
	writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, describe, expect, test } from "vitest";
import { packRelease } from "../release.js";

const REPO = fileURLToPath(new URL("../../../../", import.meta.url));
const CLI = join(REPO, "packages/cli/dist/main.js");
const CASE_MS = 300_000;
// Inside the case's bound, so a child that never returns is ended first.
const CHILDREN_MS = 280_000;

const MODULE = "backend/src/modules/Ticket";

const BEFORE: readonly (readonly string[])[] = [
	[
		"new",
		"desk",
		"--dir",
		"desk",
		"--client",
		"web",
		"--kind",
		"ssr",
		"--base",
		"/",
	],
	["add", "module", "Ticket"],
	["add", "entity", "Ticket"],
];

const AFTER: readonly (readonly string[])[] = [
	["add", "agent"],
	["add", "agent-type", "Ticket.triage"],
	["add", "read-model", "Ticket.board", "--from", "Ticket", "--kept", "inline"],
	["add", "read-model", "Ticket.feed", "--from", "Ticket", "--kept", "after"],
	[
		...["add", "read-model", "Ticket.snap", "--from", "Ticket"],
		...["--kept", "snapshot"],
	],
	[
		...["add", "read-model", "Ticket.total", "--from", "Ticket"],
		...["--kept", "on-read"],
	],
	["add", "seo", "Ticket"],
];

const scratch = mkdtempSync(join(tmpdir(), "psytogen-real-module-"));
afterAll(() => rmSync(scratch, { recursive: true, force: true }), 60_000);
const RELEASE = packRelease(join(scratch, "release"));

function environment(temporary: string): NodeJS.ProcessEnv {
	const env: NodeJS.ProcessEnv = {};
	for (const [key, value] of Object.entries(process.env)) {
		if (key.startsWith("VITEST") || key === "NODE_ENV" || key === "FORCE_COLOR")
			continue;
		env[key] = value;
	}
	env.TMPDIR = temporary;
	env.NO_COLOR = "1";
	return env;
}

function run(
	cwd: string,
	command: string,
	args: readonly string[],
	env: NodeJS.ProcessEnv,
	ms: number,
): { status: number | null; output: string } {
	const result = spawnSync(command, args, {
		cwd,
		env,
		encoding: "utf8",
		timeout: ms,
	});
	return { status: result.status, output: `${result.stdout}${result.stderr}` };
}

describe("a generated project whose module is made real", () => {
	test(
		"the module's fact, create and state given a subject, its create leaving a second fact and its samples given the subject once: a flow left as written and its eval, a second flow given a required note and a person's wait and its eval, the agents, an agent type, the read models and the SEO routes added; the typecheck fails once, at the second flow's start, until the start's input takes the note and its test gives it; then typecheck, the whole unit run and lint exit 0",
		() => {
			const end = Date.now() + CHILDREN_MS;
			const left = () => Math.max(1000, end - Date.now());
			const temporary = join(scratch, "tmp");
			mkdirSync(temporary, { recursive: true });
			const env = environment(temporary);
			const root = join(scratch, "desk");
			const psytogen = (args: readonly string[]): string => {
				const { status, output } = run(
					args[0] === "new" ? scratch : root,
					process.execPath,
					[CLI, ...args, ...(args[0] === "new" ? ["--psytogen", RELEASE] : [])],
					env,
					left(),
				);
				expect([args.join(" "), status], output).toEqual([args.join(" "), 0]);
				return output;
			};
			const pnpm = (...args: string[]) => run(root, "pnpm", args, env, left());
			const at = (path: string) => join(root, ...path.split("/"));
			const edit = (path: string, from: string | RegExp, to: string) => {
				const text = readFileSync(at(path), "utf8");
				const edited = text.replace(from, to);
				expect(edited, `${path}: ${String(from)}`).not.toBe(text);
				writeFileSync(at(path), edited);
			};

			for (const args of BEFORE) psytogen(args);

			edit(
				`${MODULE}/facts.ts`,
				"\tby: Schema.optional(person(Schema.String)),\n});",
				"\tby: Schema.optional(person(Schema.String)),\n\tsubject: Schema.String,\n});",
			);
			edit(
				`${MODULE}/decide.ts`,
				'export type Command = { type: "create"; id: string; by?: string };',
				'export type Command = {\n\ttype: "create";\n\tid: string;\n\tby?: string;\n\tsubject: string;\n};',
			);
			edit(
				`${MODULE}/decide.ts`,
				"\t\t\t\t\t...(command.by === undefined ? {} : { by: command.by }),\n\t\t\t\t},\n",
				'\t\t\t\t\t...(command.by === undefined ? {} : { by: command.by }),\n\t\t\t\t\tsubject: command.subject,\n\t\t\t\t},\n\t\t\t\t{ type: "TicketNumbered", number: command.id },\n',
			);
			edit(
				`${MODULE}/facts.ts`,
				"export const Fact = Schema.Union([Created]);",
				'export const Numbered = Schema.Struct({\n\ttype: Schema.Literal("TicketNumbered"),\n\tnumber: Schema.String,\n});\n\nexport const Fact = Schema.Union([Created, Numbered]);',
			);
			edit(
				`${MODULE}/facts.ts`,
				"\tTicketCreated: 1,",
				"\tTicketCreated: 1,\n\tTicketNumbered: 1,",
			);
			edit(
				`${MODULE}/state.ts`,
				"export type State = { id: string | null };",
				"export type State = { id: string | null; subject: string | null; number: string | null };",
			);
			edit(
				`${MODULE}/state.ts`,
				"export const initial: State = { id: null };",
				"export const initial: State = { id: null, subject: null, number: null };",
			);
			edit(
				`${MODULE}/state.ts`,
				"return { ...state, id: fact.id };",
				'return { ...state, id: fact.id, subject: fact.subject };\n\t\tcase "TicketNumbered":\n\t\t\treturn { ...state, number: fact.number };',
			);
			edit(
				`${MODULE}/samples.ts`,
				'by === undefined ? { type: "create", id } : { type: "create", id, by };',
				'by === undefined\n\t\t? { type: "create", id, subject: "a subject" }\n\t\t: { type: "create", id, by, subject: "a subject" };',
			);

			psytogen(["add", "flow", "Ticket.handle"]);
			expect(psytogen(["add", "eval", "Ticket.handle"])).not.toContain(
				"by hand:",
			);

			psytogen(["add", "flow", "Ticket.reopen"]);
			edit(
				`${MODULE}/flows/reopen.ts`,
				"Schema.Struct({ id: Schema.String })",
				"Schema.Struct({ id: Schema.String, note: Schema.String })",
			);
			edit(
				`${MODULE}/flows/reopen.ts`,
				"waits: { retry:",
				'waits: { confirm: { answer: "starter" }, retry:',
			);
			const inputs = /input: \{ id: ENTITY \}/g;
			expect(
				readFileSync(at(`${MODULE}/flows/reopen.test.ts`), "utf8").match(
					inputs,
				),
			).toHaveLength(6);
			edit(
				`${MODULE}/flows/reopen.test.ts`,
				inputs,
				'input: { id: ENTITY, note: "a note" }',
			);
			const said = psytogen(["add", "eval", "Ticket.reopen"]);
			expect(said).toContain(
				`by hand: ${MODULE}/evals/reopen/reopen.eval.ts states no input for its recorded run: the Input of ${MODULE}/flows/reopen.ts requires note beside id`,
			);
			expect(said).toContain(
				`by hand: ${MODULE}/evals/reopen/reopen.eval.ts answers no person: ${MODULE}/flows/reopen.ts lists the wait confirm`,
			);

			for (const args of AFTER) psytogen(args);

			const install = pnpm("install", "--prefer-offline");
			expect(install.status, install.output).toBe(0);
			const formatted = pnpm("exec", "biome", "format", "--write", ".");
			expect(formatted.status, formatted.output).toBe(0);

			const refused = pnpm("typecheck");
			expect(refused.status, refused.output).not.toBe(0);
			expect(refused.output.match(/error TS/g), refused.output).toHaveLength(1);
			expect(refused.output).toMatch(
				new RegExp(
					`${MODULE}/services/reopenStart\\.ts\\(\\d+,\\d+\\): error TS2741: Property 'note' is missing in type [\\s\\S]* but required in type '\\{ readonly id: string; readonly note: string; \\}'\\.`,
				),
			);
			edit(
				`${MODULE}/services/reopenStart.ts`,
				"\tinput: Schema.Struct({ id: Schema.String.check(Schema.isMinLength(1)) }),\n\trun: ({ id }) =>",
				"\tinput: Schema.Struct({\n\t\tid: Schema.String.check(Schema.isMinLength(1)),\n\t\tnote: Schema.String,\n\t}),\n\trun: ({ id, note }) =>",
			);
			edit(
				`${MODULE}/services/reopenStart.ts`,
				"begin<Input>(FLOW, { id }, partyOf(caller))",
				"begin<Input>(FLOW, { id, note }, partyOf(caller))",
			);
			const calls = /(caller|other)\[START\]\(\{ id: "(one|two)" \}\)/g;
			expect(
				readFileSync(at(`${MODULE}/reopen.start.test.ts`), "utf8").match(calls),
			).toHaveLength(3);
			edit(
				`${MODULE}/reopen.start.test.ts`,
				calls,
				'$1[START]({ id: "$2", note: "a note" })',
			);
			const serviceRun = /runService\(start, \{ id \},/g;
			expect(
				readFileSync(
					at(`${MODULE}/services/reopenStart.test.ts`),
					"utf8",
				).match(serviceRun),
			).toHaveLength(1);
			edit(
				`${MODULE}/services/reopenStart.test.ts`,
				serviceRun,
				'runService(start, { id, note: "a note" },',
			);
			const recorded = /input: \{ id: "one" \},\n/g;
			expect(
				readFileSync(at(`${MODULE}/reopen.start.test.ts`), "utf8").match(
					recorded,
				),
			).toHaveLength(1);
			edit(
				`${MODULE}/reopen.start.test.ts`,
				recorded,
				'input: { id: "one", note: "a note" },\n',
			);
			const again = pnpm("exec", "biome", "format", "--write", ".");
			expect(again.status, again.output).toBe(0);

			const typecheck = pnpm("typecheck");
			expect(typecheck.status, typecheck.output).toBe(0);
			expect(typecheck.output).not.toContain("error TS");
			const tests = pnpm("test:unit");
			expect(tests.status, tests.output).toBe(0);
			expect(tests.output).toMatch(/Test Files {2}(\d+) passed \(\1\)/);
			expect(tests.output).toMatch(/Tests {2}(\d+) passed \(\1\)/);
			const lint = pnpm("lint");
			expect(lint.status, lint.output).toBe(0);
			expect(lint.output).toMatch(
				/Checked \d+ files in \d+m?s\. No fixes applied\./,
			);
			expect(lint.output).not.toMatch(/Found \d+ (error|warning)/);
		},
		CASE_MS,
	);
});
