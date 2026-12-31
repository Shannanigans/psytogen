import { spawnSync } from "node:child_process";
import {
	mkdirSync,
	mkdtempSync,
	readFileSync,
	rmSync,
	symlinkSync,
	writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { migrationName } from "@psytogen/generator";
import { place } from "@psytogen/mapper";
import { afterAll, beforeAll, expect, test, vi } from "vitest";
import {
	bytesUnder,
	psytogenIn,
	REPO,
	releaseDirectory,
} from "../../src/run.support.js";
import { recipe } from "../recipe.js";

vi.setConfig({ testTimeout: 120_000, hookTimeout: 120_000 });

const scratch = mkdtempSync(join(tmpdir(), "psytogen-formatted-"));
afterAll(() => rmSync(scratch, { recursive: true, force: true }));

const FORMATS = {
	"no trailing commas": { trailingCommas: "none" },
	"single quotes and no semicolons": {
		quoteStyle: "single",
		semicolons: "asNeeded",
	},
} as const;

function putIn(root: string, format: (typeof FORMATS)[keyof typeof FORMATS]) {
	const config = join(root, "biome.json");
	const held = JSON.parse(readFileSync(config, "utf8"));
	writeFileSync(
		config,
		`${JSON.stringify({ ...held, javascript: { formatter: format } }, null, "\t")}\n`,
	);
	const ran = spawnSync(
		join(root, "node_modules/.bin/biome"),
		["check", "--write", "--linter-enabled=false", "."],
		{ cwd: root, encoding: "utf8" },
	);
	expect(ran.status, `${ran.stdout}${ran.stderr}`).toBe(0);
}

async function begun(name: string): Promise<string> {
	const directory = join(scratch, name);
	mkdirSync(directory);
	const [made = []] = recipe("ssr", releaseDirectory());
	const { code, stderr } = await psytogenIn(directory, ...made);
	expect(code, stderr).toBe(0);
	const root = join(directory, "ssr");
	symlinkSync(join(REPO, "node_modules"), join(root, "node_modules"));
	return root;
}

async function grown(root: string): Promise<string[]> {
	const failed: string[] = [];
	for (const args of recipe("ssr", "").slice(1)) {
		const { code, stdout, stderr } = await psytogenIn(root, ...args);
		const unformatted = /^not formatted: .*$/m.exec(stdout)?.[0];
		if (code !== 0 || unformatted !== undefined) {
			failed.push(`${args.join(" ")}: ${unformatted ?? stderr}`);
		}
	}
	return failed;
}

function filesOf(root: string): Record<string, string> {
	const migrations = `${place("migrations")}/`;
	return Object.fromEntries(
		bytesUnder(root).map(([path, bytes]) => {
			const text = Buffer.from(bytes, "base64").toString("utf8");
			if (!path.startsWith(migrations)) return [path, text];
			const [directory = "", ...rest] = path
				.slice(migrations.length)
				.split("/");
			const name = migrationName(directory);
			return [
				`${migrations}${[name, ...rest].join("/")}`,
				text.replaceAll(directory, name),
			];
		}),
	);
}

let plain: string;
let checked: Awaited<ReturnType<typeof psytogenIn>>;
beforeAll(async () => {
	plain = await begun("plain");
	expect(await grown(plain)).toEqual([]);
	checked = await psytogenIn(plain, "check");
});

test.each(Object.entries(FORMATS))(
	"every add, once and again, and check, on a project with %s",
	async (name, format) => {
		const root = await begun(name.replaceAll(" ", "-"));
		putIn(root, format);
		expect(await grown(root)).toEqual([]);
		expect(await psytogenIn(root, "check")).toEqual(checked);
		putIn(plain, format);
		expect(filesOf(root)).toEqual(filesOf(plain));
		const once = filesOf(root);
		expect(await grown(root)).toEqual([]);
		expect(filesOf(root)).toEqual(once);
	},
);
