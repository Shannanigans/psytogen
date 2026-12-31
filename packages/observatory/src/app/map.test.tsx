import type { Manifest } from "@psytogen/mapper";
import { renderToString } from "react-dom/server";
import { expect, test } from "vitest";
import { ARRANGEMENTS, CONNECTORS, KEYS } from "../frame.js";
import {
	type Card,
	CONNECTOR_KINDS,
	type MapModel,
	MODULE_CARDS,
	partName,
} from "../kinds.js";
import { type Box, placeMap } from "../layout.js";
import { drawnOnSelection, litBy } from "../lit.js";
import { mapModel } from "../map.js";
import { connectorPath, routeMap } from "../route.js";
import {
	around,
	type Camera,
	fit,
	framedLegibly,
	LEGIBLE,
	mapPoint,
	opening,
	openingOf,
	panePoint,
	resized,
	TOOLS,
	type View,
	within,
	zoomed,
	zoomLimits,
} from "./camera.js";
import { CheckReadout } from "./frame.js";
import { Tabs } from "./instance-screen.js";
import { faces, keyOf } from "./keys.js";
import { MapDrawing } from "./map-drawing.js";
import { MapPanel } from "./map-panel.js";
import { MapTools } from "./map-screen.js";
import {
	cardWords,
	cut,
	type Measure,
	mapWords,
	type TextClass,
	twoLines,
} from "./words.js";

const FIXTURES = import.meta.glob<Manifest>(
	[
		"../../../mapper/fixtures/**/manifest.json",
		"../../../mapper/src/fixtures/manifests/*.json",
		"!../../../mapper/src/fixtures/manifests/*.expected.json",
	],
	{ import: "default", eager: true },
);

const MODELS = Object.entries(FIXTURES)
	.sort(([a], [b]) => a.localeCompare(b))
	.map(([file, manifest]) => ({ file, model: mapModel(manifest) }));

const mono: Measure = (cls, text) =>
	text.length * (cls === "cl" || cls === "ct" ? 6 : 7);

function reachOf(model: MapModel, id: string) {
	const grow = (from: "from" | "to", to: "from" | "to") => {
		const seen = new Set([id]);
		for (let size = 0; size !== seen.size; ) {
			size = seen.size;
			for (const c of model.connectors) if (seen.has(c[from])) seen.add(c[to]);
		}
		return seen;
	};
	const down = grow("from", "to");
	const up = grow("to", "from");
	return {
		cards: [...down, ...up].filter((c) => c !== id),
		connectors: model.connectors
			.filter((c) => down.has(c.from) || up.has(c.to))
			.map((c) => c.id),
	};
}

const sorted = (ids: Iterable<string>) => [...new Set(ids)].sort();

const TEXT = { "&gt;": ">", "&lt;": "<", "&quot;": '"', "&#x27;": "'" };

const ids = (markup: string, pattern: RegExp) =>
	[...markup.matchAll(pattern)].map(([, id = ""]) =>
		id
			.replace(/&(?:gt|lt|quot|#x27);/g, (e) => TEXT[e as keyof typeof TEXT])
			.replaceAll("&amp;", "&"),
	);

const between = (markup: string, from: string, to: string) => {
	const at = markup.indexOf(from);
	return markup.slice(at, markup.indexOf(to, at));
};

const shapeOf = (markup: string, from: string, to: string): Box[] =>
	[
		...(between(markup, from, to).match(/ d="([^"]*)"/)?.[1] ?? "").matchAll(
			/M(-?[\d.]+) (-?[\d.]+)h(-?[\d.]+)v(-?[\d.]+)/g,
		),
	].map(([, x, y, w, h]) => ({
		x: Number(x),
		y: Number(y),
		w: Number(w),
		h: Number(h),
	}));

const MIDDLE = ["cl", "ct", "dm"];

function textDrawn(markup: string) {
	const cards = [
		...markup.matchAll(
			/<g class="n [^"]*" data-id="[^"]*" style="transform:translate\((-?[\d.]+)px, ?(-?[\d.]+)px\)">/g,
		),
	];
	return [
		...markup.matchAll(
			/<text class="([^" ]*)[^"]*" x="([^"]*)" y="([^"]*)"(?: text-anchor="([^"]*)")?>([^<]*)<\/text>/g,
		),
	].map((m) => {
		const [, cls = "", x = "", y = "", anchor, raw = ""] = m;
		const card = cards.findLast(
			(c) => c.index < m.index && markup.indexOf("</g>", c.index) > m.index,
		);
		const [dx, dy] =
			card === undefined ? [0, 0] : [Number(card[1]), Number(card[2])];
		const [text = ""] = ids(raw, /^(.*)$/g);
		const w = cls === "dm" ? 7 : mono(cls as TextClass, text);
		const along =
			anchor ?? (cls === "ct" ? "end" : cls === "dm" ? "middle" : "start");
		const middle = MIDDLE.includes(cls);
		const box = {
			x:
				Number(x) + dx - (along === "middle" ? w / 2 : along === "end" ? w : 0),
			y: Number(y) + dy - (middle ? 5.5 : 10),
			w,
			h: middle ? 11 : 13,
		};
		return { text: `${cls} ${text}`, box };
	});
}

