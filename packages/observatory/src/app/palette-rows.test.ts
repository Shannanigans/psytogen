import { expect, test } from "vitest";
import type { MapModel } from "../kinds.js";
import type { Placement } from "../layout.js";
import type { MapPlaced } from "../map-answers.js";
import { held } from "./keys.js";
import {
	matched,
	narrowed,
	PALETTE_ROWS,
	type PaletteRow,
	paletteRows,
} from "./palette-rows.js";

const card = (id: string, kind: string, name: string, module?: string) => ({
	id,
	kind,
	name,
	label: name,
	facts: [],
	...(module === undefined ? {} : { module }),
});

const placed = {
	mapped: 1,
	model: {
		cards: [
			card("flow:Order.fulfil", "flow", "Order.fulfil", "Order"),
			card("service:Order.place", "service", "place", "Order"),
			...Array.from({ length: 80 }, (_, i) =>
				card(`table:t${i}`, "table", `table${i}`, "Order"),
			),
		],
		groups: [
			{ id: "system:Stripe", kind: "system", title: "Stripe" },
			{ id: "client:web", kind: "client", title: "web" },
		],
		lanes: [
			{ id: "lane:Order", kind: "module", title: "Order" },
			{ id: "lane:Journal", kind: "module", title: "Journal" },
		],
	} as unknown as MapModel,
	placement: {
		lanes: [{ id: "lane:Order" }, { id: "lane:Journal" }],
	} as unknown as Placement,
} satisfies MapPlaced;

const heads = (rows: readonly PaletteRow[]) =>
	rows.map((r) => r.group).filter((g, i, all) => g !== all[i - 1]);

const of = (rows: readonly PaletteRow[], group: string) =>
	rows.filter((r) => r.group === group).map((r) => `${r.label} ${r.hint}`);

test("the index is grouped as the approved design: the screen's own acts and its modules by number, Go to, Choose with each mode and the theme, then the cards, flows and evals; the Map's find the cards alone, clients and outside systems among them", () => {
	const rows = paletteRows({
		screen: "map",
		keys: held("map"),
		offered: () => true,
		placed,
		evals: ["Order.fulfil-eval"],
	});
	expect(heads(rows)).toEqual([
		"Map",
		"Go to",
		"Choose",
		"Cards",
		"Flows",
		"Evals",
	]);
	expect(of(rows, "Map")).toEqual(
		expect.arrayContaining([
			"bands or rings b",
			"Module Order 1",
			"Module Journal 2",
		]),
	);
	expect(of(rows, "Go to")).toEqual([
		"Map g m",
		"Flows g f",
		"Instances g i",
		"Agents g a",
		"Users g u",
		"Evals g e",
		"Settings g s",
	]);
	expect(of(rows, "Choose")).toEqual([
		"the project p",
		"the worktree watched w",
		"Light n",
		"Dark n",
		"System n",
		"the sidebar: the screens by name, or by letter \\",
		"settings: the theme g s",
	]);
	expect(of(rows, "Flows")).toEqual(["Order.fulfil Flows"]);
	const alone = paletteRows({
		screen: "map",
		keys: held("map"),
		offered: () => true,
		placed,
		cardsAlone: true,
	});
	expect(alone.every((r) => r.go.to === "card")).toBe(true);
	expect(alone.map((r) => r.label)).toEqual(
		expect.arrayContaining(["Order.place", "Stripe", "web"]),
	);
	expect(
		heads(
			paletteRows({
				screen: "evals",
				keys: held("evals"),
				offered: () => true,
				placed,
				evals: ["Order.fulfil-eval"],
			}),
		).slice(0, 3),
	).toEqual(["Evals", "Go to", "Choose"]);
});

test("an act is listed only where its screen offers it now, one press each, a key whose presses are one act's listed once by its first; the palette, ?, the screens' g keys and a key of many acts not among them, Instances' states each a row of its own", () => {
	const offered = (act: string) => act !== "resume-instance";
	const acts = paletteRows({
		screen: "instances",
		keys: held("instances"),
		offered,
	}).flatMap((r) => (r.go.to === "act" ? [r.go.act] : []));
	expect(acts).toContain("end-instance");
	expect(acts).toContain("pause");
	for (const no of [
		"resume-instance",
		"palette",
		"keys",
		"instances",
		"open-instance",
	])
		expect(acts).not.toContain(no);
	const instances = paletteRows({
		screen: "instances",
		keys: held("instances"),
		offered,
	});
	expect(
		instances
			.filter((r) => r.go.to === "act" && r.go.act === "state")
			.map((r) => `${r.label} ${r.hint}`),
	).toEqual([
		"State not over 0",
		"State open 1",
		"State running 2",
		"State retrying 3",
		"State waiting 4",
		"State failing 5",
		"State held 6",
		"State over 7",
	]);
	const map = paletteRows({ screen: "map", keys: held("map"), offered });
	expect(
		map
			.filter((r) => r.kind === "zoom in" || r.kind === "zoom out")
			.map((r) => `${r.kind} ${r.hint}`),
	).toEqual(["zoom in +", "zoom out -"]);
	expect(map.filter((r) => r.go.to === "act" && r.go.act === "walk")).toEqual(
		[],
	);
	expect(
		paletteRows({
			screen: "instances",
			keys: held("instances"),
			offered: () => false,
		}).filter((r) => r.go.to === "act"),
	).toEqual([]);
});

test("at most PALETTE_ROWS rows are drawn, the count saying how many match; a word's start and a run rank first; an instance typed whole leads, never on the Map's find", () => {
	const rows = paletteRows({
		screen: "map",
		keys: [],
		offered: () => true,
		placed,
	});
	const all = narrowed(rows, "", true);
	expect(all.shown).toHaveLength(PALETTE_ROWS);
	expect(all.matching).toBe(rows.length);
	expect(narrowed(rows, "place", true).shown[0]?.row.label).toBe("Order.place");
	expect(narrowed(rows, "zzz", true).shown).toEqual([]);
	const id = narrowed(rows, "Order.fulfil:Order-3001", true).shown[0]?.row;
	expect(id?.go).toEqual({ to: "instance", id: "Order.fulfil:Order-3001" });
	expect(
		narrowed(rows, "Order.fulfil:Order-3001", false).shown.some(
			(m) => m.row.go.to === "instance",
		),
	).toBe(false);
	const [best, other] = [matched("of", "Order.fulfil"), matched("of", "proof")];
	expect((best?.score ?? 0) > (other?.score ?? 0)).toBe(true);
	expect(matched("of", "Order.fulfil")?.at).toEqual([0, 6]);
});
