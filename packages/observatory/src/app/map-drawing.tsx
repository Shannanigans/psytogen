import { Fragment, memo, type ReactNode } from "react";
import type { ChangeMark } from "../changes.js";
import {
	CARD_KINDS,
	DEPTHS,
	descriptionOf,
	type MapModel,
	PLATFORM_LANE,
	partName,
	SELECTABLE_GROUPS,
} from "../kinds.js";
import type { Box, Placement, Title } from "../layout.js";
import { drawnOnSelection, holdersOf, type Lit } from "../lit.js";
import type { Path } from "../route.js";
import {
	boxClass,
	cardWords,
	cut,
	type Line,
	labelSlot,
	type Measure,
	mapWords,
	markBox,
	shownLines,
	textBoxes,
	type Words,
} from "./words.js";

export type MapDrawingProps = {
	readonly model: MapModel;
	readonly placement: Placement;
	readonly paths: readonly { readonly id: string; readonly path: Path }[];
	readonly selected: string | undefined;
	readonly lit: Lit;
	readonly measure: Measure | undefined;
	readonly marks?: {
		readonly cards: Readonly<Record<string, ChangeMark>>;
		readonly connectors: Readonly<Record<string, ChangeMark>>;
		readonly lanes: Readonly<Record<string, ChangeMark>>;
	};
};

const SIGNS: Readonly<Record<ChangeMark, string>> = {
	added: "+",
	removed: "−",
	changed: "~",
};

const NO_MARKS: Readonly<Record<string, ChangeMark>> = {};

const DEVIATES = "!";

function deviating(model: MapModel): {
	readonly cards: ReadonlySet<string>;
	readonly titles: ReadonlySet<string>;
} {
	const cards = new Set<string>();
	const titles = new Set<string>();
	for (const { at } of model.deviations)
		if (at.kind === "card") cards.add(at.id);
		else if (at.kind !== "none") titles.add(at.id);
	return { cards, titles };
}

const n1 = (v: number) => Number(v.toFixed(1));

export function pathD(path: Path): string {
	const at = ([x, y]: readonly [number, number]) => `${n1(x)} ${n1(y)}`;
	return [
		`M${at(path.from)}`,
		...path.segments.map((s) =>
			s.kind === "line"
				? `L${at(s.to)}`
				: s.kind === "quad"
					? `Q${at(s.control)} ${at(s.to)}`
					: `C${at(s.controls[0])} ${at(s.controls[1])} ${at(s.to)}`,
		),
	].join("");
}

const endOf = (path: Path): readonly [number, number] =>
	path.segments.at(-1)?.to ?? path.from;

const polar = (r: number, a: number) =>
	`${n1(Math.cos(a) * r)} ${n1(Math.sin(a) * r)}`;

const sector = (r0: number, r1: number, a0: number, a1: number) => {
	const large = a1 - a0 > Math.PI ? 1 : 0;
	return `M${polar(r1, a0)}A${n1(r1)} ${n1(r1)} 0 ${large} 1 ${polar(r1, a1)}L${polar(r0, a1)}A${n1(r0)} ${n1(r0)} 0 ${large} 0 ${polar(r0, a0)}Z`;
};

const ring = (r: number) =>
	`M${n1(r)} 0A${n1(r)} ${n1(r)} 0 1 1 ${n1(-r)} 0A${n1(r)} ${n1(r)} 0 1 1 ${n1(r)} 0Z`;

function Lines({
	lines,
	measure,
}: {
	lines: readonly Line[];
	measure: Measure | undefined;
}) {
	return lines.flatMap((l) =>
		shownLines(l, measure).map(({ text, y }) => (
			<text
				key={`${l.cls} ${l.x} ${y}`}
				className={l.cls}
				x={n1(l.x)}
				y={n1(y)}
				textAnchor={l.anchor}
			>
				{text}
			</text>
		)),
	);
}