const inside = (boxes: readonly Box[], [x, y]: readonly [number, number]) =>
	boxes.filter((b) => x >= b.x && x <= b.x + b.w && y >= b.y && y <= b.y + b.h)
		.length;

const pointsOf = (b: Box) =>
	[0, 0.5, 1].flatMap((i) =>
		[0, 0.5, 1].map((j) => [b.x + b.w * i, b.y + b.h * j] as const),
	);

test("a selected card lights no card or connector the model's connectors do not reach it by or from, and every card a chain of the lines code runs along does; drawn, the card sel, the lit cards reach, the lit connectors hot and last, and in every style every connector painted before every title and every card with its stretch under a card or any text cut, the lit ones in a group of their own that the glow is drawn on, then after the cards once clipped to the cards less their text and once clipped to the text, each copy a layer of the connectors not lit and a layer of the lit ones, and nothing else of a connector after a card; in either arrangement, changes and deviations marked, every text drawn and every card's label row end to end under the cut, inside the text's clip and outside the cards'", () => {
	const { model } = MODELS.reduce((a, b) =>
		b.model.connectors.length > a.model.connectors.length ? b : a,
	);
	expect(model.connectors.length).toBeGreaterThan(20);
	const placement = placeMap(model, "bands");
	const layout = routeMap(model, placement);
	for (const { model: each } of MODELS) {
		const runs = {
			...each,
			connectors: each.connectors.filter(
				(c) => CONNECTOR_KINDS[c.kind].selection === "runs",
			),
		};
		for (const card of each.cards) {
			const lit = litBy(each, card.id);
			const reach = reachOf(each, card.id);
			expect([
				card.id,
				[...lit.cards].filter((c) => !reach.cards.includes(c)),
				[...lit.connectors].filter((c) => !reach.connectors.includes(c)),
				reachOf(runs, card.id).cards.filter((c) => !lit.cards.has(c)),
			]).toEqual([card.id, [], [], []]);
		}
	}
	const FULL = '<g class="edges" mask="url(#off-cards)">';
	const FAINT = '<g class="edges under" clip-path="url(#under-cards)">';
	const TEXT_COPY = '<g class="edges under on-text" clip-path="url(#on-text)">';
	const GLOW = '<g class="edges glow">';
	const LIT = '<g class="lit">';
	const layers = (g: string) => [
		ids(between(g, '<g class="plain">', LIT), /<g data-id="([^"]*)">/g),
		sorted(ids(g.slice(g.indexOf(LIT)), /<g data-id="([^"]*)">/g)),
	];
	const selected = model.cards.find(
		(c) => litBy(model, c.id).connectors.size > 1,
	)?.id;
	if (selected === undefined) throw new Error("no card reaches two");
	const lit = litBy(model, selected);
	const quiet = drawnOnSelection(model);
	const shown = layout.routes
		.map((r) => r.id)
		.filter((id) => lit.connectors.has(id) || !quiet.has(id));
	for (const { style } of CONNECTORS.styles) {
		const markup = renderToString(
			<svg>
				<title>map</title>
				<MapDrawing
					model={model}
					placement={placement}
					paths={layout.routes.map((r) => ({
						id: r.id,
						path: connectorPath(r, style),
					}))}
					selected={selected}
					lit={lit}
					measure={mono}
				/>
			</svg>,
		);
		const full = between(markup, FULL, '<g class="furniture">');
		const faint = between(markup, FAINT, TEXT_COPY);
		const onText = markup.slice(markup.indexOf(TEXT_COPY));
		const drawn = ids(full, /<g data-id="([^"]*)">/g);
		const painted = (pattern: RegExp) =>
			[...markup.matchAll(pattern)].map((m) => m.index);
		const plates = painted(/<g class="n |<text class="/g);
		const faintAt = markup.indexOf(FAINT);
		expect({
			style,
			sel: ids(markup, /<g class="n [^"]* sel" data-id="([^"]*)"/g),
			reach: sorted(ids(markup, /<g class="n [^"]* reach" data-id="([^"]*)"/g)),
			drawn: sorted(drawn),
			hot: drawn.slice(drawn.length - lit.connectors.size).sort(),
			hotMarked: sorted(
				ids(full, /<g data-id="([^"]*)"><path class="e [^"]* hot"/g),
			),
			glow: sorted(
				ids(
					between(markup, GLOW, '<g class="furniture">'),
					/<g data-id="([^"]*)">/g,
				),
			),
			faint: [faint, onText].map(layers),
			ends: [full, faint, onText].map(
				(g) => [...g.matchAll(/<circle class="end/g)].length,
			),
			edgeGroups: [...markup.matchAll(/<g class="edges[^>]*>/g)].map(
				([g]) => g,
			),
			fullBefore: painted(/<path class="e |<circle class="end/g).filter(
				(at) => at > Math.min(...plates) && at < faintAt,
			).length,
			platesAfter: plates.filter((at) => at > faintAt).length,
		}).toEqual({
			style,
			sel: [selected],
			reach: sorted(lit.cards),
			drawn: sorted(shown),
			hot: sorted(lit.connectors),
			hotMarked: sorted(lit.connectors),
			glow: sorted(lit.connectors),
			faint: [0, 1].map(() => [
				drawn.filter((id) => !lit.connectors.has(id)),
				sorted(lit.connectors),
			]),
			ends: [shown.length, shown.length, shown.length],
			edgeGroups: [FULL, GLOW, FAINT, TEXT_COPY],
			fullBefore: 0,
			platesAfter: 0,
		});
	}
	const lane = model.lanes[0]?.id ?? "";
	const client = model.groups.find((g) => g.kind === "client")?.id ?? "";
	for (const arrangement of ARRANGEMENTS) {
		const placed = placeMap(model, arrangement);
		const marked = placed.cards[0]?.id ?? "";
		const deviating = placed.cards[1]?.id ?? "";
		const deviated: MapModel = {
			...model,
			deviations: [
				{ line: "a", at: { kind: "card", id: deviating } },
				{ line: "b", at: { kind: "lane", id: model.lanes[1]?.id ?? "" } },
				{ line: "c", at: { kind: "group", id: client } },
				{ line: "d", at: { kind: "none", why: "e" } },
			],
		};
		const markup = renderToString(
			<svg>
				<title>map</title>
				<MapDrawing
					model={deviated}
					placement={placed}
					paths={[]}
					selected={undefined}
					lit={{ cards: new Set(), connectors: new Set() }}
					measure={mono}
					marks={{
						cards: { [marked]: "added" },
						connectors: {},
						lanes: { [lane]: "changed" },
					}}
				/>
			</svg>,
		);
		const cut = shapeOf(markup, '<mask id="off-cards"', "</mask>");
		const cards = shapeOf(markup, '<clipPath id="under-cards"', "</clipPath>");
		const text = shapeOf(markup, '<clipPath id="on-text"', "</clipPath>");
		const drawn = textDrawn(markup);
		expect({
			arrangement,
			marks: drawn.filter((t) =>
				/^dm |^(lane-name|client-title) [~!] /.test(t.text),
			).length,
			deviates: ids(
				markup,
				/<g class="n [^"]* deviates[^"]*" data-id="([^"]*)"/g,
			),
			deviatingTitles: [...markup.matchAll(/<g class="lane-mark deviates">/g)]
				.length,
			deviatingGround: ids(markup, /<rect class="[^"]* deviates"[^>]*>/g)
				.length,
			uncut: drawn.filter((t) =>
				pointsOf(t.box).some((p) => inside(cut, p) === 0),
			),
			outsideText: drawn.filter((t) =>
				pointsOf(t.box).some((p) => inside(text, p) === 0),
			),
			underFaint: drawn.filter((t) =>
				pointsOf(t.box).some((p) => inside(cards, p) % 2 === 1),
			),
			labelRowsBright: placed.cards.filter(({ box }) =>
				[1, box.w / 2, box.w - 1].some((dx) => {
					const p = [box.x + dx, box.y + box.h / 2] as const;
					return inside(text, p) === 0 || inside(cards, p) % 2 === 1;
				}),
			).length,
		}).toEqual({
			arrangement,
			marks: 5,
			deviates: [deviating],
			deviatingTitles: 2,
			deviatingGround: 1,
			uncut: [],
			outsideText: [],
			underFaint: [],
			labelRowsBright: 0,
		});
	}
});

