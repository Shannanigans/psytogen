import { Arrow, Box, Diagram } from "../Diagram.tsx";

const TALL = 44;
const CONFIGURATION = { x: 240, y: 24, width: 240 };
const PERSON = { x: 24, y: 112, width: 144 };
const CONVERSATION = { x: 240, y: 112, width: 240 };
const DELEGATE = { x: 216, y: 208, width: 200 };
const LOOKUP = { x: 480, y: 208, width: 176 };
const CHILD = { x: 216, y: 304, width: 200 };

const TOOLS_Y = 180;

const REPORT_X = 696;

const middle = ({ x, width }: { x: number; width: number }) => x + width / 2;
const halfway = ({ y }: { y: number }) => y + TALL / 2;

function Node({
	at,
	name,
	line,
	lineClass,
	tone,
}: {
	at: { x: number; y: number; width: number };
	name: string;
	line: string;
	lineClass: string;
	tone?: "holds";
}) {
	return (
		<g>
			<Box x={at.x} y={at.y} width={at.width} height={TALL} tone={tone} />
			<text className="d-name" x={at.x + 12} y={at.y + 18}>
				{name}
			</text>
			<text className={lineClass} x={at.x + 12} y={at.y + 34}>
				{line}
			</text>
		</g>
	);
}

export function AgentsDiagram() {
	return (
		<Diagram
			caption="one conversation, its tools, and a delegate started on the person's approval"
			label="A tree. At the top, the configuration of the agent support, recorded by an admin; the conversation for support reads it once. On the left, the person who started the conversation sends it a message, and the conversation asks the model. Below the conversation hang its two tools: lookup, which runs as a step, and delegate, marked as needing approval, which asks for the person's approval while the conversation goes on. The person approves, and delegate starts a child conversation for the agent billing, which does the one task and reports back to the parent conversation's wait, reply."
			width={720}
			height={CHILD.y + TALL + 16}
		>
			<Node
				at={CONFIGURATION}
				name="Agent:support"
				line="● recorded by an admin"
				lineClass="d-holds"
				tone="holds"
			/>
			<Arrow
				points={[
					[middle(CONFIGURATION), CONFIGURATION.y + TALL],
					[middle(CONVERSATION), CONVERSATION.y],
				]}
			/>
			<text
				className="d-quiet"
				x={middle(CONFIGURATION) + 8}
				y={CONFIGURATION.y + TALL + 26}
			>
				read once
			</text>

			<Node at={PERSON} name="person" line="the starter" lineClass="d-quiet" />
			<Arrow
				points={[
					[PERSON.x + PERSON.width, halfway(PERSON)],
					[CONVERSATION.x, halfway(CONVERSATION)],
				]}
			/>
			<text
				className="d-text"
				x={PERSON.x + PERSON.width + 8}
				y={halfway(PERSON) - 8}
			>
				message
			</text>

			<Node
				at={CONVERSATION}
				name="conversation · support"
				line="▷ asks the model"
				lineClass="d-text"
			/>

			<path
				className="d-line"
				d={`M${middle(CONVERSATION)} ${CONVERSATION.y + TALL} V${TOOLS_Y}`}
			/>
			<path
				className="d-line"
				d={`M${middle(DELEGATE)} ${TOOLS_Y} H${middle(LOOKUP)}`}
			/>
			{[DELEGATE, LOOKUP].map((tool) => (
				<Arrow
					key={tool.x}
					points={[
						[middle(tool), TOOLS_Y],
						[middle(tool), tool.y],
					]}
				/>
			))}
			<Node
				at={DELEGATE}
				name="delegate (approval)"
				line="◇ asks for approval"
				lineClass="d-text"
			/>
			<Node
				at={LOOKUP}
				name="lookup"
				line="▷ runs as a step"
				lineClass="d-text"
			/>

			<Arrow
				points={[
					[PERSON.x + 72, PERSON.y + TALL],
					[PERSON.x + 72, halfway(DELEGATE)],
					[DELEGATE.x, halfway(DELEGATE)],
				]}
			/>
			<text className="d-text" x={PERSON.x + 84} y={halfway(DELEGATE) - 8}>
				approves
			</text>

			<Arrow
				points={[
					[middle(DELEGATE), DELEGATE.y + TALL],
					[middle(CHILD), CHILD.y],
				]}
			/>
			<text
				className="d-quiet"
				x={middle(DELEGATE) + 8}
				y={DELEGATE.y + TALL + 30}
			>
				started once approved
			</text>
			<Node
				at={CHILD}
				name="conversation · billing"
				line="▷ does one task"
				lineClass="d-text"
			/>

			<Arrow
				points={[
					[CHILD.x + CHILD.width, halfway(CHILD)],
					[REPORT_X, halfway(CHILD)],
					[REPORT_X, halfway(CONVERSATION)],
					[CONVERSATION.x + CONVERSATION.width, halfway(CONVERSATION)],
				]}
			/>
			<text
				className="d-quiet"
				x={CHILD.x + CHILD.width + 16}
				y={halfway(CHILD) - 8}
			>
				reports back to the wait reply
			</text>
		</Diagram>
	);
}
