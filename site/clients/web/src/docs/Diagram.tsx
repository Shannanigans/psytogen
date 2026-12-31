import type { ReactNode } from "react";

export type Tone = "holds" | "fails" | "usual" | undefined;

const toned = (part: string, tone: Tone) =>
	tone === undefined ? part : `${part} ${tone}`;

const HEAD = 7;
const HALF = 4;

export function Arrow({
	points,
	tone,
}: {
	points: readonly (readonly [number, number])[];
	tone?: Tone;
}) {
	const [x1, y1] = points[points.length - 2] ?? [0, 0];
	const [x2, y2] = points[points.length - 1] ?? [0, 0];
	const dx = Math.sign(x2 - x1);
	const dy = Math.sign(y2 - y1);
	const line = points
		.map(([x, y], at) =>
			at === points.length - 1 ? [x - dx * HEAD, y - dy * HEAD] : [x, y],
		)
		.map(([x, y], at) => `${at === 0 ? "M" : "L"}${x} ${y}`)
		.join(" ");
	const head =
		dx !== 0
			? `M${x2} ${y2} l${-dx * HEAD} ${-HALF} v${2 * HALF} z`
			: `M${x2} ${y2} l${-HALF} ${-dy * HEAD} h${2 * HALF} z`;
	return (
		<g>
			<path className={toned("d-line", tone)} d={line} />
			<path className={toned("d-head", tone)} d={head} />
		</g>
	);
}

export function Box({
	x,
	y,
	width,
	height,
	tone,
	quiet = false,
}: {
	x: number;
	y: number;
	width: number;
	height: number;
	tone?: Tone;
	quiet?: boolean;
}) {
	return (
		<rect
			className={quiet ? "d-box quiet" : toned("d-box", tone)}
			x={x}
			y={y}
			width={width}
			height={height}
		/>
	);
}

export function Diagram({
	caption,
	label,
	width,
	height,
	children,
}: {
	caption: string;
	label: string;
	width: number;
	height: number;
	children: ReactNode;
}) {
	return (
		<figure className="diagram">
			<figcaption className="label">Diagram · {caption}</figcaption>
			{/* biome-ignore lint/a11y/noNoninteractiveTabindex: a box that scrolls sideways takes focus so that a keyboard can scroll it */}
			<div className="diagram-box" tabIndex={0}>
				<svg
					role="img"
					aria-label={label}
					viewBox={`0 0 ${width} ${height}`}
					width={width}
					height={height}
				>
					{children}
				</svg>
			</div>
		</figure>
	);
}
