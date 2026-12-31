import {
	type DiffOutput,
	diffManifests,
	formatPath,
	type Manifest,
} from "@psytogen/mapper";
import { renderToString } from "react-dom/server";
import { expect, test } from "vitest";
import { changesOf, coverageRead } from "../changes.js";
import type { Deviated } from "../kinds.js";
import { placeMap } from "../layout.js";
import { readAs, readOf } from "../reading.js";
import {
	apart,
	ChangesPanel,
	CheckPanel,
	CoveragePanel,
} from "./map-overlays.js";
import { MapPanel } from "./map-panel.js";

const { "../../../mapper/src/fixtures/diff/diff.json": text = "" } =
	import.meta.glob<string>("../../../mapper/src/fixtures/diff/diff.json", {
		query: "?raw",
		import: "default",
		eager: true,
	});

const pair = JSON.parse(text) as DiffOutput;

const MARK = {
	added: "added",
	removed: "removed",
	changed: "changed",
} as const;

test("every difference of the fixture pair is one line of the panel, on the card its path falls on where the union draws one; a card one side holds alone is marked by it", () => {
	const lines = pair.differences.map((d) => ({
		mark: MARK[d.kind],
		text: formatPath(d.path),
		path: d.path,
	}));
	const { model, changes } = changesOf(pair, lines, {
		name: "main",
		commit: "1".repeat(40),
		head: "feature",
	});
	expect(changes.lines.map((l) => l.text)).toEqual(lines.map((l) => l.text));
	const ids = new Set(model.cards.map((c) => c.id));
	expect(Object.keys(changes.cards).filter((id) => !ids.has(id))).toEqual([]);
	const on = Object.fromEntries(
		changes.lines.map((l) => [l.text, l.card ?? "not drawn"]),
	);
	expect(on).toMatchObject({
		"stores.main.tables.old_ledger": expect.stringMatching(/^table:/),
		"stores.main.tables.audit_log": expect.stringMatching(/^table:/),
		"service.name": "not drawn",
		"layers.providers": "not drawn",
	});
	const old = on["stores.main.tables.old_ledger"] as string;
	expect(changes.cards[old]).toBe("removed");
	expect(changes.cards[on["stores.main.tables.audit_log"] as string]).toBe(
		"added",
	);
	expect(on["modules.Shipping"]).toBe("composition:Shipping");
	expect(changes.cards["composition:Shipping"]).toBe("added");
});

test("a file an entry point exports, added, is marked on that entry point alone, not on another already exporting it", () => {
	const side = (exports: string[]): Manifest => ({
		...pair.b.manifest,
		entryPoints: [
			{
				kind: "entrypoint",
				name: "@x/shipping",
				file: "modules/shipping/index.ts",
				values: [],
				types: [],
				exports: ["modules/shipping/a.ts", "modules/shipping/b.ts"],
			},
			{
				kind: "entrypoint",
				name: "@x/shipping/more",
				file: "modules/shipping/more.ts",
				values: [],
				types: [],
				exports,
			},
		],
	});
	const a = side(["modules/shipping/a.ts"]);
	const b = side(["modules/shipping/a.ts", "modules/shipping/b.ts"]);
	const differences = diffManifests(a, b);
	const { changes } = changesOf(
		{
			...pair,
			a: { ...pair.a, manifest: a },
			b: { ...pair.b, manifest: b },
			differences,
		},
		differences.map((d) => ({
			mark: MARK[d.kind],
			text: formatPath(d.path),
			path: d.path,
		})),
		{ name: "main", commit: "1".repeat(40), head: "feature" },
	);
	expect(changes.cards).toEqual({
		"entry-point:Shipping.@x/shipping/more": "changed",
	});
});

