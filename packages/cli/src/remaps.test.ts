import { expect, test } from "vitest";
import { remaps } from "./remaps.js";

const MANIFEST = {
	service: { name: "demo", path: "backend" },
	modules: [
		{
			kind: "module" as const,
			name: "Order",
			path: "backend/src/modules/Order",
			layer: "modules",
			pages: [],
			tables: [],
			entities: [],
			surfaces: [],
			evals: [
				{
					kind: "eval" as const,
					name: "fulfil",
					module: "Order",
					flow: "fulfil",
				},
			],
		},
	],
};

const OPTIONS = {
	service: "backend",
	include: ["backend/src/**/*.ts", "vendor/**/*.ts"],
	external: ["vendor/"],
	reader: "none" as const,
};

const CASES: [string, boolean][] = [
	["backend/src/modules/Order/service.ts", true],
	["backend\\src\\modules\\Order\\service.ts", true],
	["backend/src/node_modules/x/index.ts", false],
	["backend/src/dist/index.ts", false],
	["backend/src/.git/x.ts", false],
	["backend/src/.psytogen/evals/x.ts", false],
	["vendor/lib/index.ts", false],
	["backend/src/modules/Order/service.js", false],
	["backend/psytogen.ts", true],
	["psytogen.ts", false],
	["backend/prisma/schema.prisma", true],
	["prisma/schema.prisma", false],
	["backend/src/modules/Order/evals/fulfil/fulfil.json", true],
	["backend/src/modules/Order/evals/fulfil/other.json", false],
	["backend/src/modules/Order/evals/fulfil/cases", true],
	["backend/src/modules/Order/evals/fulfil/cases/late.history.json", true],
	["backend/src/modules/Order/evals/fulfil/cases/late.outcome.md", true],
	["backend/src/modules/Order/evals/fulfil/casesx/late.history.json", false],
];

test("the re-map rule: the include globs, the service's psytogen.ts and schema, an eval's committed result, its cases/ and each file under it; never node_modules, dist, .git, .psytogen or an external directory; with no globs recorded, .ts and .tsx", () => {
	expect(
		CASES.map(([file]) => [
			file,
			remaps(file, { manifest: MANIFEST, check: { options: OPTIONS } }),
		]),
	).toEqual(CASES);
	expect(
		["a/b.ts", "a/b.tsx", "a/b.js"].map((file) =>
			remaps(file, {
				manifest: MANIFEST,
				check: { options: { ...OPTIONS, include: [], external: [] } },
			}),
		),
	).toEqual([true, true, false]);
});
