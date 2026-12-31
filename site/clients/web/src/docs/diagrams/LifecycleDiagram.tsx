import { Arrow, Diagram } from "../Diagram.tsx";
import type { ARROWS } from "../flows.ts";

const WIDE = 134;
const HIGH = 46;
const CUT = 9;

const PLACES = {
	running: { x: 14, y: 34, says: "inside a step" },
	retrying: { x: 192, y: 34, says: "a step is retried" },
	open: { x: 14, y: 138, says: "between two steps" },
	waiting: { x: 192, y: 138, says: "time or a signal" },
	failing: { x: 14, y: 262, says: "tried again soon" },
	held: { x: 192, y: 262, says: "stopped, needs you" },
	completed: { x: 2, y: 398, says: "returned", wide: 80 },
	failed: { x: 88, y: 398, says: "for good", wide: 80 },
	ended: { x: 174, y: 398, says: "by you", wide: 80 },
	closed: { x: 260, y: 398, says: "goes on", wide: 78 },
} as const;

type Points = readonly (readonly [number, number])[];

interface Drawn {
	readonly points: readonly Points[];
	readonly says: string;
	readonly at: readonly [number, number];
	readonly tone?: "fails" | "usual";
}

const DRAWN: Readonly<Record<keyof typeof ARROWS, Drawn>> = {
	starts: {
		points: [
			[
				[34, 138],
				[34, 80],
			],
		],
		says: "starts",
		at: [40, 100],
		tone: "usual",
	},
	ends: {
		points: [
			[
				[92, 80],
				[92, 138],
			],
			[
				[259, 80],
				[259, 109],
				[124, 109],
				[124, 138],
			],
		],
		says: "ends",
		at: [130, 103],
	},
	tries: {
		points: [
			[
				[148, 57],
				[192, 57],
			],
		],
		says: "fails",
		at: [153, 50],
	},
	wait: {
		points: [
			[
				[148, 152],
				[192, 152],
			],
		],
		says: "waits",
		at: [153, 144],
		tone: "usual",
	},
	comes: {
		points: [
			[
				[192, 172],
				[148, 172],
			],
		],
		says: "comes",
		at: [153, 189],
		tone: "usual",
	},
	fails: {
		points: [
			[
				[34, 202],
				[34, 262],
			],
		],
		says: "run fails",
		at: [40, 224],
		tone: "fails",
	},
	again: {
		points: [
			[
				[124, 262],
				[124, 202],
			],
		],
		says: "again",
		at: [84, 252],
	},
	fifth: {
		points: [
			[
				[148, 285],
				[192, 285],
			],
		],
		says: "5th",
		at: [156, 278],
		tone: "fails",
	},
	stuck: {
		points: [
			[
				[212, 202],
				[212, 262],
			],
		],
		says: "stuck",
		at: [218, 224],
		tone: "fails",
	},
	resume: {
		points: [
			[
				[312, 262],
				[312, 202],
			],
		],
		says: "resume",
		at: [264, 252],
	},
	returns: {
		points: [
			[
				[42, 326],
				[42, 398],
			],
			[
				[42, 362],
				[128, 362],
				[128, 398],
			],
		],
		says: "body ends",
		at: [48, 354],
	},
	stopped: {
		points: [
			[
				[214, 326],
				[214, 398],
			],
			[
				[214, 362],
				[299, 362],
				[299, 398],
			],
		],
		says: "from any",
		at: [220, 354],
	},
	migrate: {
		points: [
			[
				[128, 444],
				[128, 466],
				[299, 466],
				[299, 444],
			],
			[
				[214, 444],
				[214, 466],
				[299, 466],
				[299, 444],
			],
		],
		says: "migrate",
		at: [142, 480],
	},
};

const LABELS = { fails: "d-fails", usual: "d-usual" } as const;

const labelOf = ({ tone }: Drawn) =>
	tone === undefined ? "d-quiet" : LABELS[tone];

/** Of these arrows the first line alone is the usual one. */
const FIRST_USUAL: readonly string[] = ["ends", "returns"];

const toneOf = (name: string, { tone }: Drawn, at: number) =>
	FIRST_USUAL.includes(name) && at === 0 ? "usual" : tone;

export function LifecycleDiagram() {
	return (
		<Diagram
			caption="the states of a flow, and what moves it. The heavy lines are the usual way through"
			label="The ten states of a flow. The heavy lines are the usual life: open, running and back for each step, open, waiting and back for each wait, then completed. Four are of a flow under way: open, between two steps, where every flow begins; running, a step under way; retrying, a step whose try failed and which has another; waiting, for a time or a signal. A step starts and ends between open and running, and a wait opens and is answered between open and waiting. A failed run makes any of the four failing, and it runs again; the fifth failed run in a row, or code that cannot go on, makes it held, until resume. From open or failing it becomes completed or failed. From any of the six it can be ended or closed. Migrate also closes one that failed or was ended. The table below gives every move."
			width={340}
			height={490}
		>
			<rect className="d-band" x={2} y={10} width={336} height={192} />
			<text className="d-quiet" x={14} y={26}>
				UNDER WAY, FIRST OPEN
			</text>
			<path className="d-line quiet" d="M2 202 V326 H338 V202" />
			{Object.entries(DRAWN).map(([name, drawn]) => (
				<g key={name}>
					{drawn.points
						.map((points, at) => ({ points, tone: toneOf(name, drawn, at) }))
						.toReversed()
						.map(({ points, tone }) => (
							<Arrow
								key={points.join(" ")}
								points={points}
								{...(tone === undefined ? {} : { tone })}
							/>
						))}
					<text className={labelOf(drawn)} x={drawn.at[0]} y={drawn.at[1]}>
						{drawn.says}
					</text>
				</g>
			))}
			{Object.entries(PLACES).map(([state, place]) => {
				const { x, y, says } = place;
				const wide = "wide" in place ? place.wide : WIDE;
				return (
					<g key={state}>
						<path
							className={
								state === "failing" || state === "held"
									? "d-box fails"
									: state === "completed"
										? "d-box holds"
										: "d-box"
							}
							d={`M${x} ${y} H${x + wide - CUT} l${CUT} ${CUT} V${y + HIGH} H${x} Z`}
						/>
						<text className="d-name" x={x + 7} y={y + 20}>
							{state}
						</text>
						<text className="d-quiet" x={x + 7} y={y + 36}>
							{says}
						</text>
					</g>
				);
			})}
		</Diagram>
	);
}
