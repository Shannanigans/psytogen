import type { PgClient } from "@effect/sql-pg";
import { Effect } from "effect";
import { MESSAGE_WAIT } from "./constants.js";
import { currentSegment } from "./flow.js";
import {
	addressedTo,
	agentAt,
	inboxOf,
	isSignalTo,
	type PartyId,
	partyIn,
	segmentOf,
	userOf,
} from "./id.js";
import type { PostgresStore, Store, Write } from "./store.js";
import { StoreError, sqlOf } from "./store.js";
import { endedWithin } from "./transaction.js";

/** Taken with a second key: the one-key space holds the locks flows are run under. */
export const STARTS_LOCK = 0x73746172;

export interface StartsADay {
	readonly mostOf: (flow: string) => number | undefined;
	readonly over: (flow: string, count: number, most: number) => unknown;
	readonly sentOver: (
		agent: string,
		flow: string,
		count: number,
		most: number,
	) => unknown;
}

export const startsAndSignalsIn = (writes: ReadonlyArray<Write>) => {
	const starts: { readonly flow: string; readonly by: PartyId | undefined }[] =
		[];
	const signals: (PartyId | undefined)[] = [];
	const messages: { readonly agent: string; readonly by: string }[] = [];
	for (const write of writes) {
		for (const fact of write.facts) {
			if (fact.type === "flow_started") {
				if (
					typeof fact.parent !== "string" &&
					segmentOf(write.entityId).n === 1
				) {
					starts.push({ flow: String(fact.flow), by: partyIn(fact.by) });
				}
			} else if (fact.type === "message_received") {
				signals.push(partyIn(fact.from));
				const to = addressedTo({ entityId: write.entityId, kind: fact.type });
				if (
					to !== undefined &&
					agentAt(to) === to &&
					!isSignalTo(to, String(fact.name)) &&
					userOf(fact.from) !== undefined
				) {
					messages.push({ agent: to, by: String(fact.from) });
				}
			}
		}
	}
	return { starts, signals, messages };
};

const startedOn = (
	sql: PgClient.PgClient,
	flow: string,
	by: string,
): Effect.Effect<number, StoreError> =>
	sql<{ readonly n: number }>`
		SELECT count(*)::int4 AS n FROM instances
		WHERE by = ${by}::text AND flow = ${flow}::text
		AND segment = 1 AND parent IS NULL
		AND started_at > clock_timestamp() - interval '1 day'`.pipe(
		Effect.map((rows) => Number(rows[0]?.n ?? 0)),
		Effect.mapError((cause) => new StoreError({ cause })),
	);

/** The name is a literal, never a parameter, or the planner cannot match the condition of `facts_message_from`. */
const sentOn = (
	sql: PgClient.PgClient,
	agent: string,
	by: string,
): Effect.Effect<number, StoreError> =>
	sql<{ readonly n: number }>`
		SELECT count(*)::int4 AS n FROM facts
		WHERE entity_id = ${inboxOf(agent)}::text
		AND kind = 'message_received'
		AND payload ->> 'from' = ${by}::text
		AND recorded_at > now() - interval '1 day'
		AND payload ->> 'name' = ${sql.literal(`'${MESSAGE_WAIT}'`)}`.pipe(
		Effect.map((rows) => Number(rows[0]?.n ?? 0)),
		Effect.mapError((cause) => new StoreError({ cause })),
	);

const runningAt = (
	store: Pick<Store, "current" | "instance">,
	agent: string,
): Effect.Effect<string | undefined, StoreError> =>
	Effect.gen(function* () {
		const segment = yield* currentSegment(store, agent);
		return (yield* store.instance(segment))?.flow;
	});

export const startedInTheLastDay = (
	store: PostgresStore,
	flow: string,
	by: PartyId,
): Effect.Effect<number, StoreError> => startedOn(store.sql, flow, by);

export const capStarts = <S extends Store>(store: S, caps: StartsADay): S => {
	const append: Store["append"] = (writes, options) =>
		Effect.suspend(() => {
			const days = new Map<
				string,
				{ flow: string; by: string; most: number }
			>();
			const { starts, messages } = startsAndSignalsIn(writes);
			for (const { flow, by } of starts) {
				const most = caps.mostOf(flow);
				if (most === undefined || by === undefined) continue;
				days.set(`${flow}:${by}`, { flow, by, most });
			}
			const sent = new Map<string, { agent: string; by: string; n: number }>();
			for (const { agent, by } of messages) {
				const key = `${agent}/${by}`;
				const n = (sent.get(key)?.n ?? 0) + 1;
				sent.set(key, { agent, by, n });
			}
			const sql = sqlOf(store);
			if ((days.size === 0 && sent.size === 0) || sql === undefined) {
				return store.append(writes, options);
			}
			const each = [...days.entries()]
				.sort(([a], [b]) => (a < b ? -1 : 1))
				.map(([key, day]) => ({ ...day, key }));
			const senders = [...sent.entries()]
				.sort(([a], [b]) => (a < b ? -1 : 1))
				.map(([key, sender]) => ({ ...sender, key }));
			return endedWithin(
				sql.withTransaction(
					Effect.gen(function* () {
						const before: Array<number> = [];
						for (const day of each) {
							yield* sql`SELECT pg_advisory_xact_lock(${STARTS_LOCK}::int4, hashtext(${day.key}))`;
							before.push(yield* startedOn(sql, day.flow, day.by));
						}
						for (const sender of senders) {
							const flow = yield* runningAt(store, sender.agent);
							const most = flow === undefined ? undefined : caps.mostOf(flow);
							if (flow === undefined || most === undefined) continue;
							yield* sql`SELECT pg_advisory_xact_lock(${STARTS_LOCK}::int4, hashtext(${sender.key}))`;
							const count = yield* sentOn(sql, sender.agent, sender.by);
							if (count + sender.n - 1 >= most) {
								return yield* Effect.die(
									caps.sentOver(sender.agent, flow, count, most),
								);
							}
						}
						const written = yield* store.append(writes, options);
						for (const [index, day] of each.entries()) {
							const count = before[index] ?? 0;
							const after = yield* startedOn(sql, day.flow, day.by);
							if (after > count && after - 1 >= day.most) {
								return yield* Effect.die(caps.over(day.flow, count, day.most));
							}
						}
						return written;
					}),
				),
				options?.within,
			).pipe(
				Effect.catchTag("SqlError", (cause) =>
					Effect.fail(new StoreError({ cause })),
				),
			);
		});
	return { ...store, append };
};
