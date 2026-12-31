import { cpSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, describe, expect, test } from "vitest";
import { extract } from "./extract.js";
import {
	currentVersion,
	type FactEvolutionRead,
	sightFactEvolution,
	unreadableAt,
} from "./fact-evolution.js";
import type { Manifest } from "./manifest.js";

const FIXTURE = fileURLToPath(
	new URL("../fixtures/fact-evolution/", import.meta.url),
);
const FACTS_FIXTURE = fileURLToPath(
	new URL("../fixtures/facts/", import.meta.url),
);
const ORDER = "backend/src/modules/Order/facts.ts";
const STOCK = "backend/src/modules/Stock/facts.ts";
const STOCK_LINE = {
	file: STOCK,
	text: "versions is not an object literal of whole numbers: versions = { ...base }",
};
const NOT_A_HISTORY =
	"a history not read: not { facts: [{ kind, version? }, …] }";

const scratch = mkdtempSync(join(tmpdir(), "psytogen-fact-evolution-"));
afterAll(() => rmSync(scratch, { recursive: true, force: true }));

let copies = 0;
function copy(files: Readonly<Record<string, string>>): string {
	copies += 1;
	const root = join(scratch, `copy-${copies}`);
	cpSync(FIXTURE, root, { recursive: true });
	for (const [path, text] of Object.entries(files)) {
		mkdirSync(dirname(join(root, path)), { recursive: true });
		writeFileSync(join(root, path), text);
	}
	return root;
}

async function manifestOf(root: string): Promise<Manifest> {
	const { manifest } = await extract(root, { service: "backend" });
	return manifest;
}

function history(facts: ReadonlyArray<[string, number?]>): string {
	return JSON.stringify({
		id: "h",
		facts: facts.map(([kind, version], i) => ({
			entityId: "Order-1",
			seq: i + 1,
			kind,
			payload: { type: kind },
			recordedAt: "2026-11-05T00:00:00.000Z",
			...(version === undefined ? {} : { version }),
		})),
	});
}

