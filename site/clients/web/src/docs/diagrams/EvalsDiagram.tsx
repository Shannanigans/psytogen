import { Arrow, Box, Diagram } from "../Diagram.tsx";

const RECORDED = 40;
const RUNS = [
	{
		y: 128,
		change: "change: none",
		verdict: "verdict: pass",
		agrees: true,
	},
	{
		y: 200,
		change: "change: model-swapped",
		verdict: "verdict: fail",
		agrees: false,
	},
] as const;

const WIDE = 80;
const TALL = 40;

const BEFORE = [
	{ name: "started", x: 112 },
	{ name: "configure", x: 208 },
] as const;
const AFTER = [
	{ name: "message", x: 336 },
	{ name: "turn-1-1", x: 432 },
] as const;

const POINT_X = 312;

const VERDICT_X = 544;
const VERDICT_WIDE = 152;

function Fact({
	x,
	y,
	name,
	state,
	stateClass,
}: {
	x: number;
	y: number;
	name: string;
	state: string;
	stateClass: string;
}) {
	return (
		<g>
			<Box x={x} y={y} width={WIDE} height={TALL} />
			<text className="d-name" x={x + 10} y={y + 16}>
				{name}
			</text>
			<text className={stateClass} x={x + 10} y={y + 32}>
				{state}
			</text>
		</g>
	);
}

function Joins({ y, xs }: { y: number; xs: readonly number[] }) {
	return (
		<>
			{xs.slice(1).map((x, at) => (
				<path
					key={x}
					className="d-line"
					d={`M${(xs[at] ?? 0) + WIDE} ${y + TALL / 2} H${x}`}
				/>
			))}
		</>
	);
}

export function EvalsDiagram() {
	const rowsBottom = RUNS[1].y + TALL;
	return (
		<Diagram
			caption="a recorded history, cut at a point and run forward under two changes"
			label="A fork. Along the top, the recorded history of a conversation: started, configure, message, turn-1-1, each recorded. The history is cut at the named point after configure. From the point, the flow runs forward twice: under the change none, and under the change model-swapped. The facts before the point are read from the record; in each run, message and turn-1-1 run again. Each run's facts after the point are compared with the recorded ones for its verdict: pass under none, fail under model-swapped. Each verdict is compared with the committed result: pass is the committed one and agrees; fail is not, and the eval fails until it is accepted."
			width={720}
			height={rowsBottom + 64}
		>
			<text className="d-text" x={POINT_X + 8} y={24}>
				named point: after configure
			</text>
			<path className="d-line quiet" d={`M${POINT_X} 30 V${RECORDED + 20}`} />

			<text className="d-name" x={24} y={RECORDED + 16}>
				recorded
			</text>
			<text className="d-quiet" x={24} y={RECORDED + 32}>
				history
			</text>
			{[...BEFORE, ...AFTER].map(({ name, x }) => (
				<Fact
					key={name}
					x={x}
					y={RECORDED}
					name={name}
					state="● recorded"
					stateClass="d-holds"
				/>
			))}
			<Joins y={RECORDED} xs={[...BEFORE, ...AFTER].map(({ x }) => x)} />
			<text className="d-quiet" x={BEFORE[0].x} y={RECORDED + TALL + 20}>
				before the point:
			</text>
			<text className="d-quiet" x={BEFORE[0].x} y={RECORDED + TALL + 34}>
				read from the record
			</text>

			<Box
				x={VERDICT_X}
				y={RECORDED}
				width={VERDICT_WIDE}
				height={TALL}
				quiet
			/>
			<text className="d-name" x={VERDICT_X + 12} y={RECORDED + 16}>
				committed result
			</text>
			<text className="d-quiet" x={VERDICT_X + 12} y={RECORDED + 32}>
				one verdict per run
			</text>
			<path
				className="d-line quiet"
				d={`M${VERDICT_X + VERDICT_WIDE / 2} ${RECORDED + TALL} V${RUNS[0].y}`}
			/>
			<path
				className="d-line quiet"
				d={`M${VERDICT_X + VERDICT_WIDE / 2} ${RUNS[0].y + TALL} V${RUNS[1].y}`}
			/>

			{RUNS.map(({ y, change, verdict, agrees }) => (
				<g key={change}>
					<text className="d-name" x={24} y={y + 16}>
						run forward
					</text>
					<text className="d-quiet" x={24} y={y + 32}>
						{change}
					</text>
					<Arrow
						points={[
							[POINT_X, RECORDED + TALL / 2],
							[POINT_X, y + TALL / 2],
							[AFTER[0].x, y + TALL / 2],
						]}
					/>
					{AFTER.map(({ name, x }) => (
						<Fact
							key={name}
							x={x}
							y={y}
							name={name}
							state="▷ runs"
							stateClass="d-text"
						/>
					))}
					<Joins y={y} xs={AFTER.map(({ x }) => x)} />
					<Arrow
						points={[
							[AFTER[1].x + WIDE, y + TALL / 2],
							[VERDICT_X, y + TALL / 2],
						]}
					/>
					<Box
						x={VERDICT_X}
						y={y}
						width={VERDICT_WIDE}
						height={TALL}
						tone={agrees ? "holds" : "fails"}
					/>
					<text className="d-text" x={VERDICT_X + 12} y={y + 16}>
						{verdict}
					</text>
					{agrees ? (
						<text className="d-holds" x={VERDICT_X + 12} y={y + 32}>
							● as committed
						</text>
					) : (
						<text x={VERDICT_X + 12} y={y + 32}>
							<tspan className="d-fails">▲</tspan>
							<tspan className="d-text"> not as committed</tspan>
						</text>
					)}
				</g>
			))}

			<text className="d-quiet" x={BEFORE[0].x} y={rowsBottom + 28}>
				a verdict: the facts after the point against the recorded ones
			</text>
			<text className="d-quiet" x={BEFORE[0].x} y={rowsBottom + 44}>
				a verdict not as committed fails the eval until it is accepted
			</text>
		</Diagram>
	);
}
