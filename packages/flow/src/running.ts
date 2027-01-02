import { Data, Effect } from "effect";
import { COSTED, costed } from "./cost.js";
import { type Erasure, erasureOf } from "./erased.js";
import { INBOX_SUFFIX, inboxOf } from "./id.js";
import {
	COLUMNS,
	type Instance,
	type InstanceRead,
	type InstanceRow,
	readOf,
} from "./instances.js";
import { CORRECTED } from "./lifecycle.js";
import { PERSON_ERASED } from "./people.js";
import {
	DUE_LAST,
	ENDED_AT,
	ENDED_ORDER,
	ENDED_ROWS,
	HELD_REASON,
	HELD_ROWS,
	NEWEST_STARTED_FIRST,
	NOT_CLOSED,
	OPEN_ORDER,
	OPEN_ROWS,
	STARTED_ORDER,
	STARTED_VERSION,
} from "./schema.js";
import {
	ACTED,
	endedAs,
	FIRST_STATES,
	FLOW_ENDS,
	type FlowEnd,
	HOLD_REASONS,
	type HoldReason,
	INSTANCE_STATES,
	type InstanceState,
	OPEN_STATES,
	type OpenState,
} from "./states.js";
import {
	type Counted,
	countedTo,
	type Fact,
	type FactRow,
	limitProblem,
	type PostgresStore,
	type Store,
	StoreError,
	sqlOf,
	toFact,
} from "./store.js";

export interface StatePageQuery {
	readonly state?: OpenState | undefined;
	readonly flow?: string | undefined;
	readonly reason?: HoldReason | undefined;
	readonly before?: Pick<Instance, "id" | "state" | "due"> | undefined;
	readonly limit: number;
}

export interface EndedPageQuery {
	readonly state?: FlowEnd | undefined;
	readonly flow?: string | undefined;
	readonly before?: Pick<InstanceRead, "id" | "life"> | undefined;
	readonly limit: number;
}

export interface ComingUpQuery {
	readonly before?: Pick<Instance, "id" | "due"> | undefined;
	readonly limit: number;
}

export interface DueCountsQuery {
	readonly bounds: ReadonlyArray<Date>;
	readonly limit: number;
}

export interface ChildPageQuery {
	readonly parent: string;
	readonly before?: Pick<Instance, "id"> | undefined;
	readonly limit: number;
}

export interface ChildCount extends Counted {
	readonly completed: number;
}

export interface CompletedStep {
	readonly id: string;
	readonly seq: number;
	readonly kind: string;
	readonly step: string;
	readonly cost: unknown;
}

export interface CompletedSteps {
	readonly steps: ReadonlyArray<CompletedStep>;
	readonly more: boolean;
}

export interface FactsQuery {
	readonly before?: Pick<Fact, "entityId" | "seq"> | undefined;
	readonly limit: number;
}

export interface KindFactsQuery extends FactsQuery {
	readonly kind: string;
}

export interface InstanceFactsQuery extends FactsQuery {
	readonly id: string;
}

export interface HeldCounts {
	readonly reasons: Readonly<Record<HoldReason, Counted>>;
	readonly none: Counted;
}

export const FAMILY_MOST = 1_000;

export class FamilyTooLarge extends Data.TaggedError("FamilyTooLarge")<{
	readonly id: string;
}> {
	override get message(): string {
		return `familyFacts: ${this.id} and its children's segments are more than ${FAMILY_MOST} journals; next: read its facts and each child's by childPage and their ids`;
	}
}

const CHILD_KEY = STARTED_ORDER.map((column) => `child.${column}`).join(", ");

const FACT_COLUMNS =
	"f.entity_id, f.seq, f.kind, f.payload, f.recorded_at, f.version, f.erased_at";

export const storeError = (cause: unknown) => new StoreError({ cause });

export const paged = <A, E>(
	read: string,
	limit: number,
	run: Effect.Effect<A, E>,
): Effect.Effect<A, E> =>
	Effect.suspend(() => {
		const refused = limitProblem(read, limit);
		return refused === undefined ? run : Effect.die(refused);
	});

const KEY = OPEN_ORDER.join(", ");

const placeOf = (state: InstanceState): number => {
	const at = (FIRST_STATES as ReadonlyArray<InstanceState>).indexOf(state);
	return at === -1 ? FIRST_STATES.length : at;
};

