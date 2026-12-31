import { readFileSync } from "node:fs";
import { join, posix } from "node:path";
import { parseSync } from "oxc-parser";
import { describe, expect, test } from "vitest";
import * as declare from "./declare.js";
import * as main from "./index.js";
import * as primitives from "./primitives.js";

const SOURCE = import.meta.dirname;

function loads(entry: string): { files: string[]; packages: string[] } {
	const files = new Set<string>();
	const packages = new Set<string>();
	const visit = (file: string): void => {
		if (files.has(file)) return;
		files.add(file);
		const { module } = parseSync(
			file,
			readFileSync(join(SOURCE, file), "utf8"),
		);
		const specifiers = [
			...module.staticImports
				.filter(
					(i) => i.entries.length === 0 || i.entries.some((e) => !e.isType),
				)
				.map((i) => i.moduleRequest.value),
			...module.staticExports.flatMap((e) =>
				e.entries
					.filter((entry) => entry.moduleRequest !== null && !entry.isType)
					.map((entry) => entry.moduleRequest?.value ?? ""),
			),
		];
		for (const specifier of specifiers) {
			if (specifier.startsWith(".")) {
				visit(
					posix.join(posix.dirname(file), specifier.replace(/\.js$/, ".ts")),
				);
			} else packages.add(specifier);
		}
	};
	visit(entry);
	return { files: [...files].sort(), packages: [...packages].sort() };
}

describe("the declare entry", () => {
	test("loads the helpers, the vocabulary and the places and nothing else: no package, nothing of the reader", () => {
		expect(loads("declare.ts")).toEqual({
			files: ["declare.ts", "layout.ts", "primitives.ts", "vocabulary.ts"],
			packages: [],
		});
	});

	test("@psytogen/flow's entries load nothing of this package, so none of the reader reaches a server through the engine", () => {
		for (const entry of ["index.ts", "schema.ts", "states.ts"]) {
			expect(
				loads(`../../flow/src/${entry}`).packages.filter((p) =>
					p.startsWith("@psytogen/mapper"),
				),
			).toEqual([]);
		}
	});

	test("the main entry exports no reading of a committed result: sightEvals is handed @psytogen/flow's readEvalResults", () => {
		expect("readEvalResults" in main).toBe(false);
	});

	test("the main entry loads the parser, which is why a project never imports it", () => {
		expect(loads("index.ts").packages).toContain("oxc-parser");
	});

	test("exports every helper the main entry exports, the same values", () => {
		const names = Object.keys(primitives).sort();
		expect(names).toContain("defineReadModel");
		expect(names).toContain("definePage");
		expect(Object.keys(declare).sort()).toEqual(names);
		for (const name of names) {
			const value = (primitives as Record<string, unknown>)[name];
			expect((declare as Record<string, unknown>)[name]).toBe(value);
			expect((main as Record<string, unknown>)[name]).toBe(value);
		}
	});

	test("the package exports it as ./declare beside the main entry, ./migration-frame and ./text, from the build", () => {
		const manifest = JSON.parse(
			readFileSync(join(SOURCE, "..", "package.json"), "utf8"),
		) as { exports: Record<string, unknown> };
		expect(manifest.exports).toEqual({
			".": { types: "./dist/index.d.ts", default: "./dist/index.js" },
			"./declare": {
				types: "./dist/declare.d.ts",
				default: "./dist/declare.js",
			},
			"./migration-frame": {
				types: "./dist/migration-frame.d.ts",
				default: "./dist/migration-frame.js",
			},
			"./text": { types: "./dist/text.d.ts", default: "./dist/text.js" },
		});
	});
});
