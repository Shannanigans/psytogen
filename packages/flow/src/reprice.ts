import { Effect } from "effect";
import { missingIn } from "./condition.js";
import {
	type Call,
	COSTED,
	type Correction,
	costCorrected,
	costed,
	creditsIn,
	handedOn,
} from "./cost.js";
import { type FlowId, nextSegment, type PartyId } from "./id.js";
import { journalFact } from "./lifecycle.js";
import type { Bound } from "./model.js";
import { type Counts, priceOf, type Rate, tidyCredits } from "./rate.js";
import { correctionsOf } from "./running.js";
import { NOT_REWOUND, PRICED_AT } from "./schema.js";
import {
	type Fact,
	headOf,
	type NewFact,
	type PostgresStore,
	type StaleWrite,
	type Store,
	StoreError,
	visible,
	type Write,
} from "./store.js";

const PAGE = 100;

export interface CorrectOptions {
	readonly reason: string;
	readonly by?: PartyId | undefined;
	readonly byHand?: true | undefined;
	readonly over?: true | undefined;
}

const byHandOf = ({ corrected }: Call<Fact>): boolean =>
	corrected?.payload.byHand === true;

export const correctCosts = (
	store: Store,
	id: string,
	credits: ReadonlyMap<number, number>,
	{ reason, by, byHand, over }: CorrectOptions,
): Effect.Effect<number, StaleWrite | StoreError> =>
	Effect.gen(function* () {
		const journal = yield* store.load(id);
		const corrections = costed(visible(journal)).flatMap(
			(call): ReadonlyArray<Correction> => {
				const now = credits.get(call.fact.seq);
				const held = byHandOf(call);
				const stands =
					now === creditsIn(call.cost) && (byHand === undefined || held);
				return now === undefined ||
					stands ||
					(held && byHand === undefined && over === undefined)
					? []
					: [
							{
								of: call.fact.seq,
								step: call.step,
								credits: now,
								reason,
								...(by === undefined ? {} : { by }),
								...(byHand === undefined ? {} : { byHand }),
							},
						];
			},
		);
		if (corrections.length === 0) return 0;
		const writes: Array<Write> = [];
		const withLast = (
			facts: ReadonlyArray<Fact>,
			added: ReadonlyArray<NewFact>,
		) => {
			writes.push({
				entityId: String(facts[0]?.entityId),
				facts: added,
				after: headOf(facts),
			});
			return [
				...visible(facts),
				...added.map(
					(payload, i): Fact => ({
						entityId: id,
						seq: headOf(facts) + 1 + i,
						kind: payload.type,
						payload,
						recordedAt: new Date(0),
						version: 1,
					}),
				),
			].map(journalFact);
		};
		let was = visible(journal).map(journalFact);
		let now = withLast(journal, corrections.map(costCorrected));
		let from = id;
		for (;;) {
			const next = nextSegment(from as FlowId);
			const held = yield* store.load(next);
			const later = visible(held).map(journalFact);
			const handed = handedOn(later, was, now);
			if (handed === undefined) break;
			was = later;
			now = withLast(
				held,
				corrections.map((each) => costCorrected({ ...each, from: id, handed })),
			);
			from = next;
		}
		yield* store.append(writes);
		return corrections.length;
	}).pipe(
		Effect.retry({ while: (error) => error._tag === "StaleWrite", times: 10 }),
	);

export type RateOf<E = never> = (
	bound: Bound,
) => Effect.Effect<Rate | undefined, E>;

export interface RepriceOptions<E = never> {
	readonly rateOf: RateOf<E>;
	readonly ids?: ReadonlyArray<string> | undefined;
	readonly since?: Date | undefined;
	readonly until?: Date | undefined;
	readonly model?: string | undefined;
	readonly adapter?: string | undefined;
	readonly apply?: string | undefined;
	readonly by?: PartyId | undefined;
	readonly wrote?: ((corrections: number) => void) | undefined;
	readonly page?: number | undefined;
}

export type Unmoved = "unbound" | "uncounted" | "unpriced" | "byHand";

export interface Reprice {
	readonly id: string;
	readonly seq: number;
	readonly step: string;
	readonly at: Date;
	readonly bound?: Bound | undefined;
	readonly was: number | undefined;
	readonly found: { readonly now: number } | { readonly not: Unmoved };
}

export interface Repriced {
	readonly read: number;
	readonly was: number;
	readonly now: number;
	readonly corrected: number;
}

const readAs = ({ fact, step, cost }: Call<Fact>) => ({
	id: fact.entityId,
	seq: fact.seq,
	step,
	at: new Date(typeof cost.at === "string" ? cost.at : fact.recordedAt),
	bound: cost.bound as Bound | undefined,
	was: creditsIn(cost),
});

