import { isDeepStrictEqual } from "node:util";
import {
	entityOf,
	inboxed,
	isFlowId,
	type PartyId,
	partyIn,
	segmentOf,
} from "./id.js";
import {
	advanceLife,
	beginLife,
	CLOSED,
	type Due,
	dueOf,
	holdReasonOf,
	instanceState,
	type JournalFact,
	type Journalled,
	journalFact,
	type LifeFold,
	lifeOf,
	raiseBounds,
	type Standing,
	wakes,
	wakingNames,
} from "./lifecycle.js";
import type { HoldReason, InstanceState } from "./states.js";
import type { Fact, Write } from "./store.js";

export interface Instance {
	readonly id: string;
	readonly flow: string;
	readonly by: PartyId | undefined;
	readonly thread: string;
	readonly segment: number;
	readonly parent: string | undefined;
	readonly startedAt: Date;
	readonly version: string;
	readonly state: InstanceState;
	readonly head: number;
	readonly inbox: number;
	readonly due: Date | undefined;
}

export interface InstancesQuery {
	readonly flow: string;
	readonly by: PartyId;
	readonly before?: string | undefined;
	readonly limit: number;
}

const KEPT = [
	"name",
	"kind",
	"until",
	"or",
	"from",
	"step",
	"attempt",
	"inbox",
];

export interface Kept {
	readonly seq: number;
	readonly kind: string;
	readonly payload: {
		readonly [key: string]: unknown;
		readonly reason?: HoldReason;
	};
	readonly recordedAt: Date;
}

interface Fold {
	readonly life: LifeFold<Kept>;
	readonly bounds: Map<string, number>;
}

type StandingJson =
	| { readonly state: "course" }
	| {
			readonly state: "ended";
			readonly how: string;
			readonly end: JournalFact<Kept["payload"]>;
	  }
	| { readonly state: "held"; readonly hold: JournalFact<Kept["payload"]> }
	| {
			readonly state: "failing";
			readonly failed: JournalFact<Kept["payload"]>;
	  };

export interface FoldJson {
	readonly now: StandingJson;
	readonly failures: number;
	readonly failed: JournalFact<Kept["payload"]> | null;
	readonly waits: ReadonlyArray<JournalFact<Kept["payload"]>>;
	readonly steps: ReadonlyArray<JournalFact<Kept["payload"]>>;
	readonly attempts: ReadonlyArray<JournalFact<Kept["payload"]>>;
	readonly bounds: ReadonlyArray<readonly [string, number]>;
}

export interface InstanceRow {
	readonly id: string;
	readonly flow: string;
	readonly by: string | null;
	readonly thread: string;
	readonly segment: number;
	readonly parent: string | null;
	readonly started_at: Date;
	readonly state: InstanceState;
	readonly head: number;
	readonly inbox: number;
	readonly due: Date | null;
	readonly fold: FoldJson;
	readonly version: string;
}

export const INSTANCE_COLUMNS =
	"id, flow, by, thread, segment, parent, started_at, state, head, inbox, due, version";

export const COLUMNS = `${INSTANCE_COLUMNS}, fold`;

const keptOf = (fact: Fact): Kept => {
	const payload: { [key: string]: unknown; reason?: HoldReason } = {};
	for (const key of KEPT) {
		if (Object.hasOwn(fact.payload, key)) payload[key] = fact.payload[key];
	}
	const reason = holdReasonOf(fact);
	if (reason !== undefined) payload.reason = reason;
	return {
		seq: fact.seq,
		kind: fact.kind,
		payload,
		recordedAt: fact.recordedAt,
	};
};

const fromJson = (fact: JournalFact<Kept["payload"]>): Kept => ({
	seq: fact.seq,
	kind: fact.kind,
	payload: fact.payload,
	recordedAt: new Date(fact.at),
});

const standingJson = (now: Standing<Kept>): StandingJson => {
	switch (now.state) {
		case "course":
			return now;
		case "ended":
			return { state: "ended", how: now.how, end: journalFact(now.end) };
		case "held":
			return { state: "held", hold: journalFact(now.hold) };
		case "failing":
			return { state: "failing", failed: journalFact(now.failed) };
	}
};

