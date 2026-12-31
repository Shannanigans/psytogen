import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, test } from "vitest";
import { pointsText } from "./check-output.js";
import {
	type EvalResultsRead,
	evalFile,
	evalResultFile,
	sightEvals,
} from "./eval-sighting.js";
import { extract } from "./extract.js";
import type { Manifest } from "./manifest.js";

const ROOT = fileURLToPath(new URL("../fixtures/evals/", import.meta.url));
const DIR = "backend/src/modules/Order/evals";

const asked: string[] = [];

const answer = (file: string): EvalResultsRead => ({
	file,
	eval: "read by the caller's reader",
	flow: "",
	results: [],
});

async function sighted() {
	const { manifest } = await extract(ROOT, { service: "backend" });
	asked.length = 0;
	return sightEvals(
		ROOT,
		manifest,
		(root, file) => {
			asked.push(`${root === ROOT ? "" : root}${file}`);
			return file.includes("/never/") ? null : answer(file);
		},
		(dir) => ({
			cases: dir.endsWith("/fulfil") ? ["late-ship", "recorded"] : ["recorded"],
		}),
	);
}

describe("the eval sighting", () => {
	test("the convention's paths: <path>/evals/<name>/<name>.eval.ts and .json; a root module's under evals/", () => {
		expect(evalFile("backend/src/modules/Order", "fulfil")).toBe(
			`${DIR}/fulfil/fulfil.eval.ts`,
		);
		expect(evalResultFile("backend/src/modules/Order/", "fulfil")).toBe(
			`${DIR}/fulfil/fulfil.json`,
		);
		expect(evalFile("", "x")).toBe("evals/x/x.eval.ts");
	});

	test("every <dir>/<dir>.eval.ts under a declared module's evals/, by name; another shape (odd/other.eval.ts) is not sighted", async () => {
		expect((await sighted()).map((x) => [x.name, x.module, x.file])).toEqual(
			[
				"broken",
				"fulfil",
				"lost",
				"never",
				"opaque",
				"pack",
				"ship",
				"stray",
			].map((name) => [name, "Order", `${DIR}/${name}/${name}.eval.ts`]),
		);
	});

	test("points under satisfies, changes' keys, pass's numbers; its cases as the caller's reader lists them in its directory", async () => {
		const fulfil = (await sighted()).find((x) => x.name === "fulfil");
		expect(fulfil).toMatchObject({
			cases: ["late-ship", "recorded"],
			points: [
				{ name: "after-start" },
				{ name: "until-pause", until: "pause" },
			],
			changes: ["none", "pause-2ms"],
			pass: { differing: 0 },
		});
	});

	test("points under as const, an after; no pass export, no pass", async () => {
		const ship = (await sighted()).find((x) => x.name === "ship");
		expect(ship?.points).toEqual([{ name: "after-pack", after: "pack" }]);
		expect(ship !== undefined && "pass" in ship).toBe(false);
	});

	test("forms it cannot read are unread, never guessed: a call, a spread, a computed number", async () => {
		const opaque = (await sighted()).find((x) => x.name === "opaque");
		expect(opaque).toBeDefined();
		expect(opaque !== undefined && "points" in opaque).toBe(false);
		expect(opaque !== undefined && "changes" in opaque).toBe(false);
		expect(opaque !== undefined && "pass" in opaque).toBe(false);
	});

	test("each eval's result is the answer of the reader handed in, asked once for its result file under the root: the sighting reads no result itself", async () => {
		const all = await sighted();
		const names = all.map((x) => x.name);
		expect(asked).toEqual(names.map((n) => `${DIR}/${n}/${n}.json`));
		for (const x of all) {
			expect(x.result).toEqual(
				x.name === "never" ? null : answer(`${DIR}/${x.name}/${x.name}.json`),
			);
		}
	});
});

test("a point's person, the waits its person answers, read as string literals and drawn; any other form leaves the points unread", () => {
	const root = mkdtempSync(join(tmpdir(), "psytogen-sighting-"));
	try {
		const write = (name: string, points: string) => {
			mkdirSync(join(root, "m/evals", name), { recursive: true });
			writeFileSync(
				join(root, "m/evals", name, `${name}.eval.ts`),
				`export const points = ${points};\n`,
			);
		};
		write(
			"asked",
			`{ declined: { until: "end", person: ["request", "message"] } }`,
		);
		write("named", `{ declined: { person: [REQUEST] } }`);
		const manifest = { modules: [{ name: "M", path: "m" }] } as Manifest;
		const [asked, named] = sightEvals(
			root,
			manifest,
			() => null,
			() => ({ cases: [] }),
		);
		const points = asked?.points ?? [];
		expect(points).toEqual([
			{ name: "declined", until: "end", person: ["request", "message"] },
		]);
		expect(pointsText(points)).toBe(
			"declined (until end, person request message)",
		);
		expect(named !== undefined && "points" in named).toBe(false);
	} finally {
		rmSync(root, { recursive: true, force: true });
	}
});
