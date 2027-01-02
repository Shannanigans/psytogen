import { Effect } from "effect";
import { COSTED, calledIn, costed } from "./cost.js";
import { describeFailure } from "./describe.js";
import { erasureOf, type MaybeErased, orErased } from "./erased.js";
import { startedCut, startedFrom } from "./flow.js";
import {
	COLUMNS,
	type InstanceRead,
	type InstanceRow,
	type Kept,
	readOf,
} from "./instances.js";
import {
	endedInError,
	type FlowWait,
	type Shown,
	stepAt,
	waitOf,
} from "./lifecycle.js";
import { laid } from "./snapshot.js";
import { type InstanceState, isOutsideEnd, isRefused } from "./states.js";
import type { Fact, PostgresStore, Store } from "./store.js";
import { postgresStore, StoreError, visible } from "./store.js";
import { costOfSteps } from "./tool.js";

export interface FlowFrom {
	page: string;
	entity?: string;
	tools?: string[];
}

export interface FlowCondition {
	flow: string;
	id: string;
	state: InstanceState;
	since: string;
	worker?: string;
	from?: FlowFrom;
	step?: string;
	attempt?: number;
	error?: string;
	erased?: string;
	failures?: number;
	conflicts?: number;
	wait?: FlowWait;
	cost: {
		credits: number;
		calls: number;
		unpriced: number;
		clamped?: number;
	};
	rolled?: {
		credits: number;
		calls: number;
		unpriced: number;
		clamped?: number;
	};
	entity?: {
		id: string;
		facts: number;
		last?: { seq: number; kind: string; at: string; by?: string };
	};
	stages?: string[];
	parent?: { id: string; step?: string | undefined };
}

export interface Condition {
	at: string;
	flows: FlowCondition[];
}

const storeError = (cause: unknown) => new StoreError({ cause });

const iso = (fact: Fact): string => fact.recordedAt.toISOString();

const costOf = (shown: ReadonlyArray<Fact>): FlowCondition["cost"] => {
	const steps = costed(shown);
	const { credits, calls, unpriced } = costOfSteps(steps);
	const clamped = steps.filter(
		({ cost: { clamped: raw } }) => typeof raw === "object" && raw !== null,
	).length;
	return { credits, calls, unpriced, ...(clamped > 0 ? { clamped } : {}) };
};

const text = (value: unknown): string | undefined =>
	typeof value === "string" ? value : undefined;

const PROGRESS_KINDS = new Set([
	"step_started",
	"step_completed",
	"wait_started",
	"wait_ended",
	"flow_completed",
	"flow_failed",
	"flow_closed",
]);

const cellOf = (
	read: InstanceRead,
	facts: ReadonlyArray<Fact>,
): FlowCondition => {
	const shown = visible(facts);
	const bySeq = new Map(shown.map((fact) => [fact.seq, fact]));
	const whole = (kept: Kept): Shown & Pick<Fact, "recordedAt" | "erased"> =>
		bySeq.get(kept.seq) ?? kept;
	const started =
		shown.find((f) => f.kind === "flow_started") ??
		facts.find((f) => f.kind === "flow_started");
	const working = shown.findLast(
		(f) => PROGRESS_KINDS.has(f.kind) && typeof f.payload.worker === "string",
	);
	const recorded = startedFrom(started?.payload.from);
	const conflicts = shown.filter(
		(f) =>
			f.kind === "step_conflicted" ||
			(f.kind === "step_completed" &&
				typeof f.payload.abandoned === "object" &&
				f.payload.abandoned !== null),
	).length;
	const base = {
		flow: read.flow,
		id: read.id,
		...(recorded === undefined
			? {}
			: {
					from: {
						page: recorded.page,
						...(recorded.entity === undefined
							? {}
							: { entity: recorded.entity }),
						...(recorded.tools === undefined
							? {}
							: { tools: [...recorded.tools] }),
					},
				}),
		...(working === undefined
			? {}
			: { worker: String(working.payload.worker) }),
		cost: costOf(shown),
		...(conflicts > 0 ? { conflicts } : {}),
	};
	const cell = (
		from: Pick<Fact, "recordedAt" | "erased"> | undefined,
		extra: Partial<FlowCondition> = {},
	): FlowCondition => ({
		...base,
		...extra,
		...erasedKey(from, facts),
		state: read.state,
		since: (from?.recordedAt ?? new Date(0)).toISOString(),
	});
	const workerOf = (fact: Shown) =>
		typeof fact.payload.worker === "string"
			? { worker: fact.payload.worker }
			: {};

	const { life } = read;
	const at = stepAt(life);
	const atStep = at === undefined ? {} : { step: at };
	switch (life.state) {
		case "ended": {
			const end = whole(life.end);
			return endedInError(life.how)
				? cell(end, { error: orErased(end, end.payload.error, facts) })
				: cell(end);
		}
		case "held": {
			const held = whole(life.hold);
			return cell(held, {
				...atStep,
				...workerOf(held),
				error: String(held.payload.error),
				failures: Number(held.payload.failures),
			});
		}
		case "failing": {
			const failed = whole(life.failed);
			return cell(failed, {
				...atStep,
				...workerOf(failed),
				error: String(failed.payload.error),
				failures: life.failures,
			});
		}
		case "waiting": {
			const wait = whole(life.wait);
			return cell(wait, { wait: waitOf(wait) });
		}
		case "running":
		case "retrying": {
			const open = whole(life.step);
			const own = { step: String(open.payload.step), ...workerOf(open) };
			if (life.state === "running") return cell(open, own);
			const tried = whole(life.attempt);
			return cell(tried.seq > open.seq ? tried : open, {
				...own,
				attempt: Number(tried.payload.attempt) + 1,
				error: String(tried.payload.error),
			});
		}
		case "open":
			return cell(shown.at(-1) ?? started);
	}
};

