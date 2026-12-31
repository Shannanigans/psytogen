import { Arrow, Box, Diagram } from "../Diagram.tsx";

const FLOW = 84;
const INBOX = 148;
const PERSON = 200;

const START = 104;
const OPENS = 264;
const SENT = 440;
const TAKEN = 488;
const DEADLINE = 640;
const END = 700;

export function WaitsDiagram() {
	return (
		<Diagram
			caption="a wait, the gap in a flow's run, and the signal that ends it"
			label="A time line, left to right. The flow runs two steps, then opens a wait for the signal approve, and nothing runs while it waits. A deadline is written once when the wait opens, marked above the gap; had nothing come by it, the wait would end timed out. A person sends the signal approve, and it is recorded in the flow's inbox. The worker is woken, runs the body again from its top, and the wait takes the signal into the flow's journal, so the flow carries on."
			width={720}
			height={PERSON + 24}
		>
			<text className="d-quiet" x={OPENS + 8} y={24}>
				deadline set as it opens
			</text>
			<text className="d-quiet" x={DEADLINE - 8} y={24} textAnchor="end">
				nothing by here: timed out
			</text>
			<path className="d-line quiet" d={`M${OPENS} 36 H${DEADLINE}`} />
			<path className="d-line quiet" d={`M${OPENS} 30 V42`} />
			<path className="d-line quiet" d={`M${DEADLINE} 30 V42`} />

			<text className="d-name" x={24} y={FLOW + 4}>
				flow
			</text>
			<path className="d-line" d={`M${START} ${FLOW} H${OPENS}`} />
			{[128, 192].map((x) => (
				<g key={x}>
					<Box x={x} y={FLOW - 12} width={48} height={24} />
					<text className="d-text" x={x + 11} y={FLOW + 4}>
						step
					</text>
				</g>
			))}
			<text className="d-text" x={OPENS - 4} y={FLOW + 4}>
				◇
			</text>
			<text className="d-text" x={OPENS - 4} y={FLOW - 20}>
				◇ waits for approve
			</text>
			<path className="d-line quiet" d={`M${OPENS + 12} ${FLOW} H${TAKEN}`} />
			<text className="d-quiet" x={OPENS + 24} y={FLOW + 24}>
				nothing runs while it waits
			</text>
			<text className="d-holds" x={TAKEN - 4} y={FLOW + 4}>
				●
			</text>
			<text x={TAKEN - 4} y={FLOW - 20}>
				<tspan className="d-holds">●</tspan>
				<tspan className="d-text"> the wait takes it</tspan>
			</text>
			<Arrow
				points={[
					[TAKEN + 12, FLOW],
					[END, FLOW],
				]}
			/>
			<text className="d-quiet" x={TAKEN + 12} y={FLOW + 24}>
				worker woken, body run
			</text>
			<text className="d-quiet" x={TAKEN + 12} y={FLOW + 40}>
				again from its top
			</text>

			<text className="d-name" x={24} y={INBOX + 4}>
				inbox
			</text>
			<Box x={START} y={INBOX - 12} width={END - START} height={24} quiet />
			<text className="d-text" x={SENT + 8} y={INBOX + 4}>
				approve, recorded
			</text>
			<Arrow
				points={[
					[TAKEN, INBOX - 12],
					[TAKEN, FLOW + 10],
				]}
			/>

			<text className="d-name" x={24} y={PERSON + 4}>
				person
			</text>
			<text className="d-text" x={SENT - 8} y={PERSON + 4} textAnchor="end">
				a person sends approve
			</text>
			<Arrow
				points={[
					[SENT, PERSON + 8],
					[SENT, INBOX + 12],
				]}
			/>
		</Diagram>
	);
}
