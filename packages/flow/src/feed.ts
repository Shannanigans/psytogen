import type { PgClient } from "@effect/sql-pg";
import type { Scope } from "effect";
import { Clock, Duration, Effect, Latch, Option, Stream } from "effect";
import { NAMED_PAGE, SWEEP_INTERVAL, WAKE_GATHER } from "./constants.js";
import type { Fact, FactRow, PostgresStore } from "./store.js";
import { StaleWrite, StoreError, toFact } from "./store.js";

export interface FeedPosition {
	readonly tx: string;
	readonly id: string;
}

export const FEED_START: FeedPosition = Object.freeze({ tx: "0", id: "0" });

export interface Fed {
	readonly facts: ReadonlyArray<Fact>;
	readonly upTo: FeedPosition;
	readonly held: string | undefined;
}

export const FED = "fed";

export const feedOf = (name: string): string => `${name}/feed`;

const after = (a: FeedPosition, b: FeedPosition): boolean => {
	const [atx, btx] = [BigInt(a.tx), BigInt(b.tx)];
	return atx > btx || (atx === btx && BigInt(a.id) > BigInt(b.id));
};

interface Row extends Omit<FactRow, "entity_id"> {
	readonly horizon: string;
	readonly held: string | null;
	readonly entity_id: string | null;
	readonly tx: string;
	readonly id: string;
}

const elsewhere = (store: PostgresStore) =>
	Effect.gen(function* () {
		const open = yield* Effect.serviceOption(store.sql.transactionService);
		if (Option.isSome(open)) {
			return yield* Effect.die(
				new Error("the feed is read outside a transaction, never inside one"),
			);
		}
		const rows = yield* store.sql<{
			readonly xid: string;
		}>`SELECT x::text AS xid FROM pg_snapshot_xip(pg_current_snapshot()) AS x
			WHERE x::text::bigint % 4294967296 IN (SELECT backend_xid::text::bigint FROM pg_stat_activity
				WHERE backend_xid IS NOT NULL AND datname <> current_database())`;
		return rows.map((row) => row.xid);
	});

export const readFeed = (
	store: PostgresStore,
	from: FeedPosition,
	kinds: ReadonlyArray<string>,
): Effect.Effect<Fed, StoreError> =>
	Effect.flatMap(
		elsewhere(store),
		(passed) => store.sql<Row>`WITH s AS (SELECT pg_current_snapshot() AS snap,
			pg_snapshot_xmax(pg_current_snapshot())::text::bigint AS xmax),
		h AS (SELECT coalesce((SELECT min(x::text::bigint) FROM pg_snapshot_xip(s.snap) AS x
				WHERE x::text NOT IN (SELECT jsonb_array_elements_text(${JSON.stringify(passed)}::jsonb))), s.xmax) AS horizon,
			s.xmax FROM s),
		p AS (SELECT f.* FROM h, jsonb_array_elements_text(${JSON.stringify(kinds)}::jsonb) AS k(kind)
			CROSS JOIN LATERAL (SELECT entity_id, seq, kind, payload, recorded_at, version, tx, id
				FROM facts WHERE facts.kind = k.kind
				AND (facts.tx, facts.id) > (${from.tx}::bigint, ${from.id}::bigint)
				AND facts.tx < h.horizon
				ORDER BY facts.tx, facts.id LIMIT ${NAMED_PAGE}::int4) AS f
			ORDER BY f.tx, f.id LIMIT ${NAMED_PAGE}::int4)
		SELECT h.horizon::text AS horizon,
			CASE WHEN h.horizon < h.xmax THEN h.horizon::text END AS held, p.entity_id, p.seq, p.kind, p.payload, p.recorded_at,
			p.version, p.tx::text AS tx, p.id::text AS id
		FROM h LEFT JOIN p ON true ORDER BY p.tx, p.id`,
	).pipe(
		Effect.map((rows) => {
			const facts = rows.flatMap((row) =>
				row.entity_id === null
					? []
					: [toFact({ ...row, entity_id: row.entity_id })],
			);
			const last = rows[rows.length - 1];
			const upTo =
				facts.length === NAMED_PAGE && last !== undefined
					? { tx: last.tx, id: last.id }
					: { tx: rows[0]?.horizon ?? from.tx, id: "0" };
			return {
				facts,
				upTo: after(upTo, from) ? upTo : from,
				held: rows[0]?.held ?? undefined,
			};
		}),
		Effect.mapError((cause) => new StoreError({ cause })),
	);

export interface FeedReader {
	readonly name: string;
	readonly kinds: ReadonlyArray<string>;
	readonly from: "start" | "now";
	readonly take: (
		sql: PgClient.PgClient,
		facts: ReadonlyArray<Fact>,
	) => Effect.Effect<unknown, unknown>;
}