const standingOf = (now: StandingJson): Standing<Kept> => {
	switch (now.state) {
		case "course":
			return { state: "course" };
		case "ended":
			return {
				state: "ended",
				how: now.how as Extract<Standing<Kept>, { state: "ended" }>["how"],
				end: fromJson(now.end),
			};
		case "held":
			return { state: "held", hold: fromJson(now.hold) };
		case "failing":
			return { state: "failing", failed: fromJson(now.failed) };
	}
};

const foldJson = ({ life, bounds }: Fold): FoldJson => ({
	now: standingJson(life.now),
	failures: life.failures,
	failed: life.failed === undefined ? null : journalFact(life.failed),
	waits: [...life.waits.values()].map(journalFact),
	steps: [...life.steps.values()].map(journalFact),
	attempts: [...life.attempts.values()].map(journalFact),
	bounds: [...bounds.entries()],
});

const keyed = (
	facts: ReadonlyArray<JournalFact<Kept["payload"]>>,
	key: string,
): Map<unknown, Kept> =>
	new Map(facts.map((fact) => [fact.payload[key], fromJson(fact)]));

const foldOf = (json: FoldJson): Fold => ({
	life: {
		now: standingOf(json.now),
		failures: json.failures,
		failed: json.failed === null ? undefined : fromJson(json.failed),
		waits: keyed(json.waits, "name"),
		steps: keyed(json.steps, "step"),
		attempts: keyed(json.attempts, "step"),
	},
	bounds: new Map(json.bounds),
});

const advance = (fold: Fold, fact: Fact): void => {
	advanceLife(fold.life, fact, keptOf(fact));
	raiseBounds(fold.bounds, fact);
};

export const dueAt = ({ gate, due }: Due, woken: boolean): Date | null => {
	const at = woken ? (gate ?? 0) : due;
	return at === undefined ? null : new Date(at);
};

const dueFrom = (
	fold: Fold,
	top: number,
	inbox: ReadonlyArray<Fact>,
	whole: boolean,
): { readonly due: Date | null; readonly reads: number | undefined } => {
	const life = lifeOf(fold.life);
	const due = dueOf(life, fold.bounds);
	if (due.wake === undefined || top <= due.wake) {
		return { due: dueAt(due, false), reads: undefined };
	}
	if (inbox.some((fact) => wakes(life, fold.bounds, fact))) {
		return { due: dueAt(due, true), reads: undefined };
	}
	return { due: dueAt(due, false), reads: whole ? undefined : due.wake };
};

const topOf = (facts: ReadonlyArray<Fact>): number =>
	facts.reduce((top, fact) => Math.max(top, fact.seq), 0);

export const startsAFlow = (facts: ReadonlyArray<Fact>): boolean =>
	facts[0]?.seq === 1 && facts[0].kind === "flow_started";

export const flowVersionOf = (
	value: unknown,
): string | { readonly problem: string } =>
	typeof value === "string" && value !== ""
		? value
		: {
				problem:
					value === undefined
						? "it states no version"
						: `the version ${JSON.stringify(value)} is not a non-empty string`,
			};

export const startedVersion = (
	id: string,
	{ payload }: Pick<Fact, "payload">,
): string => {
	const version = flowVersionOf(payload.version);
	if (typeof version !== "string") {
		throw new Error(
			`the flow_started on ${JSON.stringify(id)} is none a start writes: ${version.problem}; next: start a flow with startFlow or started`,
		);
	}
	return version;
};

export const rowOf = (
	id: string,
	journal: ReadonlyArray<Fact>,
	shown: ReadonlyArray<Fact>,
	inbox: ReadonlyArray<Fact>,
): InstanceRow => {
	const { row } = rowWith(id, journal, shown, topOf(inbox), inbox, true);
	return row;
};

