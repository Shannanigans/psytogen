import { type Arrangement, CONNECTORS, type ConnectorStyle } from "./frame.js";
import type { MapModel } from "./kinds.js";
import {
	type Box,
	CH,
	CW,
	type Placement,
	type Point,
	tenth,
} from "./layout.js";

export type Route = {
	readonly id: string;
	readonly from: string;
	readonly to: string;
	readonly points: readonly Point[];
	readonly rooms: readonly number[];
};

export type MapLayout = Placement & {
	readonly routes: readonly Route[];
	readonly unrouted: readonly string[];
};

export type Segment =
	| { readonly kind: "line"; readonly to: Point }
	| { readonly kind: "quad"; readonly control: Point; readonly to: Point }
	| {
			readonly kind: "cubic";
			readonly controls: readonly [Point, Point];
			readonly to: Point;
	  };

export type Path = {
	readonly from: Point;
	readonly segments: readonly Segment[];
};

const CELL: Readonly<Record<Arrangement, number>> = { bands: 5, rings: 6 };

const LOOP = 4;

const CLEAR = 1;

/**
 * Along a corner's two legs, a curve of radius r is where the roots of the distances from the corner
 * add up to the root of r.
 */
const roomAt = (
	before: Point,
	corner: Point,
	after: Point,
	boxes: readonly Box[],
): number => {
	const reach = (to: Point, b: Box): readonly [number, number] => {
		const x = Math.sign(tenth(to[0] - corner[0]));
		const y = Math.sign(tenth(to[1] - corner[1]));
		const far = [b.x - CLEAR, b.x + b.w + CLEAR].flatMap((bx) =>
			[b.y - CLEAR, b.y + b.h + CLEAR].map(
				(by) => (bx - corner[0]) * x + (by - corner[1]) * y,
			),
		);
		return [Math.min(...far), Math.max(...far)];
	};
	let room = Number.POSITIVE_INFINITY;
	for (const b of boxes) {
		const [a0, a1] = reach(before, b);
		const [b0, b1] = reach(after, b);
		if (a1 <= 0 || b1 <= 0) continue;
		const root = Math.sqrt(Math.max(0, a0)) + Math.sqrt(Math.max(0, b0));
		room = Math.min(room, root * root);
	}
	return Math.floor(room * 10) / 10;
};