interface After {
	readonly place: number;
	readonly due: Date | undefined;
	readonly id: string;
}

/** Unprepared: a prepared statement's generic plan reads a rare flow's page past every row of the others. */
const openPage = (
	store: PostgresStore,
	read: string,
	{
		states,
		flow,
		reason,
		due,
		place,
		after,
		limit,
	}: {
		readonly states: ReadonlyArray<InstanceState>;
		readonly flow?: string | undefined;
		readonly reason?: HoldReason | undefined;
		readonly due: boolean;
		readonly place: (state: InstanceState) => number;
		readonly after: After | undefined;
		readonly limit: number;
	},
): Effect.Effect<ReadonlyArray<InstanceRead>, StoreError> => {
	const { sql } = store;
	const key = sql.literal(KEY);
	const branches = states.flatMap((state) => {
		const at = place(state);
		if (after !== undefined && at < after.place) return [];
		const where = sql.and([
			sql.literal(`state = '${state}'::text`),
			...(flow === undefined ? [] : [sql`flow = ${flow}::text`]),
			...(reason === undefined
				? []
				: [sql`${sql.literal(HELD_REASON)} = ${reason}::text`]),
			...(due
				? [sql.literal(`${DUE_LAST} < 'infinity'::timestamp with time zone`)]
				: []),
			...(after !== undefined && at === after.place
				? [
						sql`(${key}) > (coalesce(${after.due ?? null}::timestamptz, 'infinity'::timestamptz), ${after.id}::text COLLATE "C")`,
					]
				: []),
		]);
		return [
			sql`(SELECT ${sql.literal(`${at} AS place, ${COLUMNS}`)} FROM instances WHERE ${where}
				ORDER BY ${key} LIMIT ${limit}::int8)`,
		];
	});
	if (branches.length === 0) {
		return paged(read, limit, Effect.succeed([]));
	}
	return paged(
		read,
		limit,
		sql<InstanceRow>`SELECT ${sql.literal(COLUMNS)} FROM (${sql.join(" UNION ALL ", false)(branches)}) AS page
			ORDER BY place, ${key} LIMIT ${limit}::int8`.unprepared.pipe(
			Effect.map((rows) => rows.map(readOf)),
			Effect.mapError(storeError),
		),
	);
};

export const statePage = (
	store: PostgresStore,
	{ state, flow, reason, before, limit }: StatePageQuery,
): Effect.Effect<ReadonlyArray<InstanceRead>, StoreError> => {
	if (reason !== undefined && !HOLD_REASONS.includes(reason)) {
		return Effect.die(
			new Error(
				`statePage: ${String(reason)} is no hold reason; next: give one of ${HOLD_REASONS.join(", ")}, or no reason`,
			),
		);
	}
	if (reason !== undefined && state !== undefined && state !== "held") {
		return Effect.die(
			new Error(
				`statePage: a reason narrows the held rows, and ${String(state)} is not held; next: give state held, or no state`,
			),
		);
	}
	if (state !== undefined && !OPEN_STATES.includes(state)) {
		return Effect.die(
			new Error(
				`statePage: ${String(state)} is no open state; next: give one of ${OPEN_STATES.join(", ")}, or read the ended rows by endedPage`,
			),
		);
	}
	return openPage(store, "statePage", {
		states: OPEN_STATES.filter((open) =>
			reason === undefined
				? state === undefined || open === state
				: open === "held",
		),
		flow,
		reason,
		due: false,
		place: placeOf,
		after:
			before === undefined
				? undefined
				: { place: placeOf(before.state), due: before.due, id: before.id },
		limit,
	});
};

const ENDED_KEY = ENDED_ORDER.map((column) => `${column} DESC`).join(", ");

const ofFlow = (sql: PostgresStore["sql"], flow: string) =>
	sql`flow = ANY(${[flow]}::text[])`;

const fromOutside = (sql: PostgresStore["sql"]) =>
	sql`payload ? ${ACTED.reason}::text`;

const notEnded = (read: string, state: unknown): Error =>
	new Error(
		`${read}: ${String(state)} is no ended state; next: give one of ${FLOW_ENDS.join(", ")}, or read the open rows by statePage`,
	);

