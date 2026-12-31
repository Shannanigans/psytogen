import guaranteesText from "../printed/guarantees.json?raw";
import lifecycleText from "../printed/lifecycle.json?raw";
import runsText from "../printed/runs.json?raw";

export interface Move {
	readonly from: string;
	readonly to: string;
	/** A body that does one thing at a time can make it. */
	readonly usual: boolean;
	readonly causes: readonly string[];
}

/** The engine's own states and moves, as the installed package gives them. */
export const LIFECYCLE: {
	readonly states: readonly {
		readonly state: string;
		readonly open: boolean;
	}[];
	readonly moves: readonly Move[];
} = JSON.parse(lifecycleText);

const UNDER_WAY = ["open", "running", "retrying", "waiting"];
const NOT_OVER = [...UNDER_WAY, "failing", "held"];

/** Each arrow of the diagram, and the usual moves it stands for. */
export const ARROWS = {
	starts: { from: ["open"], to: ["running"] },
	ends: { from: ["running", "retrying"], to: ["open"] },
	tries: { from: ["running"], to: ["retrying"] },
	wait: { from: ["open"], to: ["waiting"] },
	comes: { from: ["waiting"], to: ["open"] },
	fails: { from: UNDER_WAY, to: ["failing"] },
	again: { from: ["failing"], to: UNDER_WAY },
	fifth: { from: ["failing"], to: ["held"] },
	stuck: { from: UNDER_WAY, to: ["held"] },
	resume: { from: ["held"], to: UNDER_WAY },
	returns: { from: ["open", "failing"], to: ["completed", "failed"] },
	stopped: { from: NOT_OVER, to: ["ended", "closed"] },
	migrate: { from: ["failed", "ended"], to: ["closed"] },
} as const;

export interface Guarantee {
	readonly code: string;
	readonly source: string;
	readonly sentence: string;
	readonly says: string;
	readonly verdict: "PASS" | "PART" | "FAIL";
	readonly reason?: string;
	readonly lacks?: string;
}

export const GUARANTEES: readonly Guarantee[] =
	JSON.parse(guaranteesText).cases;

export interface Fact {
	readonly seq: number;
	readonly kind: string;
	readonly payload: { readonly [field: string]: unknown };
	readonly recordedAt: string;
}

const RUNS: {
	readonly files: readonly string[];
	readonly journals: Readonly<Record<string, readonly Fact[]>>;
} = JSON.parse(runsText);

export const FLOW_FILES = RUNS.files;

export function journalOf(name: string): readonly Fact[] {
	const facts = RUNS.journals[name];
	if (facts === undefined) throw new Error(`${name}: no such run printed`);
	return facts;
}