test("a file of a module of the server's composition starting to take another module's falls on that module's card, marked changed; a module holding a part's new import falls on no card", () => {
	const side = (
		takes: Record<string, string[]>,
		imports: string[],
	): Manifest => ({
		...pair.b.manifest,
		modules: pair.b.manifest.modules.map((m) =>
			m.name === "Shipping"
				? { ...m, takes }
				: m.name === "Orders"
					? { ...m, imports }
					: m,
		),
	});
	const a = side({}, ["Pricing"]);
	const b = side({ "modules/shipping/rates.ts": ["modules/orders/rule.ts"] }, [
		"Pricing",
		"Shipping",
	]);
	const differences = diffManifests(a, b);
	const { changes } = changesOf(
		{
			...pair,
			a: { ...pair.a, manifest: a },
			b: { ...pair.b, manifest: b },
			differences,
		},
		differences.map((d) => ({
			mark: MARK[d.kind],
			text: formatPath(d.path),
			path: d.path,
		})),
		{ name: "main", commit: "1".repeat(40), head: "feature" },
	);
	expect({
		cards: changes.cards,
		on: changes.lines.map((l) => [l.text, l.card ?? "not drawn"]),
	}).toEqual({
		cards: { "composition:Shipping": "changed" },
		on: [
			["modules.Orders.imports.Shipping", "not drawn"],
			[
				'modules.Shipping.takes["modules/shipping/rates.ts"]',
				"composition:Shipping",
			],
		],
	});
});

test("a repository and a gateway only the older side holds are drawn on the map, marked removed, as a removed card is", () => {
	const orders = (m: Manifest) => m.modules.find((x) => x.name === "Orders");
	const a: Manifest = structuredClone(pair.a.manifest);
	const held = orders(a);
	if (held === undefined) throw new Error("no Orders");
	held.repositories = [
		{
			kind: "repository",
			name: "insertRefund",
			module: "Orders",
			file: "orders/refunds.ts",
		},
	];
	held.gateways = [
		{
			kind: "gateway",
			name: "chargeCard",
			module: "Orders",
			file: "orders/card.ts",
		},
	];
	const diff: DiffOutput = {
		...pair,
		a: { ...pair.a, manifest: a },
		differences: diffManifests(a, pair.b.manifest),
	};
	const { model, changes } = changesOf(
		diff,
		diff.differences.map((d) => ({
			mark: MARK[d.kind],
			text: formatPath(d.path),
			path: d.path,
		})),
		{ name: "main", commit: "1".repeat(40), head: "feature" },
	);
	const gone = ["repository:Orders.insertRefund", "gateway:Orders.chargeCard"];
	const ids = new Set(model.cards.map((c) => c.id));
	expect(gone.map((id) => [ids.has(id), changes.cards[id]])).toEqual([
		[true, "removed"],
		[true, "removed"],
	]);
});

test("a module that holds parts, added or removed whole, is marked on its lane and listed among the lines drawn, not among those the map does not draw", () => {
	const whole = pair.a.manifest;
	const without: Manifest = {
		...structuredClone(whole),
		modules: whole.modules.filter((m) => m.name !== "Orders"),
	};
	const marked = (a: Manifest, b: Manifest) => {
		const differences = diffManifests(a, b);
		const { model, changes } = changesOf(
			{
				...pair,
				a: { ...pair.a, manifest: a },
				b: { ...pair.b, manifest: b },
				differences,
			},
			differences.map((d) => ({
				mark: MARK[d.kind],
				text: formatPath(d.path),
				path: d.path,
			})),
			{ name: "main", commit: "1".repeat(40), head: "feature" },
		);
		const line = changes.lines.find((l) => l.text === "modules.Orders");
		const panel = renderToString(
			<ChangesPanel
				changes={readAs(changes)}
				deviations={model.deviations.length}
				waiting=""
				place={() => undefined}
				check={() => undefined}
			/>,
		);
		return [
			model.lanes.some((l) => l.id === "lane:Orders"),
			changes.lanes["lane:Orders"],
			line?.lane,
			panel.includes("not drawn on the map"),
		];
	};
	expect(marked(without, whole)).toEqual([true, "added", "lane:Orders", false]);
	expect(marked(whole, without)).toEqual([
		true,
		"removed",
		"lane:Orders",
		false,
	]);
});

