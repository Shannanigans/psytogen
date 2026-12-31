import { spawnSync } from "node:child_process";
import {
	mkdirSync,
	mkdtempSync,
	readFileSync,
	realpathSync,
	rmSync,
	writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { packRelease } from "../release.js";

const REPO = fileURLToPath(new URL("../../../../", import.meta.url));
const CLI = join(REPO, "packages/cli/dist/main.js");
const SETUP_MS = 300_000;
// Inside the hook's bound, so a child that never returns is ended first.
const SETUP_CHILDREN_MS = 280_000;
const CASE_MS = 120_000;
const CASE_CHILDREN_MS = 110_000;
const REMOVE_MS = 60_000;

const MODULE = "backend/src/modules/Order";
const FLOW = `${MODULE}/flows/fulfil.ts`;
const RULE = `${MODULE}/rule.ts`;
const FLOW_TEST = `${MODULE}/flows/fulfil.test.ts`;
const UNMOVED = [
	"backend/src/modules/Journal/procedures.test.ts",
	`${MODULE}/fulfil.start.test.ts`,
	`${MODULE}/triage.start.test.ts`,
	`${MODULE}/entity.test.ts`,
];

const CORPUS = "backend/src/modules/Document";

const FIELD: readonly (readonly [string, string, string])[] = [
	[
		`${CORPUS}/facts.ts`,
		'\ttype: Schema.Literal("DocumentReceived"),\n\tid: Schema.String,\n',
		'\ttype: Schema.Literal("DocumentReceived"),\n\tid: Schema.String,\n\tsource: Schema.String,\n',
	],
	[`${CORPUS}/facts.ts`, "\tDocumentReceived: 1,", "\tDocumentReceived: 2,"],
	[
		`${CORPUS}/facts.ts`,
		"export const upcast = {} satisfies {",
		'export const upcast = {\n\t"DocumentReceived@1": (payload: {\n\t\ttype: "DocumentReceived";\n\t\tid: string;\n\t\ttitle: string;\n\t\ttext: string;\n\t}) => ({ ...payload, source: "" }),\n} satisfies {',
	],
	[
		`${CORPUS}/decide.ts`,
		'| { type: "receive"; id: string; title: string; text: string; by?: string }',
		'| { type: "receive"; id: string; title: string; text: string; by?: string; source: string }',
	],
	[
		`${CORPUS}/decide.ts`,
		"\t\t\t\t\ttext: command.text,\n\t\t\t\t\t...(command.by",
		"\t\t\t\t\ttext: command.text,\n\t\t\t\t\tsource: command.source,\n\t\t\t\t\t...(command.by",
	],
	[
		`${CORPUS}/state.ts`,
		"\tdims: number | null;\n};",
		"\tdims: number | null;\n\tsource: string;\n};",
	],
	[
		`${CORPUS}/state.ts`,
		"\tdims: null,\n};",
		'\tdims: null,\n\tsource: "",\n};',
	],
	[
		`${CORPUS}/state.ts`,
		"\t\t\t\tby: fact.by ?? null,\n",
		"\t\t\t\tby: fact.by ?? null,\n\t\t\t\tsource: fact.source,\n",
	],
	[
		`${CORPUS}/services/add.ts`,
		"\t\t\t\t\t\ttext,\n",
		'\t\t\t\t\t\ttext,\n\t\t\t\t\t\tsource: "unknown",\n',
	],
	[
		`${CORPUS}/samples.ts`,
		") => ({ id, title: id, text });",
		') => ({ id, title: id, text, source: "test" });',
	],
];

const COMMANDS: readonly (readonly string[])[] = [
	[
		"new",
		"ordinary",
		"--dir",
		"ordinary",
		"--client",
		"web",
		"--kind",
		"spa",
		"--base",
		"/",
	],
	["add", "module", "Order"],
	["add", "entity", "Order"],
	["add", "flow", "Order.fulfil"],
	["add", "agent"],
	["add", "agent-type", "Order.triage"],
	["add", "corpus", "Document", "--read", "owner", "--write", "signed-in"],
];

const scratch = mkdtempSync(join(tmpdir(), "psytogen-ordinary-change-"));
afterAll(() => rmSync(scratch, { recursive: true, force: true }), REMOVE_MS);
const root = join(scratch, "ordinary");
const temporary = join(scratch, "tmp");

function environment(): NodeJS.ProcessEnv {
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
	ms: number,
): { status: number | null; output: string } {
	const result = spawnSync(command, args, {
		cwd,
		env: environment(),
		encoding: "utf8",
		timeout: ms,
	});
	return { status: result.status, output: `${result.stdout}${result.stderr}` };
}

function share(ms: number): () => number {
	const end = Date.now() + ms;
	return () => Math.max(1000, end - Date.now());
}

const at = (path: string) => join(root, ...path.split("/"));

function replaceOnce(path: string, from: string, to: string): void {
	const text = readFileSync(at(path), "utf8");
	expect(text.split(from), `${path}: ${from}`).toHaveLength(2);
	writeFileSync(at(path), text.replace(from, to));
}

type FileResult = {
	name: string;
	assertionResults: { status: string; fullName: string }[];
};

function unitRun(
	name: string,
	left: () => number,
): {
	status: number | null;
	output: string;
	failed: Record<string, number>;
	files: Record<string, { tests: number; passed: number }>;
} {
	const report = join(scratch, name);
	const { status, output } = run(
		root,
		"pnpm",
		["test:unit", "--reporter=json", `--outputFile=${report}`],
		left(),
	);
	const results = (
		JSON.parse(readFileSync(report, "utf8")) as { testResults: FileResult[] }
	).testResults;
	const real = realpathSync(root);
	const failed: Record<string, number> = {};
	const files: Record<string, { tests: number; passed: number }> = {};
	for (const result of results) {
		const path = relative(real, realpathSync(result.name));
		const tests = result.assertionResults;
		const passed = tests.filter((each) => each.status === "passed").length;
		const failures = tests.filter((each) => each.status === "failed").length;
		files[path] = { tests: tests.length, passed };
		if (failures > 0) failed[path] = failures;
	}
	return { status, output, failed, files };
}

describe("a generated project's ordinary change fails no test of the journal's mechanism", () => {
	beforeAll(() => {
		const left = share(SETUP_CHILDREN_MS);
		mkdirSync(temporary, { recursive: true });
		const release = packRelease(join(scratch, "release"));
		for (const args of COMMANDS) {
			const { status, output } = run(
				args[0] === "new" ? scratch : root,
				process.execPath,
				[CLI, ...args, ...(args[0] === "new" ? ["--psytogen", release] : [])],
				left(),
			);
			expect([args.join(" "), status], output).toEqual([args.join(" "), 0]);
		}
		const install = run(root, "pnpm", ["install", "--prefer-offline"], left());
		expect(install.status, install.output).toBe(0);
	}, SETUP_MS);

	test(
		"the flow given a wait for a person: the typecheck exits 0, and the unit run fails seven tests, all in the flow's own test; the journal's test, the flow's and the agent type's start tests and the module's entity test each pass whole",
		() => {
			const left = share(CASE_CHILDREN_MS);
			const flow = readFileSync(at(FLOW), "utf8");
			try {
				replaceOnce(FLOW, "\t\t(input) =>", "\t\t(input, { waitFor }) =>");
				replaceOnce(
					FLOW,
					'yield* wait("pause", deps.pause);\n',
					'yield* wait("pause", deps.pause);\n\t\t\t\tyield* waitFor("approve", { within: "7 days" });\n',
				);
				replaceOnce(
					FLOW,
					"waits: { retry: {",
					'waits: { approve: { answer: "signed-in" }, retry: {',
				);
				const typecheck = run(root, "pnpm", ["typecheck"], left());
				expect(typecheck.status, typecheck.output).toBe(0);
				const unit = unitRun("wait.json", left);
				expect(unit.failed, unit.output).toEqual({ [FLOW_TEST]: 7 });
				expect(unit.status, unit.output).toBe(1);
				for (const path of UNMOVED) {
					const file = unit.files[path];
					expect(file, path).toBeDefined();
					expect(file?.tests, path).toBeGreaterThan(0);
					expect(file?.passed, path).toBe(file?.tests);
				}
			} finally {
				writeFileSync(at(FLOW), flow);
			}
		},
		CASE_MS,
	);

	test(
		"the module's rule for following a flow made to admit every caller: the whole unit run passes",
		() => {
			const left = share(CASE_CHILDREN_MS);
			const rule = readFileSync(at(RULE), "utf8");
			try {
				replaceOnce(
					RULE,
					"export const mayFollow = rule(anyOf(hasRole(ADMIN), isStarter));",
					"export const mayFollow = rule(anyone);",
				);
				const unit = unitRun("rule.json", left);
				expect(unit.failed, unit.output).toEqual({});
				expect(unit.status, unit.output).toBe(0);
				for (const [path, file] of Object.entries(unit.files)) {
					expect(file.passed, path).toBe(file.tests);
				}
			} finally {
				writeFileSync(at(RULE), rule);
			}
		},
		CASE_MS,
	);

	test(
		"the corpus's document given a field, as a team gives one, and the field given once in the corpus's samples: the typecheck exits 0 and the whole unit run passes",
		() => {
			const left = share(CASE_CHILDREN_MS);
			const found = new Map(
				FIELD.map(([path]) => [path, readFileSync(at(path), "utf8")]),
			);
			try {
				for (const [path, from, to] of FIELD) replaceOnce(path, from, to);
				const typecheck = run(root, "pnpm", ["typecheck"], left());
				expect(typecheck.status, typecheck.output).toBe(0);
				const unit = unitRun("field.json", left);
				expect(unit.failed, unit.output).toEqual({});
				expect(unit.status, unit.output).toBe(0);
				for (const [path, file] of Object.entries(unit.files)) {
					expect(file.passed, path).toBe(file.tests);
				}
			} finally {
				for (const [path, text] of found) writeFileSync(at(path), text);
			}
		},
		CASE_MS,
	);
});