export function routeMap(model: MapModel, placement: Placement): MapLayout {
	const cell = CELL[placement.arrangement];
	const b = placement.bounds;
	const ox = b.x - 20;
	const oy = b.y - 20;
	const W = Math.ceil((b.w + 40) / cell);
	const H = Math.ceil((b.h + 40) / cell);
	const N = W * H;
	const blocked = new Uint8Array(N);
	const centre = new Map(
		placement.cards.map((c) => [
			c.id,
			{ x: c.box.x + c.box.w / 2, y: c.box.y + c.box.h / 2 },
		]),
	);
	const mark = (x0: number, y0: number, x1: number, y1: number, v: number) => {
		const cx0 = Math.max(0, Math.floor((x0 - ox) / cell));
		const cy0 = Math.max(0, Math.floor((y0 - oy) / cell));
		const cx1 = Math.min(W - 1, Math.floor((x1 - ox) / cell));
		const cy1 = Math.min(H - 1, Math.floor((y1 - oy) / cell));
		for (let y = cy0; y <= cy1; y++)
			for (let x = cx0; x <= cx1; x++) blocked[y * W + x] = v;
	};
	const M2 = 3;
	for (const p of centre.values())
		mark(
			p.x - CW / 2 - M2,
			p.y - CH / 2 - M2,
			p.x + CW / 2 + M2,
			p.y + CH / 2 + M2,
			1,
		);
	for (const { box: t } of placement.titles)
		mark(t.x - 2, t.y - 2, t.x + t.w + 2, t.y + t.h + 2, 2);
	const dist = new Uint8Array(N).fill(255);
	const q = new Int32Array(N);
	let qh = 0;
	let qt = 0;
	for (let i = 0; i < N; i++)
		if (blocked[i]) {
			dist[i] = 0;
			q[qt++] = i;
		}
	while (qh < qt) {
		const i = q[qh++] as number;
		const d = dist[i] as number;
		if (d >= 6) continue;
		const x = i % W;
		for (const j of [x > 0 ? i - 1 : -1, x < W - 1 ? i + 1 : -1, i - W, i + W])
			if (j >= 0 && j < N && (dist[j] as number) > d + 1) {
				dist[j] = d + 1;
				q[qt++] = j;
			}
	}
	const near = new Float32Array(N);
	for (let i = 0; i < N; i++)
		near[i] =
			dist[i] === 1 ? 2.2 : dist[i] === 2 ? 0.8 : dist[i] === 3 ? 0.25 : 0;
	const dear = (x: number, y: number) => {
		const cx = Math.floor((x - ox) / cell);
		const cy = Math.floor((y - oy) / cell);
		if (cx >= 0 && cy >= 0 && cx < W && cy < H)
			near[cy * W + cx] = (near[cy * W + cx] as number) + 6;
	};
	if (placement.arrangement === "bands") {
		const f = placement.fence;
		for (let d = -10; d <= 4; d += cell / 2) {
			for (let x = f.x - 10; x <= f.x + f.w + 10; x += cell / 2) {
				dear(x, f.y + d);
				dear(x, f.y + f.h - d);
			}
			for (let y = f.y - 10; y <= f.y + f.h + 10; y += cell / 2) {
				dear(f.x + d, y);
				dear(f.x + f.w - d, y);
			}
		}
	} else {
		const RF = placement.fence.r;
		for (let a = 0; a < Math.PI * 2; a += 0.6 / RF)
			for (let r = RF - 4; r <= RF + 10; r += cell / 2)
				dear(Math.cos(a) * r, Math.sin(a) * r);
	}
	const used = new Uint8Array(N);
	const avoid = new Uint32Array(N);
	const pairs = new Map<string, number[]>();
	const S = N * 4;
	const g = new Float32Array(S);
	const stamp = new Uint32Array(S);
	const from = new Int32Array(S);
	const closed = new Uint32Array(S);
	let gen = 0;
	let heapI = new Int32Array(1 << 16);
	let heapF = new Float32Array(1 << 16);
	let hn = 0;
	const push = (s: number, f: number) => {
		if (hn >= heapI.length) {
			const ni = new Int32Array(heapI.length * 2);
			ni.set(heapI);
			heapI = ni;
			const nf = new Float32Array(heapF.length * 2);
			nf.set(heapF);
			heapF = nf;
		}
		let i = hn++;
		while (i > 0) {
			const p = (i - 1) >> 1;
			if ((heapF[p] as number) <= f) break;
			heapI[i] = heapI[p] as number;
			heapF[i] = heapF[p] as number;
			i = p;
		}
		heapI[i] = s;
		heapF[i] = f;
	};
	const pop = () => {
		const top = heapI[0] as number;
		const last = heapI[--hn] as number;
		const lf = heapF[hn] as number;
		let i = 0;
		for (;;) {
			let c = 2 * i + 1;
			if (c >= hn) break;
			if (c + 1 < hn && (heapF[c + 1] as number) < (heapF[c] as number)) c++;
			if ((heapF[c] as number) >= lf) break;
			heapI[i] = heapI[c] as number;
			heapF[i] = heapF[c] as number;
			i = c;
		}
		heapI[i] = last;
		heapF[i] = lf;
		return top;
	};
	const DX = [1, 0, -1, 0] as const;
	const DY = [0, 1, 0, -1] as const;
	const cellX = (x: number) => Math.floor((x - ox) / cell);
	const cellY = (y: number) => Math.floor((y - oy) / cell);
	type Port = {
		readonly i: number;
		readonly dir: number;
		readonly side: "l" | "r" | "t" | "b";
	};
	const ports = (p: { x: number; y: number }): Port[] => {
		const out: Port[] = [];
		const x0 = cellX(p.x - CW / 2 - M2);
		const x1 = cellX(p.x + CW / 2 + M2);
		const y0 = cellY(p.y - CH / 2 - M2);
		const y1 = cellY(p.y + CH / 2 + M2);
		const cy = cellY(p.y);
		const cx = cellX(p.x);
		const at = (x: number, y: number, dir: number, side: Port["side"]) => {
			if (x < 0 || y < 0 || x >= W || y >= H) return;
			const across = ox + (x + 0.5) * cell - p.x;
			if ((side === "t" || side === "b") && Math.abs(across) > CW / 2) return;
			const i = y * W + x;
			if (!blocked[i]) out.push({ i, dir, side });
		};
		at(x0 - 1, cy, 2, "l");
		at(x1 + 1, cy, 0, "r");
		for (const dx of [0, -6, 6, -12, 12]) {
			at(cx + dx, y0 - 1, 3, "t");
			at(cx + dx, y1 + 1, 1, "b");
		}
		if (out.length === 0)
			for (let x = x0; x <= x1; x += 2) {
				at(x, y0 - 1, 3, "t");
				at(x, y1 + 1, 1, "b");
			}
		return out;
	};
	const portsOf = new Map<string, Port[]>();
	const portsAt = (id: string, p: { x: number; y: number }) => {
		const held = portsOf.get(id);
		if (held !== undefined) return held;
		const made = ports(p);
		portsOf.set(id, made);
		return made;
	};
	const pt = (i: number): Point => [
		ox + ((i % W) + 0.5) * cell,
		oy + (Math.floor(i / W) + 0.5) * cell,
	];
	const stub = (
		p: { x: number; y: number },
		side: Port["side"],
		c: Point,
	): Point =>
		side === "l"
			? [p.x - CW / 2, c[1]]
			: side === "r"
				? [p.x + CW / 2, c[1]]
				: side === "t"
					? [c[0], p.y - CH / 2]
					: [c[0], p.y + CH / 2];
	const boxes = [...placement.cards, ...placement.titles].map(({ box }) => box);
	const roomsOf = (points: readonly Point[]) =>
		points
			.slice(1, -1)
			.map((corner, i) =>
				roomAt(points[i] as Point, corner, points[i + 2] as Point, boxes),
			);
	const routed = (
		{ id, from, to }: MapModel["connectors"][number],
		points: readonly Point[],
	): Route => {
		const at = points.map(([x, y]) => [tenth(x), tenth(y)] as const);
		return { id, from, to, points: at, rooms: roomsOf(at) };
	};
	const routes: Route[] = [];
	const unrouted: string[] = [];
	const loopOff = (p: { x: number; y: number }, side: "l" | "r") => {
		const sign = side === "r" ? 1 : -1;
		const x =
			side === "r"
				? cellX(p.x + CW / 2 + M2) + 1
				: cellX(p.x - CW / 2 - M2) - 1;
		const far = x + sign * (LOOP - 1);
		const y = cellY(p.y);
		if (Math.min(x, far) < 0 || Math.max(x, far) >= W || y < 1 || y + 1 >= H)
			return undefined;
		const along = (row: number) =>
			Array.from({ length: LOOP }, (_, k) => row * W + x + sign * k);
		const cells = [...along(y - 1), y * W + far, ...along(y + 1).reverse()];
		if (cells.some((c) => blocked[c])) return undefined;
		const edge = p.x + (sign * CW) / 2;
		const [, top] = pt(cells[0] as number);
		const [, bottom] = pt(cells[cells.length - 1] as number);
		const [out] = pt(far);
		const points: Point[] = [
			[edge, top],
			[out, top],
			[out, bottom],
			[edge, bottom],
		];
		return { cells, points };
	};
	for (const e of model.connectors) {
		if (e.from !== e.to) continue;
		const p = centre.get(e.from);
		const sides = p === undefined ? [] : portsAt(e.from, p);
		const loop = (["r", "l"] as const)
			.filter((side) => sides.some((s) => s.side === side))
			.map((side) => ({ side, at: p && loopOff(p, side) }))
			.find(({ at }) => at !== undefined);
		if (p === undefined || loop?.at === undefined) {
			unrouted.push(e.id);
			continue;
		}
		for (const c of loop.at.cells) near[c] = (near[c] as number) + 6;
		const rest = sides.filter((s) => s.side !== loop.side);
		if (rest.length > 0) portsOf.set(e.from, rest);
		routes.push(routed(e, loop.at.points));
	}
	for (const e of model.connectors) {
		if (e.from === e.to) continue;
		const pa = centre.get(e.from);
		const pb = centre.get(e.to);
		if (pa === undefined || pb === undefined) {
			unrouted.push(e.id);
			continue;
		}
		const src = portsAt(e.from, pa);
		const dst = portsAt(e.to, pb);
		if (src.length === 0 || dst.length === 0) {
			unrouted.push(e.id);
			continue;
		}
		const tcx = cellX(pb.x);
		const tcy = cellY(pb.y);
		const goal = new Map(dst.map((d) => [d.i, d]));
		gen++;
		hn = 0;
		const pair = e.from < e.to ? `${e.from} ${e.to}` : `${e.to} ${e.from}`;
		const beside = pairs.get(pair) ?? [];
		for (const c of beside) avoid[c] = gen;
		const h = (i: number) =>
			Math.abs((i % W) - tcx) +
			Math.abs(Math.floor(i / W) - tcy) -
			(CW / 2 + CH / 2) / cell;
		for (const s of src) {
			const st = s.i * 4 + s.dir;
			stamp[st] = gen;
			g[st] = 0;
			from[st] = -1;
			push(st, Math.max(0, h(s.i)));
		}
		let found = -1;
		let budget = 1500000;
		while (hn > 0 && budget-- > 0) {
			const st = pop();
			if (closed[st] === gen) continue;
			closed[st] = gen;
			const i = st >> 2;
			const dir = st & 3;
			if (goal.has(i)) {
				found = st;
				break;
			}
			const x = i % W;
			const y = (i / W) | 0;
			for (let nd = 0; nd < 4; nd++) {
				if (nd === ((dir + 2) & 3)) continue;
				const nx = x + (DX[nd] as number);
				const ny = y + (DY[nd] as number);
				if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue;
				const j = ny * W + nx;
				if (blocked[j]) continue;
				const c =
					(avoid[j] === gen ? 6 : used[j] ? 0.55 : 1) +
					(near[j] as number) +
					(nd === dir ? 0 : 3.5);
				const ns = j * 4 + nd;
				const ng = (g[st] as number) + c;
				if (stamp[ns] !== gen || ng < (g[ns] as number)) {
					stamp[ns] = gen;
					g[ns] = ng;
					from[ns] = st;
					push(ns, ng + Math.max(0, h(j)));
				}
			}
		}
		if (found < 0) {
			unrouted.push(e.id);
			continue;
		}
		const cells: number[] = [];
		for (let s = found; s >= 0; s = from[s] as number) cells.push(s >> 2);
		cells.reverse();
		for (const c of cells) used[c] = 1;
		pairs.set(pair, [...beside, ...cells]);
		const first = src.find((s) => s.i === cells[0]) as Port;
		const last = goal.get(cells[cells.length - 1] as number) as Port;
		const pts = cells.map(pt);
		const all: Point[] = [
			stub(pa, first.side, pts[0] as Point),
			...pts,
			stub(pb, last.side, pts[pts.length - 1] as Point),
		];
		const points: Point[] = [all[0] as Point];
		for (let k = 1; k < all.length - 1; k++) {
			const p0 = points[points.length - 1] as Point;
			const p1 = all[k] as Point;
			const p2 = all[k + 1] as Point;
			const straight =
				(Math.abs(p0[0] - p1[0]) < 0.01 && Math.abs(p1[0] - p2[0]) < 0.01) ||
				(Math.abs(p0[1] - p1[1]) < 0.01 && Math.abs(p1[1] - p2[1]) < 0.01);
			if (!straight) points.push(p1);
		}
		points.push(all[all.length - 1] as Point);
		routes.push(routed(e, points));
	}
	return { ...placement, routes, unrouted };
}

