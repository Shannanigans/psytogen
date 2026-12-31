import { compareText } from "@psytogen/mapper/text";
import type { Arrangement } from "./frame.js";
import {
	CARD_KINDS,
	type Card,
	DEPTHS,
	type Depth,
	type Group,
	type GroupKind,
	type Lane,
	laneOfModule,
	type MapModel,
	PLATFORM_LANE,
} from "./kinds.js";

export type Point = readonly [number, number];

export type Box = {
	readonly x: number;
	readonly y: number;
	readonly w: number;
	readonly h: number;
};

export const TITLE_KINDS = {
	depth:
		"a depth's name: in the ruler beside its band, or at the spine across its ring, left out where it would cover a title already placed, the depths placed from the centre out",
	lane: "a lane's name: over its lane, or on its arc beyond the rings",
	group: "a group's name: across its box's top",
	count: "a group's count of cards: at its box's top right",
	fence: "the project's name, on its fence",
	outside:
		"the heading over the clients, callers and importers outside the project",
	systems:
		"the heading over the outside systems and the gateways reaching each",
} as const;

export type TitleKind = keyof typeof TITLE_KINDS;

export type Title = {
	readonly kind: TitleKind;
	readonly of?: string;
	readonly box: Box;
};

export type Placed = { readonly id: string; readonly box: Box };

export type Arc = {
	readonly depth: Depth;
	readonly a0: number;
	readonly a1: number;
};

export type Placement = (
	| {
			readonly arrangement: Extract<Arrangement, "bands">;
			readonly fence: Box;
			readonly depths: readonly {
				readonly depth: Depth;
				readonly y: number;
				readonly h: number;
			}[];
			readonly lanes: readonly {
				readonly id: string;
				readonly x: number;
				readonly w: number;
			}[];
	  }
	| {
			readonly arrangement: Extract<Arrangement, "rings">;
			readonly fence: { readonly r: number };
			readonly spine: { readonly at: number; readonly width: number };
			readonly depths: readonly {
				readonly depth: Depth;
				readonly r0: number;
				readonly r1: number;
			}[];
			readonly lanes: readonly {
				readonly id: string;
				readonly a0: number;
				readonly a1: number;
				readonly r: number;
				readonly arcs: readonly Arc[];
			}[];
	  }
) & {
	readonly bounds: Box;
	readonly cards: readonly Placed[];
	readonly groups: readonly Placed[];
	readonly titles: readonly Title[];
};

export const CW = 140;
export const CH = 20;
const GX = 24;
const GY = 6;
const PAD = 7;
const ACCESS_HEAD = 17;
const REACH_HEAD = 21;
const BOX_GAP = 8;
const HEADING = 300;

export const tenth = (n: number) => Math.round(n * 10) / 10;

export const overlaps = (a: Box, b: Box) =>
	a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;

type Enclosure = {
	readonly at: "outside";
	readonly side: "above" | "right";
	readonly head: number;
	readonly columns: (cards: number) => number;
};

const ABOVE: Enclosure = {
	at: "outside",
	side: "above",
	head: 46,
	columns: () => 1,
};

const SYSTEM: Enclosure = {
	at: "outside",
	side: "right",
	head: 40,
	columns: (n) => Math.min(2, n),
};

const PLACES: Readonly<
	Record<
		GroupKind,
		Enclosure | { readonly at: "lane" } | { readonly at: "box" }
	>
> = {
	client: { ...ABOVE, columns: (n) => Math.min(3, Math.ceil(n / 2)) },
	callers: ABOVE,
	importers: ABOVE,
	unplaced: ABOVE,
	system: SYSTEM,
	unnamed: SYSTEM,
	reach: { at: "lane" },
	access: { at: "box" },
	layer: { at: "lane" },
	platform: { at: "lane" },
};

type Spot = { readonly id: string; readonly x: number; readonly y: number };

type Block = {
	readonly w: number;
	readonly h: number;
	readonly cards: readonly Spot[];
	readonly groups: readonly Placed[];
	readonly titles: readonly Title[];
};

type Held = {
	readonly lanes: readonly string[];
	readonly depths: readonly number[];
	readonly loose: (lane: string, band: number) => readonly Card[];
	readonly boxes: (lane: string, band: number) => readonly Group[];
	readonly own: (group: string) => readonly Card[];
	readonly inner: (group: string) => readonly Group[];
	readonly outside: readonly (readonly [Group, Enclosure])[];
	readonly count: (lane: string, band: number) => number;
	readonly connectors: MapModel["connectors"];
};

const BANDS = DEPTHS.map((_, b) => b);

