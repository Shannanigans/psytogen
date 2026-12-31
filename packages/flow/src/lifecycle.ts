import { EVERY, RETRY, retryDelay } from "./constants.js";
import {
	endedSignal,
	flowParty,
	isDeliverySignal,
	isEndedSignal,
} from "./id.js";
import {
	ACTED,
	endOf,
	type FlowEnd,
	HOLD_REASONS,
	type HoldReason,
	type InstanceState,
	isOutsideEnd,
	type Whole,
} from "./states.js";
import type { NewFact } from "./store.js";

export interface JournalFact<P = NewFact> {
	readonly seq: number;
	readonly kind: string;
	readonly payload: P;
	readonly at: number;
	readonly erased?: number;
}

export const journalFact = <P>(fact: {
	readonly seq: number;
	readonly kind: string;
	readonly payload: P;
	readonly recordedAt: Date;
	readonly erased?: Date;
}): JournalFact<P> => ({
	seq: fact.seq,
	kind: fact.kind,
	payload: fact.payload,
	at: fact.recordedAt.getTime(),
	...(fact.erased === undefined ? {} : { erased: fact.erased.getTime() }),
});

export const LOST = "answer_lost";

export const CORRECTED = "cost_corrected";

export const MONEY: ReadonlySet<string> = new Set([LOST, CORRECTED]);

const STILL = new Set([
	"run_failed",
	"step_started",
	"step_conflicted",
	"answer_misfit",
	...MONEY,
]);

export type Shown = {
	readonly seq: number;
	readonly kind: string;
	readonly payload: { readonly [key: string]: unknown };
};

export const isCaught = ({
	kind,
	payload,
}: Pick<Shown, "kind" | "payload">): boolean =>
	kind === "step_failed" && !Object.hasOwn(payload, "attempts");

const moves = (fact: Pick<Shown, "kind" | "payload">): boolean =>
	!STILL.has(fact.kind) && !isCaught(fact);

export const lastMove = <F extends Pick<Shown, "kind" | "payload">>(
	shown: ReadonlyArray<F>,
): F | undefined => shown.findLast((fact) => moves(fact));

export const CLOSED: FlowEnd = "closed";

export const endedInError = (how: FlowEnd): boolean =>
	how === "failed" || how === "ended";

export const isAct = <F extends Shown>(fact: F & Whole<F>): boolean =>
	fact.kind === ACTED.resumed || isOutsideEnd<F>(fact);

export const ending = (fact: Shown): boolean =>
	endOf(fact) !== undefined || fact.kind === "rewound";

export interface Course<F> {
	readonly failures: number;
	readonly failed: F | undefined;
	readonly wait: F | undefined;
	readonly step: F | undefined;
	readonly attempt: F | undefined;
	readonly attempted: F | undefined;
}

export type Lifecycle<F extends Shown, S extends Shown = F> =
	| (Course<F> & {
			readonly state: "ended";
			readonly how: FlowEnd;
			readonly end: F;
	  })
	| (Course<F> & { readonly state: "held"; readonly hold: F })
	| (Course<F> & {
			readonly state: "resumed";
			readonly hold: F;
			readonly retry: S;
	  })
	| (Course<F> & { readonly state: "failing"; readonly failed: F })
	| (Course<F> & { readonly state: "waiting"; readonly wait: F })
	| (Course<F> & {
			readonly state: "retrying";
			readonly step: F;
			readonly attempt: F;
	  })
	| (Course<F> & { readonly state: "running"; readonly step: F })
	| (Course<F> & { readonly state: "open" });

export type Journalled<F extends Shown> = Exclude<
	Lifecycle<F>,
	{ readonly state: "resumed" }
>;

export type LifecycleState = Lifecycle<Shown>["state"];

export const over = <L extends { readonly state: LifecycleState }>(
	life: L,
): life is Extract<L, { readonly state: "ended" }> => life.state === "ended";

export const instanceState = (life: Journalled<Shown>): InstanceState =>
	life.state === "ended" ? life.how : life.state;