export type FlowFact = { readonly erased?: string } & (
	| {
			readonly kind: "flow_started";
			readonly flow: string;
			readonly by?: string;
			readonly cut?: ReadonlyArray<string>;
	  }
	| { readonly kind: "step_started" | "step_failed"; readonly step: string }
	| {
			readonly kind: "step_completed";
			readonly step: string;
			readonly refused?: true;
			readonly result?: unknown;
			readonly said?: string;
			readonly call?: {
				readonly name: string;
				readonly ran: boolean;
				readonly output?: unknown;
				readonly request?: string;
			};
	  }
	| {
			readonly kind: "wait_ended";
			readonly name: string;
			readonly payload?: unknown;
	  }
);

const CALLS = new Set([
	"tool_called",
	"tool_refused",
	"tool_unavailable",
	"tool_requested",
]);

const fieldsOf = (value: unknown): { readonly [key: string]: unknown } =>
	typeof value === "object" && value !== null
		? (value as { readonly [key: string]: unknown })
		: {};

const erasedKey = (
	fact: MaybeErased | undefined,
	stream?: ReadonlyArray<Fact>,
) => {
	const words = fact && erasureOf(fact, stream)?.words;
	return words === undefined ? {} : { erased: words };
};

const completed = (step: string, payload: Fact["payload"]): FlowFact => {
	const { result } = payload;
	const answer = fieldsOf(result);
	const type = text(answer.type);
	const said =
		type === "model_answered"
			? text(answer.text)
			: text(fieldsOf(answer.said).text);
	const name = text(answer.name);
	const ran = type === "tool_called";
	const request = type === "tool_requested" ? text(answer.request) : undefined;
	return {
		kind: "step_completed",
		step,
		...(isRefused(payload) ? { refused: true } : {}),
		...(result === undefined ? {} : { result }),
		...(said === undefined || said === "" ? {} : { said }),
		...(name === undefined || type === undefined || !CALLS.has(type)
			? {}
			: {
					call: {
						name,
						ran,
						...(ran && answer.output !== undefined
							? { output: answer.output }
							: {}),
						...(request === undefined ? {} : { request }),
					},
				}),
	};
};

export const flowFactOf = (
	fact: Pick<Fact, "kind" | "payload"> & MaybeErased,
): FlowFact | undefined => {
	const read = factRead(fact);
	return read && { ...read, ...erasedKey(fact) };
};