export const endedPage = (
	store: PostgresStore,
	{ state, flow, before, limit }: EndedPageQuery,
): Effect.Effect<ReadonlyArray<InstanceRead>, StoreError> => {
	if (state !== undefined && endedAs(state) === undefined) {
		return Effect.die(notEnded("endedPage", state));
	}
	if (before !== undefined && before.life.state !== "ended") {
		return Effect.die(
			new Error(
				`endedPage: before ${JSON.stringify(before.id)} is ${before.life.state}, not over; next: give the last row of the page before, as endedPage read it`,
			),
		);
	}
	const { sql } = store;
	const key = sql.literal(ENDED_KEY);
	const branches = FLOW_ENDS.filter(
		(each) => state === undefined || each === state,
	).map((each) => {
		const where = sql.and([
			sql.literal(`state = '${each}'::text`),
			...(flow === undefined ? [] : [ofFlow(sql, flow)]),
			...(before?.life.state === "ended"
				? [
						sql`(${sql.literal(ENDED_ORDER.join(", "))}) < (to_jsonb(${before.life.end.recordedAt.getTime()}::int8), ${before.id}::text COLLATE "C")`,
					]
				: []),
		]);
		return sql`(SELECT ${sql.literal(COLUMNS)} FROM instances WHERE ${where}
			ORDER BY ${flow === undefined ? key : sql.literal(`flow DESC, ${ENDED_KEY}`)} LIMIT ${limit}::int8)`;
	});
	return paged(
		"endedPage",
		limit,
		sql<InstanceRow>`SELECT ${sql.literal(COLUMNS)} FROM (${sql.join(" UNION ALL ", false)(branches)}) AS page
			ORDER BY ${key} LIMIT ${limit}::int8`.pipe(
			Effect.map((page) => page.map(readOf)),
			Effect.mapError(storeError),
		),
	);
};

export const ENDED_COUNT_MOST = 10_000;

export const endedCount = (
	store: PostgresStore,
	{
		state,
		flow,
		limit,
	}: {
		readonly state: FlowEnd;
		readonly flow?: string | undefined;
		readonly limit: number;
	},
): Effect.Effect<Counted, StoreError> => {
	const end = endedAs(state);
	if (end === undefined) return Effect.die(notEnded("endedCount", state));
	if (limit > ENDED_COUNT_MOST) {
		return Effect.die(
			new Error(
				`endedCount: the limit ${String(limit)} is over ${ENDED_COUNT_MOST}, the most it counts; next: give at most ${ENDED_COUNT_MOST}`,
			),
		);
	}
	const { sql } = store;
	return paged(
		"endedCount",
		limit,
		sql<{
			readonly count: number;
		}>`SELECT count(*)::int4 AS count FROM (SELECT FROM instances
			WHERE ${sql.and([sql.literal(`state = '${end}'::text`), ...(flow === undefined ? [] : [ofFlow(sql, flow)])])} ORDER BY flow LIMIT ${limit + 1}::int8) AS counted`.pipe(
			Effect.map(([{ count } = { count: 0 }]) => countedTo(count, limit)),
			Effect.mapError(storeError),
		),
	);
};

export interface FlowCounts {
	readonly open: Readonly<Record<OpenState, Counted>>;
	readonly ended: Counted;
}

export interface FlowCountsPage {
	readonly every: FlowCounts;
	readonly flows: ReadonlyArray<FlowCounts & { readonly flow: string }>;
}

export interface FlowCountsQuery {
	readonly after?: string | undefined;
	readonly limit: number;
}

export const FLOWS_A_PAGE = 50;

export const FLOW_COUNT_MOST = 1_000;

