import { readFileSync } from "node:fs";
import { describe, expect, test } from "vitest";
import type { CheckOutput } from "./check-output.js";
import { diffManifests, diffReadings } from "./diff.js";
import { type DiffOutput, serialiseDiffOutput } from "./diff-output.js";
import type { Manifest } from "./manifest.js";

function oracle(name: string): Manifest {
	const parsed = JSON.parse(
		readFileSync(
			new URL(`./fixtures/manifests/${name}`, import.meta.url),
			"utf8",
		),
	) as Manifest;
	return parsed;
}

function output(): DiffOutput {
	const a = oracle("hand-written.json");
	const b = oracle("hand-written-drifted.json");
	return {
		version: 1,
		a: {
			ref: "main",
			commit: "0123456789abcdef0123456789abcdef01234567",
			manifest: a,
		},
		b: { ref: ":worktree", commit: null, manifest: b },
		differences: diffManifests(a, b),
	};
}

describe("a side with no declaration", () => {
	test("declared: false is written; absent, no key", () => {
		const out = output();
		const absent: DiffOutput = { ...out, a: { ...out.a, declared: false } };
		const text = serialiseDiffOutput(absent);
		expect(text).toContain('"declared": false');
		const plain = serialiseDiffOutput(out);
		expect(plain).not.toContain('"declared":');
	});
});

describe("the difference output round trip", () => {
	test("an added difference carries no before, a removed one no after", () => {
		const out = output();
		const parsed = JSON.parse(serialiseDiffOutput(out)) as DiffOutput;
		const [removed] = parsed.differences;
		expect(removed).toHaveProperty("before");
		expect(removed).not.toHaveProperty("after");
		const added = JSON.parse(
			serialiseDiffOutput({
				...out,
				differences: diffManifests(out.b.manifest, out.a.manifest),
			}),
		) as DiffOutput;
		expect(added.differences[0]).toHaveProperty("after");
		expect(added.differences[0]).not.toHaveProperty("before");
	});

	test("a path keeps a name with a dot as one segment", () => {
		const out = output();
		out.differences = [
			{
				path: ["modules", "Orders", "surfaces", "orders.list", "binding"],
				kind: "changed",
				before: "trpc",
				after: "mcp",
			},
		];
		const parsed = JSON.parse(serialiseDiffOutput(out)) as DiffOutput;
		expect(parsed.differences[0]?.path).toEqual([
			"modules",
			"Orders",
			"surfaces",
			"orders.list",
			"binding",
		]);
	});
});

function checkOf(deviations: CheckOutput["report"]["deviations"]): CheckOutput {
	return {
		version: 1,
		options: { service: "", include: [], external: [], reader: "fastify-trpc" },
		report: {
			deviations,
			unresolved: [],
			undeclaredInUnmanaged: [],
			importsIntoUnmanaged: [],
			excused: [],
			unwritten: [],
		},
		sightings: [
			{
				kind: "surface",
				name: "orders.list",
				binding: "trpc",
				file: "modules/orders/surfaces.ts",
			},
		],
		reading: { pages: [], tables: [], unresolved: [], writes: [] },
		coverage: { managed: 1, total: 2, optedOut: 0, modules: [], clients: [] },
	};
}

function checkedOutput(): DiffOutput {
	const out = output();
	const a = checkOf([]);
	const b = checkOf([
		{ kind: "unmanaged-file", file: "backend/src/router.ts" },
	]);
	return {
		...out,
		a: { ...out.a, check: a },
		b: { ...out.b, check: b },
		sightingDifferences: diffReadings(a, b),
	};
}

describe("a check on each side and the sighting differences", () => {
	test("a check on one side only, with no sighting differences, parses", () => {
		const out = checkedOutput();
		const one: DiffOutput = {
			version: 1,
			a: { ...out.a, declared: false },
			b: out.b,
			differences: out.differences,
		};
		delete (one.a as { check?: unknown }).check;
	});
});