export const rowAt = (
	id: string,
	journal: ReadonlyArray<Fact>,
	shown: ReadonlyArray<Fact>,
	top: number,
): { readonly row: InstanceRow; readonly reads: number | undefined } =>
	rowWith(id, journal, shown, top, [], false);

const rowWith = (
	id: string,
	journal: ReadonlyArray<Fact>,
	shown: ReadonlyArray<Fact>,
	top: number,
	inbox: ReadonlyArray<Fact>,
	whole: boolean,
): { readonly row: InstanceRow; readonly reads: number | undefined } => {
	const start = journal[0];
	if (start === undefined || !startsAFlow(journal)) {
		throw new Error(`rowOf: ${id}'s journal opens with no flow_started`);
	}
	const { flow, by, parent } = start.payload;
	if (typeof flow !== "string") {
		throw new Error(
			`append: the flow_started on ${JSON.stringify(id)} names no flow; next: start a flow with startFlow or started`,
		);
	}
	const fold: Fold = { life: beginLife(), bounds: new Map() };
	for (const fact of shown) advance(fold, fact);
	const { first, n } = segmentOf(id);
	const { due, reads } = dueFrom(fold, top, inbox, whole);
	const row: InstanceRow = {
		id,
		flow,
		by: partyIn(by) ?? null,
		thread: first,
		segment: n,
		parent: typeof parent === "string" ? parent : null,
		started_at: start.recordedAt,
		state: instanceState(lifeOf(fold.life)),
		head: topOf(journal),
		inbox: top,
		due,
		fold: foldJson(fold),
		version: startedVersion(id, start),
	};
	return { row, reads };
};

export const advanceRow = (
	row: InstanceRow,
	journal: ReadonlyArray<Fact>,
	inbox: ReadonlyArray<Fact>,
): { readonly row: InstanceRow; readonly reads: number | undefined } => {
	const fold = foldOf(row.fold);
	for (const fact of journal) advance(fold, fact);
	const top = Math.max(row.inbox, topOf(inbox));
	const { due, reads } = dueFrom(fold, top, inbox, false);
	return {
		row: {
			...row,
			state: instanceState(lifeOf(fold.life)),
			head: Math.max(row.head, topOf(journal)),
			inbox: top,
			due,
			fold: foldJson(fold),
		},
		reads,
	};
};

export const wakingOf = (
	row: InstanceRow,
): {
	readonly reads: ReadonlyArray<readonly [string, number]>;
	readonly wakes: (fact: Fact) => boolean;
} => {
	const fold = foldOf(row.fold);
	const life = lifeOf(fold.life);
	return {
		reads: wakingNames(life, fold.bounds),
		wakes: (fact) => wakes(life, fold.bounds, fact),
	};
};

export const settled = (
	row: InstanceRow,
	above: ReadonlyArray<Fact>,
): InstanceRow => ({
	...row,
	due: dueFrom(foldOf(row.fold), row.inbox, above, true).due,
});

export type WrongRow =
	| {
			readonly found: "differs";
			readonly id: string;
			readonly columns: ReadonlyArray<string>;
	  }
	| { readonly found: "no-row"; readonly id: string }
	| { readonly found: "no-journal"; readonly id: string }
	| {
			readonly found: "unreadable";
			readonly id: string;
			readonly problem: string;
	  };

export interface Refolded {
	readonly read: number;
	readonly wrong: ReadonlyArray<WrongRow>;
}

export const asKept = (
	whole: InstanceRow,
	kept: InstanceRow | undefined,
	passed: boolean,
): InstanceRow =>
	passed && kept !== undefined ? { ...whole, inbox: kept.inbox } : whole;

export const differing = (
	kept: InstanceRow,
	whole: InstanceRow,
): ReadonlyArray<string> => {
	const written: InstanceRow = {
		...whole,
		fold: JSON.parse(JSON.stringify(whole.fold)),
	};
	return COLUMNS.split(", ").filter(
		(column) =>
			!isDeepStrictEqual(
				kept[column as keyof InstanceRow],
				written[column as keyof InstanceRow],
			),
	);
};

export interface Touched {
	readonly ids: ReadonlyArray<string>;
	readonly threads: ReadonlyArray<string>;
}