function Titled({
	words,
	measure,
}: {
	words: Words;
	measure: Measure | undefined;
}) {
	const first = words.lines[0];
	let plate: ReactNode = null;
	if (words.plate !== undefined && first !== undefined) {
		const b = words.plate.box;
		const shown =
			measure === undefined
				? first.text
				: cut(first.text, first.max, (t) => measure(first.cls, t));
		const w = Math.min(
			b.w,
			measure === undefined ? b.w : measure(first.cls, shown) + 18,
		);
		plate = (
			<rect
				className="fence-plate"
				x={n1(words.plate.middle ? b.x + (b.w - w) / 2 : b.x)}
				y={n1(b.y)}
				width={n1(w)}
				height={n1(b.h)}
			/>
		);
	}
	return (
		<>
			{words.bar !== undefined && (
				<rect
					className="client-bar"
					x={words.bar.x}
					y={words.bar.y}
					width={words.bar.w}
					height={words.bar.h}
				/>
			)}
			{plate}
			<Lines lines={words.lines} measure={measure} />
		</>
	);
}

const dim = (held: ReadonlySet<string> | undefined, id: string) =>
	held !== undefined && !held.has(id) ? " dim" : "";

function Grounds({
	placement,
	held,
}: {
	placement: Placement;
	held: ReadonlySet<string> | undefined;
}) {
	if (placement.arrangement === "bands") {
		const f = placement.fence;
		const lanes = [...placement.lanes].sort((a, b) => a.x - b.x);
		return (
			<>
				{placement.depths.map((d, i) => (
					<rect
						key={d.depth}
						className={i % 2 === 0 ? "band-bg even" : "band-bg odd"}
						x={f.x}
						y={d.y}
						width={f.w}
						height={d.h}
					/>
				))}
				{lanes.slice(1).map((l, i) => {
					const before = lanes[i] as { x: number; w: number };
					const x = n1((before.x + before.w + l.x) / 2);
					return (
						<line
							key={l.id}
							className="lane-sep"
							x1={x}
							y1={f.y + 10}
							x2={x}
							y2={f.y + f.h - 10}
						/>
					);
				})}
				{lanes
					.filter((l) => l.id === PLATFORM_LANE)
					.map((l) => (
						<rect
							key={l.id}
							className={`box box-client box-platform${dim(held, l.id)}`}
							x={l.x - 8}
							y={f.y + 4}
							width={l.w + 16}
							height={f.h - 8}
						/>
					))}
			</>
		);
	}
	const s0 = placement.spine.at + placement.spine.width / 2;
	const s1 = s0 + 2 * Math.PI - placement.spine.width;
	const bounds = new Map(
		placement.depths.map((d, i) => [
			d.depth,
			{ r0: i === 0 ? 0 : d.r0 - 14, r1: d.r1 + 14 },
		]),
	);
	return (
		<>
			{placement.depths.map((d, i) => {
				const b = bounds.get(d.depth) as { r0: number; r1: number };
				return (
					<path
						key={d.depth}
						className={i % 2 === 0 ? "band-bg even" : "band-bg odd"}
						d={sector(b.r0, b.r1, s0, s1)}
					/>
				);
			})}
			{placement.depths.map((d) => (
				<circle
					key={d.depth}
					className="ring-edge"
					cx={0}
					cy={0}
					r={n1(d.r1 + 14)}
				/>
			))}
			{DEPTHS.flatMap((depth) => {
				const b = bounds.get(depth);
				if (b === undefined) return [];
				const arcs = placement.lanes
					.flatMap((l) => l.arcs.filter((a) => a.depth === depth))
					.sort((p, q) => p.a0 - q.a0);
				return arcs.slice(1).map((a, i) => {
					const before = arcs[i] as { a1: number };
					const at = (before.a1 + a.a0) / 2;
					return (
						<line
							key={`${depth} ${a.a0}`}
							className="lane-sep"
							x1={n1(Math.cos(at) * Math.max(b.r0, 0))}
							y1={n1(Math.sin(at) * Math.max(b.r0, 0))}
							x2={n1(Math.cos(at) * b.r1)}
							y2={n1(Math.sin(at) * b.r1)}
						/>
					);
				});
			})}
			{placement.lanes.map((l) => (
				<path
					key={l.id}
					className="sector-arc"
					d={`M${polar(l.r - 6, l.a0 + 0.005)}L${polar(l.r, l.a0 + 0.005)}A${n1(l.r)} ${n1(l.r)} 0 ${l.a1 - l.a0 > Math.PI ? 1 : 0} 1 ${polar(l.r, l.a1 - 0.005)}L${polar(l.r - 6, l.a1 - 0.005)}`}
				/>
			))}
		</>
	);
}

