import { fileURLToPath } from "node:url";
import { expect, test } from "vitest";
import { check } from "./checker.js";
import { extract } from "./extract.js";
import { readTree } from "./tree.js";

const FIXTURE = fileURLToPath(
	new URL("./fixtures/hand-written/", import.meta.url),
);

test("the hand-written fixture, extracted and checked against its own tree, has no deviations", async () => {
	const { manifest } = await extract(FIXTURE);
	const report = check({ manifest, tree: readTree(FIXTURE), sightings: [] });
	expect(report.deviations).toEqual([]);
	expect(report.undeclaredInUnmanaged).toEqual([]);
	expect(report.unresolved).toEqual([
		{
			file: "modules/orders/entities.ts",
			specifier: "../../../../primitives.js",
		},
		{
			file: "modules/orders/module.ts",
			specifier: "../../../../primitives.js",
		},
		{
			file: "modules/orders/pages.ts",
			specifier: "../../../../primitives.js",
		},
		{
			file: "modules/orders/surfaces.ts",
			specifier: "../../../../primitives.js",
		},
		{
			file: "modules/pricing/module.ts",
			specifier: "../../../../primitives.js",
		},
		{
			file: "modules/pricing/surfaces.ts",
			specifier: "../../../../primitives.js",
		},
		{ file: "psytogen.ts", specifier: "../../primitives.js" },
	]);
});
