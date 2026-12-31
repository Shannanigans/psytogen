import {
	existsSync,
	mkdtempSync,
	readFileSync,
	rmSync,
	writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, test, vi } from "vitest";
import { addMigration } from "./add-migration.js";
import { fullProject } from "./fixtures.support.js";

vi.setConfig({ testTimeout: 30_000, hookTimeout: 60_000 });

const FLOWS = "backend/src/modules/Order/flows";
const FULFIL = `${FLOWS}/fulfil.ts`;

let dir: string;
beforeAll(() => {
	dir = mkdtempSync(join(tmpdir(), "psytogen-add-migration-"));
	fullProject(dir, "spa");
	bump(FULFIL, '"1"', '"2"');
});
afterAll(() => rmSync(dir, { recursive: true, force: true }));

const read = (file: string) => readFileSync(join(dir, file), "utf8");
const bump = (file: string, from: string, to: string) =>
	writeFileSync(
		join(dir, file),
		read(file).replace(`version: ${from}`, `version: ${to}`),
	);
const add = (from: string | undefined, flow = "fulfil") =>
	addMigration(dir, { module: "Order", flow, from });

describe("addMigration", () => {
	test("a flow's: the function, its test, and the entry and its import in the flow's file, after those there; again, nothing written and nothing by hand", () => {
		const done = add("1");
		expect(done.written).toEqual([
			`${FLOWS}/fulfil.from-1.test.ts`,
			`${FLOWS}/fulfil.from-1.ts`,
		]);
		expect(done.byHand).toHaveLength(2);
		expect(read(`${FLOWS}/fulfil.from-1.ts`)).toContain(
			"export const from1 = migration();",
		);
		const flow = read(FULFIL);
		expect(flow).toContain(
			'import { from0 } from "./fulfil.from-0.ts";\nimport { from1 } from "./fulfil.from-1.ts";\n// psytogen:imports\n',
		);
		expect(flow).toContain(
			'\t\t\t\t"0": from0,\n\t\t\t\t"1": from1,\n\t\t\t\t// psytogen:migrations\n',
		);
		const again = add("1");
		expect(again.written).toEqual([]);
		expect(again.byHand).toEqual([]);
		expect(again.insertions.map(({ outcome }) => outcome)).toEqual([
			"present",
			"present",
		]);
		expect(read(FULFIL)).toBe(flow);
	});

	test("an agent type's: a version of several words names its files and its function", () => {
		add("8-itself", "triage");
		expect(read(`${FLOWS}/triage.ts`)).toContain('"8-itself": from8_itself,');
		expect(read(`${FLOWS}/triage.from-8-itself.ts`)).toContain(
			"export const from8_itself = ",
		);
	});

	test.each([
		["no --from", undefined, "fulfil", /needs --from/],
		[
			"a --from no file is named by",
			"../1",
			"fulfil",
			/--from "\.\.\/1" is no/,
		],
		["the version the flow is at", "2", "fulfil", /is at version "2"/],
		["a flow that is not there", "1", "ship", /the flow "ship" is not in/],
	])("%s is refused, nothing written", (_, from, flow, why) => {
		const held = read(FULFIL);
		expect(() => add(from, flow)).toThrow(why);
		expect(read(FULFIL)).toBe(held);
		expect(existsSync(join(dir, `${FLOWS}/${flow}.from-2.ts`))).toBe(false);
	});

	test("an entry the command did not write is refused, nothing written", () => {
		const held = read(FULFIL).replace(
			"// psytogen:migrations",
			'"1.5": migration(),\n\t\t\t\t// psytogen:migrations',
		);
		writeFileSync(join(dir, FULFIL), held);
		expect(() => add("1.5")).toThrow(/did not write it/);
		expect(read(FULFIL)).toBe(held);
	});
});
