import { describe, expect, test } from "vitest";
import type { MapModel } from "./kinds.js";
import {
	heldBy,
	heldKey,
	WRITTEN_POLICY,
	type Written,
	writtenIn,
	writtenPage,
} from "./written.js";

const HOSTILE = "</script><!--<script>alert(1)</script>\u2028\u2029&amp;";

const CASE = heldKey(["eval"], "name=Order.fulfil&case=late&after=50");

const written = (model: MapModel): Written => ({
	by: "map",
	project: HOSTILE,
	model,
	reads: {
		check: { words: HOSTILE },
		"theme/a.css": ":root {}\n",
		evals: {
			evals: [
				{
					name: "Order.fulfil",
					refused: `eval: cases/${HOSTILE}.history.json`,
				},
			],
		},
		[CASE]: {
			name: "Order.fulfil",
			history: { outcome: { words: HOSTILE, cut: false } },
		},
		"evalRuns?limit=50&name=Order.fulfil": { rows: [], next: null },
	},
});

const MODEL = {
	project: { name: HOSTILE },
	lanes: [],
	groups: [],
	cards: [],
	connectors: [],
} as unknown as MapModel;

const BUILT = { script: "console.log(1)", sheet: "body{}" };

describe("the written page", () => {
	test("a project's text, a case's name and its outcome among it, cannot leave the data block: it reads back whole, the page holds two script elements and no comment", () => {
		const page = writtenPage(BUILT, written(MODEL));
		expect(writtenIn(page)).toEqual(written(MODEL));
		expect(page.match(/<\/script>/g)).toHaveLength(2);
		expect(page).not.toContain("<!--");
		expect(page).not.toMatch(/[\u2028\u2029]/);
		expect(page).toContain(
			"<title>Psytogen observatory · &#60;/script&#62;&#60;!--",
		);
	});

	test("fetches nothing: its policy allows no source but its own inline text, and it names no other file", () => {
		const page = writtenPage(BUILT, written(MODEL));
		expect(page).toContain(`content="${WRITTEN_POLICY}"`);
		expect(WRITTEN_POLICY).toMatch(/^default-src 'none';/);
		expect(page).not.toMatch(/\ssrc=|<link|@import|url\(/);
	});

	test("a built script or sheet that would close its element is refused", () => {
		expect(() =>
			writtenPage({ ...BUILT, script: 'x="</script>"' }, written(MODEL)),
		).toThrow(/close its element/);
		expect(() =>
			writtenPage({ ...BUILT, sheet: "</style>" }, written(MODEL)),
		).toThrow(/close its element/);
	});

	test("answers the reads it holds, a query's pairs in any order, an eval's page with the list's entry, the map laid out from the model, and no other", () => {
		const held = heldBy(written(MODEL));
		expect(held(["check"], "")).toEqual({ words: HOSTILE });
		expect(held(["theme", "a.css"], "")).toBe(":root {}\n");
		expect(held(["map", "bands"], "")).toMatchObject({ mapped: 1 });
		expect(held(["map", "bands", "square"], "")).toMatchObject({ mapped: 1 });
		expect(held(["changes"], "")).toMatchObject({ state: "failed" });
		expect(held(["flows"], "")).toBeUndefined();
		expect(held(["check"], "worktree=a")).toBeUndefined();
		expect(held(["map", "nowhere"], "")).toBeUndefined();
		expect(held(["eval"], "after=50&case=late&name=Order.fulfil")).toEqual({
			name: "Order.fulfil",
			refused: `eval: cases/${HOSTILE}.history.json`,
			history: { outcome: { words: HOSTILE, cut: false } },
		});
		expect(held(["eval"], "name=Order.fulfil&case=late")).toBeUndefined();
		expect(held(["evalRuns"], "name=Order.fulfil&limit=50")).toEqual({
			rows: [],
			next: null,
		});
		expect(held(["evalRuns"], "name=Order.fulfil&limit=9")).toBeUndefined();
	});
});