test("a module's part named with its module once, a flow, which the manifest names so, among them", () => {
	const cards = MODELS.flatMap(({ model }) => model.cards);
	expect(cards.filter((c) => c.kind === "flow").length).toBeGreaterThan(0);
	expect(
		cards
			.filter(
				(c) =>
					c.module !== undefined &&
					!MODULE_CARDS.has(c.kind) &&
					c.depth !== "surfaces" &&
					partName(c) !== `${c.module}.${c.name.replace(`${c.module}.`, "")}`,
			)
			.map(partName),
	).toEqual([]);
});

test("every card's label and tag within its card, and every title's words within the room its line gives them, a system's head over two lines broken between words, in every fixture laid out in bands and in rings", () => {
	const head = (t: string) => mono("system-title", t);
	expect([
		twoLines("git", 138, head),
		twoLines("the payments port's adapters", 138, head),
	]).toEqual([["git"], ["the payments port's", "adapters"]]);
	for (const { file, model } of MODELS) {
		const cards = new Map(model.cards.map((c) => [c.id, c]));
		for (const arrangement of ARRANGEMENTS) {
			const placement = placeMap(model, arrangement);
			const over: string[] = [];
			for (const { id, box } of placement.cards) {
				const card = cards.get(id);
				if (card === undefined) continue;
				const [label, tag] = cardWords(card, box, mono);
				const used =
					7 + mono("cl", label) + (tag === "" ? 0 : 8 + mono("ct", tag)) + 6;
				const kept = label.endsWith("…") ? label.slice(0, -1) : label;
				if (used > box.w || !card.label.startsWith(kept)) over.push(id);
			}
			const words = mapWords(model, placement);
			for (const title of placement.titles)
				for (const line of words(title).lines) {
					const width = (t: string) => mono(line.cls, t);
					const shown = line.wrap
						? twoLines(line.text, line.max, width)
						: [cut(line.text, line.max, width)];
					if (shown.some((t) => width(t) > line.max))
						over.push(`${title.kind} ${title.of ?? ""}`);
				}
			expect([file, arrangement, over]).toEqual([file, arrangement, []]);
		}
	}
});