export const touchedBy = (
	writes: ReadonlyArray<Pick<Write, "entityId">>,
): Touched => {
	const ids = new Set<string>();
	const threads = new Set<string>();
	for (const write of writes) {
		const thread = inboxed(write.entityId);
		if (thread !== undefined) {
			if (isFlowId(thread)) threads.add(thread);
		} else if (isFlowId(write.entityId)) {
			ids.add(write.entityId);
		}
	}
	return { ids: [...ids].sort(), threads: [...threads].sort() };
};

export const startedIn = (
	thread: string,
	ids: ReadonlyArray<string>,
	landed: ReadonlyMap<string, ReadonlyArray<Fact>>,
): string | undefined =>
	ids
		.filter(
			(id) =>
				segmentOf(id).first === thread && startsAFlow(landed.get(id) ?? []),
		)
		.sort((a, b) => segmentOf(b).n - segmentOf(a).n)[0];

export const byEntity = (
	written: ReadonlyArray<Fact>,
): Map<string, Array<Fact>> => {
	const each = new Map<string, Array<Fact>>();
	for (const fact of written) {
		const held = each.get(fact.entityId) ?? [];
		held.push(fact);
		each.set(fact.entityId, held);
	}
	for (const held of each.values()) held.sort((a, b) => a.seq - b.seq);
	return each;
};

export type RowPlan =
	| { readonly plan: "whole" }
	| {
			readonly plan: "moved";
			readonly row: InstanceRow;
			readonly reads: number | undefined;
	  }
	| { readonly plan: "none" };

export const planOf = (
	id: string,
	landed: ReadonlyMap<string, ReadonlyArray<Fact>>,
	row: InstanceRow | undefined,
	inbox: ReadonlyArray<Fact>,
): RowPlan => {
	const journal = landed.get(id) ?? [];
	if (row === undefined) {
		return startsAFlow(journal) ? { plan: "whole" } : { plan: "none" };
	}
	if (journal.some((fact) => fact.kind === "rewound")) return { plan: "whole" };
	return {
		plan: "moved",
		...advanceRow(row, journal, inbox),
	};
};

const newer = (
	a: { readonly startedAt: Date; readonly id: string },
	b: { readonly startedAt: Date; readonly id: string },
): boolean => {
	const at = a.startedAt.getTime() - b.startedAt.getTime();
	return (
		at > 0 ||
		(at === 0 && Buffer.compare(Buffer.from(a.id), Buffer.from(b.id)) > 0)
	);
};

export const pageOf = (
	rows: Iterable<InstanceRow>,
	{ flow, by, before, limit }: InstancesQuery,
): Array<Instance> => {
	const own = [...rows]
		.map(instanceOf)
		.filter(
			(row) =>
				row.by === by &&
				row.flow === flow &&
				entityOf(row.thread, flow) !== undefined,
		);
	const last =
		before === undefined ? undefined : own.find((row) => row.id === before);
	if (before !== undefined && last === undefined) return [];
	return own
		.filter(
			(row) =>
				row.parent === undefined &&
				row.state !== CLOSED &&
				(last === undefined || newer(last, row)),
		)
		.sort((a, b) => (newer(a, b) ? -1 : 1))
		.slice(0, limit);
};

export interface InstanceRead extends Instance {
	readonly life: Journalled<Kept>;
	readonly bounds: ReadonlyMap<string, number>;
}

export const readOf = (row: InstanceRow): InstanceRead => {
	const fold = foldOf(row.fold);
	return { ...instanceOf(row), life: lifeOf(fold.life), bounds: fold.bounds };
};

export const instanceOf = (row: Omit<InstanceRow, "fold">): Instance => ({
	id: row.id,
	flow: row.flow,
	by: partyIn(row.by),
	thread: row.thread,
	segment: row.segment,
	parent: row.parent ?? undefined,
	startedAt: row.started_at,
	version: row.version,
	state: row.state,
	head: row.head,
	inbox: row.inbox,
	due: row.due ?? undefined,
});