const SURFACES = DEPTHS.indexOf("surfaces");

const listed = <T>(map: Map<string, T[]>, key: string, value: T) => {
	const list = map.get(key);
	if (list === undefined) map.set(key, [value]);
	else list.push(value);
};

function held(model: MapModel): Held {
	const groups = new Map(model.groups.map((g) => [g.id, g]));
	const laneIds = new Set(model.lanes.map((l) => l.id));
	const laneOf = laneOfModule(model.lanes);
	const kinds = Object.keys(CARD_KINDS);
	const drawn = [...model.cards].sort(
		(a, b) =>
			kinds.indexOf(a.kind) - kinds.indexOf(b.kind) ||
			compareText(a.label, b.label),
	);
	const top = (g: Group): Group => {
		const up = g.within === undefined ? undefined : groups.get(g.within);
		return up === undefined ? g : top(up);
	};
	const loose = new Map<string, Card[]>();
	const own = new Map<string, Card[]>();
	const used = new Set<string>();
	const tops = new Map<string, string>();
	for (const card of drawn) {
		const group = card.group === undefined ? undefined : groups.get(card.group);
		if (group === undefined) {
			const lane = laneOf(card.module ?? "");
			if (card.depth !== undefined && laneIds.has(lane))
				listed(loose, `${lane} ${DEPTHS.indexOf(card.depth)}`, card);
			continue;
		}
		used.add(group.id);
		const outer = top(group);
		if (
			PLACES[outer.kind].at === "lane" &&
			outer.within !== undefined &&
			card.depth !== undefined
		)
			tops.set(outer.id, `${outer.within} ${DEPTHS.indexOf(card.depth)}`);
	}
	const enclosed = (card: Card) => {
		const group = card.group === undefined ? undefined : groups.get(card.group);
		return group === undefined
			? undefined
			: PLACES[group.kind].at === "outside";
	};
	for (const card of model.cards)
		if (enclosed(card) === true) listed(own, card.group as string, card);
	for (const card of drawn)
		if (enclosed(card) === false) listed(own, card.group as string, card);
	const boxes = new Map<string, Group[]>();
	const inner = new Map<string, Group[]>();
	for (const g of model.groups) {
		const at = tops.get(g.id);
		if (at !== undefined) listed(boxes, at, g);
		if (PLACES[g.kind].at === "box" && g.within !== undefined)
			listed(inner, g.within, g);
	}
	const ownOf = (id: string) => own.get(id) ?? [];
	const innerOf = (id: string) => inner.get(id) ?? [];
	const holds = (g: Group): number =>
		ownOf(g.id).length + innerOf(g.id).reduce((n, x) => n + holds(x), 0);
	const count = (lane: string, band: number) =>
		(loose.get(`${lane} ${band}`)?.length ?? 0) +
		(boxes.get(`${lane} ${band}`) ?? []).reduce((n, g) => n + holds(g), 0);
	const size = (lane: string) =>
		BANDS.reduce((n: number, b) => n + count(lane, b), 0);
	const ids = (keep: (l: Lane) => boolean) =>
		model.lanes.filter(keep).map((l) => l.id);
	return {
		lanes: [
			...ids((l) => l.kind === "platform"),
			...ids((l) => l.kind === "module").sort((a, b) => size(b) - size(a)),
			...ids((l) => l.kind !== "platform" && l.kind !== "module"),
		],
		depths: BANDS,
		loose: (lane, band) => loose.get(`${lane} ${band}`) ?? [],
		boxes: (lane, band) => boxes.get(`${lane} ${band}`) ?? [],
		own: ownOf,
		inner: innerOf,
		outside: model.groups.flatMap((g) => {
			const place = PLACES[g.kind];
			return place.at === "outside" && used.has(g.id)
				? [[g, place] as const]
				: [];
		}),
		count,
		connectors: model.connectors,
	};
}

const gridOf = (cards: readonly Card[], cols: number) => {
	const c = Math.max(1, Math.min(cols, cards.length));
	const rows = Math.ceil(cards.length / c);
	return {
		w: c * CW + (c - 1) * GX,
		h: rows * CH + (rows - 1) * GY,
		place: cards.map((card, i) => ({
			id: card.id,
			col: Math.floor(i / rows),
			row: i % rows,
		})),
	};
};

const spot = (id: string, x: number, y: number, col: number, row: number) => ({
	id,
	x: x + col * (CW + GX) + CW / 2,
	y: y + row * (CH + GY) + CH / 2,
});