function Fence({ placement }: { placement: Placement }) {
	if (placement.arrangement === "bands") {
		const f = placement.fence;
		return (
			<>
				<path
					className="fence-hatch"
					fill="url(#hatch)"
					fillRule="evenodd"
					d={`M${f.x - 7} ${f.y - 7}h${f.w + 14}v${f.h + 14}h${-f.w - 14}Z M${f.x} ${f.y}v${f.h}h${f.w}v${-f.h}Z`}
				/>
				<rect className="fence" x={f.x} y={f.y} width={f.w} height={f.h} />
			</>
		);
	}
	const r = placement.fence.r;
	return (
		<>
			<path
				className="fence-hatch"
				fill="url(#hatch)"
				fillRule="evenodd"
				d={`${ring(r + 7)} ${ring(r)}`}
			/>
			<circle className="fence" cx={0} cy={0} r={r} />
		</>
	);
}

const DEPTH_CLASS = (depth: string | undefined, kind: string) =>
	kind === "gateway" ? "bg" : depth === undefined ? "bo" : `b-${depth}`;

const bracket = (w: number, h: number) =>
	`M-4 2V-4H2 M${w - 2} -4H${w + 4}V2 M${w + 4} ${h - 2}V${h + 4}H${w - 2} M2 ${h + 4}H-4V${h - 2}`;

const translated = (b: Box) => `translate(${n1(b.x)}px, ${n1(b.y)}px)`;

const Cards = memo(function Cards({
	model,
	placement,
	measure,
	selected,
	lit,
	marks,
}: {
	model: MapModel;
	placement: Placement;
	measure: Measure | undefined;
	selected: string | undefined;
	lit: ReadonlySet<string>;
	marks: Readonly<Record<string, ChangeMark>>;
}) {
	const cards = new Map(model.cards.map((c) => [c.id, c]));
	const placed = deviating(model).cards;
	return placement.cards.map(({ id, box }) => {
		const card = cards.get(id);
		if (card === undefined) return null;
		const [label, tag] =
			measure === undefined
				? [card.label, card.tag ?? ""]
				: cardWords(card, box, measure);
		const at = translated(box);
		const mark = marks[id];
		const deviates = placed.has(id);
		const description = descriptionOf(card);
		return (
			<g
				key={id}
				className={`n ${DEPTH_CLASS(card.depth, card.kind)} k-${card.kind}${card.unused ? " unused" : ""}${card.status === "sighted, not declared" ? " undeclared" : ""}${deviates ? " deviates" : ""}${id === selected ? " sel" : lit.has(id) ? " reach" : ""}${mark === undefined ? "" : ` d-${mark} d-any`}`}
				data-id={id}
				style={{ transform: at }}
			>
				<rect className="cb" x={0} y={0} width={box.w} height={box.h} />
				{deviates && (
					<rect
						className="cb-hatch"
						fill="url(#red-hatch)"
						x={0}
						y={0}
						width={box.w}
						height={box.h}
					/>
				)}
				<text className="cl" x={7} y={n1(box.h / 2 + 0.5)}>
					{label}
				</text>
				{tag !== "" && (
					<text className="ct" x={box.w - 6} y={n1(box.h / 2 + 0.5)}>
						{tag}
					</text>
				)}
				<path className="ret" d={bracket(box.w, box.h)} />
				{mark !== undefined ? (
					<text className={`dm ${mark}`} x={-9} y={n1(box.h / 2 + 0.5)}>
						{SIGNS[mark]}
					</text>
				) : (
					deviates && (
						<text className="dm deviation" x={-9} y={n1(box.h / 2 + 0.5)}>
							{DEVIATES}
						</text>
					)
				)}
				<title>{`${CARD_KINDS[card.kind].title} · ${partName(card)}${description === undefined ? "" : `: ${description}`}`}</title>
			</g>
		);
	});
});

const Ground = memo(function Ground({
	model,
	placement,
	selected,
	held,
}: {
	model: MapModel;
	placement: Placement;
	selected: string | undefined;
	held: ReadonlySet<string> | undefined;
}) {
	const groups = new Map(model.groups.map((g) => [g.id, g]));
	const placed = deviating(model).titles;
	return (
		<>
			<Grounds placement={placement} held={held} />
			{placement.groups.map(({ id, box }) => {
				const g = groups.get(id);
				return g === undefined ? null : (
					<rect
						key={id}
						className={`${boxClass(g.kind)}${SELECTABLE_GROUPS.has(g.kind) ? " selectable" : ""}${placed.has(id) ? " deviates" : ""}${id === selected ? " sel" : dim(held, id)}`}
						{...(SELECTABLE_GROUPS.has(g.kind) ? { "data-id": id } : {})}
						x={box.x}
						y={box.y}
						width={box.w}
						height={box.h}
					/>
				);
			})}
			<Fence placement={placement} />
		</>
	);
});