test("a newer side opting out one more file than the main branch draws +1 in amber, the file marked added; one it no longer opts out is listed removed; each opt-out lists the lines check found it excuses, and no other file's", () => {
	const base = pair.a.manifest;
	const optOuts = (files: string[]): NonNullable<Manifest["optOuts"]> =>
		Object.fromEntries(files.map((f) => [f, { why: `why ${f}`, hash: "ab" }]));
	const here: Manifest = {
		...base,
		optOuts: optOuts(["modules/orders/a.ts", "modules/orders/b.ts"]),
	};
	const read = coverageRead(
		here,
		{
			coverage: {
				managed: 10,
				total: 12,
				optedOut: 2,
				modules: [{ name: "Orders", managed: 10, optedOut: 2 }],
				clients: [],
			},
			report: {
				excusedLines: [
					{ file: "modules/orders/b.ts", form: "import", text: "import(x)" },
					{ file: "modules/orders/c.ts", form: "import", text: "import(y)" },
				],
			},
		},
		readAs({
			name: "main",
			commit: "1".repeat(40),
			head: "feature",
			side: {
				manifest: {
					...base,
					optOuts: optOuts(["modules/orders/a.ts", "modules/orders/c.ts"]),
				},
			},
		}),
	);
	expect(read.optOuts.map((o) => [o.file, o.added, o.excuses])).toEqual([
		["modules/orders/a.ts", false, []],
		["modules/orders/b.ts", true, [{ form: "import", text: "import(x)" }]],
	]);
	expect(readOf(read.against)?.removed.map((o) => o.file)).toEqual([
		"modules/orders/c.ts",
	]);
	const html = renderToString(
		<CoveragePanel coverage={readAs(read)} frameLane={() => undefined} />,
	);
	expect(html).toMatch(
		/class="cov-fig warn"[^>]*>.*?<span class="big">\+1<\/span>/s,
	);
	expect(html).toMatch(/10(?:<!-- -->)?\/(?:<!-- -->)?12/);
	expect(html).toMatch(
		/class="cov-opt-excuses".*?>import<\/span><span class="v">import\(x\)/s,
	);
	expect(html).not.toContain("import(y)");
	expect(html).toMatch(/8(?:<!-- -->)?\/(?:<!-- -->)?12/);
});

test("the coverage tags are drawn apart: a tag running into one before it moves away from the fence by whole steps of its height until it meets none, a tag clear of the others stays where its lane puts it", () => {
	const tags = [
		{ id: "Router", at: [0, 10], size: [86, 31], away: [0, 1] },
		{ id: "Journal", at: [40, 10], size: [86, 31], away: [0, 1] },
		{ id: "Mcp", at: [80, 10], size: [86, 31], away: [0, 1] },
		{ id: "Order", at: [300, 10], size: [86, 31], away: [0, 1] },
		{ id: "ring", at: [500, 500], size: [132, 31], away: [0.6, 0.8] },
		{ id: "next", at: [510, 505], size: [132, 31], away: [0.6, 0.8] },
	] as const;
	const moved = apart(tags, 3);
	const boxes = tags.map((t) => {
		const [x, y] = moved.get(t.id) ?? [Number.NaN, Number.NaN];
		return { x, y, w: t.size[0], h: t.size[1] };
	});
	const meeting = boxes.flatMap((a, i) =>
		boxes
			.slice(i + 1)
			.filter(
				(b) =>
					a.x < b.x + b.w &&
					b.x < a.x + a.w &&
					a.y < b.y + b.h &&
					b.y < a.y + a.h,
			)
			.map((b) => [a, b]),
	);
	expect({ meeting, moved: [...moved] }).toEqual({
		meeting: [],
		moved: [
			["Router", [0, 10]],
			["Journal", [40, 44]],
			["Mcp", [80, 78]],
			["Order", [300, 10]],
			["ring", [500, 500]],
			["next", [510 + 0.6 * 34, 505 + 0.8 * 34]],
		],
	});
});