const factRead = (
	fact: Pick<Fact, "kind" | "payload">,
): FlowFact | undefined => {
	const { payload } = fact;
	switch (fact.kind) {
		case "flow_started": {
			const flow = text(payload.flow);
			const by = text(payload.by);
			const cut = startedCut(payload.cut);
			return flow === undefined
				? undefined
				: {
						kind: "flow_started",
						flow,
						...(by === undefined ? {} : { by }),
						...(cut === undefined ? {} : { cut }),
					};
		}
		case "step_started":
		case "step_failed":
		case "step_completed": {
			const step = text(payload.step);
			if (step === undefined) return undefined;
			return fact.kind === "step_completed"
				? completed(step, payload)
				: { kind: fact.kind, step };
		}
		case "wait_ended": {
			const name = text(payload.name);
			return name === undefined
				? undefined
				: {
						kind: "wait_ended",
						name,
						...(payload.payload === undefined
							? {}
							: { payload: payload.payload }),
					};
		}
		default:
			return undefined;
	}
};

export interface FamilyMember {
	readonly id: string;
	readonly facts: ReadonlyArray<Fact>;
	readonly parent?:
		| { readonly id: string; readonly step?: string | undefined }
		| undefined;
}

export const family = (
	store: Store,
	id: string,
	journals: Map<string, ReadonlyArray<Fact>> = new Map(),
): Effect.Effect<ReadonlyArray<FamilyMember>, StoreError> =>
	Effect.gen(function* () {
		const whole = function* (entity: string) {
			const held = journals.get(entity);
			if (held !== undefined) return held;
			const facts = yield* store.load(entity);
			journals.set(entity, facts);
			return facts;
		};
		const flowJournal = function* (entity: string) {
			const held = journals.get(entity);
			const first = (held ?? (yield* store.load(entity, { upTo: 1 }))).find(
				(fact) => fact.seq === 1,
			);
			if (first?.kind !== "flow_started") return undefined;
			const facts = yield* whole(entity);
			return visible(facts).some((fact) => fact.kind === "flow_started")
				? facts
				: undefined;
		};
		const named = (
			facts: ReadonlyArray<Fact>,
		): ReadonlyArray<{ entity: string; step?: string }> =>
			visible(facts).flatMap((fact) =>
				fact.kind === "flow_closed" &&
				isOutsideEnd(fact) &&
				typeof fact.payload.to === "string"
					? [{ entity: fact.payload.to }]
					: fact.kind === "step_completed" &&
							Array.isArray(fact.payload.entities)
						? fact.payload.entities.flatMap((entity: unknown) =>
								typeof entity === "string"
									? [{ entity, step: String(fact.payload.step) }]
									: [],
							)
						: [],
			);
		const root: FamilyMember = { id, facts: yield* whole(id) };
		const members: Array<FamilyMember> = [root];
		const visited = new Set([id]);
		const frames = [{ member: root, named: named(root.facts), next: 0 }];
		for (;;) {
			const frame = frames.at(-1);
			if (frame === undefined) break;
			const candidate = frame.named[frame.next];
			if (candidate === undefined) {
				frames.pop();
				continue;
			}
			frame.next += 1;
			if (visited.has(candidate.entity)) continue;
			visited.add(candidate.entity);
			const facts = yield* flowJournal(candidate.entity);
			if (facts === undefined) continue;
			const member: FamilyMember = {
				id: candidate.entity,
				facts,
				parent: { id: frame.member.id, step: candidate.step },
			};
			members.push(member);
			frames.push({ member, named: named(facts), next: 0 });
		}
		return members;
	});

const firstRead = (fact: Fact | undefined): string | undefined => {
	const reads = fact?.payload.reads;
	if (!Array.isArray(reads)) return undefined;
	return reads.find(
		(read: unknown): read is string => typeof read === "string" && read !== "",
	);
};

const entityCell = (
	id: string,
	facts: ReadonlyArray<Fact>,
): NonNullable<FlowCondition["entity"]> => {
	const shown = visible(facts);
	const last = shown.at(-1);
	if (last === undefined) return { id, facts: 0 };
	const by = last.payload.by;
	return {
		id,
		facts: shown.length,
		last: {
			seq: last.seq,
			kind: last.kind,
			at: iso(last),
			...(typeof by === "string" && by !== "" ? { by } : {}),
		},
	};
};

export interface Cells {
	flows: Array<FlowCondition>;
	read: Array<ReadonlyArray<string>>;
}

