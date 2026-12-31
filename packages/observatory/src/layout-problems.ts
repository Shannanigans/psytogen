import { type ConnectorStyle, runsFree } from "./frame.js";
import { type Card, laneOfModule, type MapModel } from "./kinds.js";
import { type Box, overlaps, type Point, type Title } from "./layout.js";
import { connectorPath, type MapLayout, type Path } from "./route.js";

export const LAYOUT_PROBLEMS = {
	unplaced: "a card of the model placed nowhere",
	twice: "a card placed twice, or one the model does not hold",
	overlapping: "two cards over one another",
	outside: "a card outside its group's box or its lane",
	rows: "a card at a depth outside that depth's band or ring",
	lanes: "two lanes sharing a stretch, or an angle of one ring",
	titlesOverCards: "a title over a card",
	titlesOverTitles: "a title over another title",
	unrouted: "a connector with no route",
	endsOff: "a route not starting and ending on an edge of its cards",
	crossings:
		"a route crossing a card or a title, in a style that keeps clear of them",
} as const;

export type LayoutProblem = keyof typeof LAYOUT_PROBLEMS;

export type LayoutProblems = {
	readonly cards: number;
	readonly connectors: number;
	readonly routed: number;
	readonly found: Readonly<Record<LayoutProblem, readonly string[]>>;
};

const EDGE = 0.05;

const ROUNDED = 0.2;

const within = (inner: Box, outer: Box) =>
	inner.x >= outer.x - EDGE &&
	inner.y >= outer.y - EDGE &&
	inner.x + inner.w <= outer.x + outer.w + EDGE &&
	inner.y + inner.h <= outer.y + outer.h + EDGE;

const onEdge = ([x, y]: Point, b: Box) => {
	const across = x >= b.x - EDGE && x <= b.x + b.w + EDGE;
	const down = y >= b.y - EDGE && y <= b.y + b.h + EDGE;
	return (
		(down &&
			(Math.abs(x - b.x) <= EDGE || Math.abs(x - (b.x + b.w)) <= EDGE)) ||
		(across && (Math.abs(y - b.y) <= EDGE || Math.abs(y - (b.y + b.h)) <= EDGE))
	);
};

const crosses = (a: Point, b: Point, r: Box) => {
	let t0 = 0;
	let t1 = 1;
	const dx = b[0] - a[0];
	const dy = b[1] - a[1];
	const clip = (p: number, q: number) => {
		if (p === 0) return q > 0;
		const t = q / p;
		if (p < 0) {
			if (t >= t1) return false;
			if (t > t0) t0 = t;
		} else {
			if (t <= t0) return false;
			if (t < t1) t1 = t;
		}
		return true;
	};
	return (
		clip(-dx, a[0] - r.x - EDGE) &&
		clip(dx, r.x + r.w - EDGE - a[0]) &&
		clip(-dy, a[1] - r.y - EDGE) &&
		clip(dy, r.y + r.h - EDGE - a[1]) &&
		t0 < t1
	);
};

const STEPS = 8;

const lines = (path: Path): [Point, Point][] => {
	const out: [Point, Point][] = [];
	let at = path.from;
	for (const s of path.segments) {
		const curve = (k: number): Point => {
			const t = k / STEPS;
			const u = 1 - t;
			if (s.kind === "quad")
				return [
					u * u * at[0] + 2 * u * t * s.control[0] + t * t * s.to[0],
					u * u * at[1] + 2 * u * t * s.control[1] + t * t * s.to[1],
				];
			const [c1, c2] = s.kind === "cubic" ? s.controls : [at, at];
			return [
				u ** 3 * at[0] +
					3 * u * u * t * c1[0] +
					3 * u * t * t * c2[0] +
					t ** 3 * s.to[0],
				u ** 3 * at[1] +
					3 * u * u * t * c1[1] +
					3 * u * t * t * c2[1] +
					t ** 3 * s.to[1],
			];
		};
		if (s.kind === "line") out.push([at, s.to]);
		else
			for (let k = 1; k <= STEPS; k++)
				out.push([k === 1 ? at : curve(k - 1), k === STEPS ? s.to : curve(k)]);
		at = s.to;
	}
	return out;
};

