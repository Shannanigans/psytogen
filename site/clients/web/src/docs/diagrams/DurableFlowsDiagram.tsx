import { Arrow, Box, Diagram } from "../Diagram.tsx";

const STEPS = [
	{ name: "reserve", x: 120 },
	{ name: "charge", x: 260 },
	{ name: "ship", x: 400 },
	{ name: "email", x: 540 },
] as const;

const WIDE = 120;

const RUN_1 = 40;
const JOURNAL = 112;
const RUN_2 = 176;
const RUN_HEIGHT = 48;
const JOURNAL_HEIGHT = 40;

const RUN_1_STATES = [
	["d-holds", "● recorded"],
	["d-holds", "● recorded"],
	["d-text", "▷ started"],
	["d-not-run", "○ not run"],
] as const;
const JOURNAL_ENTRIES = [
	["d-holds", "● its result"],
	["d-holds", "● its result"],
	["d-quiet", "started only"],
	undefined,
] as const;
const RUN_2_STATES = [
	["d-holds", "● from journal"],
	["d-holds", "● from journal"],
	["d-text", "▷ runs again"],
	["d-text", "▷ runs"],
] as const;

function Step({
	x,
	y,
	name,
	state: [className, words],
	quiet = false,
}: {
	x: number;
	y: number;
	name: string;
	state: readonly [string, string];
	quiet?: boolean;
}) {
	return (
		<g>
			<Box x={x} y={y} width={WIDE} height={RUN_HEIGHT} quiet={quiet} />
			<text className={quiet ? "d-quiet" : "d-name"} x={x + 12} y={y + 20}>
				{name}
			</text>
			<text className={className} x={x + 12} y={y + 38}>
				{words}
			</text>
		</g>
	);
}

export function DurableFlowsDiagram() {
	const centre = (x: number) => x + WIDE / 2;
	return (
		<Diagram
			caption="two passes of one flow, and its journal between them"
			label="Two passes of one flow with four steps, reserve, charge, ship and email, one above the other, the flow's journal between them. Pass 1 runs reserve and charge, and each records its result in the journal. It starts ship, which records that it started, and then the server stops; email has not run. Pass 2 starts again from the top. reserve and charge are answered from the journal and do not run. ship has no result in the journal, so it runs again, and then email runs."
			width={720}
			height={RUN_2 + RUN_HEIGHT + 16}
		>
			<text className="d-name" x={24} y={RUN_1 + 20}>
				pass 1
			</text>
			<text className="d-quiet" x={24} y={RUN_1 + 38}>
				to a crash
			</text>
			<text x={STEPS[2].x} y={RUN_1 - 12}>
				<tspan className="d-fails">▲</tspan>
				<tspan className="d-text"> the server stops</tspan>
			</text>
			{STEPS.map(({ name, x }, at) => (
				<Step
					key={name}
					x={x}
					y={RUN_1}
					name={name}
					state={RUN_1_STATES[at] ?? ["d-text", ""]}
					quiet={at === 3}
				/>
			))}
			{STEPS.slice(0, 2).map(({ name, x }) => (
				<Arrow
					key={name}
					points={[
						[x + WIDE, RUN_1 + RUN_HEIGHT / 2],
						[x + WIDE + 20, RUN_1 + RUN_HEIGHT / 2],
					]}
				/>
			))}

			<text className="d-name" x={24} y={JOURNAL + 25}>
				journal
			</text>
			<rect
				className="d-band"
				x={STEPS[0].x}
				y={JOURNAL}
				width={STEPS[3].x + WIDE - STEPS[0].x}
				height={JOURNAL_HEIGHT}
			/>
			{STEPS.map(({ name, x }, at) => {
				const entry = JOURNAL_ENTRIES[at];
				return entry === undefined ? null : (
					<g key={name}>
						<Arrow
							points={[
								[centre(x), RUN_1 + RUN_HEIGHT],
								[centre(x), JOURNAL],
							]}
						/>
						<text className={entry[0]} x={x + 12} y={JOURNAL + 25}>
							{entry[1]}
						</text>
					</g>
				);
			})}

			<text className="d-name" x={24} y={RUN_2 + 20}>
				pass 2
			</text>
			<text className="d-quiet" x={24} y={RUN_2 + 38}>
				from the top
			</text>
			{STEPS.map(({ name, x }, at) => (
				<Step
					key={name}
					x={x}
					y={RUN_2}
					name={name}
					state={RUN_2_STATES[at] ?? ["d-text", ""]}
				/>
			))}
			{STEPS.slice(0, 2).map(({ name, x }) => (
				<Arrow
					key={name}
					points={[
						[centre(x), JOURNAL + JOURNAL_HEIGHT],
						[centre(x), RUN_2],
					]}
					tone="holds"
				/>
			))}
			{STEPS.slice(0, 3).map(({ name, x }) => (
				<Arrow
					key={name}
					points={[
						[x + WIDE, RUN_2 + RUN_HEIGHT / 2],
						[x + WIDE + 20, RUN_2 + RUN_HEIGHT / 2],
					]}
				/>
			))}
		</Diagram>
	);
}