test("the Check panel lists every deviation in its order, one on the map a button choosing its place, one on a lane or a client saying which, one with none off and saying why; with none it says check passes; the Changes panel counts them under Would fail check and opens the Check panel; a card a deviation is placed on says it in red in its panel", () => {
	const { model } = changesOf(pair, [], {
		name: "main",
		commit: "1".repeat(40),
		head: "feature",
	});
	const card = model.cards[0]?.id ?? "";
	const client = model.groups.find((g) => g.kind === "client")?.id ?? "";
	const deviations: Deviated[] = [
		{ line: "first", at: { kind: "card", id: card } },
		{ line: "second", at: { kind: "none", why: "the declaration" } },
		{ line: "first", at: { kind: "lane", id: "lane:Orders" } },
		{ line: "third", at: { kind: "group", id: client } },
	];
	const panel = renderToString(
		<CheckPanel model={{ ...model, deviations }} choose={() => undefined} />,
	);
	expect(
		[
			...panel.matchAll(
				/<button type="button" class="([^"]*)"[^>]*>.*?<\/button>/g,
			),
		].map(([row, cls]) => [cls, row.replace(/<[^>]+>/g, "")]),
	).toEqual([
		["lnk change", "!first"],
		["lnk change off", "!second · not on the map: the declaration"],
		["lnk change", "!first · on the map: the lane Orders"],
		["lnk change", "!third · on the map: the client web"],
	]);
	expect(panel).toContain("4 deviations, 3 on the map");
	expect(
		renderToString(
			<CheckPanel
				model={{ ...model, deviations: [] }}
				choose={() => undefined}
			/>,
		),
	).toContain("check passes: it reports no deviation.");
	const { changes } = changesOf(pair, [], {
		name: "main",
		commit: "1".repeat(40),
		head: "feature",
	});
	const failing = (count: number) =>
		renderToString(
			<ChangesPanel
				changes={readAs(changes)}
				deviations={count}
				waiting=""
				place={() => undefined}
				check={() => undefined}
			/>,
		).replace(/<[^>]+>/g, "");
	expect(failing(0)).not.toContain("Would fail check");
	expect(failing(4)).toContain(
		"Would fail check4!the Check panel lists each, where the map draws it · c",
	);
	const selected = (deviated: readonly Deviated[]) =>
		renderToString(
			MapPanel({
				model: { ...model, deviations: deviated },
				placement: placeMap(model, "bands"),
				selected: card,
				choose: () => undefined,
				frameLane: () => undefined,
			}),
		);
	expect(selected(deviations)).toContain(
		'<div class="note-line deviates">first</div>',
	);
	expect(selected([])).not.toContain("deviates");
});

test("the changes panel ends on the command that prints its lines: the two commits compared, or the working tree against one", () => {
	const ending = (b: Pick<DiffOutput["b"], "ref" | "commit">) => {
		const { changes } = changesOf({ ...pair, b: { ...pair.b, ...b } }, [], {
			name: "main",
			commit: "1".repeat(40),
			head: null,
		});
		return renderToString(
			<ChangesPanel
				changes={readAs(changes)}
				deviations={0}
				waiting=""
				place={() => undefined}
				check={() => undefined}
			/>,
		).replace(/<[^>]+>/g, "");
	};
	expect(ending({ ref: "feature", commit: "2".repeat(40) })).toContain(
		"feature against main at 1111111 · what psytogen diff main feature prints",
	);
	expect(ending({ ref: ":worktree", commit: null })).toContain(
		"the working tree against main at 1111111 · what psytogen diff main :worktree prints",
	);
});