export function layoutProblems(
	model: MapModel,
	layout: MapLayout,
	style: ConnectorStyle,
): LayoutProblems {
	const boxes = new Map<string, Box>();
	const twice: string[] = [];
	for (const c of layout.cards) {
		if (boxes.has(c.id)) twice.push(c.id);
		boxes.set(c.id, c.box);
	}
	const cards = new Set(model.cards.map((c) => c.id));
	for (const id of boxes.keys()) if (!cards.has(id)) twice.push(id);
	const placed = [...boxes];
	const overlapping: string[] = [];
	for (let i = 0; i < placed.length; i++)
		for (let j = i + 1; j < placed.length; j++) {
			const [a, ab] = placed[i] as [string, Box];
			const [b, bb] = placed[j] as [string, Box];
			if (overlaps(ab, bb)) overlapping.push(`${a} & ${b}`);
		}
	const groupBox = new Map(layout.groups.map((g) => [g.id, g.box]));
	const groups = new Map(model.groups.map((g) => [g.id, g]));
	const laneOfPart = laneOfModule(model.lanes);
	const laneOf = (card: Card): string | undefined => {
		if (card.group === undefined)
			return card.depth === undefined
				? undefined
				: laneOfPart(card.module ?? "");
		let at: string | undefined = card.group;
		while (at !== undefined && groups.has(at)) at = groups.get(at)?.within;
		return at;
	};
	const inLane = (id: string, box: Box): boolean => {
		if (layout.arrangement === "bands") {
			const lane = layout.lanes.find((l) => l.id === id);
			const f = layout.fence;
			return (
				lane !== undefined &&
				within(box, { x: lane.x, y: f.y, w: lane.w, h: f.h })
			);
		}
		const lane = layout.lanes.find((l) => l.id === id);
		const r = Math.hypot(box.x + box.w / 2, box.y + box.h / 2);
		const depth = layout.depths.find((d) => r >= d.r0 && r <= d.r1)?.depth;
		const arc = lane?.arcs.find((a) => a.depth === depth);
		if (arc === undefined) return false;
		const turn = Math.PI * 2;
		const mid = (arc.a0 + arc.a1) / 2;
		return [
			[box.x, box.y],
			[box.x + box.w, box.y],
			[box.x, box.y + box.h],
			[box.x + box.w, box.y + box.h],
		].every(([x, y]) => {
			const a = Math.atan2(y as number, x as number);
			const turned = a + turn * Math.round((mid - a) / turn);
			return turned >= arc.a0 - 0.001 && turned <= arc.a1 + 0.001;
		});
	};
	const sharing: string[] = [];
	const spans =
		layout.arrangement === "bands"
			? layout.lanes.map((l) => ({ at: "", id: l.id, a0: l.x, a1: l.x + l.w }))
			: layout.lanes.flatMap((l) =>
					l.arcs.map((a) => ({ at: ` on ${a.depth}`, id: l.id, ...a })),
				);
	for (let i = 0; i < spans.length; i++)
		for (let j = i + 1; j < spans.length; j++) {
			const a = spans[i] as (typeof spans)[number];
			const b = spans[j] as (typeof spans)[number];
			if (a.at === b.at && a.a0 < b.a1 && b.a0 < a.a1)
				sharing.push(`${a.id} & ${b.id}${a.at}`);
		}
	const outside: string[] = [];
	for (const card of model.cards) {
		const box = boxes.get(card.id);
		if (box === undefined) continue;
		const group =
			card.group === undefined ? undefined : groupBox.get(card.group);
		const lane = laneOf(card);
		if (
			(card.group !== undefined &&
				(group === undefined || !within(box, group))) ||
			(lane !== undefined && !inLane(lane, box))
		)
			outside.push(card.id);
	}
	const inRow = (card: Card, box: Box): boolean => {
		if (layout.arrangement === "bands") {
			const d = layout.depths.find((x) => x.depth === card.depth);
			const f = layout.fence;
			return d !== undefined && within(box, { x: f.x, y: d.y, w: f.w, h: d.h });
		}
		const d = layout.depths.find((x) => x.depth === card.depth);
		const corners = [box.x, box.x + box.w].flatMap((x) =>
			[box.y, box.y + box.h].map((y) => Math.hypot(x, y)),
		);
		const near = Math.hypot(
			Math.max(box.x, Math.min(0, box.x + box.w)),
			Math.max(box.y, Math.min(0, box.y + box.h)),
		);
		return (
			d !== undefined &&
			near >= d.r0 - ROUNDED &&
			Math.max(...corners) <= d.r1 + ROUNDED
		);
	};
	const lanes = new Set(layout.lanes.map((l) => l.id));
	const rows = model.cards.flatMap((card) => {
		const box = boxes.get(card.id);
		return card.depth === undefined ||
			box === undefined ||
			!lanes.has(laneOf(card) ?? "") ||
			inRow(card, box)
			? []
			: [card.id];
	});
	const named = (t: Title) =>
		`${t.kind}${t.of === undefined ? "" : ` ${t.of}`}`;
	const titlesOverCards: string[] = [];
	for (const t of layout.titles)
		for (const [id, box] of placed)
			if (overlaps(t.box, box)) titlesOverCards.push(`${named(t)} & ${id}`);
	const titlesOverTitles: string[] = [];
	layout.titles.forEach((t, i) => {
		for (const u of layout.titles.slice(i + 1))
			if (overlaps(t.box, u.box))
				titlesOverTitles.push(`${named(t)} & ${named(u)}`);
	});
	const endsOff: string[] = [];
	const crossings: string[] = [];
	const clear = !runsFree(style);
	for (const r of layout.routes) {
		const a = boxes.get(r.from);
		const b = boxes.get(r.to);
		if (
			a === undefined ||
			b === undefined ||
			!onEdge(r.points[0] as Point, a) ||
			!onEdge(r.points[r.points.length - 1] as Point, b)
		)
			endsOff.push(r.id);
		if (!clear) continue;
		const segs = lines(connectorPath(r, style));
		const hits = new Set<string>();
		for (const [p, q] of segs) {
			for (const [id, box] of placed) if (crosses(p, q, box)) hits.add(id);
			for (const t of layout.titles)
				if (crosses(p, q, t.box)) hits.add(named(t));
		}
		for (const h of hits) crossings.push(`${r.id} × ${h}`);
	}
	const routed = new Set(layout.routes.map((r) => r.id));
	return {
		cards: model.cards.length,
		connectors: model.connectors.length,
		routed: layout.routes.length,
		found: {
			unplaced: model.cards.filter((c) => !boxes.has(c.id)).map((c) => c.id),
			twice,
			overlapping,
			outside,
			rows,
			lanes: sharing,
			titlesOverCards,
			titlesOverTitles,
			unrouted: model.connectors
				.filter((c) => !routed.has(c.id))
				.map((c) => c.id),
			endsOff,
			crossings,
		},
	};
}