function block(
	held: Held,
	loose: readonly Card[],
	boxes: readonly Group[],
	cols: number,
): Block | undefined {
	if (loose.length === 0 && boxes.length === 0) return undefined;
	const cards: Spot[] = [];
	const groups: Placed[] = [];
	const titles: Title[] = [];
	let y = 0;
	let w = 0;
	if (loose.length > 0) {
		const g = gridOf(loose, cols);
		for (const p of g.place) cards.push(spot(p.id, 0, 0, p.col, p.row));
		if (boxes.length === 0) return { w: g.w, h: g.h, cards, groups, titles };
		y = g.h + BOX_GAP + 4;
		w = g.w;
	}
	const limit = Math.max(1, cols) * CW + (Math.max(1, cols) - 1) * GX + 2 * PAD;
	for (const outer of boxes) {
		const own = held.own(outer.id);
		const parts = [
			...(own.length === 0 ? [] : [{ group: undefined, cards: own }]),
			...held.inner(outer.id).map((g) => ({ group: g, cards: held.own(g.id) })),
		].map(({ group, cards }) => {
			const g = gridOf(cards, cols);
			return group === undefined
				? { group, g, w: g.w, h: g.h }
				: { group, g, w: g.w + 2 * PAD, h: ACCESS_HEAD + g.h + PAD };
		});
		let x = 0;
		let yy = 0;
		let rowH = 0;
		let rowW = 0;
		const flowed: { part: (typeof parts)[number]; x: number; y: number }[] = [];
		for (const part of parts) {
			if (x > 0 && x + part.w > limit) {
				x = 0;
				yy += rowH + BOX_GAP;
				rowH = 0;
			}
			flowed.push({ part, x, y: yy });
			x += part.w + BOX_GAP;
			rowW = Math.max(rowW, x - BOX_GAP);
			rowH = Math.max(rowH, part.h);
		}
		const tw = Math.max(rowW, limit) + 2 * PAD;
		const th = REACH_HEAD + yy + rowH + PAD;
		const strip = REACH_HEAD - 4;
		groups.push({ id: outer.id, box: { x: 0, y, w: tw, h: th } });
		titles.push(
			{
				kind: "group",
				of: outer.id,
				box: {
					x: 0,
					y,
					w: Math.min(tw - 30, outer.title.length * 10.5 + 18),
					h: strip,
				},
			},
			{ kind: "count", of: outer.id, box: { x: tw - 26, y, w: 26, h: strip } },
		);
		for (const { part, x: px, y: py } of flowed) {
			const ax = PAD + px;
			const ay = y + REACH_HEAD + py;
			if (part.group === undefined) {
				for (const p of part.g.place)
					cards.push(spot(p.id, ax, ay, p.col, p.row));
				continue;
			}
			const head = ACCESS_HEAD - 3;
			groups.push({
				id: part.group.id,
				box: { x: ax, y: ay, w: part.w, h: part.h },
			});
			titles.push(
				{
					kind: "group",
					of: part.group.id,
					box: {
						x: ax,
						y: ay,
						w: Math.min(part.w - 24, part.group.title.length * 7.4 + 14),
						h: head,
					},
				},
				{
					kind: "count",
					of: part.group.id,
					box: { x: ax + part.w - 20, y: ay, w: 20, h: head },
				},
			);
			for (const p of part.g.place)
				cards.push(spot(p.id, ax + PAD, ay + ACCESS_HEAD, p.col, p.row));
		}
		y += th + BOX_GAP + 4;
		w = Math.max(w, tw);
	}
	return { w, h: y - BOX_GAP - 4, cards, groups, titles };
}

function enclosure(held: Held, group: Group, place: Enclosure): Block {
	const cards = held.own(group.id);
	const head = place.head;
	const g = gridOf(cards, place.columns(cards.length));
	const w = g.w + 2 * PAD + 4;
	const h = head + g.h + PAD + 4;
	return {
		w,
		h,
		cards: g.place.map((p) => spot(p.id, PAD + 2, head, p.col, p.row)),
		groups: [{ id: group.id, box: { x: 0, y: 0, w, h } }],
		titles: [
			{ kind: "group", of: group.id, box: { x: 0, y: 0, w, h: head - 6 } },
		],
	};
}

type Ends = {
	readonly x0: number;
	readonly y0: number;
	readonly x1: number;
	readonly y1: number;
};

type Draft = {
	readonly pos: Map<string, { readonly x: number; readonly y: number }>;
	readonly groups: Placed[];
	readonly titles: Title[];
	readonly bounds: Ends;
	readonly frame: DraftFrame;
};