test("a card's label keeps its width before its tag: a count of files shortens to the count alone, then goes; any other tag is cut to the room left", () => {
	const card = (label: string, tag: string): Card => ({
		id: label,
		kind: "entry-point",
		name: label,
		label,
		tag,
		facts: [],
	});
	const box = (w: number) => ({ x: 0, y: 0, w, h: 20 });
	expect([
		cardWords(card("@psytogen/flow/schema", "34 files"), box(200), mono),
		cardWords(card("@psytogen/flow/schema", "34 files"), box(160), mono),
		cardWords(card("@psytogen/flow/schema", "34 files"), box(140), mono),
		cardWords(card("@psytogen/flow/schema", "34 files"), box(100), mono),
		cardWords(card("configure", "admits anyone"), box(160), mono),
	]).toEqual([
		["@psytogen/flow/schema", "34 files"],
		["@psytogen/flow/schema", "34"],
		["@psytogen/flow/schema", ""],
		["@psytogen/flo…", ""],
		["configure", "admits an…"],
	]);
});

test("each of the map's buttons carries a key of the map's from the key table and names it in its title", () => {
	const markup = renderToString(
		<MapTools
			arrangement="bands"
			zoom={1}
			walking={undefined}
			overlay={undefined}
			changes={undefined}
			optedOut={undefined}
			deviations={3}
			act={() => undefined}
		/>,
	);
	const presses = KEYS.filter((k) => k.on === "map").flatMap((k) => k.press);
	const keyed = ids(markup, /data-key="([^"]*)"/g);
	expect(keyed.length).toBeGreaterThan(3);
	expect(keyed.filter((k) => !presses.includes(k))).toEqual([]);
	const titles = ids(markup, /<button [^>]*title="([^"]*)"/g);
	expect(titles.length).toBe([...markup.matchAll(/<button /g)].length);
	expect(
		titles.filter(
			(t) => !keyed.some((k) => t.endsWith(` · ${faces(k).join(" ")}`)),
		),
	).toEqual([]);
});