export const holdReasonOf = (fact: Shown): HoldReason | undefined =>
	fact.kind === "flow_held"
		? HOLD_REASONS.find((reason) => reason === fact.payload.reason)
		: undefined;

export const stepAt = (life: Journalled<Shown>): string | undefined => {
	const at =
		life.state === "held" && typeof life.hold.payload.step === "string"
			? life.hold.payload.step
			: life.step?.payload.step;
	return typeof at === "string" ? at : undefined;
};

export type Standing<F> =
	| { readonly state: "ended"; readonly how: FlowEnd; readonly end: F }
	| { readonly state: "held"; readonly hold: F }
	| { readonly state: "failing"; readonly failed: F }
	| { readonly state: "course" };

const COURSE = { state: "course" } as const;

type Column = Exclude<Standing<Shown>["state"], "ended"> | FlowEnd;

type Row = FlowEnd | "flow_held" | "flow_resumed" | "run_failed" | "other";

const rowOf = (fact: Shown): Row => {
	const how = endOf(fact);
	if (how !== undefined) return how;
	switch (fact.kind) {
		case "flow_held":
		case "flow_resumed":
		case "run_failed":
			return fact.kind;
		default:
			return "other";
	}
};

const TRANSITIONS: {
	readonly [C in Column]: { readonly [R in Row]: Column | "kept" };
} = {
	course: {
		completed: "completed",
		failed: "failed",
		ended: "ended",
		closed: "closed",
		flow_held: "held",
		flow_resumed: "course",
		run_failed: "failing",
		other: "course",
	},
	failing: {
		completed: "completed",
		failed: "failed",
		ended: "ended",
		closed: "closed",
		flow_held: "held",
		flow_resumed: "course",
		run_failed: "failing",
		other: "course",
	},
	held: {
		completed: "completed",
		failed: "failed",
		ended: "ended",
		closed: "closed",
		flow_held: "held",
		flow_resumed: "course",
		run_failed: "kept",
		other: "kept",
	},
	closed: {
		completed: "kept",
		failed: "kept",
		ended: "kept",
		closed: "closed",
		flow_held: "kept",
		flow_resumed: "kept",
		run_failed: "kept",
		other: "kept",
	},
	failed: {
		completed: "completed",
		failed: "failed",
		ended: "ended",
		closed: "closed",
		flow_held: "kept",
		flow_resumed: "kept",
		run_failed: "kept",
		other: "kept",
	},
	ended: {
		completed: "completed",
		failed: "failed",
		ended: "ended",
		closed: "closed",
		flow_held: "kept",
		flow_resumed: "kept",
		run_failed: "kept",
		other: "kept",
	},
	completed: {
		completed: "completed",
		failed: "kept",
		ended: "kept",
		closed: "kept",
		flow_held: "kept",
		flow_resumed: "kept",
		run_failed: "kept",
		other: "kept",
	},
};

const transition = <F extends Shown>(
	now: Standing<F>,
	row: Row,
	fact: F,
): Standing<F> => {
	const into = TRANSITIONS[now.state === "ended" ? now.how : now.state][row];
	switch (into) {
		case "kept":
			return now;
		case "course":
			return COURSE;
		case "completed":
		case "failed":
		case "ended":
		case "closed":
			return { state: "ended", how: into, end: fact };
		case "held":
			return { state: "held", hold: fact };
		case "failing":
			return { state: "failing", failed: fact };
	}
};

export interface LifeFold<F> {
	now: Standing<F>;
	failures: number;
	failed: F | undefined;
	readonly waits: Map<unknown, F>;
	readonly steps: Map<unknown, F>;
	readonly attempts: Map<unknown, F>;
}

export const beginLife = <F>(): LifeFold<F> => ({
	now: COURSE,
	failures: 0,
	failed: undefined,
	waits: new Map(),
	steps: new Map(),
	attempts: new Map(),
});