const laneMark = (t: Title, marks: Readonly<Record<string, ChangeMark>>) =>
	t.kind === "lane" ? marks[t.of ?? ""] : undefined;

const titleDeviates = (t: Title, placed: ReadonlySet<string>) =>
	(t.kind === "lane" || t.kind === "group") && placed.has(t.of ?? "");

function markedWords(
	model: MapModel,
	placement: Placement,
	marks: Readonly<Record<string, ChangeMark>>,
) {
	const words = mapWords(model, placement);
	const placed = deviating(model).titles;
	return (t: Title): Words => {
		const said = words(t);
		const mark = laneMark(t, marks);
		const signs = [
			...(mark === undefined ? [] : [SIGNS[mark]]),
			...(titleDeviates(t, placed) ? [DEVIATES] : []),
		];
		return signs.length === 0
			? said
			: {
					...said,
					lines: said.lines.map((l, i) =>
						i === 0 ? { ...l, text: `${signs.join(" ")} ${l.text}` } : l,
					),
				};
	};
}

const HELD_TITLES: ReadonlySet<Title["kind"]> = new Set([
	"lane",
	"group",
	"count",
]);

const Titles = memo(function Titles({
	model,
	placement,
	measure,
	marks,
	held,
}: {
	model: MapModel;
	placement: Placement;
	measure: Measure | undefined;
	marks: Readonly<Record<string, ChangeMark>>;
	held: ReadonlySet<string> | undefined;
}) {
	const words = markedWords(model, placement, marks);
	const placed = deviating(model).titles;
	const selectable = new Set(
		model.groups.filter((g) => SELECTABLE_GROUPS.has(g.kind)).map((g) => g.id),
	);
	return (
		<>
			{placement.titles.map((t) => {
				const key = `${t.kind} ${t.of ?? ""}`;
				const mark = laneMark(t, marks);
				const marked = [
					...(mark === undefined ? [] : [`d-${mark}`]),
					...(titleDeviates(t, placed) ? ["deviates"] : []),
					...(HELD_TITLES.has(t.kind) && dim(held, t.of ?? "") !== ""
						? ["dim"]
						: []),
				];
				const title =
					marked.length === 0 ? (
						<Titled key={key} words={words(t)} measure={measure} />
					) : (
						<g key={key} className={`lane-mark ${marked.join(" ")}`}>
							<Titled words={words(t)} measure={measure} />
						</g>
					);
				return t.kind === "group" &&
					t.of !== undefined &&
					selectable.has(t.of) ? (
					<g key={key} className="selectable" data-id={t.of}>
						{title}
					</g>
				) : (
					<Fragment key={key}>{title}</Fragment>
				);
			})}
		</>
	);
});

function Connectors({
	ids,
	paths,
	kinds,
	held,
	hot,
	marks,
}: {
	ids: readonly string[];
	paths: ReadonlyMap<string, Path>;
	kinds: ReadonlyMap<string, string>;
	held: ReadonlySet<string>;
	hot: ReadonlySet<string>;
	marks: Readonly<Record<string, ChangeMark>>;
}) {
	return ids.map((id) => {
		const path = paths.get(id);
		if (path === undefined) return null;
		const [x, y] = endOf(path);
		const mark = marks[id];
		const on = `${hot.has(id) ? " hot" : ""}${mark === undefined ? "" : ` d-${mark}`}`;
		return (
			<g key={id} data-id={id}>
				<path
					className={`e k-${kinds.get(id) ?? ""}${held.has(id) ? " held" : ""}${on}`}
					strokeLinejoin="round"
					d={pathD(path)}
				/>
				<circle className={`end${on}`} cx={x} cy={y} r={2.2} />
			</g>
		);
	});
}

const rects = (boxes: readonly Box[]) =>
	boxes
		.map((r) => `M${n1(r.x)} ${n1(r.y)}h${n1(r.w)}v${n1(r.h)}h${n1(-r.w)}Z`)
		.join("");