test("a switch one key turns both ways carries that key's badge just before it, the form a keyed button carries its own in: t before the Instance screen's Timeline and Diagram tabs, b before the Map's Bands and Rings", () => {
	const badge = (act: Parameters<typeof keyOf>[0]) =>
		`<kbd>${faces(keyOf(act)).join(" ")}</kbd>`;
	const tabs = renderToString(
		<Tabs trace="diagram" choose={() => undefined} />,
	);
	expect(
		tabs.startsWith(
			`${badge("timeline-or-diagram")}<span class="seg-btns" role="tablist"`,
		),
	).toBe(true);
	expect(tabs.split("<kbd>").length - 1).toBe(1);
	const tools = renderToString(
		<MapTools
			arrangement="rings"
			zoom={1}
			walking={undefined}
			overlay={undefined}
			changes={undefined}
			optedOut={undefined}
			deviations={3}
			act={() => undefined}
		/>,
	);
	expect(tools).toContain(
		`${badge("arrangement")}<span class="seg-btns" data-key="${keyOf("arrangement")}">`,
	);
	expect(tools).toContain(
		`${badge("changes")}<span class="label">Changes</span>`,
	);
	expect(tools).toContain(
		`${badge("coverage")}<span class="label">Coverage</span>`,
	);
	expect(tools).toContain(`${badge("check")}<span class="label">Check</span>`);
});

test("the Map's tools count the changes against the main branch, low, wherever they were read, the opt-outs, an amber flag, where any is, and the deviations, a Check chip c presses with the count in red, where any is; the top bar's Check says passes or the deviations in red, then the evals with no accepted result in amber where any is, and a count of deviations is the button c presses", () => {
	const tools = (
		changes: number | undefined,
		optedOut: number | undefined,
		deviations = 0,
	) =>
		renderToString(
			<MapTools
				arrangement="bands"
				zoom={1}
				walking={undefined}
				overlay={undefined}
				changes={changes}
				optedOut={optedOut}
				deviations={deviations}
				act={() => undefined}
			/>,
		);
	expect(tools(0, 0)).not.toContain(`data-key="${keyOf("check")}"`);
	expect(tools(0, 0, 4)).toContain(
		'<span class="label">Check</span><span class="deviates">4</span></button>',
	);
	expect(tools(0, 0)).toContain(
		'<span class="label">Changes</span><span class="lowv">0</span>',
	);
	expect(tools(0, 0)).not.toContain("⚑");
	expect(tools(undefined, 2)).toContain(
		'<span class="label">Changes</span></button>',
	);
	expect(tools(11, 2)).toContain(
		'<span class="lowv">11</span></button><button type="button" class="chip overlay"',
	);
	expect(tools(11, 2)).toContain('<span class="am">⚑ <!-- -->2</span>');
	const verdict = (deviations: number, unaccepted: number) =>
		renderToString(
			<CheckReadout
				deviations={deviations}
				unaccepted={unaccepted}
				pressed={false}
				open={() => undefined}
			/>,
		);
	expect(verdict(0, 4)).toMatch(/^<div class="ro"/);
	expect(verdict(1, 0)).toMatch(
		/^<button type="button" class="ro ro-act" data-key="c" aria-pressed="false"/,
	);
	const words = (markup: string) => markup.replace(/<[^>]*>/g, "");
	expect(words(verdict(0, 0))).toBe("Checkpasses");
	expect(words(verdict(1, 1))).toBe(
		"Check1 deviation · 1 eval with no accepted result",
	);
	expect(verdict(2, 4)).toContain(
		'<span class="deviates">2 deviations</span> · <span class="am">4 evals<!-- --> with no accepted result</span>',
	);
	expect(verdict(0, 4)).toContain(
		'passes<!-- --> · <span class="am">4 evals<!-- --> with no accepted result</span>',
	);
});