export const flowCounts = (
	store: PostgresStore,
	{ after, limit }: FlowCountsQuery,
): Effect.Effect<FlowCountsPage, StoreError> => {
	if (limit > FLOW_COUNT_MOST) {
		return Effect.die(
			new Error(
				`flowCounts: the limit ${String(limit)} is over ${FLOW_COUNT_MOST}, the most it counts; next: give at most ${FLOW_COUNT_MOST}`,
			),
		);
	}
	const { sql } = store;
	const next = (from: ReturnType<typeof sql.literal> | undefined) =>
		sql`(SELECT min(next.flow) FROM unnest(${sql.literal(`ARRAY[${INSTANCE_STATES.map((state) => `'${state}'`).join(", ")}]::text[]`)}) AS s (state)
			CROSS JOIN LATERAL (SELECT flow FROM instances WHERE ${sql.and([
				sql.literal("state = s.state"),
				...(from === undefined ? [] : [sql`flow > ${from}`]),
			])} ORDER BY flow LIMIT 1) AS next)`;
	const counts = (ofPage: boolean) =>
		sql.join(
			", ",
			false,
		)(
			[
				...OPEN_STATES.map((state) => `state = '${state}'::text`),
				ENDED_ROWS,
			].map(
				(rows) =>
					sql`(SELECT count(*)::int4 FROM (SELECT FROM instances WHERE ${sql.and(
						[
							sql.literal(rows),
							...(ofPage ? [sql.literal("flow = ANY(ARRAY[page.flow])")] : []),
						],
					)} ORDER BY flow LIMIT (SELECT ${limit + 1}::int8)) AS counted)`,
			),
		);
	return paged(
		"flowCounts",
		limit,
		sql<{
			readonly flow: string | null;
			readonly counts: ReadonlyArray<number>;
		}>`WITH RECURSIVE page (flow, n) AS (
				SELECT ${next(after === undefined ? undefined : sql`${after}::text`)}, 1
				UNION ALL
				SELECT ${next(sql.literal("page.flow"))}, n + 1 FROM page WHERE flow IS NOT NULL AND n < ${FLOWS_A_PAGE}::int4
			)
			SELECT 0 AS n, NULL::text AS flow, ARRAY[${counts(false)}] AS counts
			UNION ALL
			SELECT n, flow, ARRAY[${counts(true)}] FROM page WHERE flow IS NOT NULL
			ORDER BY n`.pipe(
			Effect.map(([every, ...flows]) => {
				const countsOf = (counted: ReadonlyArray<number>): FlowCounts => ({
					open: Object.fromEntries(
						OPEN_STATES.map((state, k) => [
							state,
							countedTo(counted[k] ?? 0, limit),
						]),
					) as Record<OpenState, Counted>,
					ended: countedTo(counted[OPEN_STATES.length] ?? 0, limit),
				});
				return {
					every: countsOf(every?.counts ?? []),
					flows: flows.map((row) => ({
						flow: String(row.flow),
						...countsOf(row.counts),
					})),
				};
			}),
			Effect.mapError(storeError),
		),
	);
};

export const comingUp = (
	store: PostgresStore,
	{ before, limit }: ComingUpQuery,
): Effect.Effect<ReadonlyArray<InstanceRead>, StoreError> =>
	openPage(store, "comingUp", {
		states: OPEN_STATES,
		due: true,
		place: () => 0,
		after:
			before === undefined
				? undefined
				: { place: 0, due: before.due, id: before.id },
		limit,
	});

export const DUE_COUNT_MOST = 5_000;

export const dueCounts = (
	store: PostgresStore,
	{ bounds, limit }: DueCountsQuery,
): Effect.Effect<ReadonlyArray<Counted>, StoreError> => {
	const times = bounds.map((bound) => bound.getTime());
	if (
		!times.every((time, k) => time > (times[k - 1] ?? Number.NEGATIVE_INFINITY))
	) {
		return Effect.die(
			new Error(
				`dueCounts: the bounds ${bounds.map(String).join(", ")} are not each later than the one before; next: give them in order, none twice`,
			),
		);
	}
	const spans = bounds.length + 1;
	if (limit * spans > DUE_COUNT_MOST) {
		return Effect.die(
			new Error(
				`dueCounts: the limit ${String(limit)} times ${spans} spans is over ${DUE_COUNT_MOST}, the most it counts; next: give at most ${Math.floor(DUE_COUNT_MOST / spans)} a span, or fewer bounds`,
			),
		);
	}
	const at = bounds.map((bound) => bound.toISOString());
	const { sql } = store;
	return paged(
		"dueCounts",
		limit,
		sql<{
			readonly count: number;
		}>`SELECT (SELECT count(*)::int4 FROM (SELECT due FROM instances WHERE due >= span.lo
				ORDER BY due LIMIT ${limit + 1}::int8) AS first WHERE first.due < span.hi) AS count
			FROM unnest(${["-infinity", ...at]}::timestamptz[], ${[...at, "infinity"]}::timestamptz[]) AS span (lo, hi)
			ORDER BY span.lo`.unprepared.pipe(
			Effect.map((rows) => rows.map(({ count }) => countedTo(count, limit))),
			Effect.mapError(storeError),
		),
	);
};

const STARTED_KEY = STARTED_ORDER.join(", ");

