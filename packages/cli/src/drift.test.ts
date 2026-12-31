import { spawn } from "node:child_process";
import {
	appendFileSync,
	existsSync,
	mkdirSync,
	mkdtempSync,
	readdirSync,
	readFileSync,
	renameSync,
	rmSync,
	writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, test, vi } from "vitest";
import { RECIPE, recipeWords } from "./recipe.js";
import { run } from "./run.js";
import { oneLine, psytogenIn, REPO } from "./run.support.js";

vi.setConfig({ testTimeout: 30_000 });

const temporary = mkdtempSync(join(tmpdir(), "psytogen-drift-test-"));
vi.stubEnv("TMPDIR", temporary);
afterAll(() => {
	vi.unstubAllEnvs();
	rmSync(temporary, { recursive: true, force: true });
});

const replays = () =>
	readdirSync(temporary).filter((name) => name.startsWith("psytogen-drift-"));

async function written(): Promise<string> {
	const dir = mkdtempSync(join(tmpdir(), "psytogen-project-"));
	for (const argv of [
		["new", "demo", "--dir", "."],
		["add", "module", "Order"],
		["add", "service", "Order.paid"],
	]) {
		expect((await psytogenIn(dir, ...argv)).code).toBe(0);
	}
	return dir;
}

describe("psytogen drift", () => {
	test("recipeWords reads back what the recipe writes, single quotes and '\\'' among it, and refuses text a shell reads otherwise", () => {
		expect(
			recipeWords(
				"0.6.0 add gateway Order.rates --reaches 'a rates API' --x 'it'\\''s'",
			),
		).toEqual([
			"0.6.0",
			"add",
			"gateway",
			"Order.rates",
			"--reaches",
			"a rates API",
			"--x",
			"it's",
		]);
		for (const line of [
			'0.6.0 new "x"',
			"0.6.0 new $X",
			"0.6.0 new 'x",
			"0.6.0 new 'x\0y'",
		]) {
			expect(recipeWords(line)).toBeUndefined();
		}
	});

	test("an unedited project lists nothing, in json; an edit, a deletion, a stamp moved and a migration without its BEGIN and COMMIT list exactly the first two, the project's own files never, painted on a terminal and kept; no replay left behind", async () => {
		const before = replays();
		const dir = await written();
		try {
			const clean = await psytogenIn(dir, "drift", "--format", "json");
			expect(clean.stderr).toBe("");
			expect(clean.code).toBe(0);
			const drift = JSON.parse(clean.stdout);
			expect(Object.keys(drift)).toEqual([
				"recipe",
				"replayedBy",
				"compared",
				"same",
				"changed",
				"absent",
			]);
			expect(drift).toMatchObject({
				recipe: { commands: 3 },
				same: drift.compared,
				changed: [],
				absent: [],
			});
			appendFileSync(join(dir, "CLAUDE.md"), "\nOur own line.\n");
			rmSync(join(dir, "backend/src/modules/Order/services/paid.ts"));
			const migrations = join(dir, "backend/prisma/migrations");
			renameSync(
				join(migrations, "00000000000000_psytogen"),
				join(migrations, "20250101000000_psytogen"),
			);
			const first = join(migrations, "20250101000000_psytogen/migration.sql");
			const text = readFileSync(first, "utf8");
			writeFileSync(first, text.slice(8, -9));
			expect(readFileSync(first, "utf8")).toMatch(/^-- [\s\S]*;\n$/);
			mkdirSync(join(migrations, "20250102000000_own"));
			writeFileSync(join(migrations, "20250102000000_own/migration.sql"), "");
			writeFileSync(join(dir, ".env"), "SECRET=x\n");
			writeFileSync(join(dir, "backend/src/own.ts"), "export {};\n");
			let painted = "";
			const code = await run(["drift", "--keep"], {
				stdout: {
					write: (text: string) => (painted += text),
					isTTY: true,
				},
				stderr: { write: () => true },
				cwd: dir,
				env: {},
			});
			expect(code).toBe(0);
			const parts = painted.split("\x1b[");
			expect(parts.length).toBeGreaterThan(1);
			const plain = parts
				.map((part, at) =>
					at === 0 ? part : part.slice(part.indexOf("m") + 1),
				)
				.join("");
			const listed = plain.match(
				/^recipe: 3 commands, written by \S+ · replayed by \S+\ncompared (\d+) · same (\d+) · changed 1 · absent 1\nchanged: 1\n {2}CLAUDE\.md\nabsent: 1\n {2}backend\/src\/modules\/Order\/services\/paid\.ts\nkept: (.+)\n$/,
			);
			expect(listed).not.toBeNull();
			const [, compared = "", same = "", kept = ""] = listed ?? [];
			expect(Number(same)).toBe(Number(compared) - 2);
			expect(existsSync(join(kept, "backend/psytogen.ts"))).toBe(true);
			rmSync(kept, { recursive: true, force: true });
		} finally {
			rmSync(dir, { recursive: true, force: true });
		}
		expect(replays()).toEqual(before);
	});

	test("an add migration is not replayed, the flow it was run on changed by hand before it: the flow's file is changed, the migration's are not listed", async () => {
		const dir = mkdtempSync(join(tmpdir(), "psytogen-project-"));
		try {
			for (const argv of [
				["new", "demo", "--dir", "."],
				["add", "module", "Order"],
				["add", "entity", "Order"],
				["add", "flow", "Order.fulfil"],
			]) {
				expect((await psytogenIn(dir, ...argv)).code).toBe(0);
			}
			const flow = join(dir, "backend/src/modules/Order/flows/fulfil.ts");
			writeFileSync(
				flow,
				readFileSync(flow, "utf8").replace('version: "1"', 'version: "2"'),
			);
			const added = ["add", "migration", "Order.fulfil", "--from", "1"];
			expect((await psytogenIn(dir, ...added)).code).toBe(0);
			const result = await psytogenIn(dir, "drift");
			expect(result.stderr).toBe("");
			expect(result.stdout).toContain(
				"changed: 1\n  backend/src/modules/Order/flows/fulfil.ts\nabsent: 0",
			);
		} finally {
			rmSync(dir, { recursive: true, force: true });
		}
	});

	test("a SIGINT removes the replay, --keep given, and exits 130; refused in one line, exit 2, no replay left behind, nothing written into the project: no recipe, a line no shell reads as written, a recipe opening with no new, a line that is no add, an add naming a root of its own, each line quoted as written", async () => {
		const before = replays();
		const dir = await written();
		try {
			const child = spawn(
				process.execPath,
				[join(REPO, "packages/cli/dist/main.js"), "drift", "--keep"],
				{ cwd: dir, stdio: "ignore" },
			);
			const exited = new Promise<number | null>((done) =>
				child.on("exit", (code) => done(code)),
			);
			let done = false;
			void exited.then(() => {
				done = true;
			});
			while (!done && replays().length === before.length) {
				await new Promise((wait) => setTimeout(wait, 10));
			}
			child.kill("SIGINT");
			expect(await exited).toBe(130);
			expect(replays()).toEqual(before);
			const recipe = join(dir, RECIPE);
			const refused = async (text: string | undefined, says: string) => {
				if (text === undefined) rmSync(recipe);
				else writeFileSync(recipe, text);
				const result = await psytogenIn(dir, "drift");
				expect(result.code).toBe(2);
				expect(result.stdout).toBe("");
				oneLine(result.stderr);
				expect(result.stderr).toContain(says);
			};
			await refused(
				undefined,
				"psytogen: drift: psytogen-recipe.txt is not there",
			);
			await refused(
				"# head\n0.6.0 new demo\n0.6.0 add module $X\n",
				"psytogen-recipe.txt:3 is no command",
			);
			await refused(
				"0.6.0 add module Order\n",
				"psytogen-recipe.txt opens with no new",
			);
			await refused(
				"0.6.0 new demo\n0.6.0 view --port 39999\n",
				"psytogen-recipe.txt:2 (0.6.0 view --port 39999) is no add",
			);
			await refused(
				`0.6.0 new demo\n0.6.0 add module Bar ${dir}\n`,
				') is refused: unexpected argument "."',
			);
			expect(existsSync(join(dir, "backend/src/modules/Bar"))).toBe(false);
		} finally {
			rmSync(dir, { recursive: true, force: true });
		}
		expect(replays()).toEqual(before);
	});
});
