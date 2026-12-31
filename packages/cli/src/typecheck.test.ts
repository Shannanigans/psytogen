import { spawnSync } from "node:child_process";
import {
	chmodSync,
	mkdirSync,
	mkdtempSync,
	readdirSync,
	readFileSync,
	rmSync,
	writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, relative, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, describe, expect, test } from "vitest";

const REPO = fileURLToPath(new URL("../../../", import.meta.url));
const SCRIPT = join(REPO, "scripts", "typecheck.mjs");

const made: string[] = [];

function write(root: string, path: string, text = ""): void {
	mkdirSync(dirname(join(root, path)), { recursive: true });
	writeFileSync(join(root, path), text);
}

function filesUnder(dir: string, base: string): string[] {
	return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
		const path = join(dir, entry.name);
		return entry.isDirectory()
			? filesUnder(path, base)
			: [relative(base, path).split(sep).join("/")];
	});
}

describe("scripts/typecheck.mjs, which pnpm typecheck runs", () => {
	afterAll(() => {
		for (const dir of made.splice(0))
			rmSync(dir, { recursive: true, force: true });
	});

	test("after tsc -b it deletes each .js, .d.ts or map of either under a package's dist whose .ts or .tsx under src is gone, keeping every other output and the observatory's page, printing nothing, exit 0", () => {
		const root = mkdtempSync(join(tmpdir(), "psytogen-typecheck-"));
		made.push(root);
		const script = join(root, "scripts/typecheck.mjs");
		const stage: Record<string, string> = {
			"scripts/typecheck.mjs": readFileSync(SCRIPT, "utf8"),
			"node_modules/.bin/tsc": "#!/bin/sh\nexit 0\n",
			"tsconfig.base.json": "",
			"pnpm-lock.yaml": "",
			"packages/flow/dist/separators.js": "",
			"packages/observatory/package.json": '{"type":"module"}',
			"packages/observatory/index.html": "",
			"packages/observatory/written.html": "",
			"packages/observatory/tsconfig.json": "",
			"packages/observatory/tsconfig.model.json": "",
			"packages/observatory/vite.config.ts": "",
			"packages/observatory/node_modules/vite/package.json":
				'{"type":"module","main":"index.js"}',
			"packages/observatory/node_modules/vite/index.js":
				"export async function build() {}\n",
			"packages/observatory/src/frame.ts": "",
			"packages/observatory/src/written.ts": "",
			"packages/observatory/dist/frame.js":
				'export const PAGE = "dist/page";\n',
			"packages/observatory/dist/written.js":
				'export const WRITTEN_PAGE = "dist/one-file";\n',
			"packages/observatory/dist/page/index.html": "",
			"packages/observatory/dist/page/_assets/index-a1b2.js": "",
			"packages/observatory/dist/one-file/written.js": "",
			"packages/a/package.json": "{}",
			"packages/a/src/kept.ts": "",
			"packages/a/src/view.tsx": "",
			"packages/a/src/deep/kept.ts": "",
		};
		for (const [path, text] of Object.entries(stage)) write(root, path, text);
		chmodSync(join(root, "node_modules/.bin/tsc"), 0o755);
		const kept = [
			"kept.d.ts",
			"kept.js",
			"kept.js.map",
			"view.d.ts",
			"view.js",
			"deep/kept.d.ts.map",
			"deep/kept.js",
		];
		const gone = [
			"gone.d.ts",
			"gone.d.ts.map",
			"gone.js",
			"gone.test.js",
			"deleted/gone.js",
		];
		for (const path of [...kept, ...gone])
			write(root, `packages/a/dist/${path}`);

		const run = spawnSync(process.execPath, [script], { encoding: "utf8" });

		expect([run.status, run.stdout, run.stderr]).toEqual([0, "", ""]);
		expect(filesUnder(join(root, "packages/a/dist"), root).sort()).toEqual(
			kept.map((path) => `packages/a/dist/${path}`).sort(),
		);
		expect(
			filesUnder(join(root, "packages/observatory/dist"), root).sort(),
		).toEqual([
			"packages/observatory/dist/frame.js",
			"packages/observatory/dist/one-file/written.js",
			"packages/observatory/dist/page/_assets/index-a1b2.js",
			"packages/observatory/dist/page/index.html",
			"packages/observatory/dist/written.js",
		]);
	});
});