export const childPage = (
	store: PostgresStore,
	{ parent, before, limit }: ChildPageQuery,
): Effect.Effect<ReadonlyArray<InstanceRead>, StoreError> => {
	const { sql } = store;
	const where = sql.and([
		sql`parent = ${parent}::text`,
		sql.literal(NOT_CLOSED),
		...(before === undefined
			? []
			: [
					sql`(${sql.literal(STARTED_KEY)}) < ((SELECT started_at FROM instances
						WHERE id = ${before.id}::text AND parent = ${parent}::text), ${before.id}::text COLLATE "C")`,
				]),
	]);
	return paged(
		"childPage",
		limit,
		sql<InstanceRow>`SELECT ${sql.literal(COLUMNS)} FROM instances WHERE ${where}
			ORDER BY ${sql.literal(NEWEST_STARTED_FIRST)} LIMIT ${limit}::int8`.pipe(
			Effect.map((page) => page.map(readOf)),
			Effect.mapError(storeError),
		),
	);
};

export const CHILD_COUNT_MOST = 10_000;

export const childCount = (
	store: PostgresStore,
	{ parent, limit }: { readonly parent: string; readonly limit: number },
): Effect.Effect<ChildCount, StoreError> => {
	if (limit > CHILD_COUNT_MOST) {
		return Effect.die(
			new Error(
				`childCount: the limit ${String(limit)} is over ${CHILD_COUNT_MOST}, the most it counts; next: give at most ${CHILD_COUNT_MOST}`,
			),
		);
	}
	const { sql } = store;
	return paged(
		"childCount",
		limit,
		sql<{
			readonly count: number;
			readonly completed: number;
		}>`SELECT count(*)::int4 AS count, (count(*) FILTER (WHERE state = 'completed'::text))::int4 AS completed
			FROM (SELECT state FROM instances WHERE parent = ${parent}::text AND ${sql.literal(NOT_CLOSED)}
				ORDER BY ${sql.literal(STARTED_KEY)} LIMIT ${limit + 1}::int8) AS counted`.pipe(
			Effect.map(([{ count, completed } = { count: 0, completed: 0 }]) => ({
				...countedTo(count, limit),
				completed: Math.min(completed, limit),
			})),
			Effect.mapError(storeError),
		),
	);
};

export const correctionsOf = (
	store: PostgresStore,
	calls: ReadonlyArray<{ readonly id: string; readonly seq: number }>,
): Effect.Effect<ReadonlyArray<Fact>, StoreError> =>
	store.sql<FactRow>`SELECT entity_id, seq, kind, payload, recorded_at, version, erased_at FROM facts AS f
			WHERE kind = ${CORRECTED}::text AND NOT payload ? 'from' AND entity_id = ANY(${[...new Set(calls.map(({ id }) => id))]}::text[])
			AND (entity_id, payload -> 'of') IN (SELECT id, to_jsonb(seq)
				FROM unnest(${calls.map(({ id }) => id)}::text[], ${calls.map(({ seq }) => seq)}::int4[]) AS call (id, seq))
			AND NOT EXISTS (SELECT FROM facts AS r WHERE r.kind = 'rewound'::text
				AND r.entity_id = f.entity_id AND r.seq > f.seq AND r.payload -> 'to' < to_jsonb(f.seq))
			ORDER BY entity_id, seq`.pipe(
		Effect.map((rows) => rows.map(toFact)),
		Effect.mapError(storeError),
	);

export const completedSteps = (
	store: PostgresStore,
	{
		ids,
		limit,
	}: { readonly ids: ReadonlyArray<string>; readonly limit: number },
): Effect.Effect<CompletedSteps, StoreError> => {
	const { sql } = store;
	return paged(
		"completedSteps",
		limit,
		sql<{
			readonly entity_id: string;
			readonly seq: number;
			readonly kind: string;
			readonly step: unknown;
			readonly cost: unknown;
		}>`SELECT entity_id, seq, kind, payload -> 'step' AS step, payload -> 'cost' AS cost FROM facts AS f
			WHERE kind = ANY(${[...COSTED]}::text[]) AND entity_id = ANY(${[...ids]}::text[])
			AND NOT EXISTS (SELECT FROM facts AS r WHERE r.kind = 'rewound'::text
				AND r.entity_id = f.entity_id AND r.seq > f.seq AND r.payload -> 'to' < to_jsonb(f.seq))
			ORDER BY kind, entity_id LIMIT ${limit + 1}::int8`.pipe(
			Effect.mapError(storeError),
			Effect.flatMap((rows) => {
				const steps = rows.slice(0, limit).map((row) => ({
					id: row.entity_id,
					seq: row.seq,
					kind: row.kind,
					step: String(row.step),
					cost: row.cost ?? undefined,
				}));
				return Effect.map(correctionsOf(store, steps), (corrections) => ({
					steps: steps.map((step) => {
						const { id: entityId, seq, kind, cost } = step;
						const payload = { type: kind, step: step.step, cost };
						const [call] = costed([
							{ entityId, seq, kind, payload },
							...corrections.filter((fact) => fact.entityId === entityId),
						]);
						return call === undefined ? step : { ...step, cost: call.cost };
					}),
					more: rows.length > limit,
				}));
			}),
		),
	);
};

