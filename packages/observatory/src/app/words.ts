import {
	type Card,
	type Depth,
	type Group,
	type GroupKind,
	isPart,
	type MapModel,
} from "../kinds.js";
import type { Box, Placement, Title } from "../layout.js";

export const TEXT_CLASSES = [
	"cl",
	"ct",
	"band-name",
	"band-sub",
	"band-sub2",
	"ring-label",
	"ring-sub",
	"lane-name",
	"lane-sub",
	"fence-name",
	"out-head",
	"box-title",
	"box-count",
	"acc-title",
	"acc-count",
	"client-title",
	"client-sub",
	"system-title",
] as const;

export type TextClass = (typeof TEXT_CLASSES)[number];

export type Measure = (cls: TextClass, text: string) => number;

export const counted = (n: number, what: string): string =>
	`${n} ${what}${n === 1 ? "" : "s"}`;

export const DEPTH_WORDS: Readonly<
	Record<Depth, { readonly name: string; readonly sub: string }>
> = {
	storage: { name: "Storage", sub: "tables and entities" },
	repositories: { name: "Repositories", sub: "functions touching tables" },
	services: { name: "Services", sub: "services, flows, ports" },
	surfaces: { name: "Surfaces", sub: "how callers reach it" },
};

const DEPTH_PLACE = (depth: Depth, drawn: readonly Depth[]): string => {
	const i = drawn.indexOf(depth);
	return i === 0
		? "the deepest"
		: i === drawn.length - 1
			? "the edge"
			: `depth ${i}`;
};

const TAG = 64;

export function cut(
	text: string,
	max: number,
	width: (t: string) => number,
): string {
	if (width(text) <= max) return text;
	let lo = 0;
	let hi = text.length;
	while (lo < hi) {
		const m = (lo + hi + 1) >> 1;
		if (width(`${text.slice(0, m)}…`) <= max) lo = m;
		else hi = m - 1;
	}
	return lo === 0 ? "" : `${text.slice(0, lo)}…`;
}

export function twoLines(
	text: string,
	max: number,
	width: (t: string) => number,
): string[] {
	if (width(text) <= max) return [text];
	const words = text.split(" ");
	let n = 0;
	while (n < words.length - 1 && width(words.slice(0, n + 1).join(" ")) <= max)
		n += 1;
	return n === 0
		? [cut(text, max, width)]
		: [words.slice(0, n).join(" "), cut(words.slice(n).join(" "), max, width)];
}

export type Line = {
	readonly cls: TextClass;
	readonly text: string;
	readonly x: number;
	readonly y: number;
	readonly max: number;
	readonly anchor?: "middle" | "end";
	readonly wrap?: true;
};

export function shownLines(
	l: Line,
	measure: Measure | undefined,
): { text: string; y: number }[] {
	if (measure === undefined) return [{ text: l.text, y: l.y }];
	const width = (t: string) => measure(l.cls, t);
	return (
		l.wrap ? twoLines(l.text, l.max, width) : [cut(l.text, l.max, width)]
	).map((text, i) => ({ text, y: l.y + i * 13 }));
}

const PAD = 2;

const padded = (x: number, w: number, top: number, h: number): Box => ({
	x: x - PAD,
	y: top - PAD,
	w: w + 2 * PAD,
	h: h + 2 * PAD,
});

const widthOf = (measure: Measure | undefined, cls: TextClass, text: string) =>
	measure === undefined ? text.length * 7 : measure(cls, text);

export function textBoxes(words: Words, measure: Measure | undefined): Box[] {
	return words.lines.flatMap((l) =>
		shownLines(l, measure).map(({ text, y }) => {
			const w = text.endsWith("…")
				? l.max
				: Math.min(l.max, widthOf(measure, l.cls, text));
			const x =
				l.anchor === "middle"
					? l.x - w / 2
					: l.anchor === "end"
						? l.x - w
						: l.x;
			return padded(x, w, y - 11, 15);
		}),
	);
}

export const labelSlot = (box: Box): Box =>
	padded(box.x + 2.5, box.w - 5, box.y + box.h / 2 + 0.5 - 6, 12);

export const markBox = (box: Box): Box =>
	padded(box.x - 13, 8, box.y + box.h / 2 + 0.5 - 7, 14);

export type Plate = { readonly box: Box; readonly middle: boolean };

