import text from "../printed/map.json?raw";

export interface MapCard {
	readonly kind: string;
	readonly title: string;
	readonly depth?: string;
	readonly x: number;
	readonly y: number;
	readonly w: number;
	readonly h: number;
	readonly label: string;
	readonly tag: string;
	readonly name: string;
	readonly says?: string;
	readonly module?: string;
	readonly after?: string;
	readonly lights: readonly number[];
	readonly along: readonly number[];
}

export interface MapConnector {
	readonly from: number;
	readonly to: number;
	readonly path: string;
	readonly quiet?: boolean;
}

export type Shape = readonly [string, number, number, number, number];
export type Title = readonly [
	string,
	number,
	number,
	string,
	("end" | "middle")?,
];

interface Printed {
	readonly project: string;
	readonly check: readonly string[];
	readonly change: { readonly file: string; readonly lines: readonly string[] };
	readonly diff: {
		readonly command: string;
		readonly lines: readonly string[];
	};
	readonly counts: { readonly parts: number; readonly connectors: number };
	readonly bounds: Readonly<Record<"x" | "y" | "w" | "h", number>>;
	readonly ground: readonly Shape[];
	readonly plates: readonly Shape[];
	readonly titles: readonly Title[];
	readonly cards: readonly MapCard[];
	readonly connectors: readonly MapConnector[];
}

/** The outside systems stand at the top of their column, level with the clients: below them is the readout's place. */
function systemsAtTop(map: Printed): Printed {
	const boxes = map.ground.filter(([cls]) => cls.includes("box-system"));
	const left = Math.min(...boxes.map(([, x]) => x));
	const heads = map.titles.filter(([cls]) => cls === "out-head");
	const top = Math.min(...heads.map(([, , y]) => y));
	const up = (heads.find(([, x]) => x === left)?.[2] ?? top) - top;
	const raised = map.cards.filter(({ x }) => x >= left);
	const point = (x: number, y: number) =>
		x > left - 40 && raised.some((card) => y >= card.y && y <= card.y + card.h)
			? y - up
			: y;
	return {
		...map,
		ground: map.ground.map((shape) => {
			const [cls, x, y, w, h] = shape;
			return x < left ? shape : [cls, x, y - up, w, h];
		}),
		titles: map.titles.map((title) => {
			const [cls, x, y, ...rest] = title;
			return x < left ? title : [cls, x, y - up, ...rest];
		}),
		cards: map.cards.map((card) =>
			card.x < left ? card : { ...card, y: card.y - up },
		),
		connectors: map.connectors.map((connector) => ({
			...connector,
			path: connector.path.replace(
				/([\d.]+) ([\d.]+)/g,
				(_, x: string, y: string) => `${x} ${point(Number(x), Number(y))}`,
			),
		})),
	};
}

const printed = systemsAtTop(JSON.parse(text));

export const CARDS = printed.cards;
export const CONNECTORS = printed.connectors;
export const PROJECT = printed.project;
export const START = `pnpm dlx @psytogen/cli new ${PROJECT}`;
export const CHANGE = printed.change;
export const DIFF = printed.diff;
export const BOUNDS = printed.bounds;

export const GROUND = printed.ground;
export const PLATES = printed.plates;
export const TITLES = printed.titles;

function counted(name: string): string {
	const line = printed.check.find((each) => each.startsWith(`${name}: `));
	if (line === undefined) throw new Error(`the check printed no ${name}`);
	return line.slice(name.length + 2);
}

const covered = /^(\d+)\/(\d+) /.exec(counted("coverage"));

export type Row = readonly [string, string];

export const AT_REST: readonly Row[] = [
	["Parts", String(printed.counts.parts)],
	["Connectors", String(printed.counts.connectors)],
	["Coverage", `${covered?.[1]} of ${covered?.[2]} files`],
	["Deviations", counted("deviations")],
];

export function rowsOf(card: MapCard, changed: boolean): readonly Row[] {
	const says = (changed ? card.after : undefined) ?? card.says ?? "";
	const parts = card.lights.length;
	return [
		...(card.module === undefined ? [] : [["Module", card.module] as const]),
		...(says.startsWith("admits ")
			? [["Admits", says.slice("admits ".length)] as const]
			: []),
		...(card.kind === "page" && says !== ""
			? [["Opens to", says] as const]
			: []),
		["Lights", `${parts} ${parts === 1 ? "part" : "parts"}`],
		["Connectors", String(card.along.length)],
	];
}

export const CHANGED: readonly number[] = CARDS.flatMap((card, i) =>
	card.after === undefined ? [] : [i],
);

export interface Hop {
	readonly connector: number;
	readonly hop: number;
	readonly back: boolean;
}

/** The connectors the changed cards light, in the order they are reached from them, and each card's own distance. */
export function spread(from: readonly number[] = CHANGED): {
	readonly hops: readonly Hop[];
	readonly reached: ReadonlyMap<number, number>;
} {
	const reached = new Map(from.map((card) => [card, 0]));
	const left = new Set(from.flatMap((card) => CARDS[card]?.along ?? []));
	const hops: Hop[] = [];
	for (let hop = 0; left.size > 0; hop += 1) {
		const next: number[] = [];
		const before = left.size;
		for (const connector of left) {
			const ends = CONNECTORS[connector];
			if (ends === undefined) continue;
			const forward = reached.get(ends.from) === hop;
			if (!forward && reached.get(ends.to) !== hop) continue;
			left.delete(connector);
			hops.push({ connector, hop, back: !forward });
			next.push(forward ? ends.to : ends.from);
		}
		for (const card of next) if (!reached.has(card)) reached.set(card, hop + 1);
		if (left.size === before && next.length === 0 && hop > CARDS.length) break;
	}
	for (const card of from.flatMap((each) => CARDS[each]?.lights ?? []))
		if (!reached.has(card)) reached.set(card, 1);
	return { hops, reached };
}

export function lengthOf(path: string): number {
	const points = path
		.slice(1)
		.split("L")
		.map((point) => point.split(" ").map(Number));
	let length = 0;
	for (const [i, [x = 0, y = 0]] of points.entries()) {
		const [px = x, py = y] = points[i - 1] ?? [];
		length += Math.hypot(x - px, y - py);
	}
	return Math.ceil(length);
}

const STEPS = {
	arrowleft: [-1, 0],
	arrowright: [1, 0],
	arrowup: [0, -1],
	arrowdown: [0, 1],
} as const;

export type Arrow = keyof typeof STEPS;

/** The nearest card that way, a card off the line counted further. */
export function cardTowards(at: number, arrow: Arrow): number {
	const from = CARDS[at];
	if (from === undefined) return CHANGED[0] ?? 0;
	const [dx, dy] = STEPS[arrow];
	let best = at;
	let least = Number.POSITIVE_INFINITY;
	for (const [i, card] of CARDS.entries()) {
		const x = card.x - from.x;
		const y = card.y - from.y;
		const along = x * dx + y * dy;
		if (along <= 0) continue;
		const far = along + 3 * Math.abs(x * dy + y * dx);
		if (far < least) {
			least = far;
			best = i;
		}
	}
	return best;
}
