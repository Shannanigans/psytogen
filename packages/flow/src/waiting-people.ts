import { Effect } from "effect";
import { EVERY, MESSAGE_WAIT, RENEW_WAIT, RETRY } from "./constants.js";
import type { WaitAnswer } from "./door.js";
import { userOf } from "./id.js";
import {
	COLUMNS,
	type InstanceRead,
	type InstanceRow,
	readOf,
} from "./instances.js";
import { holdReasonOf, stepAt, waitOf } from "./lifecycle.js";
import {
	type OpenRequest,
	openRequestOf,
	REQUEST_WAIT,
	WAITING_MOST,
} from "./request.js";
import { answeredBySignal, isWaitAnswer } from "./rule.js";
import { paged, storeError } from "./running.js";
import type { HoldReason, OpenState } from "./states.js";
import {
	type PostgresStore,
	requestsOpened,
	type StoreError,
} from "./store.js";

export interface WaitingFlow {
	readonly name: string;
	readonly waits?:
		| Readonly<Record<string, { readonly answer: string }>>
		| undefined;
}

interface Waits {
	readonly id: string;
	readonly flow: string | undefined;
	readonly since: Date;
	readonly may: ReadonlyArray<string> | undefined;
}

export type PeopleWait =
	| (Waits & { readonly kind: "request" } & Pick<
				OpenRequest,
				"request" | "call" | "for" | "why"
			>)
	| (Waits & {
			readonly kind: "wait" | "guard";
			readonly wait: string;
			readonly reason: string | undefined;
			readonly until: Date | undefined;
	  })
	| (Waits & {
			readonly kind: "held";
			readonly reason: HoldReason | undefined;
			readonly step: string | undefined;
	  });

export interface PeopleWaitsPlace {
	readonly request: string;
	readonly instance: { readonly since: Date; readonly id: string };
}

export interface PeopleWaitsQuery {
	readonly flows: ReadonlyArray<WaitingFlow>;
	readonly before?: PeopleWaitsPlace | undefined;
	readonly limit: number;
}

export interface PeopleWaits {
	readonly waits: ReadonlyArray<PeopleWait>;
	readonly next: PeopleWaitsPlace | undefined;
}

const TOLD: ReadonlyArray<string> = [
	MESSAGE_WAIT,
	EVERY,
	REQUEST_WAIT,
	RENEW_WAIT,
];

const HELD = "held" satisfies OpenState;

const WAITING = "waiting" satisfies OpenState;

const OPENED = `CASE state WHEN '${HELD}'::text THEN fold #> '{now,hold}'::text[] ELSE fold #> '{waits,-1}'::text[] END`;

type Answers = ReadonlyMap<string, ReadonlyMap<string, WaitAnswer>>;

const answersOf = (flows: ReadonlyArray<WaitingFlow>): Answers =>
	new Map(
		flows.map(({ name, waits = {} }) => [
			name,
			new Map(
				Object.entries(waits).flatMap(([wait, { answer }]) =>
					isWaitAnswer(answer) ? [[wait, answer as WaitAnswer] as const] : [],
				),
			),
		]),
	);

const addressesIn = (
	answer: WaitAnswer,
	by: string | undefined,
): ReadonlyArray<string> =>
	!answeredBySignal(answer)
		? []
		: answer !== "starter"
			? [answer]
			: by !== undefined && userOf(by) !== undefined
				? [by]
				: [];

interface WaitRow extends InstanceRow {
	readonly reason: string | null;
}

const waitIn = (
	row: InstanceRead,
	reason: string | null,
	answers: Answers,
): PeopleWait | undefined => {
	const { id, flow, by, life } = row;
	const listed = answers.get(flow);
	if (life.state === "held") {
		const answer = listed?.get(RETRY);
		return {
			kind: "held",
			id,
			flow,
			since: life.hold.recordedAt,
			may:
				listed === undefined
					? undefined
					: answer === undefined
						? []
						: addressesIn(answer, by),
			reason: holdReasonOf(life.hold),
			step: stepAt(life),
		};
	}
	if (life.state !== "waiting") return undefined;
	const { name, kind, until } = waitOf(life.wait);
	const answer = listed?.get(name);
	return {
		kind: kind === "guard" ? "guard" : "wait",
		id,
		flow,
		since: life.wait.recordedAt,
		may: answer === undefined ? undefined : addressesIn(answer, by),
		wait: name,
		reason: reason ?? undefined,
		until: until === undefined ? undefined : new Date(until),
	};
};