const Under = memo(function Under({
	model,
	placement,
	measure,
	lanes,
	marked,
}: {
	model: MapModel;
	placement: Placement;
	measure: Measure | undefined;
	lanes: Readonly<Record<string, ChangeMark>>;
	marked: Readonly<Record<string, ChangeMark>>;
}) {
	const b = placement.bounds;
	const words = markedWords(model, placement, lanes);
	const placed = deviating(model).cards;
	const boxes = rects(placement.cards.map((c) => c.box));
	const titles = rects([
		...placement.titles.flatMap((t) => textBoxes(words(t), measure)),
		...placement.cards
			.filter((c) => marked[c.id] !== undefined || placed.has(c.id))
			.map((c) => markBox(c.box)),
	]);
	const labels = rects(placement.cards.map((c) => labelSlot(c.box)));
	return (
		<>
			<mask
				id="off-cards"
				maskUnits="userSpaceOnUse"
				x={b.x}
				y={b.y}
				width={b.w}
				height={b.h}
			>
				<rect x={b.x} y={b.y} width={b.w} height={b.h} fill="white" />
				<path d={boxes + titles} fill="black" />
			</mask>
			<clipPath id="under-cards">
				<path d={boxes + labels} clipRule="evenodd" />
			</clipPath>
			<clipPath id="on-text">
				<path d={titles + labels} />
			</clipPath>
		</>
	);
});

export const MapDrawing = memo(function MapDrawing({
	model,
	placement,
	paths,
	selected,
	lit,
	measure,
	marks,
}: MapDrawingProps) {
	const byId = new Map(paths.map((p) => [p.id, p.path]));
	const kinds = new Map(model.connectors.map((c) => [c.id, c.kind]));
	const held = new Set(
		model.connectors.filter((c) => c.held !== undefined).map((c) => c.id),
	);
	const quiet = drawnOnSelection(model);
	const holders =
		selected === undefined ? undefined : holdersOf(model, lit, selected);
	const drawn = (hot: boolean) => (
		<Connectors
			ids={paths
				.map((p) => p.id)
				.filter(
					(id) => lit.connectors.has(id) === hot && (hot || !quiet.has(id)),
				)}
			paths={byId}
			kinds={kinds}
			held={held}
			hot={lit.connectors}
			marks={marks?.connectors ?? NO_MARKS}
		/>
	);
	const plain = drawn(false);
	const hot = drawn(true);
	const faint = (clip: string, className: string) => (
		<g className={className} clipPath={`url(#${clip})`}>
			<g className="plain">{plain}</g>
			<g className="lit">{hot}</g>
		</g>
	);
	return (
		<>
			<defs>
				<pattern
					id="hatch"
					width={6}
					height={6}
					patternUnits="userSpaceOnUse"
					patternTransform="rotate(45)"
				>
					<line className="hatch-line" x1={0} y1={0} x2={0} y2={6} />
				</pattern>
				<pattern
					id="red-hatch"
					width={5}
					height={5}
					patternUnits="userSpaceOnUse"
					patternTransform="rotate(45)"
				>
					<rect className="red-hatch-ground" width={5} height={5} />
					<line className="red-hatch-line" x1={0} y1={0} x2={0} y2={5} />
				</pattern>
				<Under
					model={model}
					placement={placement}
					measure={measure}
					lanes={marks?.lanes ?? NO_MARKS}
					marked={marks?.cards ?? NO_MARKS}
				/>
			</defs>
			<g className="furniture">
				<Ground
					model={model}
					placement={placement}
					selected={selected}
					held={holders}
				/>
			</g>
			<g className="edges" mask="url(#off-cards)">
				{plain}
			</g>
			<g className="edges glow">
				<g mask="url(#off-cards)">{hot}</g>
			</g>
			<g className="furniture">
				<Titles
					model={model}
					placement={placement}
					measure={measure}
					marks={marks?.lanes ?? NO_MARKS}
					held={holders}
				/>
			</g>
			<g className="cards">
				<Cards
					model={model}
					placement={placement}
					measure={measure}
					selected={selected}
					lit={lit.cards}
					marks={marks?.cards ?? NO_MARKS}
				/>
			</g>
			{faint("under-cards", "edges under")}
			{faint("on-text", "edges under on-text")}
		</>
	);
});