export const conditionsWith = (
	store: Store,
	ids: ReadonlyArray<string>,
): Effect.Effect<Cells, StoreError> =>
	Effect.gen(function* () {
		const rows = new Map(
			(yield* store.rows(ids)).map((read) => [read.id, read]),
		);
		return yield* cellsOf(
			store,
			ids.flatMap((id) => rows.get(id) ?? []),
		);
	});

const cellsOf = (
	store: Store,
	listed: ReadonlyArray<InstanceRead>,
): Effect.Effect<Cells, StoreError> =>
	Effect.gen(function* () {
		const journals = new Map<string, ReadonlyArray<Fact>>();
		for (const row of listed) {
			if (!journals.has(row.id)) {
				journals.set(row.id, yield* store.load(row.id, { upTo: row.head }));
			}
		}
		const families = new Map<string, ReadonlyArray<FamilyMember>>();
		const parents = new Map<string, NonNullable<FlowCondition["parent"]>>();
		for (const { id } of listed) {
			if (families.has(id)) continue;
			const members = yield* family(store, id, journals);
			families.set(id, members);
			for (const member of members) {
				if (member.parent === undefined || parents.has(member.id)) continue;
				parents.set(member.id, {
					id: member.parent.id,
					...(member.parent.step === undefined
						? {}
						: { step: member.parent.step }),
				});
			}
		}
		const entities = new Map<string, NonNullable<FlowCondition["entity"]>>();
		const flows: Array<FlowCondition> = [];
		const made: Array<ReadonlyArray<string>> = [];
		for (const row of listed) {
			const { id } = row;
			const facts = journals.get(id) ?? [];
			const completed = laid(visible(facts)).filter(
				(fact) => fact.kind === "step_completed",
			);
			const read = firstRead(completed[0]);
			let entity: FlowCondition["entity"];
			if (read !== undefined) {
				entity = entities.get(read);
				if (entity === undefined) {
					entity = entityCell(
						read,
						journals.get(read) ?? (yield* store.load(read)),
					);
					entities.set(read, entity);
				}
			}
			const stages = completed.flatMap((fact) =>
				typeof fact.payload.step === "string" ? [fact.payload.step] : [],
			);
			const parent = parents.get(id);
			const cell: FlowCondition = {
				...cellOf(row, facts),
				...(entity === undefined ? {} : { entity }),
				...(stages.length === 0 ? {} : { stages }),
				...(parent === undefined ? {} : { parent }),
			};
			const members = families.get(id) ?? [];
			made.push([
				...new Set([
					id,
					...members.map((member) => member.id),
					...(read === undefined ? [] : [read]),
				]),
			]);
			if (members.length < 2) {
				flows.push(cell);
				continue;
			}
			const shown = members.map((member) => visible(member.facts));
			const costs = shown.map(costOf);
			const clamped = costs.reduce((sum, cost) => sum + (cost.clamped ?? 0), 0);
			flows.push({
				...cell,
				rolled: {
					credits: costOfSteps(shown.flatMap(costed)).credits,
					calls: costs.reduce((sum, cost) => sum + cost.calls, 0),
					unpriced: costs.reduce((sum, cost) => sum + cost.unpriced, 0),
					...(clamped > 0 ? { clamped } : {}),
				},
			});
		}
		return { flows, read: made };
	});

export const conditionsOf = (
	store: Store,
	ids: ReadonlyArray<string>,
): Effect.Effect<Array<FlowCondition>, StoreError> =>
	Effect.map(conditionsWith(store, ids), (cells) => cells.flows);

export const instancesOf = (
	store: PostgresStore,
	names: ReadonlyArray<string>,
): Effect.Effect<ReadonlyArray<string>, StoreError> =>
	store.sql<{ readonly id: string }>`
		SELECT id FROM instances WHERE flow = ANY(${[...names]})
		ORDER BY started_at, id`.pipe(
		Effect.mapError(storeError),
		Effect.map((rows) => rows.map((row) => row.id)),
	);

export const condition = (
	store: PostgresStore,
	names: ReadonlyArray<string>,
): Effect.Effect<Condition, StoreError> =>
	Effect.gen(function* () {
		const at = yield* store.clock;
		const rows = yield* store.sql<InstanceRow>`
			SELECT ${store.sql.literal(COLUMNS)} FROM instances
			WHERE flow = ANY(${[...names]}) ORDER BY started_at, id`.pipe(
			Effect.mapError(storeError),
		);
		const { flows } = yield* cellsOf(store, rows.map(readOf));
		return { at: new Date(at).toISOString(), flows };
	});

