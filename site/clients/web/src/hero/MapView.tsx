import { type CSSProperties, memo } from "react";
import {
	BOUNDS,
	CARDS,
	CHANGED,
	CONNECTORS,
	GROUND,
	lengthOf,
	type MapCard,
	PLATES,
	type Shape,
	spread,
	TITLES,
} from "./map.ts";

const { hops, reached } = spread();
const LENGTHS = CONNECTORS.map(({ path }) => lengthOf(path));
const DRAWN_AT: Readonly<Record<string, number>> = {
	surfaces: 0.5,
	services: 0.62,
	repositories: 0.74,
	storage: 0.86,
};
const HOP = 0.43;
const SPREADS_AT = 0.8;

const vars = (values: Record<string, string | number>) =>
	values as CSSProperties;

const after = (seconds: number) =>
	`calc(var(--start) + ${seconds.toFixed(2)}s)`;

function Shapes({ shapes }: { shapes: readonly Shape[] }) {
	return shapes.map(([cls, a, b, c, d]) =>
		cls === "lane-sep" ? (
			<line key={`${a} ${b}`} className={cls} x1={a} y1={b} x2={c} y2={d} />
		) : (
			<rect
				key={`${cls} ${a} ${b}`}
				className={cls}
				x={a}
				y={b}
				width={c}
				height={d}
			/>
		),
	);
}

const SURFACES = GROUND.filter(([cls]) =>
	/fence|box-client|box-callers|box-system/.test(cls),
);

const Surfaces = memo(function Surfaces() {
	return SURFACES.map(([, x, y, width, height]) => (
		<rect
			key={`${x} ${y}`}
			className="surface"
			x={x}
			y={y}
			width={width}
			height={height}
		/>
	));
});

const Ground = memo(function Ground() {
	return (
		<g className="grp">
			<Shapes shapes={GROUND} />
		</g>
	);
});

const Connectors = memo(function Connectors() {
	return CONNECTORS.map(({ path, quiet }, i) => (
		<path
			key={path}
			className={quiet ? "e q" : "e"}
			d={path}
			style={vars({ "--len": LENGTHS[i] ?? 0 })}
		/>
	));
});

const Titles = memo(function Titles() {
	return (
		<g className="grp">
			<Shapes shapes={PLATES} />
			{TITLES.map(([cls, x, y, text, anchor]) => (
				<text
					key={`${cls} ${x} ${y}`}
					className={cls}
					x={x}
					y={y}
					textAnchor={anchor}
				>
					{text}
				</text>
			))}
		</g>
	);
});

const Spreading = memo(function Spreading() {
	return (
		<g className="reds">
			{hops.map(({ connector, hop, back }) => {
				const length = LENGTHS[connector] ?? 0;
				return (
					<path
						key={connector}
						className="r"
						d={CONNECTORS[connector]?.path}
						style={vars({
							"--len": length,
							"--from": back ? -length : length,
							"--at": after(SPREADS_AT + hop * HOP),
						})}
					/>
				);
			})}
			{hops.map(({ connector, back }) => {
				const length = LENGTHS[connector] ?? 0;
				return (
					<path
						key={connector}
						className="pulse"
						d={CONNECTORS[connector]?.path}
						style={vars({
							"--from": back ? -length : 10,
							"--to": back ? 10 : -length,
							"--takes": `${0.9 + length * 0.003}s`,
							"--at": after(2.9),
						})}
					/>
				);
			})}
		</g>
	);
});

const bracket = (w: number, h: number) =>
	`M-5 3V-5H3M${w - 3} -5H${w + 5}V3M${w + 5} ${h - 3}V${h + 5}H${w - 3}M3 ${h + 5}H-5V${h - 3}`;

/** A path through the map, each card connected to the next by the connector at its own place. */
export interface Way {
	readonly cards: readonly number[];
	readonly connectors: readonly number[];
}

type Stage = "passed" | "reached" | "ahead";

const stageOf = (step: number, at: number): Stage =>
	step === at ? "reached" : step < at ? "passed" : "ahead";

const Card = memo(function Card({
	card,
	index,
	made,
	lit,
	selected,
	stage,
}: {
	card: MapCard;
	index: number;
	made: boolean;
	lit: boolean;
	selected: boolean;
	stage?: Stage | undefined;
}) {
	const hop = made ? reached.get(index) : undefined;
	const source = made && CHANGED.includes(index);
	const y = card.h / 2 + 0.8;
	const classes = [
		"n",
		`k-${card.kind}`,
		`d-${card.depth}`,
		...(source ? ["src"] : hop === undefined ? [] : ["hit"]),
		...(selected ? ["sel"] : lit ? ["lit"] : []),
		...(stage === undefined ? [] : ["on-way", stage]),
	];
	return (
		<g
			className={classes.join(" ")}
			data-card={index}
			transform={`translate(${card.x} ${card.y})`}
			style={vars({
				"--dl": `${((DRAWN_AT[card.depth ?? ""] ?? 0.4) + card.x / 4200).toFixed(2)}s`,
				...(hop === undefined
					? {}
					: {
							"--at": after(source ? 0.45 : SPREADS_AT + hop * HOP - 0.04),
						}),
			})}
		>
			<rect className="cb" width={card.w} height={card.h} />
			<text className="cl" x={7} y={y}>
				{card.label}
			</text>
			{card.tag !== "" && (
				<text className="ct was" x={card.w - 6} y={y}>
					{card.tag}
				</text>
			)}
			{source && (
				<text className="ct now" x={card.w - 6} y={y}>
					{card.after?.replace(/^admits /, "")}
				</text>
			)}
			{(selected || source || stage === "reached") && (
				<path className="ret" d={bracket(card.w, card.h)} />
			)}
			{source && (
				<text className="sign" x={-17} y={15}>
					~
				</text>
			)}
		</g>
	);
});

export const MapView = memo(function MapView({
	made,
	selected,
	way,
	at = 0,
}: {
	made: boolean;
	selected: number | undefined;
	way?: Way;
	at?: number;
}) {
	const card = selected === undefined ? undefined : CARDS[selected];
	const lit = new Set(card?.lights);
	return (
		<svg
			className={`map${made ? " made" : ""}${card === undefined ? "" : " hov"}${way === undefined ? "" : " walked"}`}
			viewBox={`${BOUNDS.x} ${BOUNDS.y - 4} ${BOUNDS.w} ${BOUNDS.h}`}
			aria-hidden="true"
		>
			<Surfaces />
			<Ground />
			<Connectors />
			{card?.along.map((each) => (
				<path key={each} className="hot" d={CONNECTORS[each]?.path} />
			))}
			{way?.connectors.map((each, i) => (
				<path
					key={each}
					className={`way ${stageOf(i + 1, at)}`}
					d={CONNECTORS[each]?.path}
					style={vars({ "--len": LENGTHS[each] ?? 0 })}
				/>
			))}
			{made && <Spreading />}
			<Titles />
			{CARDS.map((each, i) => (
				<Card
					key={`${each.x} ${each.y}`}
					card={each}
					index={i}
					made={made}
					lit={lit.has(i)}
					selected={i === selected}
					stage={
						way?.cards.includes(i)
							? stageOf(way.cards.indexOf(i), at)
							: undefined
					}
				/>
			))}
		</svg>
	);
});
