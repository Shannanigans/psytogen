import { Arrow, Box, Diagram } from "../Diagram.tsx";

const FACTS = [
	{ x: 112, seq: 1, kind: "Placed" },
	{ x: 212, seq: 2, kind: "ItemAdded" },
	{ x: 312, seq: 3, kind: "Paid" },
	{ x: 412, seq: 4, kind: "Shipped" },
] as const;

const WIDE = 84;

const FACT_TOP = 40;
const FACT_HEIGHT = 64;
const STATE_TOP = 136;
const STATE_HEIGHT = 40;

const STALE_Y = 52;
const LANDS_Y = 96;
const WRITES_X = 520;

export function EventStoreDiagram() {
	const last = FACTS[3];
	return (
		<Diagram
			caption="one entity's facts, two writes, and the state folded from them"
			label="One entity, Order:42, and its facts in a row, seq 1 to seq 4, in the order they were recorded: Placed, ItemAdded, Paid, Shipped. On the right, two writes aimed at the end of the row. One names seq 2 as the last fact it read; seq 3 has landed since, so it is refused as stale. The other names seq 3, and lands after it as seq 4. Below the facts, the state: it starts from initial, and each fact is applied in turn to the state before it, so the state after seq 4 is the state now."
			width={720}
			height={208}
		>
			<text className="d-quiet" x={24} y={24}>
				Order:42 · its facts, rows of the facts table, in order
			</text>

			<text className="d-quiet" x={24} y={FACT_TOP + 36}>
				facts
			</text>
			{FACTS.map(({ x, seq, kind }) => (
				<g key={seq}>
					<Box
						x={x}
						y={FACT_TOP}
						width={WIDE}
						height={FACT_HEIGHT}
						tone={seq === last.seq ? "holds" : undefined}
					/>
					<text
						className={seq === last.seq ? "d-holds" : "d-quiet"}
						x={x + 12}
						y={FACT_TOP + 24}
					>
						{seq === last.seq ? `● seq ${seq}` : `seq ${seq}`}
					</text>
					<text className="d-name" x={x + 12} y={FACT_TOP + 46}>
						{kind}
					</text>
				</g>
			))}

			<text x={WRITES_X} y={STALE_Y - 8}>
				<tspan className="d-fails">▲</tspan>
				<tspan className="d-text"> a write naming seq 2: stale</tspan>
			</text>
			<path
				className="d-line fails"
				d={`M708 ${STALE_Y} H${last.x + WIDE + 12}`}
			/>
			<path
				className="d-line fails"
				d={`M${last.x + WIDE + 12} ${STALE_Y - 6} V${STALE_Y + 6}`}
			/>
			<text className="d-quiet" x={WRITES_X + 14} y={STALE_Y + 16}>
				refused: seq 3 landed since
			</text>
			<text x={WRITES_X} y={LANDS_Y - 8}>
				<tspan className="d-holds">●</tspan>
				<tspan className="d-text"> a write naming seq 3: lands</tspan>
			</text>
			<Arrow
				points={[
					[708, LANDS_Y],
					[last.x + WIDE, LANDS_Y],
				]}
				tone="holds"
			/>

			<text className="d-quiet" x={24} y={STATE_TOP - 12}>
				apply
			</text>
			{FACTS.map(({ x, seq }) => (
				<Arrow
					key={seq}
					points={[
						[x + WIDE / 2, FACT_TOP + FACT_HEIGHT],
						[x + WIDE / 2, STATE_TOP],
					]}
				/>
			))}

			<Box x={24} y={STATE_TOP} width={72} height={STATE_HEIGHT} />
			<text className="d-text" x={36} y={STATE_TOP + 24}>
				initial
			</text>
			{FACTS.map(({ x, seq }) => (
				<g key={seq}>
					<Arrow
						points={[
							[x - 16, STATE_TOP + STATE_HEIGHT / 2],
							[x, STATE_TOP + STATE_HEIGHT / 2],
						]}
					/>
					<Box
						x={x}
						y={STATE_TOP}
						width={WIDE}
						height={STATE_HEIGHT}
						tone={seq === last.seq ? "holds" : undefined}
					/>
					<text className="d-text" x={x + 12} y={STATE_TOP + 24}>
						state at {seq}
					</text>
				</g>
			))}
			<text className="d-quiet" x={last.x} y={STATE_TOP + STATE_HEIGHT + 20}>
				the state now
			</text>
		</Diagram>
	);
}