export const latestFacts = (
	store: PostgresStore,
	{ before, limit }: FactsQuery,
): Effect.Effect<ReadonlyArray<Fact>, StoreError> => {
	const { sql } = store;
	const after =
		before === undefined
			? sql.literal("true")
			: sql`id < (SELECT id FROM facts WHERE entity_id = ${before.entityId}::text AND seq = ${before.seq}::int4)`;
	return paged(
		"latestFacts",
		limit,
		sql<FactRow>`SELECT entity_id, seq, kind, payload, recorded_at, version, erased_at FROM facts WHERE ${after}
			ORDER BY id DESC LIMIT ${limit}::int8`.pipe(
			Effect.map((page) => page.map(toFact)),
			Effect.mapError(storeError),
		),
	);
};

export const familyFacts = (
	store: PostgresStore,
	{ id, before, limit }: InstanceFactsQuery,
): Effect.Effect<ReadonlyArray<Fact>, StoreError | FamilyTooLarge> => {
	const { sql } = store;
	const below =
		before === undefined
			? sql.literal("true")
			: sql`f.id < (SELECT id FROM facts WHERE entity_id = ${before.entityId}::text AND seq = ${before.seq}::int4)`;
	return paged(
		"familyFacts",
		limit,
		sql<FactRow & { readonly journals: number }>`WITH segments (entity) AS (
				SELECT segment.id FROM instances AS child
					JOIN instances AS segment ON segment.thread = child.thread
				WHERE child.parent = ${id}::text AND ${sql.literal(`child.${NOT_CLOSED}`)}
				ORDER BY ${sql.literal(CHILD_KEY)} LIMIT ${FAMILY_MOST}::int8
			), sized (journals) AS (SELECT 1 + count(*)::int4 FROM segments),
			family (entity) AS (SELECT ${id}::text UNION SELECT entity FROM segments),
			heads AS (
				SELECT family.entity, newest.id FROM sized, family CROSS JOIN LATERAL (
					SELECT f.id FROM facts AS f WHERE f.entity_id = family.entity AND ${below}
					ORDER BY f.seq DESC LIMIT 1) AS newest
				WHERE sized.journals <= ${FAMILY_MOST}::int4
				ORDER BY newest.id DESC LIMIT ${limit}::int8
			)
			SELECT sized.journals, page.* FROM sized LEFT JOIN LATERAL (
				SELECT f.id AS at, ${sql.literal(FACT_COLUMNS)} FROM heads CROSS JOIN LATERAL (
					SELECT * FROM facts AS f WHERE f.entity_id = heads.entity AND ${below}
					ORDER BY f.seq DESC LIMIT ${limit}::int8) AS f
				ORDER BY f.id DESC LIMIT ${limit}::int8) AS page ON true
			ORDER BY page.at DESC`.pipe(
			Effect.mapError(storeError),
			Effect.flatMap((rows) =>
				(rows[0]?.journals ?? 0) > FAMILY_MOST
					? Effect.fail(new FamilyTooLarge({ id }))
					: Effect.succeed(
							rows.flatMap((row) =>
								row.entity_id === null ? [] : [toFact(row)],
							),
						),
			),
		),
	);
};

