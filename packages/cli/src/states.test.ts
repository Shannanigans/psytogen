import {
	mkdirSync,
	mkdtempSync,
	readdirSync,
	readFileSync,
	rmSync,
	statSync,
	writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, relative } from "node:path";
import { INSTANCE_STATES } from "@psytogen/flow/states";
import { afterEach, describe, expect, test } from "vitest";

const REPO = join(import.meta.dirname, "../../..");

const LIFECYCLE = ["ended", "resumed", "course"];

const OTHER_MACHINES: Readonly<Record<string, ReadonlyArray<string>>> = {
	"packages/flow/src/evalRuns.ts": ["current", "interrupted"],
	"packages/cli/src/eval.ts": ["current", "interrupted"],
	"packages/cli/src/view-commands.ts": ["counting", "writing", "stopping"],
	"packages/mapper/src/render.ts": ["holds"],
	"packages/observatory/src/app/served.ts": ["watching", "unwatched"],
	"packages/observatory/src/reading.ts": ["reading", "read"],
	"packages/observatory/src/app/eval-acts.tsx": ["asked", "answered"],
	"packages/flow/src/tool.ts": ["granted", "erased"],
	"packages/runtime/src/agent-type.ts": ["granted", "declined"],
	"packages/flow/src/model.ts": ["present", "erased"],
	"packages/flow/src/eval.ts": ["present", "erased"],
	"packages/generator/templates/project/backend/src/modules/Journal/services/health.ts":
		["starting"],
	"packages/generator/templates/files/backend/src/modules/Files/gateways/read.ts":
		["present", "erased"],
	"packages/generator/templates/gdpr/erasure/services/erasePerson.ts": [
		"unfinished",
		"erased",
	],
	"packages/generator/templates/gdpr/backup/note.ts": [
		"asked",
		"cancelled",
		"erased",
	],
	"packages/generator/templates/gdpr/erasure/request.ts": [
		"asked",
		"cancelled",
		"running",
		"unfinished",
		"erased",
	],
	"packages/generator/templates/gdpr/erasure/services/ask.ts": ["asked"],
};

const FOLD = /\b(?:lifecycleOf|beginLife|advanceLife|lifeOf|flowStateOf)\(/;

const FOLDS_IN: Readonly<Record<string, string>> = {
	"packages/flow/src/lifecycle.ts": "the lifecycle's step",
	"packages/flow/src/instances.ts": "the row, kept by the step",
	"packages/flow/src/flow.ts": "the run's own replay",
	"packages/flow/src/runner.ts":
		"the run's own failures, read from the journal it replays",
	"packages/flow/src/progress.ts": "the follow's stream",
	"packages/flow/src/migration.ts":
		"the journal a migration closes, whose snapshot is read from it",
	"packages/runtime/src/follow.ts": "the follow's stream",
};

const SAID = [/\bstate\s*:\s*"([a-z-]+)"/g, /\bstate\s*[!=]==\s*"([a-z-]+)"/g];
const LITERALS = /\bstate\s*:\s*Schema\.Literals\(\[([^\]]*)\]/;
const ENDS = /\bstate\s*[!=]==\s*"(?:completed|failed|ended|closed)"/g;
const CASE = /^\s*case\s+"([a-z-]+)"\s*:/;
const SWITCH = /\bswitch\s*\(([^)]*)\)/;

const isSource = (name: string) =>
	/\.tsx?$/.test(name) && !/\.(?:test\.tsx?|d\.ts)$/.test(name);

function sourcesUnder(dir: string): string[] {
	if (!statSync(dir, { throwIfNoEntry: false })?.isDirectory()) return [];
	return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
		const path = join(dir, entry.name);
		if (entry.isDirectory())
			return entry.name === "node_modules" ? [] : sourcesUnder(path);
		return entry.isFile() && isSource(entry.name) ? [path] : [];
	});
}

function sources(root: string): Map<string, string> {
	const packages = join(root, "packages");
	const dirs = [
		...readdirSync(packages).map((name) => join(packages, name, "src")),
		join(packages, "generator", "templates"),
	];
	return new Map(
		dirs
			.flatMap(sourcesUnder)
			.map((file) => [relative(root, file), readFileSync(file, "utf8")]),
	);
}