export function connectorPath(route: Route, style: ConnectorStyle): Path {
	const pts = route.points;
	const start = pts[0] as Point;
	const end = pts[pts.length - 1] as Point;
	const drawn = CONNECTORS.styles.find((s) => s.style === style);
	if (drawn === undefined || "free" in drawn) {
		const [x0, y0] = start;
		const [x1, y1] = end;
		const out = route.from === route.to ? pts[1] : undefined;
		const controls: readonly [Point, Point] =
			out !== undefined
				? [
						[tenth(x0 + ((out[0] - x0) * 4) / 3), y0],
						[tenth(x1 + ((out[0] - x1) * 4) / 3), y1],
					]
				: Math.abs(y1 - y0) >= Math.abs(x1 - x0) * 0.35
					? [
							[x0, tenth((y0 + y1) / 2)],
							[x1, tenth((y0 + y1) / 2)],
						]
					: [
							[tenth((x0 + x1) / 2), y0],
							[tenth((x0 + x1) / 2), y1],
						];
		return { from: start, segments: [{ kind: "cubic", controls, to: end }] };
	}
	const segments: Segment[] = [];
	for (let i = 1; i < pts.length - 1; i++) {
		const [x0, y0] = pts[i - 1] as Point;
		const corner = pts[i] as Point;
		const [x1, y1] = corner;
		const [x2, y2] = pts[i + 1] as Point;
		const l1 = Math.hypot(x1 - x0, y1 - y0);
		const l2 = Math.hypot(x2 - x1, y2 - y1);
		const room = route.rooms[i - 1] as number;
		const r = Math.min(drawn.radius, l1 / 2, l2 / 2, room);
		if (r === 0) {
			segments.push({ kind: "line", to: corner });
			continue;
		}
		segments.push(
			{
				kind: "line",
				to: [
					tenth(x1 - ((x1 - x0) / (l1 || 1)) * r),
					tenth(y1 - ((y1 - y0) / (l1 || 1)) * r),
				],
			},
			{
				kind: "quad",
				control: corner,
				to: [
					tenth(x1 + ((x2 - x1) / (l2 || 1)) * r),
					tenth(y1 + ((y2 - y1) / (l2 || 1)) * r),
				],
			},
		);
	}
	segments.push({ kind: "line", to: end });
	return { from: start, segments };
}
