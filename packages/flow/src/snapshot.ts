import type { Fact, NewFact } from "./store.js";

export interface Carried<
	K extends string =
		| "step_completed"
		| "step_failed"
		| "wait_ended"
		| "guard_refused",
> {
	readonly kind: K;
	readonly at: number;
	readonly payload: NewFact;
	readonly erased?: number;
}

export interface StepSpent {
	readonly step: string;
	readonly spent: number;
	readonly resumed?: true;
	readonly unpriced?: string | undefined;
}

export interface Snapshot {
	readonly from: string;
	readonly at: number;
	readonly spent: number;
	readonly unpriced?: string | undefined;
	readonly spentBy?: ReadonlyArray<StepSpent> | undefined;
	readonly passed: ReadonlyArray<Carried>;
	readonly open: ReadonlyArray<Carried<"wait_started">>;
}

export const snapshotIn = (
	facts: ReadonlyArray<Pick<Fact, "kind" | "payload">>,
): Snapshot | undefined =>
	facts.find((fact) => fact.kind === "flow_started")?.payload.snapshot as
		| Snapshot
		| undefined;

export const isCarried = (fact: { readonly seq: number }): boolean =>
	fact.seq < 1;

export const laid = (shown: ReadonlyArray<Fact>): ReadonlyArray<Fact> => {
	const passed = snapshotIn(shown)?.passed ?? [];
	return [
		...passed.map(({ kind, at, payload, erased }, i) => ({
			entityId: String(shown[0]?.entityId),
			seq: i + 1 - passed.length,
			kind,
			payload,
			recordedAt: new Date(at),
			version: 1,
			...(erased === undefined ? {} : { erased: new Date(erased) }),
		})),
		...shown,
	];
};