test("the camera: the whole map fits the pane; a zoom keeps the point under the pointer and stays between an eighth of the whole and the nearest; any point of the map can be centred; a pane resized keeps the map as near the whole as it was, through a size with no room and back; the map opens whole below its tools where a card's name is legible so, else at the legible zoom on the part holding the most cards whole, below its tools", () => {
	const bounds: Box = { x: -400, y: 120, w: 2600, h: 900 };
	const view = { w: 1200, h: 700 };
	const whole = fit(bounds, view);
	for (const [x, y] of [
		[bounds.x, bounds.y],
		[bounds.x + bounds.w, bounds.y + bounds.h],
	] as const) {
		const [px, py] = panePoint(whole, view, [x, y]);
		expect(
			px >= 15.9 && px <= view.w - 15.9 && py >= 15.9 && py <= view.h - 15.9,
		).toBe(true);
	}
	const { least, most } = zoomLimits(bounds, view);
	expect([least, most]).toEqual([whole.k / 8, 2.2]);
	const at = [300, 200] as const;
	const near = zoomed(whole, 1.3, at, bounds, view);
	const [before, after] = [mapPoint(whole, view, at), mapPoint(near, view, at)];
	expect(after[0]).toBeCloseTo(before[0], 6);
	expect(after[1]).toBeCloseTo(before[1], 6);
	expect(zoomed(whole, 1e-6, at, bounds, view).k).toBe(least);
	expect(zoomed(whole, 1e6, at, bounds, view).k).toBe(most);
	expect(
		within({ x: bounds.x, y: bounds.y + bounds.h, k: whole.k }, bounds, view),
	).toEqual({
		x: bounds.x,
		y: bounds.y + bounds.h,
		k: whole.k,
	});
	expect(within({ x: -1e6, y: 1e6, k: 0 }, bounds, view)).toEqual({
		x: bounds.x,
		y: bounds.y + bounds.h,
		k: least,
	});
	const small = { w: 400, h: 300 };
	const kept = resized(whole, bounds, view, small);
	expect([kept.x, kept.y]).toEqual([whole.x, whole.y]);
	expect(kept.k).toBeCloseTo(fit(bounds, small).k, 12);
	expect(resized(near, bounds, view, small).k / kept.k).toBeCloseTo(1.3, 9);
	const squeezed = { w: 1268, h: 19 };
	expect(
		resized(resized(near, bounds, view, squeezed), bounds, squeezed, view).k,
	).toBeCloseTo(near.k, 9);
	const large = { w: 4000, h: 2000 };
	const open = opening(bounds, large, [bounds]);
	expect(open).toEqual(fit(bounds, large, 16, TOOLS));
	const tall = { w: 4000, h: 900 };
	expect(
		panePoint(opening(bounds, tall, [bounds]), tall, [bounds.x, bounds.y])[1],
	).toBeCloseTo(TOOLS + 16, 9);
	const card = (x: number, y: number): Box => ({ x, y, w: 100, h: 40 });
	const cluster = [card(1900, 600), card(2000, 700), card(2050, 800)];
	const opened = opening(bounds, view, [card(-400, 120), ...cluster]);
	expect(opened.k).toBe(LEGIBLE);
	const store = [card(-400, 120), ...cluster];
	const spread = around(store) ?? bounds;
	expect(framedLegibly(spread, view, store, 1.3)).toEqual(
		opening(spread, view, store),
	);
	const tight = around(cluster) ?? bounds;
	expect(framedLegibly(tight, view, cluster, 1.3).k).toBeGreaterThan(LEGIBLE);
	for (const c of cluster)
		for (const [x, y] of [
			[c.x, c.y],
			[c.x + c.w, c.y + c.h],
		] as const) {
			const [px, py] = panePoint(opened, view, [x, y]);
			expect(px >= 0 && px <= view.w && py >= TOOLS && py <= view.h).toBe(true);
		}
});