const pricedAgain = <E>(
	call: Call<Fact>,
	rateOf: RateOf<E>,
	over = false,
): Effect.Effect<Reprice, E> =>
	Effect.gen(function* () {
		const read = readAs(call);
		const { bound, at } = read;
		const left = (not: Unmoved): Reprice => ({ ...read, found: { not } });
		if (byHandOf(call) && !over) return left("byHand");
		if (bound === undefined) return left("unbound");
		if (missingIn(call.cost).length > 0) return left("uncounted");
		const rate = yield* rateOf(bound);
		const now =
			rate === undefined
				? undefined
				: priceOf(call.cost as unknown as Counts, rate, at);
		return now === undefined ? left("unpriced") : { ...read, found: { now } };
	});

export const repriceCall = <E = never>(
	store: Store,
	{ id, seq }: { readonly id: string; readonly seq: number },
	price: { readonly credits: number } | { readonly rateOf: RateOf<E> },
	apply?: string,
	by?: PartyId,
): Effect.Effect<
	(Reprice & { readonly corrected: number }) | undefined,
	StaleWrite | StoreError | E
> =>
	Effect.gen(function* () {
		const call = costed(visible(yield* store.load(id))).find(
			({ fact }) => fact.seq === seq,
		);
		if (call === undefined) return undefined;
		const byHand = "credits" in price;
		const again: Reprice = byHand
			? { ...readAs(call), found: { now: price.credits } }
			: yield* pricedAgain(call, price.rateOf, true);
		const corrected =
			apply === undefined || !("now" in again.found)
				? 0
				: yield* correctCosts(store, id, new Map([[seq, again.found.now]]), {
						reason: apply,
						by,
						...(byHand ? { byHand } : { over: true }),
					});
		return { ...again, corrected };
	});

interface CallRow {
	readonly entity_id: string;
	readonly seq: number;
	readonly step: string;
	readonly cost: object;
	readonly recorded_at: Date;
	readonly tx: string;
	readonly id: string;
}

export const reprice = <E, R>(
	store: PostgresStore,
	options: RepriceOptions<E>,
	each: (call: Reprice) => Effect.Effect<void, E, R>,
): Effect.Effect<Repriced, StaleWrite | StoreError | E, R> =>
	Effect.gen(function* () {
		const { sql } = store;
		const { ids, since, until, model, adapter, page = PAGE } = options;
		const at = sql.literal(PRICED_AT);
		const chosen = sql.and([
			sql`jsonb_typeof(payload -> 'cost') = 'object'::text`,
			sql.literal(NOT_REWOUND),
			...(ids === undefined ? [] : [sql`entity_id = ANY(${[...ids]}::text[])`]),
			...(since === undefined
				? []
				: [sql`${at} >= ${since.toISOString()}::timestamptz`]),
			...(until === undefined
				? []
				: [sql`${at} < ${until.toISOString()}::timestamptz`]),
			...(model === undefined
				? []
				: [
						sql`coalesce(payload #>> '{cost,bound,model}', payload #>> '{cost,answered}') = ${model}::text`,
					]),
			...(adapter === undefined
				? []
				: [sql`payload #>> '{cost,bound,adapter}' = ${adapter}::text`]),
		]);
		let read = 0;
		let was = 0;
		let now = 0;
		let corrected = 0;
		for (const kind of COSTED) {
			let after = { tx: "0", id: "0" };
			for (;;) {
				const rows =
					yield* sql<CallRow>`SELECT entity_id, seq, coalesce(payload ->> 'step', payload ->> 'service') AS step, payload -> 'cost' AS cost, recorded_at, f.tx::text AS tx, f.id::text AS id FROM facts AS f
					WHERE kind = ${kind}::text AND (f.tx, f.id) > (${after.tx}::bigint, ${after.id}::bigint) AND ${chosen}
					ORDER BY f.tx, f.id LIMIT ${page}::int4`.pipe(
						Effect.mapError((cause) => new StoreError({ cause })),
					);
				const calls = rows.map(
					({ entity_id: entityId, seq, step, cost, recorded_at }): Fact => ({
						entityId,
						seq,
						kind,
						payload: { type: kind, step, cost },
						recordedAt: recorded_at,
						version: 1,
					}),
				);
				const corrections = yield* correctionsOf(
					store,
					calls.map(({ entityId: id, seq }) => ({ id, seq })),
				);
				for (const [id, own] of Map.groupBy(calls, (call) => call.entityId)) {
					const wrong = new Map<number, number>();
					for (const call of costed([
						...own,
						...corrections.filter(({ entityId }) => entityId === id),
					])) {
						const again = yield* pricedAgain(call, options.rateOf);
						const figure =
							"now" in again.found ? again.found.now : (again.was ?? 0);
						read += 1;
						was += again.was ?? 0;
						now += figure;
						if ("now" in again.found) {
							if (figure === again.was) continue;
							wrong.set(again.seq, figure);
						}
						yield* each(again);
					}
					if (options.apply !== undefined && wrong.size > 0) {
						corrected += yield* correctCosts(store, id, wrong, {
							reason: options.apply,
							by: options.by,
						});
						options.wrote?.(corrected);
					}
				}
				const last = rows.at(-1);
				if (last === undefined || rows.length < page) break;
				after = last;
			}
		}
		return {
			read,
			was: tidyCredits(was),
			now: tidyCredits(now),
			corrected,
		};
	});