export const advanceLife = <F extends Shown>(
	fold: LifeFold<F>,
	whole: Shown,
	fact: F,
): void => {
	if (MONEY.has(fact.kind)) return;
	fold.now = transition(fold.now, rowOf(whole), fact);
	if (moves(whole)) {
		fold.failures = 0;
		fold.failed = undefined;
	}
	switch (fact.kind) {
		case "run_failed":
			fold.failures += 1;
			fold.failed = fact;
			break;
		case "wait_started":
			fold.waits.delete(fact.payload.name);
			fold.waits.set(fact.payload.name, fact);
			break;
		case "wait_ended":
			fold.waits.delete(fact.payload.name);
			break;
		case "step_started":
			fold.steps.delete(fact.payload.step);
			fold.steps.set(fact.payload.step, fact);
			break;
		case "step_attempted":
			fold.attempts.set(fact.payload.step, fact);
			break;
		case "step_completed":
		case "step_failed":
			fold.steps.delete(fact.payload.step);
			fold.attempts.delete(fact.payload.step);
			break;
	}
};

export const lifeOf = <F extends Shown>(fold: LifeFold<F>): Journalled<F> => {
	const { now, failures, failed, waits, steps, attempts } = fold;
	const wait = [...waits.values()].at(-1);
	const step = [...steps.values()].at(-1);
	let attempted: F | undefined;
	for (const fact of attempts.values()) {
		if (attempted === undefined || fact.seq > attempted.seq) attempted = fact;
	}
	const course: Course<F> = {
		failures,
		failed,
		wait,
		step,
		attempt: step === undefined ? undefined : attempts.get(step.payload.step),
		attempted,
	};
	if (now.state !== "course") return { ...course, ...now };
	if (wait !== undefined) return { ...course, state: "waiting", wait };
	if (step === undefined) return { ...course, state: "open" };
	return course.attempt === undefined
		? { ...course, state: "running", step }
		: { ...course, state: "retrying", step, attempt: course.attempt };
};

export const lifecycleOf = <F extends Shown>(
	shown: ReadonlyArray<F>,
): Journalled<F> => {
	const fold = beginLife<F>();
	for (const fact of shown) advanceLife(fold, fact, fact);
	return lifeOf(fold);
};

export const takenOf = (end: {
	readonly payload: { readonly [key: string]: unknown };
}): unknown =>
	typeof end.payload.took === "string" ? end.payload.took : end.payload.name;

export const raiseBounds = (
	bounds: Map<string, number>,
	fact: {
		readonly kind: string;
		readonly payload: { readonly [key: string]: unknown };
	},
): void => {
	const { above, signal, bounds: carried } = fact.payload;
	if (fact.kind === "flow_started" && Array.isArray(carried)) {
		for (const entry of carried) {
			if (
				Array.isArray(entry) &&
				typeof entry[0] === "string" &&
				typeof entry[1] === "number"
			) {
				bounds.set(entry[0], Math.max(bounds.get(entry[0]) ?? 0, entry[1]));
			}
		}
	}
	if (fact.kind === "wait_started" && typeof above === "number") {
		for (const each of freshNamesOf(openWaitOf(fact))) {
			bounds.set(each, Math.max(bounds.get(each) ?? 0, above));
		}
	}
	if (fact.kind !== "wait_ended" || typeof signal !== "number") return;
	const under = fact.payload.name === EVERY ? EVERY : takenOf(fact);
	if (typeof under !== "string" || isEndedSignal(under)) return;
	bounds.set(under, Math.max(bounds.get(under) ?? 0, signal));
};

export interface Due {
	readonly gate: number | undefined;
	readonly due: number | undefined;
	readonly wake: number | undefined;
}

const NEVER: Due = { gate: undefined, due: undefined, wake: undefined };

const markOf = (hold: Shown): number => Number(hold.payload.inbox ?? 0);

export const retryAt = (at: number, n: number): number => at + retryDelay(n);