export const actsOn = (
	store: PostgresStore,
	{ id, before, limit }: InstanceFactsQuery,
): Effect.Effect<ReadonlyArray<Fact>, StoreError> => {
	const { sql } = store;
	if (before !== undefined && before.entityId !== id) {
		return paged("actsOn", limit, Effect.succeed([]));
	}
	const below =
		before === undefined ? sql.literal("true") : sql`seq < ${before.seq}::int4`;
	const newest = (kind: string, reasoned: boolean) =>
		sql`(SELECT * FROM facts WHERE kind = ${kind}::text AND entity_id = ${id}::text AND ${below}
			AND ${reasoned ? fromOutside(sql) : sql.literal("true")}
			ORDER BY seq DESC LIMIT ${limit}::int8)`;
	const [failed, closed] = ACTED.ended;
	return paged(
		"actsOn",
		limit,
		sql<FactRow>`SELECT ${sql.literal(FACT_COLUMNS)} FROM (
				${newest(ACTED.resumed, false)}
				UNION ALL ${newest(failed, true)}
				UNION ALL ${newest(closed, true)}
			) AS f ORDER BY f.seq DESC LIMIT ${limit}::int8`.pipe(
			Effect.map((page) => page.map(toFact)),
			Effect.mapError(storeError),
		),
	);
};

export interface OpenVersionCount {
	readonly flow: string;
	readonly version: string;
	readonly count: number;
}

export const openVersions = (
	store: PostgresStore,
): Effect.Effect<ReadonlyArray<OpenVersionCount>, StoreError> =>
	Effect.gen(function* () {
		const { sql } = store;
		const [column] = yield* sql`SELECT 1 FROM information_schema.columns
			WHERE table_schema = current_schema() AND table_name = 'instances' AND column_name = 'version'`;
		const version = sql.literal(
			column === undefined ? STARTED_VERSION : "version",
		);
		return yield* sql<OpenVersionCount>`
			SELECT flow, version, count(*)::int4 AS count
			FROM (SELECT flow, ${version} AS version FROM instances
				WHERE ${sql.literal(OPEN_ROWS)}) AS open
			GROUP BY flow, version ORDER BY flow, version`;
	}).pipe(
		Effect.map((rows) =>
			rows.map(({ flow, version, count }) => ({ flow, version, count })),
		),
		Effect.mapError(storeError),
	);

const holdsErasure = (stream: string): string =>
	`EXISTS (SELECT 1 FROM facts WHERE kind = '${PERSON_ERASED}'::text AND entity_id = ${stream})`;

const INBOX_OF_ROW = `instances.thread || '${INBOX_SUFFIX}'::text`;

const INSTANCE_ERASED_AT = `greatest(
	(SELECT max(erased_at) FROM facts WHERE entity_id = instances.id AND ${holdsErasure("instances.id")}),
	(SELECT max(erased_at) FROM facts WHERE entity_id = ${INBOX_OF_ROW} AND erased_at IS NOT NULL
		AND instances.${NOT_CLOSED} AND ${holdsErasure(INBOX_OF_ROW)}
		AND seq > coalesce((SELECT max((bound ->> 1)::int4) FROM jsonb_array_elements(instances.fold -> 'bounds') AS bound
			WHERE bound ->> 0 = facts.payload ->> 'name'), 0)))`;

export const FAILED_NAMED = 10;

export interface FailedVersion {
	readonly version: string;
	readonly count: number;
	readonly newest: ReadonlyArray<string>;
	readonly erased?: true;
}

export const failedVersions = (
	store: PostgresStore,
	{ flow, version }: { readonly flow: string; readonly version: string },
): Effect.Effect<ReadonlyArray<FailedVersion>, StoreError> => {
	const { sql } = store;
	const failed: FlowEnd = "failed";
	return sql<
		Omit<FailedVersion, "erased"> & { readonly erased: boolean }
	>`SELECT version, erased, count, array_agg(id ORDER BY nth) AS newest
			FROM (SELECT id, version, ${sql.literal(ENDED_AT)} AS at, erased, count(*) OVER (PARTITION BY version, erased)::int4 AS count,
				row_number() OVER (PARTITION BY version, erased ORDER BY ${sql.literal(ENDED_KEY)}) AS nth
				FROM (SELECT *, ${sql.literal(INSTANCE_ERASED_AT)} IS NOT NULL AS erased
					FROM instances WHERE ${sql.literal(`state = '${failed}'::text`)} AND ${ofFlow(sql, flow)} AND version <> ${version}::text) AS instances) AS ranked
			WHERE nth <= ${FAILED_NAMED}::int8 GROUP BY version, erased, count
			ORDER BY (array_agg(at ORDER BY nth))[1] DESC, (array_agg(id ORDER BY nth))[1] COLLATE "C" DESC`.pipe(
		Effect.map((found) =>
			found.map(({ version, count, newest, erased }) => ({
				version,
				count,
				newest,
				...(erased ? { erased } : {}),
			})),
		),
		Effect.mapError(storeError),
	);
};