export type Words = {
	readonly lines: readonly Line[];
	readonly plate?: Plate;
	readonly bar?: Box;
};

export function cardWords(
	card: Card,
	box: Box,
	measure: Measure,
): [string, string] {
	const room = box.w - 14;
	const label = cut(card.label, room, (t) => measure("cl", t));
	if (card.tag === undefined) return [label, ""];
	const left = Math.min(TAG, room - measure("cl", label) - 8);
	const width = (t: string) => measure("ct", t);
	const count = /^\d+(?= )/.exec(card.tag)?.[0];
	if (width(card.tag) <= left || count === undefined)
		return [label, cut(card.tag, left, width)];
	return [label, width(count) <= left ? count : ""];
}

const STYLE: Readonly<
	Record<GroupKind, "type" | "access" | "client" | "system" | "outside">
> = {
	reach: "type",
	layer: "type",
	platform: "type",
	access: "access",
	client: "client",
	system: "system",
	unnamed: "system",
	callers: "outside",
	importers: "outside",
	unplaced: "outside",
};

export const boxClass = (kind: GroupKind): string =>
	({
		type: "box box-type",
		access: "box box-access",
		client: "box box-client",
		system: "box box-system",
		outside: "box box-callers",
	})[STYLE[kind]];

export function mapWords(model: MapModel, placement: Placement) {
	const groups = new Map(model.groups.map((g) => [g.id, g]));
	const lanes = new Map(model.lanes.map((l) => [l.id, l]));
	const within = new Map<string, string[]>();
	for (const g of model.groups)
		if (g.within !== undefined)
			within.set(g.within, [...(within.get(g.within) ?? []), g.id]);
	const inGroup = (id: string): number => {
		const ids = new Set([id, ...(within.get(id) ?? [])]);
		return model.cards.filter((c) => c.group !== undefined && ids.has(c.group))
			.length;
	};
	const atDepth = (depth: Depth) =>
		model.cards.filter((c) => c.depth === depth).length;
	const drawn = placement.depths.map((d) => d.depth);
	const inLane = (id: string) => {
		const lane = lanes.get(id);
		if (lane === undefined) return "";
		if (lane.kind === "platform") return "the server's own";
		return lane.kind === "module"
			? counted(
					model.cards.filter((c) => c.module === lane.module && isPart(c))
						.length,
					"part",
				)
			: counted(
					model.cards.filter(
						(c) => c.kind === "composition" && c.group !== undefined,
					).length,
					"module",
				);
	};
	const groupBox = (g: Group): Box | undefined =>
		placement.groups.find((p) => p.id === g.id)?.box;
	const rings = placement.arrangement === "rings";
	const fenceText = [model.project.key, model.project.path, "the project"]
		.filter((part) => part !== "")
		.join(" · ");

	return (title: Title): Words => {
		const b = title.box;
		switch (title.kind) {
			case "depth": {
				const depth = title.of as Depth;
				const words = DEPTH_WORDS[depth];
				const sub = `${atDepth(depth)} · ${DEPTH_PLACE(depth, drawn)}`;
				return rings
					? {
							lines: [
								{
									cls: "ring-label",
									text: words.name,
									x: b.x + b.w / 2,
									y: b.y + 14,
									max: b.w - 4,
									anchor: "middle",
								},
								{
									cls: "ring-sub",
									text: sub,
									x: b.x + b.w / 2,
									y: b.y + 27,
									max: b.w - 4,
									anchor: "middle",
								},
							],
						}
					: {
							lines: [
								{
									cls: "band-name",
									text: words.name,
									x: b.x + 6,
									y: b.y + 18,
									max: b.w - 6,
								},
								{
									cls: "band-sub",
									text: sub,
									x: b.x + 6,
									y: b.y + 34,
									max: b.w - 6,
								},
								{
									cls: "band-sub2",
									text: words.sub,
									x: b.x + 6,
									y: b.y + 47,
									max: b.w - 6,
								},
							],
						};
			}
			case "lane": {
				const name = lanes.get(title.of ?? "")?.title ?? "";
				if (!rings && lanes.get(title.of ?? "")?.kind === "platform")
					return {
						bar: { x: b.x - 12, y: b.y - 4, w: b.w + 24, h: 40 },
						lines: [
							{
								cls: "client-title",
								text: name,
								x: b.x + 4,
								y: b.y + 13,
								max: b.w - 8,
							},
							{
								cls: "client-sub",
								text: inLane(title.of ?? ""),
								x: b.x + 4,
								y: b.y + 28,
								max: b.w - 8,
							},
						],
					};
				return rings
					? {
							lines: [
								{
									cls: "lane-name",
									text: name,
									x: b.x + b.w / 2,
									y: b.y + 15,
									max: b.w - 8,
									anchor: "middle",
								},
							],
							plate: { box: b, middle: true },
						}
					: {
							lines: [
								{
									cls: "lane-name",
									text: name,
									x: b.x + 4,
									y: b.y + 16,
									max: b.w - 8,
								},
								{
									cls: "lane-sub",
									text: inLane(title.of ?? ""),
									x: b.x + 4,
									y: b.y + 30,
									max: b.w - 8,
								},
							],
						};
			}
			case "fence":
				return rings
					? {
							lines: [
								{
									cls: "fence-name",
									text: fenceText,
									x: b.x + b.w / 2,
									y: b.y + 15,
									max: b.w - 20,
									anchor: "middle",
								},
							],
							plate: {
								box: { x: b.x, y: b.y + 2, w: b.w, h: 18 },
								middle: true,
							},
						}
					: {
							lines: [
								{
									cls: "fence-name",
									text: fenceText,
									x: b.x + 6,
									y: b.y + 11,
									max: b.w - 20,
								},
							],
							plate: {
								box: { x: b.x - 2, y: b.y - 2, w: b.w, h: 18 },
								middle: false,
							},
						};
			case "outside":
				return {
					lines: [
						{
							cls: "out-head",
							text: "Outside the project",
							x: b.x,
							y: b.y + 12,
							max: b.w - 4,
						},
					],
				};
			case "systems":
				return {
					lines: [
						{
							cls: "out-head",
							text: "Outside systems the gateways reach",
							x: b.x,
							y: b.y + 14,
							max: b.w - 4,
						},
					],
				};
			case "count": {
				const style = STYLE[groups.get(title.of ?? "")?.kind ?? "reach"];
				const access = style === "access";
				return {
					lines: [
						{
							cls: access ? "acc-count" : "box-count",
							text: String(inGroup(title.of ?? "")),
							x: b.x + b.w - (access ? 7 : 8),
							y: b.y + (access ? 12 : 14),
							max: b.w,
							anchor: "end",
						},
					],
				};
			}
			case "group": {
				const g = groups.get(title.of ?? "");
				if (g === undefined) return { lines: [] };
				const box = groupBox(g) ?? b;
				switch (STYLE[g.kind]) {
					case "type":
						return {
							lines: [
								{
									cls: "box-title",
									text: g.title,
									x: b.x + 8,
									y: b.y + 14,
									max: b.w - 8,
								},
							],
						};
					case "access":
						return {
							lines: [
								{
									cls: "acc-title",
									text: g.title,
									x: b.x + 7,
									y: b.y + 12,
									max: b.w - 7,
								},
							],
						};
					case "client": {
						const sub = g.facts
							.filter((f) => f.name === "form" || f.name === "base")
							.map((f) => f.value)
							.join(" · ");
						return {
							bar: { x: box.x, y: box.y, w: box.w, h: 38 },
							lines: [
								{
									cls: "client-title",
									text: g.title,
									x: box.x + 10,
									y: box.y + 17,
									max: box.w - 20,
								},
								{
									cls: "client-sub",
									text: sub,
									x: box.x + 10,
									y: box.y + 31,
									max: box.w - 20,
								},
							],
						};
					}
					case "system":
						return {
							lines: [
								{
									cls: "system-title",
									text: g.title,
									x: box.x + 10,
									y: box.y + 16,
									max: box.w - 20,
									wrap: true,
								},
							],
						};
					case "outside":
						return {
							lines: [
								{
									cls: "box-title",
									text: g.title,
									x: box.x + 10,
									y: box.y + 17,
									max: box.w - 20,
								},
								...(g.facts.length === 0
									? []
									: [
											{
												cls: "client-sub" as const,
												text: g.facts.map((f) => f.value).join(" · "),
												x: box.x + 10,
												y: box.y + 31,
												max: box.w - 20,
											},
										]),
							],
						};
				}
			}
		}
	};
}
