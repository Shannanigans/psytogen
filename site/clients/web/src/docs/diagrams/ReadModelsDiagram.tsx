import { Arrow, Box, Diagram } from "../Diagram.tsx";

const WAYS = [
	{
		kept: "inline",
		when: "in the write's own transaction",
		keeps: "row in its table",
	},
	{
		kept: "after",
		when: "by a follower, shortly after",
		keeps: "row in its table",
	},
	{
		kept: "snapshot",
		when: "when asked, from its saved row",
		keeps: "row, saved at a seq",
	},
	{ kept: "on-read", when: "when asked, from every fact", keeps: undefined },
] as const;

const FIRST_LANE = 76;
const LANE_GAP = 44;

const FACTS_X = 24;
const FACTS_RIGHT = 148;
const KEPT_X = 196;
const WHEN_X = 288;
const KEEPS_X = 548;

export function ReadModelsDiagram() {
	const top = FIRST_LANE - 32;
	const bottom = FIRST_LANE + LANE_GAP * (WAYS.length - 1) + 24;
	return (
		<Diagram
			caption="one entity's facts, folded four ways"
			label="On the left, one entity's facts, Order:42 seq 1 to 3. An arrow leads from them to each of the four ways a read model is kept. inline folds them in the write's own transaction, into a row of its table. after folds them by a follower, shortly after, into a row of its table. snapshot folds them when asked, from its saved row, saving the row at the seq it reached. on-read folds them when asked, from every fact, and keeps no table."
			width={720}
			height={bottom + 16}
		>
			<text className="d-quiet" x={FACTS_X} y={24}>
				facts
			</text>
			<text className="d-quiet" x={KEPT_X} y={24}>
				kept
			</text>
			<text className="d-quiet" x={WHEN_X} y={24}>
				when it folds
			</text>
			<text className="d-quiet" x={KEEPS_X} y={24}>
				what it keeps
			</text>

			<Box
				x={FACTS_X}
				y={top}
				width={FACTS_RIGHT - FACTS_X}
				height={bottom - top}
			/>
			<text className="d-name" x={FACTS_X + 12} y={top + 24}>
				Order:42
			</text>
			{["1 · Placed", "2 · ItemAdded", "3 · Paid"].map((fact, at) => (
				<text
					key={fact}
					className="d-text"
					x={FACTS_X + 12}
					y={top + 56 + at * 24}
				>
					{fact}
				</text>
			))}

			{WAYS.map(({ kept, when, keeps }, at) => {
				const y = FIRST_LANE + at * LANE_GAP;
				return (
					<g key={kept}>
						<Arrow
							points={[
								[FACTS_RIGHT, y],
								[KEPT_X - 12, y],
							]}
						/>
						<text className="d-name" x={KEPT_X} y={y + 4}>
							{kept}
						</text>
						<text className="d-text" x={WHEN_X} y={y + 4}>
							{when}
						</text>
						{keeps === undefined ? (
							<text className="d-quiet" x={KEEPS_X} y={y + 4}>
								no table kept
							</text>
						) : (
							<>
								<Arrow
									points={[
										[WHEN_X + 216, y],
										[KEEPS_X, y],
									]}
								/>
								<Box x={KEEPS_X} y={y - 14} width={152} height={28} />
								<text className="d-text" x={KEEPS_X + 12} y={y + 4}>
									{keeps}
								</text>
							</>
						)}
					</g>
				);
			})}
		</Diagram>
	);
}