export const dueOf = <F extends Shown & { readonly recordedAt: Date }>(
	life: Journalled<F>,
	bounds: ReadonlyMap<string, number>,
): Due => {
	if (over(life)) return NEVER;
	if (life.state === "held") return { ...NEVER, wake: markOf(life.hold) };
	const gate =
		life.failed === undefined
			? undefined
			: retryAt(life.failed.recordedAt.getTime(), life.failures);
	const open = life.wait;
	if (
		open !== undefined &&
		(open.payload.kind === "signal" || open.payload.kind === "guard")
	) {
		const until =
			typeof open.payload.until === "number" ? open.payload.until : undefined;
		const { name, or } = openWaitOf(open);
		const wake = Math.min(
			...[name, ...or].map((each) => bounds.get(each) ?? 0),
		);
		return {
			gate,
			due: until === undefined ? undefined : Math.max(gate ?? 0, until),
			wake,
		};
	}
	const deadlines: Array<number> = [gate ?? 0];
	if (open !== undefined) deadlines.push(Number(open.payload.until));
	const tried = life.attempted;
	if (tried !== undefined) {
		deadlines.push(
			retryAt(tried.recordedAt.getTime(), Number(tried.payload.attempt)),
		);
	}
	const due = Math.max(...deadlines);
	return { gate, due: Number.isNaN(due) ? undefined : due, wake: undefined };
};

export interface OpenWait {
	readonly name: string;
	readonly or: ReadonlyArray<string>;
	readonly from: string | undefined;
}

export const freshNamesOf = (wait: OpenWait): ReadonlyArray<string> => [
	wait.name,
	...wait.or,
];

export const namesOf = (wait: OpenWait): ReadonlyArray<string> =>
	wait.from === undefined
		? freshNamesOf(wait)
		: [...freshNamesOf(wait), endedSignal(wait.from)];

export const openWaitOf = (opened: Pick<Shown, "payload">): OpenWait => ({
	name: String(opened.payload.name),
	or: Array.isArray(opened.payload.or)
		? opened.payload.or.filter((each) => typeof each === "string")
		: [],
	from:
		typeof opened.payload.from === "string" ? opened.payload.from : undefined,
});

export interface FlowWait {
	name: string;
	kind: "timer" | "signal" | "guard";
	until?: string;
	reason?: string;
}

const WAIT_KINDS = new Set(["timer", "signal", "guard"]);

export const waitOf = (waiting: Shown): FlowWait => {
	const named =
		typeof waiting.payload.kind === "string" ? waiting.payload.kind : undefined;
	const kind = (
		named !== undefined && WAIT_KINDS.has(named) ? named : "timer"
	) as FlowWait["kind"];
	const until =
		typeof waiting.payload.until === "number"
			? new Date(waiting.payload.until).toISOString()
			: undefined;
	const reason =
		kind === "guard" && typeof waiting.payload.reason === "string"
			? waiting.payload.reason
			: undefined;
	return {
		name: String(waiting.payload.name),
		kind,
		...(until === undefined ? {} : { until }),
		...(reason === undefined ? {} : { reason }),
	};
};

export const takes = (
	wait: OpenWait,
	bounds: ReadonlyMap<string, number>,
	fact: Shown,
): boolean => {
	if (fact.kind !== "message_received") return false;
	const name = fact.payload.name;
	if (typeof name !== "string") return false;
	if (wait.name === EVERY) {
		return !isDeliverySignal(name) && fact.seq > (bounds.get(EVERY) ?? 0);
	}
	if (!namesOf(wait).includes(name)) return false;
	if (fact.seq <= (bounds.get(name) ?? 0)) return false;
	return (
		wait.from === undefined ||
		(name !== wait.name && name !== endedSignal(wait.from)) ||
		fact.payload.from === flowParty(wait.from)
	);
};

const resumesHold = (hold: Shown, fact: Shown): boolean =>
	fact.kind === "message_received" &&
	fact.payload.name === RETRY &&
	fact.seq > markOf(hold);