type DraftFrame =
	| {
			readonly arrangement: "bands";
			readonly fence: Box;
			readonly depths: readonly {
				readonly depth: Depth;
				readonly y: number;
				readonly h: number;
			}[];
			readonly lanes: readonly {
				readonly id: string;
				readonly x: number;
				readonly w: number;
			}[];
	  }
	| {
			readonly arrangement: "rings";
			readonly fence: number;
			readonly spine: number;
			readonly depths: readonly {
				readonly depth: Depth;
				readonly r0: number;
				readonly r1: number;
			}[];
			readonly lanes: readonly {
				readonly id: string;
				readonly a0: number;
				readonly a1: number;
				readonly r: number;
				readonly arcs: readonly Arc[];
			}[];
	  };

const moved = (b: Box, dx: number, dy: number): Box => ({
	x: b.x + dx,
	y: b.y + dy,
	w: b.w,
	h: b.h,
});

const drafting = () => {
	const pos = new Map<string, { x: number; y: number }>();
	const groups: Placed[] = [];
	const titles: Title[] = [];
	const put = (blk: Block, bx: number, by: number) => {
		for (const c of blk.cards) pos.set(c.id, { x: bx + c.x, y: by + c.y });
		for (const g of blk.groups)
			groups.push({ id: g.id, box: moved(g.box, bx, by) });
		for (const t of blk.titles)
			titles.push({ ...t, box: moved(t.box, bx, by) });
	};
	return { pos, groups, titles, put };
};

function bands(held: Held): Draft {
	const { pos, groups, titles, put } = drafting();
	const RULER = 176;
	const FX = RULER + 12;
	const LANE_HEAD = 46;
	const BP = 16;
	const LG = 30;
	const OUT_TOP = 26;
	const cols = new Map(
		held.lanes.map((l) => [
			l,
			Math.max(
				1,
				Math.min(
					3,
					Math.ceil(
						Math.max(
							...BANDS.map(
								(b) => held.count(l, b) * (b === SURFACES ? 0.8 : 1),
							),
						) / 10,
					),
				),
			),
		]),
	);
	const blocks = new Map<string, Block>();
	for (const l of held.lanes)
		for (const b of BANDS) {
			const blk = block(
				held,
				held.loose(l, b),
				held.boxes(l, b),
				cols.get(l) as number,
			);
			if (blk !== undefined) blocks.set(`${l} ${b}`, blk);
		}
	const laneW = new Map(
		held.lanes.map((l) => [
			l,
			Math.max(
				CW + 24,
				...BANDS.map((b) => (blocks.get(`${l} ${b}`)?.w ?? 0) + 16),
			),
		]),
	);
	const bandH = BANDS.map(
		(b) =>
			Math.max(CH, ...held.lanes.map((l) => blocks.get(`${l} ${b}`)?.h ?? 0)) +
			2 * BP,
	);
	const outs = held.outside
		.filter(([, place]) => place.side === "above")
		.map(([g, place]) => enclosure(held, g, place));
	const outH = outs.length > 0 ? Math.max(...outs.map((o) => o.h)) : 0;
	const FY = OUT_TOP + outH + 44;
	let x = FX + 20;
	const lanes = new Map<string, { x: number; w: number }>();
	for (const l of held.lanes) {
		const w = laneW.get(l) as number;
		lanes.set(l, { x, w });
		x += w + LG;
	}
	const FW = x - LG + 20 - FX;
	const at: { y: number; h: number }[] = [];
	let y = FY + LANE_HEAD;
	for (const b of [...held.depths].reverse()) {
		const h = bandH[b] as number;
		at[b] = { y, h };
		y += h;
	}
	const band = (b: number) => at[b] as { y: number; h: number };
	const FH = y + 12 - FY;
	for (const l of held.lanes)
		for (const b of BANDS) {
			const blk = blocks.get(`${l} ${b}`);
			if (blk !== undefined)
				put(blk, (lanes.get(l) as { x: number }).x + 8, band(b).y + BP);
		}
	let ox = FX;
	for (const o of outs) {
		put(o, ox, OUT_TOP);
		ox += o.w + 26;
	}
	const SX = FX + FW + 64;
	let sy = band(SURFACES).y;
	const systems = held.outside
		.filter(([, place]) => place.side === "right")
		.map(([g, place]) => enclosure(held, g, place));
	const sysW = Math.max(0, ...systems.map((s) => s.w));
	for (const s of systems) {
		put(s, SX, sy);
		sy += s.h + 22;
	}
	for (const b of held.depths)
		titles.push({
			kind: "depth",
			of: DEPTHS[b] as Depth,
			box: { x: 8, y: band(b).y + 8, w: RULER - 10, h: 52 },
		});
	for (const l of held.lanes) {
		const lane = lanes.get(l) as { x: number; w: number };
		titles.push({
			kind: "lane",
			of: l,
			box: {
				x: lane.x + 4,
				y: FY + 8,
				w: l === PLATFORM_LANE ? lane.w - 8 : Math.min(lane.w - 8, 170),
				h: 32,
			},
		});
	}
	titles.push(
		{ kind: "fence", box: { x: FX + 14, y: FY + FH - 6, w: 380, h: 20 } },
		{ kind: "outside", box: { x: FX, y: 4, w: HEADING, h: 16 } },
	);
	if (systems.length > 0)
		titles.push({
			kind: "systems",
			box: { x: SX, y: band(SURFACES).y - 34, w: HEADING, h: 18 },
		});
	return {
		pos,
		groups,
		titles,
		bounds: {
			x0: 0,
			y0: 0,
			x1:
				Math.max(
					FX + FW,
					systems.length > 0 ? SX + Math.max(sysW, HEADING) : 0,
					ox,
				) + 24,
			y1: Math.max(FY + FH + 30, sy),
		},
		frame: {
			arrangement: "bands",
			fence: { x: FX, y: FY, w: FW, h: FH },
			depths: held.depths.map((b) => ({
				depth: DEPTHS[b] as Depth,
				...band(b),
			})),
			lanes: held.lanes.map((id) => ({
				id,
				...(lanes.get(id) as { x: number; w: number }),
			})),
		},
	};
}

