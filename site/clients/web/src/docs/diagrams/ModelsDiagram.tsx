import { Arrow, Box, Diagram } from "../Diagram.tsx";

const ASK = { x: 24, y: 56, width: 176, height: 60 };
const PORT = { x: 312, y: 56, width: 120, height: 60 };

const ADAPTERS_X = 496;
const ADAPTER_WIDE = 200;
const ADAPTER_TALL = 40;
const GOOGLE_Y = 40;
const SCRIPTED_Y = 104;

const FORK_X = 464;

const BUDGET = { x: 24, y: 184, width: 320, height: 44 };

const REQUEST_Y = 72;
const ANSWER_Y = 100;

export function ModelsDiagram() {
	return (
		<Diagram
			caption="a flow's ask, the port, the model behind it, and the cost"
			label="A port. On the left, the flow's ask, a step of the flow, whose answer is recorded. It sends its request to the port, Model, the one interface it calls. Behind the port is either an adapter, here Google's, which calls the provider's API and is held to the model contract, or, in the tests, a scripted model. The answer comes back with its usage. The step records its cost: the model, the tokens in and out, and credits. The cost flows into the segment's budget, BUDGET, its spending summed before each ask; once it is reached, the next ask is refused, no call is made, and the conversation ends."
			width={720}
			height={BUDGET.y + BUDGET.height + 16}
		>
			<Box x={ASK.x} y={ASK.y} width={ASK.width} height={ASK.height} />
			<text className="d-name" x={ASK.x + 12} y={ASK.y + 18}>
				ask · turn-1
			</text>
			<text className="d-text" x={ASK.x + 12} y={ASK.y + 34}>
				▷ a step of the flow
			</text>
			<text className="d-holds" x={ASK.x + 12} y={ASK.y + 50}>
				● answer recorded
			</text>

			<Arrow
				points={[
					[ASK.x + ASK.width, REQUEST_Y],
					[PORT.x, REQUEST_Y],
				]}
			/>
			<text className="d-text" x={ASK.x + ASK.width + 8} y={REQUEST_Y - 8}>
				request
			</text>
			<Arrow
				points={[
					[PORT.x, ANSWER_Y],
					[ASK.x + ASK.width, ANSWER_Y],
				]}
				tone="holds"
			/>
			<text className="d-holds" x={ASK.x + ASK.width + 8} y={ANSWER_Y + 18}>
				answer, usage
			</text>

			<Box
				x={PORT.x}
				y={PORT.y}
				width={PORT.width}
				height={PORT.height}
				tone="holds"
			/>
			<text className="d-name" x={PORT.x + 12} y={PORT.y + 18}>
				Model
			</text>
			<text className="d-text" x={PORT.x + 12} y={PORT.y + 34}>
				the port
			</text>
			<text className="d-quiet" x={PORT.x + 12} y={PORT.y + 50}>
				one interface
			</text>

			<path
				className="d-line"
				d={`M${PORT.x + PORT.width} ${PORT.y + PORT.height / 2} H${FORK_X}`}
			/>
			<path
				className="d-line"
				d={`M${FORK_X} ${GOOGLE_Y + ADAPTER_TALL / 2} V${SCRIPTED_Y + ADAPTER_TALL / 2}`}
			/>
			{[GOOGLE_Y, SCRIPTED_Y].map((y) => (
				<Arrow
					key={y}
					points={[
						[FORK_X, y + ADAPTER_TALL / 2],
						[ADAPTERS_X, y + ADAPTER_TALL / 2],
					]}
				/>
			))}
			<text className="d-quiet" x={ADAPTERS_X} y={GOOGLE_Y - 12}>
				held to the model contract
			</text>
			<Box
				x={ADAPTERS_X}
				y={GOOGLE_Y}
				width={ADAPTER_WIDE}
				height={ADAPTER_TALL}
			/>
			<text className="d-name" x={ADAPTERS_X + 12} y={GOOGLE_Y + 16}>
				Google adapter
			</text>
			<text className="d-text" x={ADAPTERS_X + 12} y={GOOGLE_Y + 32}>
				▷ calls Google's API
			</text>
			<Box
				x={ADAPTERS_X}
				y={SCRIPTED_Y}
				width={ADAPTER_WIDE}
				height={ADAPTER_TALL}
				quiet
			/>
			<text className="d-name" x={ADAPTERS_X + 12} y={SCRIPTED_Y + 16}>
				scripted model
			</text>
			<text className="d-quiet" x={ADAPTERS_X + 12} y={SCRIPTED_Y + 32}>
				in the tests
			</text>

			<Arrow
				points={[
					[ASK.x + 88, ASK.y + ASK.height],
					[ASK.x + 88, BUDGET.y],
				]}
				tone="holds"
			/>
			<text className="d-text" x={ASK.x + 100} y={ASK.y + ASK.height + 26}>
				cost recorded on the step:
			</text>
			<text className="d-quiet" x={ASK.x + 100} y={ASK.y + ASK.height + 42}>
				model, tokens in and out, credits
			</text>

			<Box
				x={BUDGET.x}
				y={BUDGET.y}
				width={BUDGET.width}
				height={BUDGET.height}
			/>
			<text className="d-name" x={BUDGET.x + 12} y={BUDGET.y + 18}>
				the segment's budget · BUDGET
			</text>
			<text className="d-text" x={BUDGET.x + 12} y={BUDGET.y + 34}>
				spent so far, summed before each ask
			</text>
			<Arrow
				points={[
					[BUDGET.x + BUDGET.width, BUDGET.y + BUDGET.height / 2],
					[BUDGET.x + BUDGET.width + 72, BUDGET.y + BUDGET.height / 2],
				]}
				tone="fails"
			/>
			<text x={BUDGET.x + BUDGET.width + 80} y={BUDGET.y + 18}>
				<tspan className="d-fails">▲</tspan>
				<tspan className="d-text"> reached: the next ask refused,</tspan>
			</text>
			<text
				className="d-quiet"
				x={BUDGET.x + BUDGET.width + 80}
				y={BUDGET.y + 34}
			>
				no call made, the conversation ends
			</text>
		</Diagram>
	);
}
