import { Arrow, Box, Diagram } from "../Diagram.tsx";

const SEGMENTS = [
	{ y: 24, name: "segment 1 · c-1", closed: true },
	{ y: 124, name: "segment 2 · c-1#2", closed: true },
	{ y: 224, name: "segment 3 · c-1#3", closed: false },
] as const;

const SEGMENT_X = 264;
const WIDE = 208;
const TALL = 44;

const CLOSE_X = 296;

const THREAD = { x: 24, y: 224, width: 176 };

const EARLIER_X = 112;

const BESIDE_X = SEGMENT_X + WIDE + 16;

export function ThreadsDiagram() {
	const holder = SEGMENTS[2];
	return (
		<Diagram
			caption="one conversation, three segments, and the thread pointing at its holder"
			label="One conversation, c-1, as a chain of three segments, one under another. Segment 1 closes: the close hands the configuration, a summary of the conversation so far and the last few messages to segment 2; the summary is written by default, and a project may replace how. Segment 1 is closed and its facts are kept; its journal completes. Segment 2 closes the same way into segment 3, and is kept the same way. Segment 3 holds the conversation now; after SEGMENTS segments a conversation ends instead of closing. On the left, the thread c-1 names segment 3 as its holder; before, it named segment 1, then segment 2. A message or a follow sent to c-1 goes to the thread, and so to the holder."
			width={720}
			height={316}
		>
			{SEGMENTS.map(({ y, name, closed }) => (
				<g key={name}>
					<Box
						x={SEGMENT_X}
						y={y}
						width={WIDE}
						height={TALL}
						tone={closed ? undefined : "holds"}
					/>
					<text className="d-name" x={SEGMENT_X + 12} y={y + 18}>
						{name}
					</text>
					{closed ? (
						<>
							<text className="d-holds" x={SEGMENT_X + 12} y={y + 34}>
								● closed, facts kept
							</text>
							<text className="d-quiet" x={BESIDE_X} y={y + 26}>
								its journal completes
							</text>
						</>
					) : (
						<>
							<text className="d-text" x={SEGMENT_X + 12} y={y + 34}>
								▷ holds it now
							</text>
							<text className="d-quiet" x={BESIDE_X} y={y + 26}>
								at SEGMENTS segments: ends
							</text>
						</>
					)}
				</g>
			))}

			{SEGMENTS.slice(0, 2).map(({ y, name }) => (
				<g key={name}>
					<Arrow
						points={[
							[CLOSE_X, y + TALL],
							[CLOSE_X, y + 100],
						]}
					/>
					<text x={CLOSE_X + 12} y={y + TALL + 22}>
						<tspan className="d-name">close</tspan>
						<tspan className="d-text">: hands on the configuration,</tspan>
					</text>
					<text x={CLOSE_X + 12} y={y + TALL + 38}>
						<tspan className="d-text">
							a summary and the last few messages
						</tspan>
						<tspan className="d-quiet"> · by default</tspan>
					</text>
				</g>
			))}

			<Box
				x={THREAD.x}
				y={THREAD.y}
				width={THREAD.width}
				height={TALL}
				tone="holds"
			/>
			<text className="d-name" x={THREAD.x + 12} y={THREAD.y + 18}>
				thread · c-1
			</text>
			<text className="d-text" x={THREAD.x + 12} y={THREAD.y + 34}>
				names the holder
			</text>
			<Arrow
				points={[
					[THREAD.x + THREAD.width, holder.y + TALL / 2],
					[SEGMENT_X, holder.y + TALL / 2],
				]}
				tone="holds"
			/>
			<text
				className="d-holds"
				x={THREAD.x + THREAD.width + 8}
				y={holder.y + TALL / 2 - 8}
			>
				holder
			</text>

			<path
				className="d-line quiet"
				d={`M${EARLIER_X} ${THREAD.y} V${SEGMENTS[0].y + TALL / 2} H${SEGMENT_X}`}
			/>
			<path
				className="d-line quiet"
				d={`M${EARLIER_X} ${SEGMENTS[1].y + TALL / 2} H${SEGMENT_X}`}
			/>
			{SEGMENTS.slice(0, 2).map(({ y, name }, at) => (
				<text
					key={name}
					className="d-quiet"
					x={EARLIER_X + 8}
					y={y + TALL / 2 - 8}
				>
					{at === 0 ? "holder first" : "holder next"}
				</text>
			))}

			<Arrow
				points={[
					[EARLIER_X, 300],
					[EARLIER_X, THREAD.y + TALL],
				]}
			/>
			<text className="d-text" x={EARLIER_X + 12} y={294}>
				a message or a follow sent to c-1
			</text>
		</Diagram>
	);
}