type Shaped = Block & {
	readonly th: number;
	readonly x: number;
	readonly y: number;
	readonly amin: number;
	readonly amax: number;
	readonly far: number;
};

function rings(held: Held): Draft {
	const { pos, groups, titles, put } = drafting();
	const SPINE = 0.34;
	const A = Math.PI * 2 - SPINE;
	const START = Math.PI + SPINE / 2;
	const GAP = 22;
	const LANE_GAP = 40;
	const RING_GAP = 50;
	const TMAX = 520;
	const unitsOf = (lane: string, band: number): Block[] => {
		const out: Block[] = [];
		const loose = held.loose(lane, band);
		for (let i = 0; i < loose.length; i += 4)
			out.push(block(held, loose.slice(i, i + 4), [], 1) as Block);
		for (const g of held.boxes(lane, band)) {
			const n =
				held.own(g.id).length +
				held.inner(g.id).reduce((k, x) => k + held.own(x.id).length, 0);
			out.push(block(held, [], [g], n > 12 ? 3 : n > 5 ? 2 : 1) as Block);
		}
		return out;
	};
	const units = held.lanes.map((l) => BANDS.map((b) => unitsOf(l, b)));
	const unitsAt = (li: number, b: number) =>
		(units[li] as Block[][])[b] as Block[];
	const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));
	let placedAll: Shaped[] = [];
	const collide = (p: Shaped) => {
		for (const q of placedAll)
			if (
				Math.abs(p.x - q.x) * 2 < p.w + q.w + 2 * GAP &&
				Math.abs(p.y - q.y) * 2 < p.h + q.h + 2 * GAP
			)
				return true;
		return false;
	};
	const nearOf = (u: Block, x: number, y: number) =>
		Math.hypot(
			Math.max(x - u.w / 2, Math.min(0, x + u.w / 2)),
			Math.max(y - u.h / 2, Math.min(0, y + u.h / 2)),
		);
	const clearOf = (u: Block, th: number, r: number) => {
		const cos = Math.cos(th);
		const sin = Math.sin(th);
		let rc = r;
		while (nearOf(u, cos * rc, sin * rc) < r) rc += 4;
		return rc;
	};
	const shape = (u: Block, th: number, rc: number): Shaped => {
		const x = Math.cos(th) * rc;
		const y = Math.sin(th) * rc;
		let amin = Number.POSITIVE_INFINITY;
		let amax = Number.NEGATIVE_INFINITY;
		let far = 0;
		for (const [px, py] of [
			[x - u.w / 2, y - u.h / 2],
			[x + u.w / 2, y - u.h / 2],
			[x - u.w / 2, y + u.h / 2],
			[x + u.w / 2, y + u.h / 2],
		] as const) {
			const a = th + wrap(Math.atan2(py, px) - th);
			amin = Math.min(amin, a);
			amax = Math.max(amax, a);
			far = Math.max(far, Math.hypot(px, py));
		}
		return { ...u, th, x, y, amin, amax, far };
	};
	const tryAt = (u: Block, th: number, rIn: number, T: number) => {
		let rc = clearOf(u, th, rIn);
		let p = shape(u, th, rc);
		for (;;) {
			if (p.far > rIn + T) return undefined;
			if (!collide(p)) return p;
			rc += 6;
			p = shape(u, th, rc);
		}
	};
	const halfArc = (u: Block, th: number, rIn: number) =>
		(Math.abs(u.w * Math.sin(th)) + Math.abs(u.h * Math.cos(th))) / 2 / rIn;
	const placeLane = (
		list: readonly Block[],
		rIn: number,
		T: number,
		a0: number,
		limit: number,
	) => {
		const out: Shaped[] = [];
		let cur = a0;
		let a1 = a0;
		const step = 6 / rIn;
		for (const u of list) {
			let p: Shaped | undefined;
			let t = cur + halfArc(u, cur, rIn);
			const last = out[out.length - 1];
			const skip =
				t +
				(last === undefined ? 0 : last.amax - last.amin) +
				2 * halfArc(u, t, rIn) +
				0.3;
			while (p === undefined) {
				if (t > limit || t > skip) return undefined;
				p = tryAt(u, t, rIn, T);
				if (p === undefined) t += step;
			}
			placedAll.push(p);
			out.push(p);
			cur = Math.max(cur, p.amin);
			a1 = Math.max(a1, p.amax);
		}
		return { out, a0, a1 };
	};
	const lanesOn = (b: number) =>
		held.lanes.map((_, li) => li).filter((li) => unitsAt(li, b).length > 0);
	type Fit = {
		readonly T: number;
		readonly rIn: number;
		readonly spans: ReadonlyMap<number, number>;
		readonly placed: readonly Shaped[];
	};
	const fits = (
		b: number,
		rIn: number,
		T: number,
		keep: readonly Shaped[],
	): Fit | undefined => {
		placedAll = [...keep];
		let a = START;
		const spans = new Map<number, number>();
		for (const li of lanesOn(b)) {
			const r = placeLane(unitsAt(li, b), rIn, T, a, START + A);
			if (r === undefined) return undefined;
			spans.set(li, r.a1 - r.a0);
			a = r.a1 + LANE_GAP / rIn;
		}
		return { T, rIn, spans, placed: placedAll.slice(keep.length) };
	};
	const meas: (Fit & { readonly rout: number })[] = [];
	{
		let prevOuter = 0;
		const keep: Shaped[] = [];
		for (const b of held.depths) {
			const first = b > 0 ? prevOuter + RING_GAP : 110;
			const widest = Math.max(
				TMAX,
				...lanesOn(b).flatMap((li) =>
					unitsAt(li, b).map((u) => Math.hypot(u.w, u.h) + 2 * GAP),
				),
			);
			let rIn = first;
			let got: Fit | undefined;
			for (const most of widest > TMAX ? [TMAX, widest] : [TMAX]) {
				rIn = first;
				for (let grow = 0; grow < 40 && got === undefined; grow++, rIn *= 1.1) {
					if (fits(b, rIn, most, keep) === undefined) continue;
					let lo = 60;
					let hi = most;
					got = fits(b, rIn, hi, keep);
					for (let k = 0; k < 6 && hi - lo > 20; k++) {
						const mid = (lo + hi) / 2;
						const g = fits(b, rIn, mid, keep);
						if (g !== undefined) {
							hi = mid;
							got = g;
						} else lo = mid;
					}
				}
				if (got !== undefined) break;
			}
			if (got === undefined) throw new Error("the rings could not be packed");
			const outer = Math.max(rIn + 2 * CH, ...got.placed.map((p) => p.far));
			meas[b] = { ...got, rout: outer };
			prevOuter = outer;
			keep.push(...got.placed);
		}
	}
	const measAt = (b: number) => meas[b] as Fit & { readonly rout: number };
	const share = held.lanes.map((_, li) => {
		const f = meas
			.filter((r) => r.spans.has(li))
			.map(
				(r) =>
					(r.spans.get(li) as number) /
					[...r.spans.values()].reduce((x, y) => x + y, 0),
			);
		return f.length > 0 ? f.reduce((x, y) => x + y, 0) / f.length : 0;
	});
	const tot = share.reduce((x, y) => x + y, 0) || 1;
	const sectors = new Map<string, { a0: number; a1: number; mid: number }>();
	{
		let a = START;
		held.lanes.forEach((l, li) => {
			const w = ((share[li] as number) / tot) * A;
			sectors.set(l, { a0: a, a1: a + w, mid: a + w / 2 });
			a += w;
		});
	}
	const sector = (l: string) =>
		sectors.get(l) as { a0: number; a1: number; mid: number };
	placedAll = [];
	const ringsAt: { rin: number; rout: number }[] = [];
	const arcs = new Map<string, { a0: number; a1: number }>();
	{
		let prevOuter = 0;
		for (const b of held.depths) {
			const rIn =
				b > 0 ? Math.max(measAt(b).rIn, prevOuter + RING_GAP) : measAt(0).rIn;
			const lis = lanesOn(b);
			const gap = LANE_GAP / rIn;
			const w = lis.map((li) => measAt(b).spans.get(li) as number);
			const wAt = (k: number) => w[k] as number;
			const st = lis.map(
				(li, k) => sector(held.lanes[li] as string).mid - wAt(k) / 2,
			);
			const stAt = (k: number) => st[k] as number;
			for (let k = 0; k < lis.length; k++)
				st[k] = Math.max(
					stAt(k),
					k > 0 ? stAt(k - 1) + wAt(k - 1) + gap : START,
				);
			for (let k = lis.length - 1; k >= 0; k--)
				st[k] = Math.min(
					stAt(k),
					k < lis.length - 1 ? stAt(k + 1) - gap - wAt(k) : START + A - wAt(k),
				);
			const before = placedAll.length;
			let T = measAt(b).T + 20;
			let spans: { li: number; a0: number; a1: number }[] = [];
			for (let tries = 0; tries < 30; tries++, T += 30) {
				placedAll = placedAll.slice(0, before);
				spans = [];
				let floor = Number.NEGATIVE_INFINITY;
				for (let k = 0; k < lis.length; k++) {
					const r = placeLane(
						unitsAt(lis[k] as number, b),
						rIn,
						T,
						Math.max(stAt(k), floor),
						stAt(k) + wAt(k) + 0.4,
					);
					if (r === undefined) break;
					spans.push({
						li: lis[k] as number,
						a0: Math.min(...r.out.map((p) => p.amin)),
						a1: Math.max(...r.out.map((p) => p.amax)),
					});
					floor = r.a1;
				}
				if (spans.length === lis.length) break;
			}
			for (const s of spans)
				arcs.set(`${held.lanes[s.li]} ${b}`, { a0: s.a0, a1: s.a1 });
			const mine = placedAll.slice(before);
			const outer = Math.max(rIn + 2 * CH, ...mine.map((p) => p.far));
			ringsAt[b] = { rin: rIn, rout: outer };
			prevOuter = outer;
		}
	}
	const ring = (b: number) => ringsAt[b] as { rin: number; rout: number };
	for (const u of placedAll) put(u, u.x - u.w / 2, u.y - u.h / 2);
	const laneTitle = (l: string, ra: number): Box => {
		const s = sector(l);
		return {
			x: Math.cos(s.mid) * (ra + 4) - 60,
			y: Math.sin(s.mid) * (ra + 4) - 6,
			w: 120,
			h: 20,
		};
	};
	const covers = (box: Box) =>
		titles.some((t) => overlaps(t.box, box)) ||
		[...pos.values()].some((p) =>
			overlaps(box, { x: p.x - CW / 2, y: p.y - CH / 2, w: CW, h: CH }),
		);
	let lift = 0;
	while (
		held.lanes.some((l) =>
			covers(laneTitle(l, ring(SURFACES).rout + 20 + lift)),
		)
	)
		lift += 2;
	const RF = ring(SURFACES).rout + 50 + lift;
	const angleOf = (ids: readonly string[]) => {
		let sx = 0;
		let sy = 0;
		for (const id of ids) {
			const p = pos.get(id);
			if (p === undefined) continue;
			const r = Math.hypot(p.x, p.y) || 1;
			sx += p.x / r;
			sy += p.y / r;
		}
		return sx || sy ? Math.atan2(sy, sx) : -Math.PI / 2;
	};
	const linked = (ids: readonly string[], side: Enclosure["side"]) => {
		const own = new Set(ids);
		return held.connectors.flatMap((c) =>
			side === "above"
				? own.has(c.from)
					? [c.to]
					: []
				: own.has(c.to)
					? [c.from]
					: [],
		);
	};
	const items = held.outside.map(([g, place]) => ({
		...enclosure(held, g, place),
		want: angleOf(
			linked(
				held.own(g.id).map((c) => c.id),
				place.side,
			),
		),
	}));
	const outs: Shaped[] = [];
	const hit = (p: Shaped, q: Shaped) =>
		Math.abs(p.x - q.x) * 2 < p.w + q.w + 40 &&
		Math.abs(p.y - q.y) * 2 < p.h + q.h + 40;
	const fenceTitle = { x: -200, y: RF + 2, w: 400, h: 22 };
	const onFenceTitle = (p: Shaped) =>
		overlaps(
			{ x: p.x - p.w / 2, y: p.y - p.h / 2, w: p.w, h: p.h },
			fenceTitle,
		);
	for (const it of items.sort((p, q) => p.want - q.want)) {
		let best: Shaped | undefined;
		for (let k = 0; k < 400 && best === undefined; k++) {
			const d = (k % 2 ? -1 : 1) * Math.ceil(k / 2) * 0.012;
			const th = it.want + d;
			const p = shape(it, th, clearOf(it, th, RF + 34));
			if (!outs.some((q) => hit(p, q)) && !onFenceTitle(p)) best = p;
		}
		if (best !== undefined) outs.push(best);
	}
	for (const o of outs) put(o, o.x - o.w / 2, o.y - o.h / 2);
	for (const b of held.depths) {
		const rm = (ring(b).rin + ring(b).rout) / 2;
		const box = { x: -rm - 80, y: -16, w: 160, h: 30 };
		if (!titles.some((t) => overlaps(t.box, box)))
			titles.push({ kind: "depth", of: DEPTHS[b] as Depth, box });
	}
	const ra = ring(SURFACES).rout + 20 + lift;
	for (const l of held.lanes)
		titles.push({ kind: "lane", of: l, box: laneTitle(l, ra) });
	titles.push({ kind: "fence", box: fenceTitle });
	let R = RF + 40;
	for (const o of outs) R = Math.max(R, o.far + 10);
	return {
		pos,
		groups,
		titles,
		bounds: { x0: -R - 20, y0: -R - 20, x1: R + 20, y1: R + 20 },
		frame: {
			arrangement: "rings",
			fence: RF,
			spine: SPINE,
			depths: held.depths.map((b) => ({
				depth: DEPTHS[b] as Depth,
				r0: ring(b).rin,
				r1: ring(b).rout,
			})),
			lanes: held.lanes.map((id) => ({
				id,
				a0: sector(id).a0,
				a1: sector(id).a1,
				r: ra,
				arcs: BANDS.flatMap((b) => {
					const arc = arcs.get(`${id} ${b}`);
					return arc === undefined
						? []
						: [{ depth: DEPTHS[b] as Depth, ...arc }];
				}),
			})),
		},
	};
}