export interface FactVersionCount {
	readonly kind: string;
	readonly version: number;
	readonly count: number;
}

export const factVersions = (
	store: PostgresStore,
): Effect.Effect<ReadonlyArray<FactVersionCount>, StoreError> =>
	store.sql<FactVersionCount>`
		SELECT kind, version, count(*)::int AS count FROM facts
		GROUP BY kind, version ORDER BY kind, version`.pipe(
		Effect.map((rows) =>
			rows.map((row) => ({
				kind: row.kind,
				version: row.version,
				count: row.count,
			})),
		),
		Effect.mapError(storeError),
	);

type MissingKey = "input" | "output";

export const missingIn = (cost: unknown): ReadonlyArray<MissingKey> => {
	if (typeof cost !== "object" || cost === null || Array.isArray(cost)) {
		return [];
	}
	const clamped = (cost as { readonly clamped?: unknown }).clamped;
	if (
		typeof clamped !== "object" ||
		clamped === null ||
		Array.isArray(clamped)
	) {
		return [];
	}
	const counts = clamped as Readonly<Record<string, unknown>>;
	return (["input", "output"] as const).filter((key) => {
		const count = counts[key];
		return (
			count === null || (typeof count === "number" && !Number.isFinite(count))
		);
	});
};

export interface MissingCount {
	readonly flow: string;
	readonly step: string;
	readonly seq: number;
	readonly model: string;
	readonly answered: string;
	readonly missing: ReadonlyArray<MissingKey>;
	readonly answer?: string;
}

export const missingCountsOf = (
	facts: ReadonlyArray<Pick<Fact, "entityId" | "seq" | "kind" | "payload">>,
): ReadonlyArray<MissingCount> =>
	facts.flatMap((fact) => {
		if (!COSTED.has(fact.kind)) return [];
		const cost = fact.payload.cost;
		const missing = missingIn(cost);
		if (missing.length === 0) return [];
		const { model, answered } = cost as {
			readonly model?: unknown;
			readonly answered?: unknown;
		};
		const result = fact.payload.result;
		const answer =
			typeof result === "object" && result !== null
				? (result as { readonly type?: unknown }).type
				: undefined;
		return [
			{
				flow: fact.entityId,
				step: calledIn(fact.payload),
				seq: fact.seq,
				model: String(model),
				answered: String(answered),
				missing,
				...(typeof answer === "string" ? { answer } : {}),
			},
		];
	});

export const missingCounts = (
	store: PostgresStore,
): Effect.Effect<
	{ readonly calls: ReadonlyArray<MissingCount>; readonly count: number },
	StoreError
> =>
	store.sql<{
		readonly entity_id: string;
		readonly seq: number;
		readonly kind: string;
		readonly payload: Fact["payload"];
	}>`
		SELECT entity_id, seq, kind, payload FROM facts
		WHERE kind = ANY(${[...COSTED]}::text[])
			AND (payload #> '{cost,clamped,input}' = 'null'::jsonb
				OR payload #> '{cost,clamped,output}' = 'null'::jsonb)
		ORDER BY id`.pipe(
		Effect.map((rows) => {
			const calls = missingCountsOf(
				rows.map((row) => ({
					entityId: row.entity_id,
					seq: row.seq,
					kind: row.kind,
					payload: row.payload,
				})),
			);
			return { calls, count: calls.length };
		}),
		Effect.mapError(storeError),
	);

export const readCondition = (
	databaseUrl: string,
	names: ReadonlyArray<string>,
): Promise<Condition> =>
	Effect.runPromise(
		Effect.scoped(
			Effect.flatMap(postgresStore(databaseUrl), (store) =>
				condition(store, names),
			),
		).pipe(Effect.mapError((error) => new Error(describeFailure(error)))),
	);

export const readFactVersions = (
	databaseUrl: string,
): Promise<ReadonlyArray<FactVersionCount>> =>
	Effect.runPromise(
		Effect.scoped(
			Effect.flatMap(postgresStore(databaseUrl), factVersions),
		).pipe(Effect.mapError((error) => new Error(describeFailure(error)))),
	);