const instancesWaiting = (
	{ sql }: PostgresStore,
	answers: Answers,
	before: PeopleWaitsPlace["instance"] | undefined,
	limit: number,
): Effect.Effect<ReadonlyArray<PeopleWait>, StoreError> => {
	const rules = [...answers].flatMap(([flow, waits]) =>
		[...waits].map(([wait, answer]) => ({
			flow,
			wait,
			told: !answeredBySignal(answer),
		})),
	);
	return sql<WaitRow>`WITH asked AS (
			SELECT ${sql.literal(`${COLUMNS}, (${OPENED} ->> 'at')::int8 AS since, (${OPENED} ->> 'seq')::int4 AS seq, ${OPENED} #>> '{payload,name}'::text[] AS wait`)}
			FROM instances WHERE ${sql.literal(`state = '${HELD}'::text OR (state = '${WAITING}'::text AND fold #>> '{waits,-1,payload,kind}'::text[] = ANY (ARRAY['signal'::text, 'guard'::text]))`)}
		), page AS (
			SELECT asked.* FROM asked
			LEFT JOIN unnest(${rules.map(({ flow }) => flow)}::text[], ${rules.map(({ wait }) => wait)}::text[], ${rules.map(({ told }) => told)}::bool[]) AS rule (flow, wait, told)
				ON rule.flow = asked.flow AND rule.wait = asked.wait
			WHERE (state = ${HELD}::text OR NOT coalesce(rule.told, asked.wait = ANY(${[...TOLD]}::text[])))
			AND ${
				before === undefined
					? sql.literal("true")
					: sql`(since, id COLLATE "C") < (${before.since.getTime()}::int8, ${before.id}::text)`
			}
			ORDER BY since DESC, id COLLATE "C" DESC LIMIT ${limit}::int8
		)
		SELECT page.*, f.payload ->> 'reason' AS reason FROM page
		LEFT JOIN facts AS f ON f.entity_id = page.id AND f.seq = page.seq
		ORDER BY page.since DESC, page.id COLLATE "C" DESC`.unprepared.pipe(
		Effect.map((rows) =>
			rows.flatMap((row) => waitIn(readOf(row), row.reason, answers) ?? []),
		),
		Effect.mapError(storeError),
	);
};

const requestsWaiting = (
	store: PostgresStore,
	before: string | undefined,
	limit: number,
): Effect.Effect<
	ReadonlyArray<{
		readonly opened: string;
		readonly open: PeopleWait | undefined;
		readonly since: Date;
	}>,
	StoreError
> =>
	Effect.gen(function* () {
		const { sql } = store;
		const read = yield* requestsOpened(
			sql,
			before === undefined
				? sql`open_requests`
				: sql`open_requests WHERE opened < ${before}::bigint`,
			limit,
		);
		const listed = read.map(({ request, opened, facts }) => ({
			request,
			opened,
			since: facts[0]?.recordedAt ?? new Date(0),
			open: openRequestOf(request, facts),
		}));
		const ids = listed.flatMap(({ open }) => open?.flow ?? []);
		const names = new Map(
			(ids.length === 0 ? [] : yield* store.rows([...new Set(ids)])).map(
				(row) => [row.id, row.flow],
			),
		);
		return listed.map(({ request, opened, since, open }) => ({
			opened,
			since,
			open:
				open === undefined
					? undefined
					: {
							kind: "request" as const,
							id: open.flow,
							flow: names.get(open.flow),
							since,
							may: open.may,
							request,
							call: open.call,
							for: open.for,
							why: open.why,
						},
		}));
	});

const requestPlace = (
	read: ReadonlyArray<{ readonly opened: string }>,
	taken: number,
	before: string | undefined,
): string => {
	const last = read[taken - 1];
	const first = read[taken];
	return (
		last?.opened ??
		before ??
		(first === undefined ? "0" : String(BigInt(first.opened) + 1n))
	);
};

const instancePlace = (
	read: ReadonlyArray<Pick<PeopleWait, "id" | "since">>,
	taken: number,
	before: PeopleWaitsPlace["instance"] | undefined,
): PeopleWaitsPlace["instance"] => {
	const last = read[taken - 1];
	const first = read[taken];
	return last !== undefined
		? { since: last.since, id: last.id }
		: (before ?? {
				since: new Date(first === undefined ? 0 : first.since.getTime() + 1),
				id: "",
			});
};

export const waitingForPeople = (
	store: PostgresStore,
	{ flows, before, limit }: PeopleWaitsQuery,
): Effect.Effect<PeopleWaits, StoreError> => {
	if (limit > WAITING_MOST) {
		return Effect.die(
			new Error(
				`waitingForPeople: the limit ${String(limit)} is over ${WAITING_MOST}, the most of a page; next: give at most ${WAITING_MOST}, and go on from next`,
			),
		);
	}
	return paged(
		"waitingForPeople",
		limit,
		Effect.gen(function* () {
			const requests = yield* requestsWaiting(
				store,
				before?.request,
				limit + 1,
			);
			const instances = yield* instancesWaiting(
				store,
				answersOf(flows),
				before?.instance,
				limit + 1,
			);
			const waits: Array<PeopleWait> = [];
			let r = 0;
			let i = 0;
			while (r + i < limit) {
				const request = requests[r];
				const instance = instances[i];
				if (
					request !== undefined &&
					(instance === undefined || request.since >= instance.since)
				) {
					if (request.open !== undefined) waits.push(request.open);
					r += 1;
				} else if (instance !== undefined) {
					waits.push(instance);
					i += 1;
				} else break;
			}
			return {
				waits,
				next:
					r + i === requests.length + instances.length
						? undefined
						: {
								request: requestPlace(requests, r, before?.request),
								instance: instancePlace(instances, i, before?.instance),
							},
			};
		}),
	);
};