const fedOf = (
	store: PostgresStore,
	name: string,
): Effect.Effect<
	{ readonly highest: number; readonly at: FeedPosition | undefined },
	StoreError
> =>
	Effect.gen(function* () {
		const highest = yield* store.highest(feedOf(name));
		const [fact] = yield* store.load(feedOf(name), { after: highest - 1 });
		return {
			highest,
			at: fact?.payload.upTo as FeedPosition | undefined,
		};
	});

interface Reading {
	at: FeedPosition | undefined;
	since: number;
	held: string | undefined;
}

const record = (store: PostgresStore, name: string, reading: Reading) =>
	Effect.gen(function* () {
		const at = reading.at ?? FEED_START;
		const written = yield* store
			.append([
				{
					entityId: feedOf(name),
					facts: [{ type: FED, upTo: at }],
					after: yield* store.highest(feedOf(name)),
				},
			])
			.pipe(
				Effect.as(true),
				Effect.catchIf(
					(error): error is StaleWrite => error instanceof StaleWrite,
					() => Effect.succeed(false),
				),
			);
		if (written) {
			reading.since = 0;
			return;
		}
		const stored = (yield* fedOf(store, name)).at;
		if (stored !== undefined && after(stored, at)) reading.at = stored;
	});

const positionOf = (
	store: PostgresStore,
	reader: FeedReader,
): Effect.Effect<FeedPosition, StoreError> =>
	Effect.gen(function* () {
		const { highest, at } = yield* fedOf(store, reader.name);
		if (at !== undefined) return at;
		if (reader.from === "start") return FEED_START;
		const now = (yield* readFeed(store, FEED_START, [])).upTo;
		return yield* store
			.append([
				{
					entityId: feedOf(reader.name),
					facts: [{ type: FED, upTo: now }],
					after: highest,
				},
			])
			.pipe(
				Effect.as(now),
				Effect.catchIf(
					(error): error is StaleWrite => error instanceof StaleWrite,
					() => positionOf(store, reader),
				),
			);
	});

const feedPass = (
	store: PostgresStore,
	reader: FeedReader,
	reading: Reading,
): Effect.Effect<void, unknown> =>
	Effect.gen(function* () {
		if (reading.at === undefined) reading.at = yield* positionOf(store, reader);
		for (;;) {
			const page: Fed = yield* readFeed(
				store,
				reading.at ?? FEED_START,
				reader.kinds,
			);
			reading.held = page.held;
			if (page.facts.length > 0) yield* reader.take(store.sql, page.facts);
			reading.at = page.upTo;
			reading.since += page.facts.length;
			if (reading.since >= NAMED_PAGE)
				yield* record(store, reader.name, reading);
			if (page.facts.length < NAMED_PAGE) return;
		}
	});

export const runFeeder = (
	store: PostgresStore,
	readers: ReadonlyArray<FeedReader>,
	options?: { readonly interval?: Duration.Input | undefined },
): Effect.Effect<void, never, Scope.Scope> =>
	Effect.gen(function* () {
		const every = options?.interval ?? SWEEP_INTERVAL;
		let told: string | undefined;
		for (const reader of readers) {
			const arrived = yield* Latch.make();
			if (store.wakes !== undefined) {
				const heard = yield* store.wakes;
				yield* Effect.forkScoped(
					Stream.runForEach(heard, () =>
						Effect.sync(() => arrived.openUnsafe()),
					),
				);
			}
			const reading: Reading = { at: undefined, since: 0, held: undefined };
			let waiting: { readonly xid: string; readonly since: number } | undefined;
			yield* Effect.forkScoped(
				Effect.gen(function* () {
					for (;;) {
						arrived.closeUnsafe();
						const passed = yield* feedPass(store, reader, reading).pipe(
							Effect.as(true),
							Effect.catchCause(() => Effect.succeed(false)),
						);
						const now = yield* Clock.currentTimeMillis;
						if (reading.held !== waiting?.xid)
							waiting =
								reading.held === undefined
									? undefined
									: { xid: reading.held, since: now };
						else if (
							waiting !== undefined &&
							told !== waiting.xid &&
							now - waiting.since >= Duration.toMillis(every)
						) {
							told = waiting.xid;
							console.error(
								`feed: transaction ${BigInt(waiting.xid) % 2n ** 32n} of this database has held the feed ${((now - waiting.since) / 1000).toFixed(1)} s; facts committed after it are read when it ends`,
							);
						}
						if (!passed) yield* Effect.sleep(every);
						else if (
							(yield* Effect.timeoutOption(arrived.await, every))._tag ===
							"Some"
						)
							yield* Effect.sleep(WAKE_GATHER);
					}
				}),
			);
		}
	});
