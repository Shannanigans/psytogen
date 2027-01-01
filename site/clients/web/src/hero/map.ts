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
	readonly facts: readonly Row[];
	readonly factsAfter?: readonly Row[];
	readonly links: readonly (readonly [string, readonly number[]])[];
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
	readonly change: {
		readonly file: string;
		readonly before: readonly string[];
		readonly lines: readonly string[];
	};
	readonly diff: {
		readonly command: string;
		readonly lines: readonly string[];
	};
	readonly counts: { readonly parts: number; readonly connectors: number };
	readonly holds: {
		readonly modules: readonly (readonly [string, number])[];
		readonly clients: readonly (readonly [string, number])[];
		readonly stores: readonly (readonly [string, string, number])[];
		readonly systems: number;
	};
	readonly bounds: Readonly<Record<"x" | "y" | "w" | "h", number>>;
	readonly ground: readonly Shape[];
	readonly plates: readonly Shape[];
	readonly titles: readonly Title[];
	readonly cards: readonly MapCard[];
	readonly connectors: readonly MapConnector[];
}

const GAP = 20;

/** Where the line to the outside systems climbs, just outside the project, and how far it runs under them. */
const CLIMBS = 10;
const UNDER = 30;

/** The outside systems stand over the project, at its right, level with its clients: the whole side of the map is the readout's place. */
function systemsOverProject(map: Printed): Printed {
	const edge = Math.max(
		...map.ground.flatMap(([cls, x, , w]) =>
			cls.includes("band-bg") ? [x + w] : [],
		),
	);
	const boxes = map.ground
		.filter(([cls]) => cls.includes("box-system"))
		.toSorted(([, , a], [, , b]) => a - b);
	const beside = Math.min(...boxes.map(([, x]) => x));
	const heads = map.titles.filter(([cls]) => cls === "out-head");
	const top = Math.min(...heads.map(([, , y]) => y));
	const places = boxes.map(([, x, y, w, h], i) => {
		const left = edge - (boxes.length - i) * (w + GAP) + GAP;
		return { x, y, w, h, dx: left - x, dy: top + GAP - y };
	});
	const placed = (x: number, y: number) =>
		places.find(
			(box) =>
				x >= box.x && x <= box.x + box.w && y >= box.y && y <= box.y + box.h,
		);
	const first = places[0];
	const cards = map.cards.map((card) => {
		const by = placed(card.x, card.y);
		return by === undefined
			? card
			: { ...card, x: card.x + by.dx, y: card.y + by.dy };
	});
	const under = top + GAP + (first?.h ?? 0) + UNDER;
	const climb = edge + CLIMBS;

	/** A line's own points up to where it left the project, then up, along under the systems and into its card from below. */
	const led = (points: readonly string[], card: MapCard): string[] => {
		const middle = card.x + card.w / 2;
		const [, leaves = "0"] = points.at(-3)?.split(" ") ?? [];
		return [
			...points.slice(0, -3),
			`${climb} ${leaves}`,
			`${climb} ${under}`,
			`${middle} ${under}`,
			`${middle} ${card.y + card.h}`,
		];
	};
	return {
		...map,
		bounds: { ...map.bounds, w: climb + CLIMBS - map.bounds.x },
		ground: map.ground.map((shape) => {
			const [cls, x, y, w, h] = shape;
			const by = placed(x, y);
			return by === undefined ? shape : [cls, x + by.dx, y + by.dy, w, h];
		}),
		titles: map.titles.map((title) => {
			const [cls, x, y, ...rest] = title;
			if (cls === "out-head" && x === beside)
				return [cls, x + (first?.dx ?? 0), top, ...rest];
			const by = placed(x, y);
			return by === undefined ? title : [cls, x + by.dx, y + by.dy, ...rest];
		}),
		cards,
		connectors: map.connectors.map((connector) => {
			const points = connector.path.slice(1).split("L");
			const [from, to] = [cards[connector.from], cards[connector.to]];
			const ends =
				to?.kind === "gateway"
					? led(points, to)
					: from?.kind === "gateway"
						? led(points.toReversed(), from).toReversed()
						: undefined;
			return ends === undefined
				? connector
				: { ...connector, path: `M${ends.join("L")}` };
		}),
	};
}

const printed = systemsOverProject(JSON.parse(text));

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

const many = (count: number, one: string) =>
	`${count} ${count === 1 ? one : `${one}s`}`;