test("a map opened at the legible zoom holds nothing drawn under its tools or across the pane's left edge, a band's name among them, and the most cards whole: a site's map as measured, and every fixture's in bands and rings, in the panes of 1280x720, 1440x800 and 1512x982, the sidebar open and collapsed", () => {
	const panes = [
		{ w: 836, h: 622 },
		{ w: 724, h: 622 },
		{ w: 884, h: 702 },
		{ w: 996, h: 702 },
		{ w: 956, h: 884 },
		{ w: 1068, h: 884 },
	];
	const shown = (camera: Camera, view: View, b: Box) => {
		const [l, t] = panePoint(camera, view, [b.x, b.y]);
		const [r, d] = panePoint(camera, view, [b.x + b.w, b.y + b.h]);
		return {
			cut: l < -1e-6 && r > 1e-6 && d > 0 && t < view.h,
			under: t < TOOLS - 1e-6 && d > 1e-6 && r > 0 && l < view.w,
			whole: l >= -1e-6 && r <= view.w + 1e-6 && t >= TOOLS && d <= view.h,
		};
	};
	const opened = (
		camera: Camera,
		view: View,
		cards: readonly Box[],
		drawn: readonly Box[],
	) => ({
		k: camera.k,
		cut: drawn.filter((b) => shown(camera, view, b).cut).length,
		under: drawn.filter((b) => shown(camera, view, b).under).length,
		whole: cards.filter((b) => shown(camera, view, b).whole).length,
	});
	const boxes = (text: string, size?: string) =>
		text.split(",").map((b) => {
			const [x, y, w, h] = `${b} ${size ?? ""}`.trim().split(/\s+/).map(Number);
			return { x, y, w, h } as Box;
		});
	const cards = boxes(
		`197 72, 197 98, 197 124, 197 150, 197 176, 361 72, 361 98, 361 124,
		361 150, 361 176, 525 72, 525 98, 525 124, 525 150, 594 947, 594 973,
		808 947, 594 895, 594 687, 594 713, 594 739, 594 765, 594 791, 594 817,
		594 843, 594 869, 808 687, 808 713, 594 417, 594 443, 808 443, 808 469,
		808 417, 822 351, 230 351, 709 72, 608 351, 709 98, 1243 334, 1029 334,
		223 438, 223 464, 223 490, 223 516, 387 438, 387 464, 387 490, 387 516,
		387 576, 223 576, 223 602, 223 628, 387 602`,
		"140 20",
	);
	const drawn = [
		...cards,
		...boxes(
			`216 417 332 126, 216 555 332 100, 216 313 332 72, 223 334 154 44,
			594 313 168 72, 601 334 154 44, 808 313 168 72, 815 334 154 44,
			1022 313 168 48, 1236 313 168 48, 188 26 486 181, 700 26 158 103,
			216 417 112.5 17, 522 417 26 17, 216 555 81 17, 522 555 26 17,
			216 313 154.5 17, 522 313 26 17, 223 334 58.4 14, 357 334 20 14,
			594 313 102 17, 736 313 26 17, 601 334 95.4 14, 735 334 20 14,
			808 313 60 17, 950 313 26 17, 815 334 58.4 14, 949 334 20 14,
			1022 313 138 17, 1164 313 26 17, 1236 313 138 17, 1378 313 26 17,
			188 26 486 40, 700 26 158 40, 8 939 166 52, 8 679 166 52,
			8 409 166 52, 8 305 166 52, 212 259 340 32, 590 259 170 32,
			804 259 170 32, 1018 259 170 32, 1232 259 170 32, 202 1015 380 20,
			188 4 300 16`,
		),
	];
	const site = { x: 0, y: 0, w: 1456, h: 1051 };
	const [collapsed, open] = panes as [View, View];
	expect(
		[collapsed, open].map((view) =>
			opened(opening(site, view, cards, drawn), view, cards, drawn),
		),
	).toEqual([
		{ k: LEGIBLE, cut: 0, under: 0, whole: 53 },
		{ k: LEGIBLE, cut: 0, under: 0, whole: 52 },
	]);
	for (const { model } of MODELS)
		for (const arrangement of ARRANGEMENTS) {
			const placement = placeMap(model, arrangement);
			const all = [
				...placement.cards,
				...placement.groups,
				...placement.titles,
			].map((d) => d.box);
			for (const view of panes) {
				const seen = opened(
					openingOf(placement, view),
					view,
					placement.cards.map((c) => c.box),
					all,
				);
				expect({ cut: seen.cut, under: seen.under }).toEqual({
					cut: 0,
					under: 0,
				});
			}
		}
});

test("an outside system selected: its panel names it, who reaches it, and its gateways by what each does", () => {
	const card = (id: string, facts: string[] = []): Card => ({
		id,
		kind: id.startsWith("gateway") ? "gateway" : "service",
		name: id.split(":")[1] ?? id,
		label: id,
		facts: facts.map((name) => ({ name, value: "yes" })),
		...(id.startsWith("gateway") ? { group: "system:SMS" } : {}),
	});
	const model: MapModel = {
		project: { key: "p", path: ".", layers: [], facts: [] },
		lanes: [],
		groups: [
			{ id: "system:SMS", kind: "system", title: "an SMS API", facts: [] },
		],
		cards: [
			card("service:send"),
			card("gateway:sms", ["delivers"]),
			card("gateway:hook", ["receives"]),
			card("gateway:status"),
		],
		connectors: [
			{
				id: "delivers:service:send>gateway:sms",
				kind: "delivers",
				from: "service:send",
				to: "gateway:sms",
			},
		],
		unplaced: [],
		unjoined: [],
		undrawnImports: [],
		deviations: [],
		stores: [],
	};
	const text = renderToString(
		MapPanel({
			model,
			placement: placeMap(model, "bands"),
			selected: "system:SMS",
			choose: () => undefined,
			frameLane: () => undefined,
		}),
	)
		.replace(/<[^>]+>/g, " ")
		.replace(/\s+/g, " ");
	expect(text).toContain("Outside system 3 gateways an SMS API");
	expect(
		["Reached by 1 service send", "Delivered to through 1 gateway sms"]
			.concat([
				"Calls in through 1 gateway hook",
				"Called through 1 gateway status",
			])
			.every((line) => text.includes(line)),
	).toBe(true);
});