export const HELD_COUNT_MOST = 1_000;

export const heldCounts = (
	store: PostgresStore,
	{
		flow,
		limit,
	}: { readonly flow?: string | undefined; readonly limit: number },
): Effect.Effect<HeldCounts, StoreError> => {
	if (limit > HELD_COUNT_MOST) {
		return Effect.die(
			new Error(
				`heldCounts: the limit ${String(limit)} is over ${HELD_COUNT_MOST}, the most it counts; next: give at most ${HELD_COUNT_MOST}`,
			),
		);
	}
	const { sql } = store;
	const counted = (reason: ReturnType<typeof sql.literal>) =>
		sql`(SELECT count(*)::int4 FROM (SELECT FROM instances
			WHERE ${sql.and([
				sql.literal(HELD_ROWS),
				reason,
				...(flow === undefined ? [] : [ofFlow(sql, flow)]),
			])} ORDER BY ${sql.literal(KEY)} LIMIT (SELECT ${limit + 1}::int8)) AS counted)`;
	return paged(
		"heldCounts",
		limit,
		sql<{
			readonly reason: HoldReason | null;
			readonly count: number;
		}>`SELECT r.reason, ${counted(sql.literal(`${HELD_REASON} = r.reason`))} AS count
			FROM unnest(${[...HOLD_REASONS]}::text[]) AS r (reason)
			UNION ALL
			SELECT NULL, ${counted(sql.literal(`${HELD_REASON} IS NULL`))}`.unprepared.pipe(
			Effect.map((rows) => {
				const of = (reason: HoldReason | null) =>
					countedTo(
						rows.find((row) => row.reason === reason)?.count ?? 0,
						limit,
					);
				return {
					reasons: Object.fromEntries(
						HOLD_REASONS.map((reason) => [reason, of(reason)]),
					) as Record<HoldReason, Counted>,
					none: of(null),
				};
			}),
			Effect.mapError(storeError),
		),
	);
};

export const latestOfKind = (
	store: PostgresStore,
	{ kind, before, limit }: KindFactsQuery,
): Effect.Effect<ReadonlyArray<Fact>, StoreError> => {
	const { sql } = store;
	const after =
		before === undefined
			? sql.literal("true")
			: sql`(tx, id) < (SELECT tx, id FROM facts WHERE entity_id = ${before.entityId}::text AND seq = ${before.seq}::int4)`;
	return paged(
		"latestOfKind",
		limit,
		sql<FactRow>`SELECT entity_id, seq, kind, payload, recorded_at, version, erased_at FROM facts
			WHERE kind = ${kind}::text AND ${after}
			ORDER BY tx DESC, id DESC LIMIT ${limit}::int8`.pipe(
			Effect.map((page) => page.map(toFact)),
			Effect.mapError(storeError),
		),
	);
};

export const erasuresOf = (
	store: Pick<PostgresStore, "sql">,
	ids: ReadonlyArray<string>,
): Effect.Effect<ReadonlyArray<Fact>, StoreError> => {
	if (ids.length === 0) return Effect.succeed([]);
	const { sql } = store;
	return sql<FactRow>`SELECT ${sql.literal(FACT_COLUMNS)} FROM facts AS f
		WHERE f.kind = ${PERSON_ERASED}::text AND ${sql.in("f.entity_id", ids)}
		ORDER BY f.entity_id, f.seq`.pipe(
		Effect.map((rows) => rows.map(toFact)),
		Effect.mapError(storeError),
	);
};

export const instanceErasure = (
	store: Store,
	id: string,
): Effect.Effect<Erasure | undefined, StoreError> =>
	Effect.gen(function* () {
		const sql = sqlOf(store);
		if (sql === undefined) return undefined;
		const [row] = yield* sql<{
			readonly erased: Date | null;
		}>`SELECT ${sql.literal(INSTANCE_ERASED_AT)} AS erased FROM instances WHERE id = ${id}::text`.pipe(
			Effect.mapError(storeError),
		);
		if (row === undefined || row.erased === null) return undefined;
		return erasureOf(
			{ erased: row.erased },
			yield* erasuresOf({ sql }, [id, inboxOf(id)]),
		);
	});