const ofKind = (kind: string) =>
	CARDS.filter((card) => card.kind === kind).length;

const { modules, clients, stores, systems } = printed.holds;

export const AT_REST: readonly Row[] = [
	[
		"Parts",
		`${printed.counts.parts}, joined by ${printed.counts.connectors} connectors`,
	],
	[
		"Checked",
		`${covered?.[1]} of ${covered?.[2]} files, ${many(Number(counted("deviations")), "deviation")}`,
	],
	[
		"Modules",
		modules.map(([name, parts]) => `${name} ${many(parts, "part")}`).join(", "),
	],
	[
		"Server",
		[
			many(ofKind("surface"), "surface"),
			many(ofKind("service"), "service"),
			many(ofKind("repository"), "repository function"),
		].join(", "),
	],
	[
		"Clients",
		clients
			.map(([name, pages]) => `${name}, ${many(pages, "page")}`)
			.join(", "),
	],
	[
		"Storage",
		stores
			.map(([, engine, tables]) => `${engine}, ${many(tables, "table")}`)
			.join(", "),
	],
	[
		"Gateways",
		`${ofKind("gateway")}, reaching ${many(systems, "outside system")}`,
	],
];

const SHOWN: Readonly<Record<string, readonly string[]>> = {
	page: [
		"directory",
		"path",
		"resolved from",
		"who may open",
		"calls",
		"reads",
	],
	surface: [
		...["file", "shape", "who may call", "service admits", "offers", "reads"],
		"writes",
		"called in from",
	],
	service: [
		...["file", "admits", "offered as", "input", "reads", "writes", "starts"],
	],
	flow: [
		...["file", "version", "started by", "signalled by", "input", "reads"],
		"waits",
	],
	repository: [
		...["file", "reads", "writes", "at the commit", "read by", "written by"],
		"imported by",
	],
	table: [
		...["file", "owned by", "holds", "columns", "read by", "written by"],
		"read and written by",
	],
	entity: ["file", "tables", "history", "facts", "read by", "written by"],
	gateway: ["file", "reaches", "reached by", "sends", "configuration"],
	port: ["file", "chosen by", "adapters", "members", "contract", "reaches"],
	"entry-point": ["file", "values", "types", "imports", "imported by"],
	provider: ["path", "layer", "provides", "files", "imports", "imported by"],
	wiring: ["path", "layer", "provides", "files", "imports", "imported by"],
	caller: ["calls", "calls in"],
};

const NAMED = 4;

/** What the observatory's own panel says of a card, in one order for each kind: where it is, who may reach it, what it takes, what it touches. */
export function rowsOf(card: MapCard, changed: boolean): readonly Row[] {
	const facts = new Map((changed ? card.factsAfter : undefined) ?? card.facts);
	const links = new Map(card.links);
	return (SHOWN[card.kind] ?? []).flatMap((name): Row[] => {
		const said = facts.get(name);
		const fact = said === "none" || said === "0" ? undefined : said;
		const ends = links.get(name) ?? [];
		const names = ends.slice(0, NAMED).map((end) => CARDS[end]?.name ?? "");
		const more = ends.length - names.length;
		const joined = names.join(", ") + (more > 0 ? ` and ${more} more` : "");
		if (fact === undefined) return joined === "" ? [] : [[name, joined]];
		const through = joined !== "" && names.some((each) => !fact.includes(each));
		return [[name, through ? `${fact} through ${joined}` : fact]];
	});
}

const CODE = new Set(["file", "path", "directory", "input", "columns"]);

export const isCode = (name: string) => CODE.has(name);

const BINDINGS: Readonly<Record<string, string>> = {
	trpc: "tRPC procedure",
	http: "HTTP route",
	mcp: "MCP tool",
	agent: "Agent's tool",
	command: "Command",
};

/** What kind of part a card is, and a surface by how it is reached. */
export function kindOf(card: MapCard): string {
	const binding = card.facts.find(([name]) => name === "binding")?.[1];
	const own = card.module === undefined ? "" : ` in ${card.module}`;
	return card.kind === "surface" && binding !== undefined
		? `${BINDINGS[binding] ?? binding}, a surface${own}`
		: `${card.title}${own}`;
}

export const saysOf = (card: MapCard): string | undefined =>
	card.facts.find(([name]) => name === "description")?.[1];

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