export const wakes = <F extends Shown>(
	life: Journalled<F>,
	bounds: ReadonlyMap<string, number>,
	fact: Shown,
): boolean => {
	if (life.state === "held") return resumesHold(life.hold, fact);
	if (over(life)) return false;
	const open = life.wait;
	if (
		open === undefined ||
		(open.payload.kind !== "signal" && open.payload.kind !== "guard")
	) {
		return false;
	}
	return takes(openWaitOf(open), bounds, fact);
};

export const wakingNames = <F extends Shown>(
	life: Journalled<F>,
	bounds: ReadonlyMap<string, number>,
): ReadonlyArray<readonly [string, number]> => {
	if (life.state === "held") return [[RETRY, markOf(life.hold)]];
	if (over(life)) return [];
	const open = life.wait;
	if (
		open === undefined ||
		(open.payload.kind !== "signal" && open.payload.kind !== "guard")
	) {
		return [];
	}
	return namesOf(openWaitOf(open)).map(
		(name) => [name, bounds.get(name) ?? 0] as const,
	);
};

export const resumeOf = <F extends Shown, S extends Shown>(
	held: Extract<Lifecycle<F>, { readonly state: "held" }>,
	inbox: ReadonlyArray<S>,
): Lifecycle<F, S> => {
	const retry = inbox.find((fact) => resumesHold(held.hold, fact));
	return retry === undefined ? held : { ...held, state: "resumed", retry };
};

const resumes = new WeakMap<
	ReadonlyArray<JournalFact>,
	{
		readonly count: number;
		readonly last: JournalFact | undefined;
		readonly bounds: ReadonlyMap<string, number>;
		readonly endedOf: ReadonlySet<JournalFact>;
		readonly spend: SpendResumed;
	}
>();

export interface SpendResumed {
	readonly seq: number;
	readonly steps: ReadonlyMap<string, number>;
}

const resumedOf = (facts: ReadonlyArray<JournalFact>) => {
	const kept = resumes.get(facts);
	if (
		kept !== undefined &&
		kept.count === facts.length &&
		kept.last === facts.at(-1)
	) {
		return kept;
	}
	const bounds = new Map<string, number>();
	const spent = new Map<string, number>();
	let spendSeq = 0;
	let hold: JournalFact | undefined;
	const caught = new Map<unknown, JournalFact>();
	const endedOf = new Set<JournalFact>();
	for (const fact of facts) {
		const { step: named } = fact.payload;
		if (isCaught(fact)) caught.set(named, fact);
		else if (fact.kind === "step_started") caught.delete(named);
		else if (fact.kind === "run_failed" || fact.kind === "step_conflicted") {
			const last = caught.get(named);
			if (last !== undefined) endedOf.add(last);
			caught.delete(named);
		}
		if (fact.kind === "flow_held") hold = fact;
		else if (fact.kind === "flow_resumed" && hold !== undefined) {
			const step =
				typeof hold.payload.step === "string" ? hold.payload.step : undefined;
			const reason = holdReasonOf(hold);
			if (reason === "step" && step !== undefined) {
				bounds.set(step, fact.seq);
			} else if (reason === "budget") {
				spendSeq = fact.seq;
				if (step !== undefined) spent.set(step, fact.seq);
			}
		}
	}
	const read = {
		count: facts.length,
		last: facts.at(-1),
		bounds,
		endedOf,
		spend: { seq: spendSeq, steps: spent },
	};
	resumes.set(facts, read);
	return read;
};

export const spendResumed = (facts: ReadonlyArray<JournalFact>): SpendResumed =>
	resumedOf(facts).spend;

export const resumedBounds = (
	facts: ReadonlyArray<JournalFact>,
): ReadonlyMap<string, number> => resumedOf(facts).bounds;

export const isPast = (
	facts: ReadonlyArray<JournalFact>,
	fact: JournalFact,
): boolean => {
	if (fact.kind !== "step_failed") return false;
	const { bounds, endedOf } = resumedOf(facts);
	const bound = bounds.get(String(fact.payload.step));
	return endedOf.has(fact) || (bound !== undefined && fact.seq <= bound);
};