const boxed = (b: Box): Box => ({
	x: tenth(b.x),
	y: tenth(b.y),
	w: tenth(b.w),
	h: tenth(b.h),
});

const angle = (n: number) => Math.round(n * 10000) / 10000;

export function placeMap(model: MapModel, arrangement: Arrangement): Placement {
	const h = held(model);
	const draft = arrangement === "bands" ? bands(h) : rings(h);
	const { x0, y0, x1, y1 } = draft.bounds;
	const common = {
		bounds: boxed({ x: x0, y: y0, w: x1 - x0, h: y1 - y0 }),
		cards: model.cards.flatMap((c) => {
			const p = draft.pos.get(c.id);
			if (p === undefined) return [];
			const x = tenth(p.x);
			const y = tenth(p.y);
			return [
				{
					id: c.id,
					box: boxed({ x: x - CW / 2, y: y - CH / 2, w: CW, h: CH }),
				},
			];
		}),
		groups: draft.groups.map((g) => ({ id: g.id, box: boxed(g.box) })),
		titles: draft.titles.map((t) => ({ ...t, box: boxed(t.box) })),
	};
	const f = draft.frame;
	return f.arrangement === "bands"
		? {
				arrangement: "bands",
				fence: boxed(f.fence),
				depths: f.depths.map((d) => ({
					depth: d.depth,
					y: tenth(d.y),
					h: tenth(d.h),
				})),
				lanes: f.lanes.map((l) => ({ id: l.id, x: tenth(l.x), w: tenth(l.w) })),
				...common,
			}
		: {
				arrangement: "rings",
				fence: { r: tenth(f.fence) },
				spine: { at: angle(Math.PI), width: f.spine },
				depths: f.depths.map((d) => ({
					depth: d.depth,
					r0: tenth(d.r0),
					r1: tenth(d.r1),
				})),
				lanes: f.lanes.map((l) => ({
					id: l.id,
					a0: angle(l.a0),
					a1: angle(l.a1),
					r: tenth(l.r),
					arcs: l.arcs.map((a) => ({
						depth: a.depth,
						a0: angle(a.a0),
						a1: angle(a.a1),
					})),
				})),
				...common,
			};
}
