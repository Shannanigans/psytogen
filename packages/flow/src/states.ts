const COURSES = [
	"open",
	"running",
	"retrying",
	"waiting",
	"failing",
	"held",
] as const;

export const FLOW_ENDS = ["completed", "failed", "ended", "closed"] as const;

export type FlowEnd = (typeof FLOW_ENDS)[number];

export const ENDS: Readonly<Record<string, FlowEnd>> = {
	flow_completed: "completed",
	flow_failed: "failed",
	flow_closed: "closed",
};

export const ACTED = {
	resumed: "flow_resumed",
	ended: ["flow_failed", "flow_closed"],
	reason: "reason",
} as const;

export type Said = {
	readonly kind: string;
	readonly payload: { readonly [key: string]: unknown };
};

export type Whole<F extends Said> =
	unknown extends F["payload"][typeof ACTED.reason] ? F : never;

export const isOutsideEnd = <F extends Said>(fact: F & Whole<F>): boolean =>
	ACTED.ended.some((kind) => kind === fact.kind) &&
	Object.hasOwn(fact.payload, ACTED.reason);

export const endOf = <F extends Said>(
	fact: F & Whole<F>,
): FlowEnd | undefined => {
	const how = Object.hasOwn(ENDS, fact.kind) ? ENDS[fact.kind] : undefined;
	return how === "failed" && isOutsideEnd<F>(fact) ? "ended" : how;
};

export type OpenState = (typeof COURSES)[number];

export const refusalIn = (
	payload: Said["payload"],
): { readonly reason: string; readonly next: string } | undefined => {
	const { refused } = payload;
	if (typeof refused !== "object" || refused === null) return undefined;
	const { reason, next } = refused as {
		readonly reason?: unknown;
		readonly next?: unknown;
	};
	return { reason: String(reason), next: String(next) };
};

export const isRefused = (payload: Said["payload"]): boolean => {
	const result = payload.result as
		| { readonly type?: unknown }
		| null
		| undefined;
	return refusalIn(payload) !== undefined || result?.type === "ask_refused";
};

export type InstanceState = OpenState | FlowEnd;

export const INSTANCE_STATES: readonly [InstanceState, ...InstanceState[]] = [
	...COURSES,
	...FLOW_ENDS,
];

export const OPEN_STATES: ReadonlyArray<InstanceState> = COURSES;

export const FIRST_STATES: ReadonlyArray<OpenState> = ["held", "failing"];

export const HOLD_REASONS = [
	"failures",
	"definition",
	"body",
	"step",
	"budget",
] as const;

export type HoldReason = (typeof HOLD_REASONS)[number];

export const endedAs = (state: InstanceState): FlowEnd | undefined =>
	FLOW_ENDS.find((end) => end === state);