test("the store's panel counts its tables by kind and its relations, lists them by module and every relation; a table's its relations both ways, its columns a row each and who writes and reads it, the services under each function; a client's its pages by path, each marked, unmarked where its client's code was not read, the pages not declared counted; at rest, the clients and the stores", () => {
	const manifest = structuredClone(
		FIXTURES["../../../mapper/src/fixtures/manifests/services.json"],
	);
	if (manifest === undefined) throw new Error("no fixture");
	const user = manifest.stores[0]?.tables.find((t) => t.name === "user");
	if (user !== undefined)
		user.columns = [
			{ name: "id", type: "String" },
			{ name: "image", type: "String", optional: true },
		];
	const model = mapModel(manifest, {
		coverage: { managed: 0, total: 0, optedOut: 0, modules: [], clients: [] },
		report: {
			deviations: [
				{ kind: "undeclared-page", page: "receipt", file: "client/paths.ts" },
			],
		} as never,
		reading: {
			pages: [
				{
					kind: "page",
					client: "client",
					name: "receipt",
					path: "/order/:id/receipt",
					reads: [],
					tools: [],
					resolved: { expression: "pagePath()", helper: "client/paths.ts" },
				},
			],
		} as never,
	});
	const panel = (selected: string | undefined) =>
		renderToString(
			MapPanel({
				model,
				placement: placeMap(model, "bands"),
				selected,
				choose: () => undefined,
				frameLane: () => undefined,
			}),
		)
			.replace(/<[^>]+>/g, " ")
			.replace(/\s+/g, " ");
	const store = panel("store:db");
	expect(store).toContain(
		"tables 12 · 1 facts, 7 derived, 4 stateful relations 7 · 2 by a column, no key",
	);
	expect(store).toContain("Auth stateful user 2 columns · 3 relations");
	expect(store).toContain("user 1—n agents by a column, no key");
	const table = panel("table:Auth.user");
	expect(table).toContain(
		"Relations 3 user 1—n session user 1—n account user 1—n agents by a column, no key Columns 2 id String image String?",
	);
	expect(table).not.toMatch(/ columns id String/);
	const read = (from: string, to: string) => ({
		id: `read:${from}>${to}`,
		kind: "read" as const,
		from,
		to,
	});
	const card = (kind: "service" | "repository", name: string) => ({
		id: `${kind}:Auth.${name}`,
		kind,
		name,
		label: name,
		module: "Auth",
		facts: [],
	});
	const reading = renderToString(
		MapPanel({
			model: {
				...model,
				cards: [
					...model.cards,
					card("repository", "userOf"),
					card("service", "me"),
				],
				connectors: [
					...model.connectors,
					read("repository:Auth.userOf", "table:Auth.user"),
					read("service:Auth.me", "repository:Auth.userOf"),
				],
			},
			placement: placeMap(model, "bands"),
			selected: "table:Auth.user",
			choose: () => undefined,
			frameLane: () => undefined,
		}),
	)
		.replace(/<[^>]+>/g, " ")
		.replace(/\s+/g, " ");
	expect(reading).toContain(
		"Read by 1 repository function Auth.userOf by Auth.me",
	);
	const client = panel("client:web");
	expect(client).toContain(
		"Pages, by path 5 · 1 not declared / signed-in /chat/:id",
	);
	expect(client).toContain("▲ /order/:id/receipt not declared receipt");
	expect(panel("page:web./")).toContain(
		"status declared; its client&#x27;s code was not read",
	);
	expect(panel(undefined)).toMatch(
		/Clients 1 web 5 pages Stores 1 db postgres · 12 tables · 7 relations/,
	);
});