const code = (line: string) => !/^\s*(?:\/\/|\/\*|\*)/.test(line);

function foldsOutside(root: string): string[] {
	return [...sources(root)].flatMap(([file, text]) =>
		Object.hasOwn(FOLDS_IN, file)
			? []
			: text
					.split("\n")
					.flatMap((line, i) =>
						code(line) && FOLD.test(line) ? [`${file}:${i + 1}`] : [],
					),
	);
}

function otherWords(root: string): string[] {
	const known = new Set<string>([...INSTANCE_STATES, ...LIFECYCLE]);
	return [...sources(root)].flatMap(([file, text]) => {
		const allowed = new Set([...known, ...(OTHER_MACHINES[file] ?? [])]);
		const lines = text.split("\n");
		let onState = false;
		return lines.flatMap((line, i) => {
			const switched = SWITCH.exec(line);
			if (switched !== null) onState = /\bstate\b/.test(switched[1] ?? "");
			if (!code(line)) return [];
			const words = [
				...SAID.flatMap((said) =>
					[...line.matchAll(said)].map((m) => m[1] ?? ""),
				),
				...[...(LITERALS.exec(line)?.[1] ?? "").matchAll(/"([a-z-]+)"/g)].map(
					(m) => m[1] ?? "",
				),
				...(onState ? [CASE.exec(line)?.[1]].flatMap((w) => w ?? []) : []),
			];
			return words
				.filter((word) => !allowed.has(word))
				.map((word) => `${file}:${i + 1} ${word}`);
		});
	});
}

function endsRestated(root: string): string[] {
	return [...sources(root)].flatMap(([file, text]) =>
		text
			.split("\n")
			.flatMap((line, i) =>
				code(line) && [...line.matchAll(ENDS)].length > 1
					? [`${file}:${i + 1}`]
					: [],
			),
	);
}

const made: string[] = [];
afterEach(() => {
	for (const dir of made.splice(0))
		rmSync(dir, { recursive: true, force: true });
});

describe("an instance's state is stated once", () => {
	test("no source folds a journal to tell an instance's state outside the lifecycle's step, the run's own replay and the follow's stream", () => {
		expect(foldsOutside(REPO)).toEqual([]);
	});

	test("no source states a word for an instance's state but InstanceState's, the lifecycle's own, or its file's other machine's, nor compares a state with two of the ends", () => {
		expect(otherWords(REPO)).toEqual([]);
		expect(endsRestated(REPO)).toEqual([]);
		for (const file of [
			"packages/flow/src/condition.ts",
			"packages/runtime/src/follow.ts",
		])
			expect(readFileSync(join(REPO, file), "utf8")).not.toMatch(/"done"/);
	});

	test("the words' own file imports nothing", () => {
		expect(sources(REPO).get("packages/flow/src/states.ts")).not.toMatch(
			/^\s*import\b|\bfrom\s*["']/m,
		);
	});

	test("each read trips on a planted source: a fold in a page's file, a word of its own in a property, a comparison, a switch on a state and a schema's literals, and the ends compared", () => {
		const root = mkdtempSync(join(tmpdir(), "psytogen-states-"));
		made.push(root);
		mkdirSync(join(root, "packages", "observatory", "src"), {
			recursive: true,
		});
		mkdirSync(join(root, "packages", "generator", "templates"), {
			recursive: true,
		});
		writeFileSync(
			join(root, "packages", "observatory", "src", "page.ts"),
			[
				"const life = lifecycleOf(facts);",
				'const cell = { state: "done" };',
				'if (cell.state === "over") {}',
				"switch (cell.state) {",
				'\tcase "finished":',
				"}",
				'const shape = { state: Schema.Literals(["running", "stopped"]) };',
				'const over = view.state === "completed" || view.state === "failed";',
			].join("\n"),
		);
		expect(foldsOutside(root)).toEqual(["packages/observatory/src/page.ts:1"]);
		expect(otherWords(root)).toEqual([
			"packages/observatory/src/page.ts:2 done",
			"packages/observatory/src/page.ts:3 over",
			"packages/observatory/src/page.ts:5 finished",
			"packages/observatory/src/page.ts:7 stopped",
		]);
		expect(endsRestated(root)).toEqual(["packages/observatory/src/page.ts:8"]);
	});
});