describe("sightFactEvolution", () => {
	test("the fixture: Order's versions and upcast read through as const satisfies and satisfies, Stock's spread one line, the history under backend/test/fixtures/ recorded", async () => {
		const sighted = sightFactEvolution(
			FIXTURE,
			await manifestOf(FIXTURE),
			"backend",
		);
		expect(sighted.modules).toEqual([
			{
				module: "Order",
				file: ORDER,
				versions: { OrderCreated: 3, OrderShipped: 2 },
				upcast: ["OrderCreated@1", "OrderShipped@1"],
			},
		]);
		expect(sighted.unread).toEqual([STOCK_LINE]);
		expect(sighted.recorded).toEqual([
			{ kind: "flow_started", version: 1 },
			{ kind: "OrderCreated", version: 1 },
			{ kind: "OrderShipped", version: 1 },
		]);
	});

	test("a facts.ts exporting neither name is not read and gives no line (the fixture facts)", async () => {
		expect(
			sightFactEvolution(
				FACTS_FIXTURE,
				await manifestOf(FACTS_FIXTURE),
				"backend",
			),
		).toEqual({ modules: [], recorded: [], unread: [] });
	});

	test("each form not read is one line naming the file, the module not read: a computed key, a call, 1 + 2, a version 0, a spread in upcast, a key not <kind>@<from>, export { current as versions }, a let, a function, export * as versions, a declare const, a bare export * from with neither name, a file that does not parse", async () => {
		const manifest = await manifestOf(FIXTURE);
		const cases: ReadonlyArray<[string, string]> = [
			[
				'export const versions = { ["OrderCreated"]: 3 };\n',
				'versions is not an object literal of whole numbers: versions = { ["OrderCreated"]: 3 }',
			],
			[
				'export const versions = Object.fromEntries([["OrderCreated", 3]]);\n',
				'versions is not an object literal of whole numbers: versions = Object.fromEntries([["OrderCreated", 3]])',
			],
			[
				"export const versions = {\n\tOrderCreated: 1 + 2,\n} as const;\n",
				"versions is not an object literal of whole numbers: versions = {",
			],
			[
				"export const versions = { OrderCreated: 0 };\n",
				"versions is not an object literal of whole numbers: versions = { OrderCreated: 0 }",
			],
			[
				"export const versions = { OrderCreated: 2 };\nexport const upcast = { ...steps };\n",
				'upcast is not an object literal keyed "<kind>@<from>": upcast = { ...steps }',
			],
			[
				'export const versions = { OrderCreated: 2 };\nexport const upcast = { "OrderCreated@one": (p: unknown) => p };\n',
				'upcast is not an object literal keyed "<kind>@<from>": upcast = { "OrderCreated@one": (p: unknown) => p }',
			],
			[
				"const current = { OrderCreated: 2 };\nexport { current as versions };\n",
				"versions is exported, but not as an exported const of an object literal",
			],
			[
				"export let versions = { OrderCreated: 2 };\n",
				"versions is exported, but not as an exported const of an object literal",
			],
			[
				"export const versions = { OrderCreated: 2 };\nexport function upcast() {}\n",
				"upcast is exported, but not as an exported const of an object literal",
			],
			[
				'export * as versions from "./more.ts";\n',
				"versions is exported, but not as an exported const of an object literal",
			],
			[
				"export declare const versions: { OrderCreated: 2 };\n",
				"versions is exported, but not as an exported const of an object literal",
			],
			[
				'export * from "./more.ts";\n',
				"versions and upcast may come through export * from …, which is not read",
			],
			["export const versions = {\n", "facts.ts does not parse"],
		];
		for (const [text, line] of cases) {
			const root = copy({ [ORDER]: text });
			const sighted = sightFactEvolution(root, manifest, "backend");
			expect(sighted.modules, text).toEqual([]);
			expect(sighted.unread, text).toEqual([
				{ file: ORDER, text: line },
				STOCK_LINE,
			]);
			expect(sighted.recorded, text).toEqual([]);
		}
	});

	test("a history not of the form is one line at it; one outside <service>/src and <service>/test is not read", async () => {
		const root = copy({
			"backend/test/fixtures/no-kind.history.json": JSON.stringify({
				facts: [{ seq: 1 }],
			}),
			"backend/test/fixtures/version-0.history.json": history([
				["OrderCreated", 0],
			]),
			"backend/src/modules/Order/evals/fulfil/fulfil.history.json": "not JSON",
			"backend/src/modules/Order/evals/fulfil/later.history.json": history([
				["OrderCreated", 2],
				["OrderShipped"],
			]),
			"backend/elsewhere/outside.history.json": history([["OrderShipped", 7]]),
			"backend/test/fixtures/no-facts.history.json": JSON.stringify({
				id: "x",
			}),
		});
		const sighted = sightFactEvolution(
			root,
			await manifestOf(FIXTURE),
			"backend",
		);
		expect(sighted.unread).toEqual([
			STOCK_LINE,
			{
				file: "backend/src/modules/Order/evals/fulfil/fulfil.history.json",
				text: NOT_A_HISTORY,
			},
			{
				file: "backend/test/fixtures/no-facts.history.json",
				text: NOT_A_HISTORY,
			},
			{
				file: "backend/test/fixtures/no-kind.history.json",
				text: NOT_A_HISTORY,
			},
			{
				file: "backend/test/fixtures/version-0.history.json",
				text: NOT_A_HISTORY,
			},
		]);
		expect(sighted.recorded).toEqual([
			{ kind: "OrderCreated", version: 2 },
			{ kind: "OrderShipped", version: 1 },
			{ kind: "flow_started", version: 1 },
			{ kind: "OrderCreated", version: 1 },
			{ kind: "OrderShipped", version: 1 },
		]);
		expect(
			sighted.recorded.some(
				(r) => r.kind === "OrderShipped" && r.version === 7,
			),
		).toBe(false);
	});

	test("no module read: no history read, a malformed one among them, and no line for it", async () => {
		const root = copy({
			[ORDER]:
				'import { Schema } from "effect";\n\nexport const Fact = Schema.Struct({});\n',
			"backend/test/fixtures/broken.history.json": "{",
		});
		expect(
			sightFactEvolution(root, await manifestOf(FIXTURE), "backend"),
		).toEqual({ modules: [], recorded: [], unread: [STOCK_LINE] });
	});

	test("unreadableAt: a whole chain reads; a gap, a version above the current and a version 0 do not; a kind absent is at 1", () => {
		const read: FactEvolutionRead = {
			module: "Order",
			file: ORDER,
			versions: { OrderCreated: 3 },
			upcast: ["OrderCreated@1", "OrderCreated@2"],
		};
		expect(currentVersion(read, "OrderCreated")).toBe(3);
		expect([1, 2, 3].map((v) => unreadableAt(read, "OrderCreated", v))).toEqual(
			[false, false, false],
		);
		const gap: FactEvolutionRead = { ...read, upcast: ["OrderCreated@1"] };
		expect([1, 2, 3].map((v) => unreadableAt(gap, "OrderCreated", v))).toEqual([
			true,
			true,
			false,
		]);
		expect(unreadableAt(read, "OrderCreated", 4)).toBe(true);
		expect(unreadableAt(read, "OrderCreated", 0)).toBe(true);
		expect(unreadableAt(read, "OrderCreated", 1.5)).toBe(true);
		expect(currentVersion(read, "OrderShipped")).toBe(1);
		expect(unreadableAt(read, "OrderShipped", 1)).toBe(false);
		expect(unreadableAt(read, "OrderShipped", 2)).toBe(true);
	});
});
