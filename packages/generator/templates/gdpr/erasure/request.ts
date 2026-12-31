export const STATES = [
	"asked",
	"cancelled",
	"running",
	"unfinished",
	"erased",
] as const;

export type State = (typeof STATES)[number];

const MOVES = {
	ask: { from: ["cancelled"], to: "asked" },
	cancel: { from: ["asked"], to: "cancelled" },
	run: { from: ["asked", "running", "unfinished"], to: "running" },
	leave: { from: ["running", "unfinished"], to: "unfinished" },
	finish: { from: ["running", "unfinished"], to: "erased" },
} as const satisfies Record<
	string,
	{ readonly from: readonly State[]; readonly to: State }
>;

export type Move = keyof typeof MOVES;

export const moveOf = (
	move: Move,
): { readonly from: readonly State[]; readonly to: State } => MOVES[move];

const may = (state: State, move: Move): boolean =>
	moveOf(move).from.includes(state);

export const endOf = (left: readonly unknown[]): "erased" | "unfinished" =>
	left.length === 0 ? MOVES.finish.to : MOVES.leave.to;

export const isOpen = (state: State): boolean => may(state, "run");

export const mayCancel = (state: State): boolean => may(state, "cancel");

export const isDue = (
	request: { readonly state: State; readonly runs_at: string },
	now: Date,
): boolean =>
	isOpen(request.state) && Date.parse(request.runs_at) <= now.getTime();

export const wasStopped = (request: {
	readonly state: State;
	readonly walked: boolean;
}): boolean => request.walked && request.state === MOVES.run.to;

export const OPEN = STATES.filter(isOpen);
