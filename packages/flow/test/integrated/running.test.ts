import { isDeepStrictEqual } from "node:util";
import { Cause, Effect, Exit, Schema } from "effect";
import pg from "pg";
import { expect, test } from "vitest";
import { conditionsOf } from "../../src/condition.js";
import { startOf } from "../../src/flow.js";
import { childOf } from "../../src/id.js";
import type { Instance, InstanceRead } from "../../src/instances.js";
import { holdReasonOf, isAct } from "../../src/lifecycle.js";
import {
	actsOn,
	CHILD_COUNT_MOST,
	childCount,
	childPage,
	comingUp,
	completedSteps,
	DUE_COUNT_MOST,
	dueCounts,
	ENDED_COUNT_MOST,
	endedCount,
	endedPage,
	FAILED_NAMED,
	FAMILY_MOST,
	FamilyTooLarge,
	FLOW_COUNT_MOST,
	FLOWS_A_PAGE,
	type FlowCounts,
	failedVersions,
	familyFacts,
	flowCounts,
	HELD_COUNT_MOST,
	heldCounts,
	latestFacts,
	latestOfKind,
	openVersions,
	statePage,
} from "../../src/running.js";
import {
	FIRST_STATES,
	FLOW_ENDS,
	type FlowEnd,
	HOLD_REASONS,
	type HoldReason,
	INSTANCE_STATES,
	type InstanceState,
	OPEN_STATES,
	type OpenState,
} from "../../src/states.js";
import {
	type Fact,
	type PostgresStore,
	postgresStore,
	visible,
} from "../../src/store.js";
import { costOfSteps } from "../../src/tool.js";
import { withTestDatabase } from "../database.ts";
import { startedUnder } from "../fixtures/children.ts";
import { FLOW, history, seeded } from "../fixtures/histories.ts";

const HISTORIES = 40;
const LENGTH = 30;
const PAGE = 3;
const WHOLE = 100_000;
const DUE_ROWS = 20_000;

const equal = (got: unknown, want: unknown, at: string): void => {
	if (!isDeepStrictEqual(got, want)) expect(got, at).toEqual(want);
};

type Key = Pick<Instance, "id" | "state" | "due">;
type Ended = Pick<InstanceRead, "id" | "life">;

const bytes = (a: string, b: string) =>
	Buffer.compare(Buffer.from(a), Buffer.from(b));
const dueOf = (row: Key) => row.due?.getTime() ?? Number.POSITIVE_INFINITY;
const rank = (state: InstanceState) => {
	const at = (FIRST_STATES as ReadonlyArray<InstanceState>).indexOf(state);
	return at === -1 ? FIRST_STATES.length : at;
};
const needsYouFirst = (a: Key, b: Key) =>
	rank(a.state) - rank(b.state) || dueOf(a) - dueOf(b) || bytes(a.id, b.id);
const byDue = (a: Key, b: Key) => dueOf(a) - dueOf(b) || bytes(a.id, b.id);
const endedAt = ({ life }: Ended) =>
	life.state === "ended" ? life.end.recordedAt.getTime() : Number.NaN;
const newestEnded = (a: Ended, b: Ended) =>
	endedAt(b) - endedAt(a) || bytes(b.id, a.id);
const isOpen = (row: Key) => OPEN_STATES.includes(row.state);
const ENDED_READS: ReadonlyArray<FlowEnd | undefined> = [
	undefined,
	...FLOW_ENDS,
];
const isEnded = (state: FlowEnd | undefined) => (row: Key) =>
	state === undefined
		? (FLOW_ENDS as ReadonlyArray<InstanceState>).includes(row.state)
		: row.state === state;
const ENDED_FLOWS: ReadonlyArray<string | undefined> = [
	undefined,
	FLOW,
	"H.none",
];
const isEndedOf =
	(state: FlowEnd | undefined, flow: string | undefined) =>
	(row: Key & Pick<Instance, "flow">) =>
		isEnded(state)(row) && (flow === undefined || row.flow === flow);
const idOf = (row: Pick<Instance, "id">) => row.id;

const walk = <A, C>(
	read: (before: C | undefined) => Effect.Effect<ReadonlyArray<A>, unknown>,
	cursor: (last: A) => C,
	size: number,
) =>
	Effect.gen(function* () {
		const all: Array<A> = [];
		let before: C | undefined;
		for (;;) {
			const page = yield* read(before);
			all.push(...page);
			const last = page.at(-1);
			if (page.length < size || last === undefined) return all;
			before = cursor(last);
		}
	});

const rowsWalked = <C>(
	read: (
		before: C | undefined,
	) => Effect.Effect<ReadonlyArray<InstanceRead & C>, unknown>,
) => walk(read, (row): C => row, PAGE);

const allRows = (store: PostgresStore) =>
	Effect.gen(function* () {
		const ids = (yield* store.sql<{
			readonly id: string;
		}>`SELECT id FROM instances`.pipe(Effect.orDie)).map((row) => row.id);
		return yield* store.rows(ids);
	});

const cappedTo = (n: number, limit: number) => ({
	count: Math.min(n, limit),
	more: n > limit,
});

const countsOf = (
	rows: ReadonlyArray<Pick<Instance, "state">>,
	limit: number,
): FlowCounts => ({
	open: Object.fromEntries(
		OPEN_STATES.map((state) => [
			state,
			cappedTo(rows.filter((row) => row.state === state).length, limit),
		]),
	) as FlowCounts["open"],
	ended: cappedTo(
		rows.filter((row) => !OPEN_STATES.includes(row.state)).length,
		limit,
	),
});

const flowCountsWalked = (store: PostgresStore, limit: number) =>
	Effect.gen(function* () {
		const pages = [yield* flowCounts(store, { limit })];
		for (;;) {
			const after = pages.at(-1)?.flows.at(-1)?.flow;
			if (after === undefined) break;
			pages.push(yield* flowCounts(store, { after, limit }));
		}
		return {
			every: pages[0]?.every,
			flows: pages.flatMap((page) => page.flows),
			pages: pages.map((page) => page.flows.length),
		};
	});

const flowOrder = (store: PostgresStore) =>
	store.sql<{
		readonly flow: string;
	}>`SELECT DISTINCT flow FROM instances ORDER BY flow`.pipe(
		Effect.orDie,
		Effect.map((rows) => rows.map((row) => row.flow)),
	);

const checked = (
	store: PostgresStore,
	at: string,
	seen: Set<string>,
	beyond: Map<FlowEnd | "due", number>,
) =>
	Effect.gen(function* () {
		const rows = yield* allRows(store);
		for (const row of rows) seen.add(row.state);

		const order = yield* flowOrder(store);
		for (const limit of [PAGE, FLOW_COUNT_MOST]) {
			const { every, flows } = yield* flowCountsWalked(store, limit);
			equal(
				{ every, flows },
				{
					every: countsOf(rows, limit),
					flows: order.map((flow) => ({
						flow,
						...countsOf(
							rows.filter((row) => row.flow === flow),
							limit,
						),
					})),
				},
				`${at}: every flow's and each flow's counts to ${limit}`,
			);
		}

		const states: ReadonlyArray<OpenState | undefined> = [
			undefined,
			...(OPEN_STATES as ReadonlyArray<OpenState>),
		];
		for (const state of states) {
			const want = rows
				.filter((row) =>
					state === undefined ? isOpen(row) : row.state === state,
				)
				.sort(needsYouFirst);
			equal(
				yield* rowsWalked<Key>((before) =>
					statePage(store, { state, before, limit: PAGE }),
				),
				want,
				`${at}: ${state ?? "every open state"}, walked`,
			);
		}
		equal(
			(yield* rowsWalked<Key>((before) =>
				statePage(store, { flow: FLOW, before, limit: PAGE }),
			)).map(idOf),
			rows
				.filter((row) => row.flow === FLOW && isOpen(row))
				.sort(needsYouFirst)
				.map(idOf),
			`${at}: ${FLOW}'s open rows, walked`,
		);
		equal(
			yield* statePage(store, { flow: "H.none", limit: WHOLE }),
			[],
			`${at}: a flow no row holds`,
		);

		for (const state of ENDED_READS) {
			for (const flow of ENDED_FLOWS) {
				const ended = rows.filter(isEndedOf(state, flow)).sort(newestEnded);
				const these = `the ${state ?? "ended"} rows${flow === undefined ? "" : ` of ${flow}`}`;
				equal(
					yield* rowsWalked<Ended>((before) =>
						endedPage(store, { state, flow, before, limit: PAGE }),
					),
					ended,
					`${at}: ${these} newest first, walked`,
				);
				if (state === undefined) continue;
				equal(
					yield* endedCount(store, { state, flow, limit: PAGE }),
					{ count: Math.min(ended.length, PAGE), more: ended.length > PAGE },
					`${at}: ${these} counted to ${PAGE}`,
				);
				equal(
					yield* endedCount(store, { state, flow, limit: ENDED_COUNT_MOST }),
					{ count: ended.length, more: false },
					`${at}: ${these} counted whole`,
				);
				if (flow === undefined && ended.length > PAGE)
					beyond.set(state, (beyond.get(state) ?? 0) + 1);
			}
		}

		equal(
			(yield* rowsWalked<Key>((before) =>
				comingUp(store, { before, limit: PAGE }),
			)).map(idOf),
			rows
				.filter((row) => row.due !== undefined)
				.sort(byDue)
				.map(idOf),
			`${at}: the rows by due, walked`,
		);

		const dues = rows
			.flatMap((row) => (row.due === undefined ? [] : [row.due.getTime()]))
			.sort((a, b) => a - b);
		const distinct = [...new Set(dues)];
		const share = (part: number) =>
			distinct.slice(Math.floor(distinct.length * part)).slice(0, 1);
		const first = distinct.slice(0, 1);
		const last = distinct.slice(-1).map((due) => due + 1);
		for (const bounds of [
			[],
			share(1 / 2),
			[...first, ...last],
			[...new Set([...share(1 / 4), ...share(1 / 2), ...share(3 / 4)])],
		]) {
			const spans = bounds.map(() => 0).concat(0);
			for (const due of dues) {
				const span = bounds.filter((bound) => bound <= due).length;
				spans[span] = (spans[span] ?? 0) + 1;
			}
			const fullest = Math.max(...spans);
			const limits = [
				PAGE,
				...[fullest, fullest - 1].filter(
					(limit) => limit >= 1 && limit * spans.length <= DUE_COUNT_MOST,
				),
				Math.floor(DUE_COUNT_MOST / spans.length),
			];
			for (const [limit, scans] of [
				...limits.map((limit) => [limit, "any"] as const),
				[PAGE, "none by an index"] as const,
			]) {
				const read = dueCounts(store, {
					bounds: bounds.map((bound) => new Date(bound)),
					limit,
				});
				equal(
					scans === "any"
						? yield* read
						: yield* store.sql.withTransaction(
								Effect.gen(function* () {
									for (const scan of [
										"indexscan",
										"indexonlyscan",
										"bitmapscan",
									]) {
										yield* store.sql.unsafe(`SET LOCAL enable_${scan} = off`);
									}
									return yield* read;
								}),
							),
					spans.map((count) => ({
						count: Math.min(count, limit),
						more: count > limit,
					})),
					`${at}: the rows with a due counted to ${limit} in the spans cut at ${bounds.join(", ")}, read by ${scans} scan`,
				);
			}
			if (spans.some((count) => count > PAGE))
				beyond.set("due", (beyond.get("due") ?? 0) + 1);
		}

		const point = ({ entityId, seq }: { entityId: string; seq: number }) => ({
			entityId,
			seq,
		});
		equal(
			(yield* walk(
				(before) => latestFacts(store, { before, limit: 97 }),
				point,
				97,
			)).map(point),
			(yield* store.sql<{
				readonly entity_id: string;
				readonly seq: number;
			}>`SELECT entity_id, seq FROM facts ORDER BY id DESC`).map((row) => ({
				entityId: row.entity_id,
				seq: row.seq,
			})),
			`${at}: every fact newest first, walked`,
		);
		equal(
			yield* latestFacts(store, {
				before: { entityId: "H.none", seq: 1 },
				limit: WHOLE,
			}),
			[],
			`${at}: after a fact never written`,
		);
	});

test(`on Postgres, after each of ${HISTORIES} random histories of ${LENGTH}, the counts are the rows' by flow and open state, every flow's and each flow's walked a page of flows at a time are its rows' of each open state and its ended rows', each to a limit, each open state's rows and every open one are walked a page of ${PAGE} at a time held, then failing, then by due and id, each ended state's rows and every ended one newest first by when each ended and id, each ended state's counted to a limit, the rows with a due by due and id and counted to a limit in the spans cut at their dues or in one span where none cuts, every fact newest first, and after every append a page after a row as it stood before it, the middle open row, the last held and the last failing one, and the middle row of each ended state and of every ended one, holds exactly the rows after that row's place then`, async () => {
	await withTestDatabase((url) =>
		Effect.runPromise(
			Effect.scoped(
				Effect.gen(function* () {
					const store = yield* postgresStore(url);
					yield* store.setup;
					const seen = new Set<string>();
					const beyond = new Map<FlowEnd | "due", number>();
					let stood: {
						open: ReadonlyArray<Key>;
						due?: Key | undefined;
						ended: ReadonlyArray<readonly [FlowEnd | undefined, InstanceRead]>;
					} = { open: [], ended: [] };
					let moved = 0;
					let movedEnded = 0;
					const afterStood = (flows: ReadonlySet<string>, at: string) =>
						Effect.gen(function* () {
							const rows = yield* allRows(store);
							const { open, due, ended } = stood;
							for (const after of open) {
								equal(
									(yield* statePage(store, {
										before: after,
										limit: WHOLE,
									})).map(idOf),
									rows
										.filter(
											(row) => isOpen(row) && needsYouFirst(row, after) > 0,
										)
										.sort(needsYouFirst)
										.map(idOf),
									`${at}: the open rows after ${after.id}, ${after.state}, as it stood`,
								);
							}
							if (due !== undefined) {
								equal(
									(yield* comingUp(store, { before: due, limit: WHOLE })).map(
										idOf,
									),
									rows
										.filter(
											(row) => row.due !== undefined && byDue(row, due) > 0,
										)
										.sort(byDue)
										.map(idOf),
									`${at}: the rows by due after ${due.id} as it stood`,
								);
							}
							for (const [state, after] of ended) {
								for (const flow of [undefined, FLOW]) {
									equal(
										(yield* endedPage(store, {
											state,
											flow,
											before: after,
											limit: WHOLE,
										})).map(idOf),
										rows
											.filter(
												(row) =>
													isEndedOf(state, flow)(row) &&
													newestEnded(row, after) > 0,
											)
											.sort(newestEnded)
											.map(idOf),
										`${at}: the ${state ?? "ended"} rows${flow === undefined ? "" : ` of ${flow}`} after ${after.id} as it stood`,
									);
								}
							}
							const now = new Map(rows.map((row) => [row.id, row]));
							for (const was of [...open, due]) {
								const is = was === undefined ? undefined : now.get(was.id);
								if (
									was !== undefined &&
									is !== undefined &&
									(is.state !== was.state || dueOf(is) !== dueOf(was))
								)
									moved += 1;
							}
							for (const [, was] of ended) {
								const is = now.get(was.id);
								if (
									is !== undefined &&
									(is.state !== was.state || endedAt(is) !== endedAt(was))
								)
									movedEnded += 1;
							}
							const openRows = rows.filter(isOpen).sort(needsYouFirst);
							const dueRows = rows
								.filter((row) => row.due !== undefined)
								.sort(byDue);
							const middleOf = (state: FlowEnd | undefined) => {
								const these = rows
									.filter((row) => isEnded(state)(row) && flows.has(row.id))
									.sort(newestEnded);
								return these[Math.floor(these.length / 2)];
							};
							stood = {
								open: [
									openRows[Math.floor(openRows.length / 2)],
									...FIRST_STATES.map((first) =>
										openRows.filter((row) => row.state === first).at(-1),
									),
								].filter((row) => row !== undefined),
								due: dueRows[Math.floor(dueRows.length / 2)],
								ended: ENDED_READS.flatMap((state) => {
									const row = middleOf(state);
									return row === undefined ? [] : [[state, row] as const];
								}),
							};
						});
					for (let seed = 1; seed <= HISTORIES; seed += 1) {
						yield* history(store, seed, LENGTH, ({ flows }, at) =>
							afterStood(flows, `seed ${seed}, ${at}`),
						);
						yield* checked(store, `seed ${seed}`, seen, beyond);
					}
					expect([...seen].sort()).toEqual([...INSTANCE_STATES].sort());
					expect(
						moved,
						"cursors whose row moved before the next page",
					).toBeGreaterThan(0);
					expect(
						movedEnded,
						"ended cursors whose row moved before the next page",
					).toBeGreaterThan(0);
					for (const state of FLOW_ENDS) {
						expect(
							beyond.get(state) ?? 0,
							`histories ending with more than ${PAGE} ${state} rows`,
						).toBeGreaterThan(0);
					}
					expect(
						beyond.get("due") ?? 0,
						`histories ending with more than ${PAGE} rows due in a span`,
					).toBeGreaterThan(0);
					const notOver = (yield* allRows(store)).find(isOpen);
					expect(notOver, "an open row at the end").toBeDefined();
					const refused: ReadonlyArray<Effect.Effect<unknown, unknown>> = [
						statePage(store, { limit: 0 }),
						statePage(store, {
							state: "failed" as OpenState,
							limit: WHOLE,
						}),
						endedPage(store, { limit: 0 }),
						endedPage(store, { before: notOver, limit: WHOLE }),
						endedPage(store, { state: "held" as FlowEnd, limit: WHOLE }),
						endedCount(store, { state: "failed", limit: Number.NaN }),
						endedCount(store, {
							state: "completed",
							limit: ENDED_COUNT_MOST + 1,
						}),
						endedCount(store, { state: "waiting" as FlowEnd, limit: WHOLE }),
						comingUp(store, { limit: 1.5 }),
						dueCounts(store, { bounds: [], limit: 0 }),
						dueCounts(store, {
							bounds: [new Date(1), new Date(1)],
							limit: PAGE,
						}),
						dueCounts(store, {
							bounds: [new Date(2), new Date(1)],
							limit: PAGE,
						}),
						dueCounts(store, { bounds: [new Date(Number.NaN)], limit: PAGE }),
						dueCounts(store, {
							bounds: [new Date(1)],
							limit: DUE_COUNT_MOST / 2 + 1,
						}),
						latestFacts(store, { limit: -1 }),
						flowCounts(store, { limit: 0 }),
						flowCounts(store, { limit: Number.NaN }),
						flowCounts(store, { limit: FLOW_COUNT_MOST + 1 }),
					];
					for (const read of refused) {
						const exit = yield* Effect.exit(read);
						expect(Exit.isFailure(exit) && Cause.hasDies(exit.cause)).toBe(
							true,
						);
					}
				}),
			),
		),
	);
}, 300_000);

interface PlanNode {
	readonly "Node Type": string;
	readonly "Relation Name"?: string;
	readonly "Index Name"?: string;
	readonly "Actual Rows": number;
	readonly "Actual Loops": number;
	readonly "Rows Removed by Filter"?: number;
	readonly "Rows Removed by Index Recheck"?: number;
	readonly Plans?: ReadonlyArray<PlanNode>;
}
const planNodes = (node: PlanNode): ReadonlyArray<PlanNode> => [
	node,
	...(node.Plans ?? []).flatMap(planNodes),
];

type Run = (watched: PostgresStore) => Effect.Effect<unknown, unknown>;

const scanNodesOf =
	(store: PostgresStore) =>
	(run: Run, nth = -1) =>
		Effect.gen(function* () {
			const issued: Array<readonly [string, ReadonlyArray<unknown>]> = [];
			yield* run({
				...store,
				sql: new Proxy(store.sql, {
					apply: (target, self, args) => {
						const statement = Reflect.apply(target, self, args);
						issued.push(statement.compile());
						return statement;
					},
				}),
			});
			const [text, params] = issued.at(nth) ?? ["", []];
			const explained = yield* store.sql.unsafe<{
				readonly "QUERY PLAN": ReadonlyArray<{ readonly Plan: PlanNode }>;
			}>(`EXPLAIN (ANALYZE, FORMAT JSON) ${text}`, params);
			return explained
				.flatMap((row) => row["QUERY PLAN"])
				.flatMap(({ Plan }) => planNodes(Plan))
				.filter(
					(node) => (node["Index Name"] ?? node["Relation Name"]) !== undefined,
				);
		});

const rowsOf = (node: PlanNode) => node["Actual Rows"] * node["Actual Loops"];
const wordsOf = (node: PlanNode) =>
	`${node["Node Type"]} on ${node["Index Name"] ?? node["Relation Name"]}, ${rowsOf(node)}`;

const scansOf = (store: PostgresStore) => (run: Run, nth?: number) =>
	scanNodesOf(store)(run, nth).pipe(Effect.map((nodes) => nodes.map(wordsOf)));

const readsOf = (store: PostgresStore) => (run: Run) =>
	scanNodesOf(store)(run).pipe(
		Effect.map((nodes) => ({
			entries: nodes
				.filter((node) => node["Node Type"] !== "Bitmap Heap Scan")
				.reduce((sum, node) => sum + rowsOf(node), 0),
			removed: nodes.reduce(
				(sum, node) =>
					sum +
					((node["Rows Removed by Filter"] ?? 0) +
						(node["Rows Removed by Index Recheck"] ?? 0)) *
						node["Actual Loops"],
				0,
			),
			tableScans: nodes.filter((node) => node["Node Type"] === "Seq Scan")
				.length,
			scans: nodes.map(wordsOf).join("; "),
		})),
	);

test(`on Postgres, of ${DUE_ROWS} rows with a due on pages none of which is all-visible, dueCounts at its most reads limit + 1 entries of instances_due from each span's start and never the table`, async () => {
	await withTestDatabase((url) =>
		Effect.runPromise(
			Effect.scoped(
				Effect.gen(function* () {
					const store = yield* postgresStore(url);
					yield* store.setup;
					const { sql } = store;
					yield* sql.unsafe(
						"ALTER TABLE instances SET (autovacuum_enabled = false)",
					);
					yield* sql.unsafe(
						`INSERT INTO instances (id, flow, thread, segment, started_at, state, head, inbox, version, due, fold)
						SELECT 'Due:' || i, 'Due.flow', 'Due:' || i, 1, now(), 'waiting', 4, 0, '1',
							now() + make_interval(secs => exp(((i::int8 * 2654435761) % 1000003)::float8 / 1000003 * ln(7 * 86400))),
							jsonb_build_object('pad', repeat('x', 240))
						FROM generate_series(1, ${DUE_ROWS}) AS i`,
					);
					yield* sql.unsafe("ANALYZE instances");
					const now = Date.now();
					const bounds = [0, 10, 30, 60, 300, 900, 3_600, 14_400, 86_400].map(
						(seconds) => new Date(now + seconds * 1000),
					);
					const limit = DUE_COUNT_MOST / (bounds.length + 1);
					expect(
						yield* scansOf(store)((watched) =>
							dueCounts(watched, { bounds, limit }),
						),
					).toEqual([
						`Index Only Scan on instances_due, ${(bounds.length + 1) * (limit + 1)}`,
					]);
				}),
			),
		),
	);
});

test("on Postgres, a kind's facts are walked newest first by the transaction that wrote each, then id, where overlapping transactions wrote them out of their ids' order; a page after a fact of another kind goes on from its place, none follows a fact never written, and a limit of 0 dies", async () => {
	await withTestDatabase(async (url) => {
		const run = <A>(use: (store: PostgresStore) => Effect.Effect<A, unknown>) =>
			Effect.runPromise(Effect.scoped(Effect.flatMap(postgresStore(url), use)));
		await run((store) => store.setup);
		const first = new pg.Client({ connectionString: url });
		const second = new pg.Client({ connectionString: url });
		await first.connect();
		await second.connect();
		const insert = (
			client: pg.Client,
			entity: string,
			seq: number,
			kind: string,
		) =>
			client.query(
				"INSERT INTO facts (entity_id, seq, kind, payload) VALUES ($1, $2, $3, $4)",
				[entity, seq, kind, JSON.stringify({ type: kind })],
			);
		try {
			await first.query("BEGIN");
			await first.query("SELECT pg_current_xact_id()");
			await insert(second, "E:b", 1, "Noted");
			await insert(second, "E:b", 2, "Noted");
			await insert(first, "E:a", 1, "Noted");
			await insert(first, "E:a", 2, "Other");
			await insert(first, "E:a", 3, "Noted");
			await first.query("COMMIT");
			await second.query("BEGIN");
			for (const seq of [1, 2, 3]) await insert(second, "E:c", seq, "Noted");
			await second.query("COMMIT");
		} finally {
			await first.end();
			await second.end();
		}
		await run((store) =>
			Effect.gen(function* () {
				const rows = (yield* store.sql<{
					readonly entity_id: string;
					readonly seq: number;
					readonly kind: string;
					readonly tx: string;
					readonly id: string;
				}>`SELECT entity_id, seq, kind, tx::text AS tx, id::text AS id FROM facts`).map(
					(row) => ({
						point: `${row.entity_id}#${row.seq}`,
						kind: row.kind,
						tx: BigInt(row.tx),
						id: BigInt(row.id),
					}),
				);
				type Row = (typeof rows)[number];
				const down = (a: bigint, b: bigint) => (a < b ? 1 : a > b ? -1 : 0);
				const fed = (a: Row, b: Row) => down(a.tx, b.tx) || down(a.id, b.id);
				const points = (list: ReadonlyArray<Row>) =>
					list.map((row) => row.point);
				type Point = Pick<Fact, "entityId" | "seq">;
				const pointOf = ({ entityId, seq }: Point) => `${entityId}#${seq}`;
				const noted = rows.filter((row) => row.kind === "Noted");
				const want = points([...noted].sort(fed));
				expect(want, "the feed's order, not the ids'").not.toEqual(
					points([...noted].sort((a, b) => down(a.id, b.id))),
				);
				expect(
					(yield* walk(
						(before: Point | undefined) =>
							latestOfKind(store, { kind: "Noted", before, limit: 2 }),
						(last): Point => last,
						2,
					)).map(pointOf),
				).toEqual(want);
				const other = rows.find((row) => row.point === "E:a#2");
				expect(other?.kind).toBe("Other");
				expect(
					(yield* latestOfKind(store, {
						kind: "Noted",
						before: { entityId: "E:a", seq: 2 },
						limit: WHOLE,
					})).map(pointOf),
				).toEqual(
					points(
						noted
							.filter((row) => other !== undefined && fed(row, other) > 0)
							.sort(fed),
					),
				);
				expect(
					yield* latestOfKind(store, {
						kind: "Noted",
						before: { entityId: "E:none", seq: 1 },
						limit: WHOLE,
					}),
				).toEqual([]);
				const exit = yield* Effect.exit(
					latestOfKind(store, { kind: "Noted", limit: 0 }),
				);
				expect(Exit.isFailure(exit) && Cause.hasDies(exit.cause)).toBe(true);
			}),
		);
	});
});

const FAMILIES = 12;

test(`on Postgres, after each of ${FAMILIES} random histories of ${LENGTH}, each flow's child flows are the rows naming it their parent not closed, walked newest first by when each started, then id, a page of ${PAGE} at a time, none after a row that is no child of it, counted to a limit with the completed among those read, and its completed steps are its visible step_completed facts, to a limit`, async () => {
	await withTestDatabase((url) =>
		Effect.runPromise(
			Effect.scoped(
				Effect.gen(function* () {
					const store = yield* postgresStore(url);
					yield* store.setup;
					let parents = 0;
					let segments = 0;
					let hidden = 0;
					for (let seed = 1; seed <= FAMILIES; seed += 1) {
						const { flows } = yield* history(
							store,
							1_000 + seed,
							LENGTH,
							() => Effect.void,
						);
						const started = new Map(
							(yield* store.sql<{
								readonly id: string;
								readonly us: string;
							}>`SELECT id, (extract(epoch FROM started_at) * 1000000)::int8::text AS us FROM instances`.pipe(
								Effect.orDie,
							)).map((row) => [row.id, BigInt(row.us)]),
						);
						const usOf = (id: string) => started.get(id) ?? 0n;
						const oldest = (a: Instance, b: Instance) =>
							usOf(a.id) < usOf(b.id)
								? -1
								: usOf(a.id) > usOf(b.id)
									? 1
									: bytes(a.id, b.id);
						const rows = yield* allRows(store);
						for (const id of flows) {
							const at = `seed ${1_000 + seed}, ${id}`;
							const children = rows
								.filter((row) => row.parent === id && row.state !== "closed")
								.sort(oldest);
							if (children.length > 0) parents += 1;
							segments += rows.filter(
								(row) => row.parent === id && row.state === "closed",
							).length;
							const stranger = rows.find((row) => row.parent !== id);
							if (stranger !== undefined) {
								equal(
									yield* childPage(store, {
										parent: id,
										before: stranger,
										limit: PAGE,
									}),
									[],
									`${at}: none after ${stranger.id}, no child of it`,
								);
							}
							equal(
								(yield* walk(
									(before: Pick<Instance, "id"> | undefined) =>
										childPage(store, { parent: id, before, limit: PAGE }),
									(row): Pick<Instance, "id"> => ({ id: row.id }),
									PAGE,
								)).map(idOf),
								[...children].reverse().map(idOf),
								`${at}: its children newest first`,
							);
							for (const limit of [1, 2, CHILD_COUNT_MOST]) {
								const read = children.slice(0, limit + 1);
								equal(
									yield* childCount(store, { parent: id, limit }),
									{
										count: Math.min(children.length, limit),
										more: children.length > limit,
										completed: Math.min(
											read.filter((row) => row.state === "completed").length,
											limit,
										),
									},
									`${at}: its children counted to ${limit}`,
								);
							}
							const journal = yield* store.load(id);
							const done = visible(journal).filter(
								(fact) => fact.kind === "step_completed",
							);
							hidden +=
								journal.filter((fact) => fact.kind === "step_completed")
									.length - done.length;
							const whole = yield* completedSteps(store, {
								ids: [id],
								limit: WHOLE,
							});
							equal(
								{
									steps: [...whole.steps].sort((a, b) => a.seq - b.seq),
									more: whole.more,
								},
								{
									steps: done.map((fact) => ({
										id,
										seq: fact.seq,
										kind: "step_completed",
										step: String(fact.payload.step),
										cost: fact.payload.cost,
									})),
									more: false,
								},
								`${at}: its completed steps`,
							);
							const two = yield* completedSteps(store, { ids: [id], limit: 2 });
							equal(
								{
									read: two.steps.length,
									more: two.more,
									all: two.steps.every((step) =>
										done.some((fact) => fact.seq === step.seq),
									),
								},
								{
									read: Math.min(done.length, 2),
									more: done.length > 2,
									all: true,
								},
								`${at}: its completed steps to 2`,
							);
						}
					}
					expect([parents, segments, hidden].every((n) => n > 0)).toBe(true);
				}),
			),
		),
	);
}, 300_000);

const costed = (
	step: string,
	model: string,
	input: number,
	output: number,
	credits?: number,
) => ({
	type: "step_completed",
	step,
	cost: {
		model,
		reason: "r",
		answered: model,
		input,
		output,
		...(credits === undefined ? {} : { credits }),
	},
});

test("on Postgres, a flow with no children has none; one with 51 has them newest first a page at a time, its held, failed and completed among them, counted to 50 and 51, never a child of a child, none after a row no child of it; a child closed into its next segments is one child, its current segment, and a flow's own next segment none; what its completed steps cost by model, as the condition reads it, a rewound step none, and with its children's, one level; a flow with no asks costs nothing; a limit of 0, or a count's over its most, dies", async () => {
	await withTestDatabase((url) =>
		Effect.runPromise(
			Effect.scoped(
				Effect.gen(function* () {
					const store = yield* postgresStore(url);
					yield* store.setup;
					const child = {
						name: "Kids.child",
						version: "1",
						input: Schema.Struct({}),
					};
					const root = (id: string) =>
						store.append([
							{
								entityId: id,
								facts: [
									Effect.runSync(
										startOf(`start ${id}`, id, {
											flow: "Kids.root",
											input: {},
											takes: Schema.Struct({}),
											version: "1",
										}),
									),
								],
								after: 0,
							},
						]);
					const then = (id: string, after: number, facts: Array<object>) =>
						store.append([{ entityId: id, facts: facts as never, after }]);
					yield* root("Kids.root:p");
					yield* root("Kids.root:q");
					yield* root("Kids.root:r");
					for (const id of ["Kids.done:1", "Kids.done:2"]) {
						yield* startedUnder(store, child, id, {}, "Kids.root:r");
						yield* then(id, 1, [
							{ type: "flow_completed", result: null, worker: "w" },
						]);
					}
					const kids = Array.from(
						{ length: 51 },
						(_, k) => `Kids.child:${String(k + 1).padStart(2, "0")}`,
					);
					for (const id of kids) {
						yield* startedUnder(store, child, id, {}, "Kids.root:p");
					}
					const [first, second, third] = kids as [string, string, string];
					yield* then(first, 1, [
						costed("c", "m-b", 2, 2, 0.5),
						{ type: "flow_completed", result: null, worker: "w" },
					]);
					yield* then(second, 1, [
						{ type: "flow_failed", error: "e", worker: "w" },
					]);
					yield* then(third, 1, [
						{
							type: "flow_held",
							reason: "failures",
							failures: 5,
							error: "e",
							inbox: 0,
							worker: "w",
						},
					]);
					yield* startedUnder(store, child, "Kids.grand:1", {}, first);
					yield* then("Kids.grand:1", 1, [costed("g", "m-c", 1, 1, 7)]);
					yield* then("Kids.root:p", 1, [
						costed("ask-1", "m-a", 10, 5, 0.0001),
						costed("ask-2", "m-b", 3, 2, 0.00006925),
						{ type: "step_completed", step: "plain" },
						costed("ask-1", "m-a", 1, 1),
					]);

					expect(
						yield* childPage(store, { parent: "Kids.root:q", limit: 10 }),
					).toEqual([]);
					expect(
						yield* childCount(store, { parent: "Kids.root:q", limit: 10 }),
					).toEqual({ count: 0, more: false, completed: 0 });
					const page = yield* childPage(store, {
						parent: "Kids.root:p",
						limit: 50,
					});
					const last = page.at(-1);
					const rest =
						last === undefined
							? []
							: yield* childPage(store, {
									parent: "Kids.root:p",
									before: last,
									limit: 50,
								});
					expect([...page, ...rest].map(idOf)).toEqual([...kids].reverse());
					expect(rest.map(idOf)).toEqual([first]);
					expect(
						[first, second, third].map(
							(id) => rest.concat(page).find((row) => row.id === id)?.state,
						),
					).toEqual(["completed", "failed", "held"]);
					expect(
						yield* childCount(store, { parent: "Kids.root:p", limit: 50 }),
					).toEqual({ count: 50, more: true, completed: 1 });
					expect(
						yield* childCount(store, { parent: "Kids.root:p", limit: 51 }),
					).toEqual({ count: 51, more: false, completed: 1 });
					expect(
						yield* childCount(store, { parent: "Kids.root:r", limit: 1 }),
					).toEqual({ count: 1, more: true, completed: 1 });
					expect(
						(yield* childPage(store, { parent: first, limit: 10 })).map(idOf),
					).toEqual(["Kids.grand:1"]);
					expect(
						yield* childPage(store, {
							parent: "Kids.root:p",
							before: { id: "Kids.grand:1" },
							limit: 50,
						}),
					).toEqual([]);
					const close = (id: string, to: string, parent?: string) =>
						store.append([
							{
								entityId: id,
								facts: [{ type: "flow_closed", to, worker: "w" }],
								after: 1,
							},
							{
								entityId: to,
								facts: [
									Effect.runSync(
										startOf(`close ${id}`, to, {
											flow: "Kids.child",
											input: {},
											takes: Schema.Struct({}),
											version: "1",
											...(parent === undefined ? {} : { parent }),
										}),
									),
								],
								after: 0,
							},
						]);
					yield* root("Kids.root:s");
					yield* startedUnder(store, child, "Kids.conv:1", {}, "Kids.root:s");
					yield* close("Kids.conv:1", "Kids.conv:1#2", "Kids.root:s");
					yield* close("Kids.conv:1#2", "Kids.conv:1#3", "Kids.root:s");
					yield* close("Kids.root:s", "Kids.root:s#2");
					expect(
						(yield* childPage(store, { parent: "Kids.root:s", limit: 10 })).map(
							idOf,
						),
					).toEqual(["Kids.conv:1#3"]);
					expect(
						yield* childCount(store, { parent: "Kids.root:s", limit: 10 }),
					).toEqual({ count: 1, more: false, completed: 0 });

					const own = yield* completedSteps(store, {
						ids: ["Kids.root:p"],
						limit: 10,
					});
					expect(own.more).toBe(false);
					expect(new Set(own.steps.map((step) => step.step))).toEqual(
						new Set(["ask-1", "ask-2", "plain"]),
					);
					expect(costOfSteps(own.steps)).toEqual({
						calls: 3,
						unpriced: 1,
						credits: 0.00016925,
						input: 14,
						output: 8,
						models: [
							{
								model: "m-a",
								calls: 2,
								unpriced: 1,
								credits: 0.0001,
								input: 11,
								output: 6,
							},
							{
								model: "m-b",
								calls: 1,
								unpriced: 0,
								credits: 0.00006925,
								input: 3,
								output: 2,
							},
						],
					});
					const family = yield* completedSteps(store, {
						ids: ["Kids.root:p", ...[...page, ...rest].map(idOf)],
						limit: 10,
					});
					expect(costOfSteps(family.steps).credits).toBe(0.50016925);
					expect(
						costOfSteps(family.steps).models.map(({ model }) => model),
					).toEqual(["m-a", "m-b"]);
					const three = yield* completedSteps(store, {
						ids: ["Kids.root:p"],
						limit: 3,
					});
					expect([three.steps.length, three.more]).toEqual([3, true]);
					const [cell] = yield* conditionsOf(store, ["Kids.root:p"]);
					const { calls, unpriced, credits } = costOfSteps(own.steps);
					expect(cell?.cost).toEqual({ calls, unpriced, credits });
					yield* then("Kids.root:p", 5, [{ type: "rewound", to: 4 }]);
					const rewound = yield* completedSteps(store, {
						ids: ["Kids.root:p"],
						limit: 10,
					});
					expect(rewound.steps.map((step) => step.seq).sort()).toEqual([
						2, 3, 4,
					]);
					const [after] = yield* conditionsOf(store, ["Kids.root:p"]);
					expect(costOfSteps(rewound.steps)).toMatchObject({
						...after?.cost,
						calls: 2,
						unpriced: 0,
					});
					yield* then("Kids.root:p", 6, [
						{ ...costed("ask-3", "m-a", 4, 4, 0.25), type: "answer_misfit" },
					]);
					const misfit = yield* completedSteps(store, {
						ids: ["Kids.root:p"],
						limit: 10,
					});
					expect(
						[...misfit.steps]
							.sort((a, b) => a.seq - b.seq)
							.map(({ seq, kind, step }) => [seq, kind, step]),
					).toEqual([
						[2, "step_completed", "ask-1"],
						[3, "step_completed", "ask-2"],
						[4, "step_completed", "plain"],
						[7, "answer_misfit", "ask-3"],
					]);
					const [counted] = yield* conditionsOf(store, ["Kids.root:p"]);
					expect(costOfSteps(misfit.steps)).toMatchObject({
						...counted?.cost,
						calls: 3,
						unpriced: 0,
					});
					const none = yield* completedSteps(store, {
						ids: ["Kids.root:q"],
						limit: 10,
					});
					expect(none).toEqual({ steps: [], more: false });
					expect(costOfSteps(none.steps).calls).toBe(0);

					const dying: ReadonlyArray<Effect.Effect<unknown, unknown>> = [
						childPage(store, { parent: "Kids.root:p", limit: 0 }),
						childCount(store, { parent: "Kids.root:p", limit: 0 }),
						childCount(store, {
							parent: "Kids.root:p",
							limit: CHILD_COUNT_MOST + 1,
						}),
						completedSteps(store, { ids: ["Kids.root:p"], limit: 0 }),
					];
					for (const read of dying) {
						const exit = yield* Effect.exit(read);
						expect(
							Exit.isFailure(exit) && Cause.hasDies(exit.cause),
							"a limit refused dies",
						).toBe(true);
					}
				}),
			),
		),
	);
});

const KIDS = 20_000;

test(`on Postgres, of ${KIDS} rows a third with a parent and ${KIDS} facts, on pages none of which is all-visible, half of a parent's children closed, a page of children reads its limit of instances_parent, a count its limit + 1 or the parent's current children, never a closed one, and the completed steps of a journal of mixed kinds limit + 1 entries of facts_kind_entity read in order, and their corrections from it, never a table whole`, async () => {
	await withTestDatabase((url) =>
		Effect.runPromise(
			Effect.scoped(
				Effect.gen(function* () {
					const store = yield* postgresStore(url);
					yield* store.setup;
					const { sql } = store;
					for (const table of ["instances", "facts"]) {
						yield* sql.unsafe(
							`ALTER TABLE ${table} SET (autovacuum_enabled = false)`,
						);
					}
					yield* sql.unsafe(
						`INSERT INTO instances (id, flow, thread, segment, parent, started_at, state, head, inbox, version, fold)
						SELECT 'Kid:' || i, 'Kids.flow', 'Kid:' || i, 1,
							CASE WHEN i % 3 = 0 THEN CASE WHEN i % 6 = 0 THEN 'Kids:p' ELSE 'Kid:' || (i % 997) END END,
							now() - make_interval(secs => i), CASE WHEN i % 4 = 2 THEN 'closed' WHEN i % 2 = 0 THEN 'completed' ELSE 'waiting' END, 4, 0, '1',
							'{"now": {"state": "course"}, "steps": [], "waits": [], "bounds": [], "failed": null, "attempts": [], "failures": 0}'::jsonb
								|| jsonb_build_object('pad', repeat('x', 240))
						FROM generate_series(1, ${KIDS}) AS i`,
					);
					yield* sql.unsafe(
						`INSERT INTO facts (entity_id, seq, kind, payload)
						SELECT CASE WHEN i % 8 = 0 THEN 'Kids:p' ELSE 'Kid:' || i END, i,
							CASE WHEN i % 32 = 0 OR (i % 8 <> 0 AND i % 2 = 0) THEN 'step_completed' ELSE 'step_started' END,
							jsonb_build_object('step', 's' || (i % 5), 'result', repeat('r', 300))
						FROM generate_series(1, ${KIDS}) AS i`,
					);
					yield* sql.unsafe("ANALYZE instances");
					yield* sql.unsafe("ANALYZE facts");
					const read = scansOf(store);
					const page = yield* childPage(store, { parent: "Kids:p", limit: 50 });
					expect(
						yield* read((watched) =>
							childPage(watched, {
								parent: "Kids:p",
								before: page.at(-1),
								limit: 50,
							}),
						),
					).toEqual([
						"Index Scan on instances_pkey, 1",
						"Index Scan on instances_parent, 50",
					]);
					const current = (yield* childCount(store, {
						parent: "Kids:p",
						limit: CHILD_COUNT_MOST,
					})).count;
					expect([
						["Index Scan on instances_parent, 1001"],
						[
							`Bitmap Heap Scan on instances, ${current}`,
							`Bitmap Index Scan on instances_parent, ${current}`,
						],
					]).toContainEqual(
						yield* read((watched) =>
							childCount(watched, { parent: "Kids:p", limit: 1_000 }),
						),
					);
					const steps = (watched: PostgresStore) =>
						completedSteps(watched, { ids: ["Kids:p"], limit: 500 });
					expect(yield* read(steps, -2)).toEqual([
						"Index Scan on facts_kind_entity, 501",
						"Index Scan on facts_kind_entity, 0",
					]);
					const corrections = yield* read(steps);
					expect(corrections.length).toBeGreaterThan(0);
					expect(
						corrections.filter((scan) => !/ facts_kind_entity, 0$/.test(scan)),
					).toEqual([]);
				}),
			),
		),
	);
});

const ENDS = 300;
const BULK = 20_000;

test(`on Postgres, of ${ENDS} instances of three flows ended seven an append, ids whose byte and locale orders differ, each flow's ended rows of each state and of every state are walked newest first by 1, 7 and 50, from another flow's row by its place, and counted to a limit; then with ${BULK} more on pages none of which is all-visible, a common flow's page whose rows are all older than the other flows' reads its limit, a rare flow's page after a cursor at most its rows after the cursor, and a common flow's count limit + 1 entries, each the right rows and none of another flow or state, never the table`, async () => {
	await withTestDatabase((url) =>
		Effect.runPromise(
			Effect.scoped(
				Effect.gen(function* () {
					const store = yield* postgresStore(url);
					yield* store.setup;
					const { sql } = store;
					yield* sql.unsafe(
						"ALTER TABLE instances SET (autovacuum_enabled = false)",
					);
					const flowOf = (i: number) =>
						i % 10 < 6 ? "Ends.a" : i % 10 < 9 ? "Ends.b" : "Ends.c";
					const idOfEnd = (i: number) =>
						`${flowOf(i)}:${i % 2 === 0 ? "B" : "a"}${i}`;
					for (let first = 0; first < ENDS; first += 7) {
						yield* store.append(
							Array.from({ length: Math.min(7, ENDS - first) }, (_, k) => {
								const i = first + k;
								const id = idOfEnd(i);
								return {
									entityId: id,
									facts: [
										{
											type: "flow_started",
											flow: flowOf(i),
											input: {},
											version: "1",
										},
										[
											{ type: "flow_completed", result: null, worker: "w" },
											{ type: "flow_failed", error: "e", worker: "w" },
											{ type: "flow_closed", to: `${id}#2`, worker: "w" },
											{
												type: "wait_started",
												name: "go",
												kind: "signal",
												worker: "w",
											},
										][i % 4],
									] as never,
									after: 0,
								};
							}),
						);
					}
					const rows = yield* allRows(store);
					const flows = ["Ends.a", "Ends.b", "Ends.c", "Ends.none"];
					for (const flow of flows) {
						for (const state of ENDED_READS) {
							const ended = rows
								.filter(isEndedOf(state, flow))
								.sort(newestEnded)
								.map(idOf);
							for (const size of [1, 7, 50]) {
								equal(
									(yield* walk(
										(before: InstanceRead | undefined) =>
											endedPage(store, { state, flow, before, limit: size }),
										(row) => row,
										size,
									)).map(idOf),
									ended,
									`the ${state ?? "ended"} rows of ${flow}, walked by ${size}`,
								);
							}
							if (state === undefined) continue;
							for (const limit of [1, ended.length, ENDED_COUNT_MOST]) {
								if (limit < 1) continue;
								equal(
									yield* endedCount(store, { state, flow, limit }),
									{
										count: Math.min(ended.length, limit),
										more: ended.length > limit,
									},
									`the ${state} rows of ${flow} counted to ${limit}`,
								);
							}
						}
					}
					const of = (flow: string) =>
						rows.filter(isEndedOf(undefined, flow)).sort(newestEnded);
					const after = of("Ends.a")[Math.floor(of("Ends.a").length / 2)];
					expect(of("Ends.c").length).toBeGreaterThan(7);
					equal(
						(yield* endedPage(store, {
							flow: "Ends.b",
							before: after,
							limit: WHOLE,
						})).map(idOf),
						of("Ends.b")
							.filter(
								(row) => after !== undefined && newestEnded(row, after) > 0,
							)
							.map(idOf),
						"Ends.b's ended rows after a row of Ends.a, from its place",
					);

					// Ends.ab's rows are the oldest and lie as one block, so that a read of instances_over past the others' costs as little.
					yield* sql.unsafe(
						`INSERT INTO instances (id, flow, thread, segment, started_at, state, head, inbox, version, fold)
						SELECT 'Bulk:' || i, CASE WHEN i % 100 = 7 THEN 'Ends.c' WHEN i <= ${(BULK * 3) / 5} THEN 'Ends.ab' WHEN i % 2 = 0 THEN 'Ends.a' ELSE 'Ends.b' END,
							'Bulk:' || i, 1, now(), t.state, t.head, 0, '1', jsonb_set(t.fold, '{now,end,at}', to_jsonb(i::int8))
						FROM generate_series(1, ${BULK}) AS i
						JOIN (SELECT DISTINCT ON (state) state, head, fold FROM instances
							WHERE state IN ('completed', 'failed', 'closed') ORDER BY state, id) AS t
						ON t.state = CASE WHEN i <= ${(BULK * 3) / 5} THEN 'completed' ELSE (ARRAY['completed', 'completed', 'completed', 'failed', 'closed'])[1 + i % 5] END`,
					);
					yield* sql.unsafe("ANALYZE instances");
					const all = yield* allRows(store);
					const completed = (flow: string) =>
						all.filter(isEndedOf("completed", flow)).sort(newestEnded);
					const common = completed("Ends.ab");
					const rare = completed("Ends.c");
					expect([common.length > 5_000, rare.length > 100]).toEqual([
						true,
						true,
					]);
					const bounded = (what: string, run: Run, most: number) =>
						Effect.gen(function* () {
							const { entries, removed, tableScans, scans } =
								yield* readsOf(store)(run);
							expect({ removed, tableScans }, `${what}: ${scans}`).toEqual({
								removed: 0,
								tableScans: 0,
							});
							expect(entries, `${what}: ${scans}`).toBeLessThanOrEqual(most);
						});
					const commonPage = (watched: PostgresStore) =>
						endedPage(watched, {
							flow: "Ends.ab",
							state: "completed",
							limit: 50,
						});
					equal(
						(yield* commonPage(store)).map(idOf),
						common.slice(0, 50).map(idOf),
						"Ends.ab's completed page",
					);
					yield* bounded(
						"Ends.ab's completed page, its rows older than every other flow's",
						commonPage,
						50,
					);
					const rarePage = (watched: PostgresStore) =>
						endedPage(watched, {
							flow: "Ends.c",
							state: "completed",
							before: rare[49],
							limit: 50,
						});
					equal(
						(yield* rarePage(store)).map(idOf),
						rare.slice(50, 100).map(idOf),
						"Ends.c's completed page after its 50th",
					);
					yield* bounded(
						"Ends.c's completed page after its 50th",
						rarePage,
						rare.length - 50,
					);
					const commonCount = (watched: PostgresStore) =>
						endedCount(watched, {
							flow: "Ends.ab",
							state: "completed",
							limit: 1_000,
						});
					equal(
						yield* commonCount(store),
						{ count: 1_000, more: true },
						"Ends.ab's completed counted to 1,000",
					);
					yield* bounded(
						"Ends.ab's completed counted to 1,000",
						commonCount,
						1_001,
					);
				}),
			),
		),
	);
});

const MANY = 120;
const MANY_ROWS = 12_000;

test(`on Postgres, of ${MANY_ROWS} rows of ${MANY} flows, one holding most, on pages none of which is all-visible, names whose byte and locale orders differ, every flow's and each flow's rows of each open state and its ended rows are counted to a limit a page of flows at a time, each flow once in the database's order, a page after a name no flow holds going on from its place; each page reads at most limit + 1 entries a flow and count and one a state a flow it finds, never the table, there and once five flows hold the rows`, async () => {
	await withTestDatabase((url) =>
		Effect.runPromise(
			Effect.scoped(
				Effect.gen(function* () {
					const store = yield* postgresStore(url);
					yield* store.setup;
					const { sql } = store;
					yield* sql.unsafe(
						"ALTER TABLE instances SET (autovacuum_enabled = false)",
					);
					yield* store.append(
						(
							[
								[
									"T:completed",
									{ type: "flow_completed", result: null, worker: "w" },
								],
								["T:failed", { type: "flow_failed", error: "e", worker: "w" }],
								[
									"T:closed",
									{ type: "flow_closed", to: "T:closed#2", worker: "w" },
								],
								[
									"T:waiting",
									{
										type: "wait_started",
										name: "go",
										kind: "signal",
										worker: "w",
									},
								],
							] as const
						).map(([id, end]) => ({
							entityId: id,
							facts: [
								{ type: "flow_started", flow: "T.t", input: {}, version: "1" },
								end,
							] as never,
							after: 0,
						})),
					);
					yield* sql.unsafe(
						`INSERT INTO instances (id, flow, thread, segment, started_at, state, head, inbox, version, fold)
						SELECT 'M:' || i, f.flow, 'M:' || i, 1, now(), s.state, t.head, 0, '1',
							CASE WHEN s.state IN ('completed', 'failed', 'closed') THEN jsonb_set(t.fold, '{now,end,at}', to_jsonb(i::int8)) ELSE t.fold END
						FROM generate_series(1, ${MANY_ROWS}) AS i
						CROSS JOIN LATERAL (SELECT CASE WHEN i % 10 < 6 THEN 'many.big'
							ELSE (ARRAY['Many.', 'many_', 'MANY-'])[1 + (i * 7919) % ${MANY - 1} % 3] || ((i * 7919) % ${MANY - 1}) END AS flow) AS f
						CROSS JOIN LATERAL (SELECT (ARRAY['completed', 'completed', 'completed', 'completed', 'completed', 'completed', 'completed', 'completed',
							'failed', 'closed', 'waiting', 'waiting', 'waiting', 'waiting', 'running', 'open', 'retrying', 'failing', 'held', 'waiting'])[1 + i % 20] AS state) AS s
						JOIN instances AS t ON t.id = 'T:' || CASE WHEN s.state IN ('completed', 'failed', 'closed') THEN s.state ELSE 'waiting' END`,
					);
					yield* sql.unsafe("DELETE FROM instances WHERE id LIKE 'T:%'");
					yield* sql.unsafe("ANALYZE instances");
					const rows = yield* allRows(store);
					const order = yield* flowOrder(store);
					expect(order.length).toBe(MANY);
					expect(
						isDeepStrictEqual(order, [...order].sort(bytes)),
						"the database's order is not byte order",
					).toBe(false);
					const want = (
						own: typeof rows,
						flows: ReadonlyArray<string>,
						limit: number,
					) => ({
						every: countsOf(own, limit),
						flows: flows.map((flow) => ({
							flow,
							...countsOf(
								own.filter((row) => row.flow === flow),
								limit,
							),
						})),
					});
					for (const limit of [1, 100]) {
						const walked = yield* flowCountsWalked(store, limit);
						equal(
							{ every: walked.every, flows: walked.flows },
							want(rows, order, limit),
							`every flow's and each flow's counts to ${limit}, walked`,
						);
						expect(walked.pages).toEqual([FLOWS_A_PAGE, FLOWS_A_PAGE, 20, 0]);
					}
					const named = order[30] ?? "";
					equal(
						yield* flowCounts(store, { after: `${named}.none`, limit: 100 }),
						want(rows, order.slice(31, 31 + FLOWS_A_PAGE), 100),
						`the page after ${named}.none, a name no flow holds`,
					);
					equal(
						(yield* flowCounts(store, { after: order.at(-1), limit: 100 }))
							.flows,
						[],
						"the page after the last flow",
					);
					const entriesOf = (node: PlanNode) =>
						node["Node Type"] === "Bitmap Heap Scan" ? 0 : rowsOf(node);
					const readsWithin = (
						own: typeof rows,
						order: ReadonlyArray<string>,
						after: string | undefined,
					) =>
						Effect.gen(function* () {
							const flows = order
								.slice(after === undefined ? 0 : order.indexOf(after) + 1)
								.slice(0, FLOWS_A_PAGE);
							const limit = 100;
							equal(
								yield* flowCounts(store, { after, limit }),
								want(own, flows, limit),
								`the page after ${after ?? "none"} of ${order.length} flows`,
							);
							const ideal = [
								own,
								...flows.map((flow) => own.filter((row) => row.flow === flow)),
							]
								.map((each) => countsOf(each, limit + 1))
								.reduce(
									(sum, { open, ended }) =>
										sum +
										Object.values(open).reduce((n, c) => n + c.count, 0) +
										ended.count,
									0,
								);
							const nodes = yield* scanNodesOf(store)((watched) =>
								flowCounts(watched, { after, limit }),
							);
							const at = `the page after ${after ?? "none"} of ${order.length} flows: ${nodes.map(wordsOf).join("; ")}`;
							expect(
								{
									removed: nodes.reduce(
										(n, node) =>
											n +
											((node["Rows Removed by Filter"] ?? 0) +
												(node["Rows Removed by Index Recheck"] ?? 0)) *
												node["Actual Loops"],
										0,
									),
									tableScans: nodes.filter(
										(node) => node["Node Type"] === "Seq Scan",
									).length,
								},
								at,
							).toEqual({ removed: 0, tableScans: 0 });
							expect(
								nodes.reduce((n, node) => n + entriesOf(node), 0),
								at,
							).toBeLessThanOrEqual(
								ideal +
									INSTANCE_STATES.length * FLOWS_A_PAGE +
									nodes.reduce(
										(n, node) => n + Math.ceil(node["Actual Loops"] / 2),
										0,
									),
							);
						});
					for (const after of [undefined, order[49], order[99]]) {
						yield* readsWithin(rows, order, after);
					}
					yield* sql.unsafe(
						"DELETE FROM instances WHERE flow <> 'many.big' AND flow NOT IN (SELECT DISTINCT flow FROM instances ORDER BY flow LIMIT 4)",
					);
					yield* sql.unsafe("ANALYZE instances");
					const few = yield* flowOrder(store);
					expect(few.length).toBe(5);
					yield* readsWithin(yield* allRows(store), few, undefined);
				}),
			),
		),
	);
});

const KINDRED = 4;
const HOLDS = 14;
const MARKED = "%_:#";
const HELD_FLOWS = [FLOW, "H.g", "H.h"];
const HOLDINGS: ReadonlyArray<HoldReason | "bench" | undefined> = [
	...HOLD_REASONS,
	"bench",
	undefined,
];

const holdings = (store: PostgresStore, seed: number, parent: string) =>
	Effect.gen(function* () {
		const random = seeded(seed);
		const pick = <A>(from: ReadonlyArray<A>): A =>
			from[Math.floor(random() * from.length)] as A;
		const ids: Array<string> = [];
		const top = (id: string) => store.highest(id);
		const hold = () => {
			const reason = pick(HOLDINGS);
			return {
				type: "flow_held",
				...(reason === undefined ? {} : { reason }),
				failures: 5,
				error: "e",
				inbox: 0,
				worker: "w",
			};
		};
		for (let k = 0; k < HOLDS; k += 1) {
			const child = k === 0;
			const id = child
				? childOf(parent, `${MARKED}${seed}`)
				: `${pick(HELD_FLOWS)}:${seed}.${k}${MARKED}${k}`;
			const flow = child ? FLOW : (id.split(":")[0] as string);
			if (child) {
				yield* store.append([
					{
						entityId: parent,
						facts: [{ type: "step_completed", step: "spawn", entities: [id] }],
						after: yield* top(parent),
					},
					{
						entityId: id,
						facts: [
							{
								type: "flow_started",
								flow,
								input: {},
								version: "1",
								parent,
							},
						],
						after: 0,
					},
				]);
			} else {
				yield* store.append([
					{
						entityId: id,
						facts: [{ type: "flow_started", flow, input: {}, version: "1" }],
						after: 0,
					},
				]);
			}
			ids.push(id);
			for (let n = 1 + Math.floor(random() * 4); n > 0; n -= 1) {
				const by = random() < 0.6 ? { by: `user:ada:${seed}` } : {};
				const fact = pick([
					hold(),
					hold(),
					{ type: "flow_resumed", signal: 0, ...by, worker: "w" },
					{ type: "flow_failed", error: "ended", ...by, reason: "r" },
				]);
				yield* store.append([
					{ entityId: id, facts: [fact as never], after: yield* top(id) },
				]);
			}
		}
		return ids;
	});

const heldOf =
	(reason: HoldReason | undefined, flow: string | undefined) =>
	(row: InstanceRead) =>
		row.life.state === "held" &&
		holdReasonOf(row.life.hold) === reason &&
		(flow === undefined || row.flow === flow);

test(`on Postgres, after each of ${KINDRED} random histories of ${LENGTH} and ${HOLDS} instances more of ${HELD_FLOWS.length} flows at ids holding ${MARKED}, held for every reason, for a word not among them and for none, resumed and ended from outside: each reason's held rows, of every flow and of each, walked a page of ${PAGE} at a time in the open rows' order, and after a row of it as it stood before it moved; each reason's and none's counted to a limit; each instance's acts newest first, none after another entity's fact; and each flow's facts with its children's, every segment of each, newest first by id, after another entity's fact from its place, none after a fact never written; a reason not among them or with a state not held, a limit of 0 and a count over its most each dying`, async () => {
	await withTestDatabase((url) =>
		Effect.runPromise(
			Effect.scoped(
				Effect.gen(function* () {
					const store = yield* postgresStore(url);
					yield* store.setup;
					const met = {
						reasons: new Set<string>(),
						none: 0,
						acts: 0,
						moved: 0,
						families: 0,
					};
					for (let seed = 1; seed <= KINDRED; seed += 1) {
						const at = `seed ${2_000 + seed}`;
						const { flows } = yield* history(
							store,
							2_000 + seed,
							LENGTH,
							() => Effect.void,
						);
						const parent = [...flows][0] as string;
						const first = yield* holdings(store, 3_000 + seed, parent);
						const stood: Array<readonly [HoldReason, InstanceRead]> = [];
						for (const reason of HOLD_REASONS) {
							const page = yield* statePage(store, { reason, limit: WHOLE });
							const middle = page[Math.floor(page.length / 2)];
							if (middle === undefined) continue;
							stood.push([reason, middle]);
							yield* store.append([
								{
									entityId: middle.id,
									facts: [{ type: "flow_resumed", signal: 0, worker: "w" }],
									after: yield* store.highest(middle.id),
								},
							]);
						}
						const later = yield* holdings(store, 4_000 + seed, parent);
						const rows = yield* allRows(store);
						for (const [reason, after] of stood) {
							met.moved += 1;
							equal(
								(yield* statePage(store, {
									reason,
									before: after,
									limit: WHOLE,
								})).map(idOf),
								rows
									.filter(heldOf(reason, undefined))
									.filter((row) => needsYouFirst(row, after) > 0)
									.sort(needsYouFirst)
									.map(idOf),
								`${at}: the ${reason} rows after ${after.id} as it stood`,
							);
						}
						const counted = new Map<string, number>();
						for (const row of rows) {
							if (!(OPEN_STATES as ReadonlyArray<string>).includes(row.state)) {
								continue;
							}
							const key = `${row.flow} at ${row.version}`;
							counted.set(key, (counted.get(key) ?? 0) + 1);
						}
						equal(
							(yield* openVersions(store))
								.map((each) => `${each.flow} at ${each.version}: ${each.count}`)
								.sort(),
							[...counted].map(([key, count]) => `${key}: ${count}`).sort(),
							`${at}: the open rows of each flow at each version`,
						);
						for (const flow of [undefined, ...HELD_FLOWS]) {
							for (const reason of HOLD_REASONS) {
								const want = rows
									.filter(heldOf(reason, flow))
									.sort(needsYouFirst);
								if (want.length > 0) met.reasons.add(reason);
								equal(
									(yield* rowsWalked((before: Key | undefined) =>
										statePage(store, {
											state: "held",
											reason,
											flow,
											before,
											limit: PAGE,
										}),
									)).map(idOf),
									want.map(idOf),
									`${at}: ${flow ?? "every flow"}'s ${reason} rows`,
								);
							}
							const none = rows.filter(heldOf(undefined, flow)).length;
							if (flow === undefined) met.none += none;
							for (const limit of [1, 2, HELD_COUNT_MOST]) {
								equal(
									yield* heldCounts(store, { flow, limit }),
									{
										reasons: Object.fromEntries(
											HOLD_REASONS.map((reason) => [
												reason,
												cappedTo(
													rows.filter(heldOf(reason, flow)).length,
													limit,
												),
											]),
										),
										none: cappedTo(none, limit),
									},
									`${at}: ${flow ?? "every flow"}'s held rows counted to ${limit}`,
								);
							}
						}
						const facts = yield* store.sql<{
							readonly at: string;
							readonly entity_id: string;
							readonly seq: number;
						}>`SELECT id::text AS at, entity_id, seq FROM facts ORDER BY facts.id DESC`.pipe(
							Effect.orDie,
						);
						const point = ({
							entityId,
							seq,
						}: {
							entityId: string;
							seq: number;
						}) => ({
							entityId,
							seq,
						});
						for (const id of [...flows, ...first, ...later]) {
							const acts = (yield* store.load(id)).filter(isAct).reverse();
							met.acts += acts.length;
							equal(
								(yield* walk(
									(before) => actsOn(store, { id, before, limit: PAGE }),
									point,
									PAGE,
								)).map(point),
								acts.map(point),
								`${at}: ${id}'s acts newest first`,
							);
							const stranger = facts.find((fact) => fact.entity_id !== id);
							if (stranger !== undefined) {
								equal(
									yield* actsOn(store, {
										id,
										before: { entityId: stranger.entity_id, seq: stranger.seq },
										limit: WHOLE,
									}),
									[],
									`${at}: none of ${id}'s acts after another entity's fact`,
								);
							}
						}
						for (const id of flows) {
							const threads = new Set(
								rows
									.filter((row) => row.parent === id && row.state !== "closed")
									.map((row) => row.thread),
							);
							const family = new Set([
								id,
								...rows.filter((row) => threads.has(row.thread)).map(idOf),
							]);
							if (family.size > 1) met.families += 1;
							const theirs = facts.filter((fact) => family.has(fact.entity_id));
							const asPoint = (fact: (typeof facts)[number]) => ({
								entityId: fact.entity_id,
								seq: fact.seq,
							});
							equal(
								(yield* walk(
									(before) => familyFacts(store, { id, before, limit: PAGE }),
									point,
									PAGE,
								)).map(point),
								theirs.map(asPoint),
								`${at}: ${id}'s facts with its children's, newest first`,
							);
							const stranger = facts[Math.floor(facts.length / 2)];
							if (stranger !== undefined && !family.has(stranger.entity_id)) {
								equal(
									(yield* familyFacts(store, {
										id,
										before: asPoint(stranger),
										limit: WHOLE,
									})).map(point),
									theirs
										.filter((fact) => BigInt(fact.at) < BigInt(stranger.at))
										.map(asPoint),
									`${at}: ${id}'s family after ${stranger.entity_id}'s fact, from its place`,
								);
							}
							equal(
								yield* familyFacts(store, {
									id,
									before: { entityId: `H.none${MARKED}`, seq: 1 },
									limit: WHOLE,
								}),
								[],
								`${at}: ${id}'s family after a fact never written`,
							);
						}
					}
					const refused: ReadonlyArray<Effect.Effect<unknown, unknown>> = [
						statePage(store, { reason: "bench" as HoldReason, limit: WHOLE }),
						statePage(store, {
							state: "waiting",
							reason: "failures",
							limit: WHOLE,
						}),
						statePage(store, { reason: "failures", limit: 0 }),
						heldCounts(store, { limit: 0 }),
						heldCounts(store, { limit: HELD_COUNT_MOST + 1 }),
						familyFacts(store, { id: FLOW, limit: 0 }),
						actsOn(store, { id: FLOW, limit: 0 }),
						actsOn(store, {
							id: FLOW,
							before: { entityId: `${FLOW}:other`, seq: 1 },
							limit: 0,
						}),
					];
					for (const read of refused) {
						const exit = yield* Effect.exit(read);
						expect(Exit.isFailure(exit) && Cause.hasDies(exit.cause)).toBe(
							true,
						);
					}
					expect(met.reasons).toEqual(new Set(HOLD_REASONS));
					expect(met.none).toBeGreaterThan(0);
					expect(met.acts).toBeGreaterThan(0);
					expect(met.moved).toBeGreaterThan(KINDRED);
					expect(met.families).toBeGreaterThan(KINDRED);
				}),
			),
		),
	);
});

test(`on Postgres, a flow and its children's segments, a closed one among them, ${FAMILY_MOST} journals in all are read whole newest first; one more is refused FamilyTooLarge, naming the flow`, async () => {
	await withTestDatabase((url) =>
		Effect.runPromise(
			Effect.scoped(
				Effect.gen(function* () {
					const store = yield* postgresStore(url);
					yield* store.setup;
					const id = `P.p:${MARKED}`;
					yield* store.append([
						{
							entityId: id,
							facts: [
								{ type: "flow_started", flow: "P.p", input: {}, version: "1" },
							],
							after: 0,
						},
					]);
					yield* store.sql.unsafe(
						`INSERT INTO instances (id, flow, thread, segment, parent, started_at, state, head, inbox, version, fold)
						SELECT $1 || '~' || i, 'P.c', $1 || '~' || CASE i WHEN 2 THEN 1 ELSE i END, CASE i WHEN 2 THEN 2 ELSE 1 END, $1,
							now(), CASE i WHEN 1 THEN 'closed' ELSE 'completed' END, 1, 0, '1', t.fold
						FROM generate_series(1, ${FAMILY_MOST - 1}) AS i JOIN instances AS t ON t.id = $1`,
						[id],
					);
					yield* store.sql.unsafe(
						`INSERT INTO facts (entity_id, seq, kind, payload)
						SELECT $1 || '~' || i, 1, 'flow_completed', '{}'::jsonb FROM generate_series(1, ${FAMILY_MOST - 1}) AS i`,
						[id],
					);
					const whole = yield* store.sql<{
						readonly entity_id: string;
						readonly seq: number;
					}>`SELECT entity_id, seq FROM facts WHERE entity_id = ${id} OR entity_id LIKE ${`${id.replaceAll("%", "\\%").replaceAll("_", "\\_")}~%`} ORDER BY id DESC`.pipe(
						Effect.orDie,
					);
					expect(whole).toHaveLength(FAMILY_MOST);
					expect(
						(yield* familyFacts(store, { id, limit: WHOLE })).map((fact) => ({
							entity_id: fact.entityId,
							seq: fact.seq,
						})),
					).toEqual(whole);
					yield* store.sql.unsafe(
						`INSERT INTO instances (id, flow, thread, segment, parent, started_at, state, head, inbox, version, fold)
						SELECT $1 || '~more', 'P.c', $1 || '~more', 1, $1, now(), 'completed', 1, 0, '1', fold FROM instances WHERE id = $1`,
						[id],
					);
					const refused = yield* Effect.flip(
						familyFacts(store, { id, limit: 1 }),
					);
					expect(refused).toBeInstanceOf(FamilyTooLarge);
					expect(refused.message).toContain(id);
				}),
			),
		),
	);
});

test("a flow's failures all counted at each version but the one given, past a thousand; ten named, newest first; one ended from outside, `ended` in its row, in none", async () => {
	await withTestDatabase((url) =>
		Effect.runPromise(
			Effect.scoped(
				Effect.gen(function* () {
					const store = yield* postgresStore(url);
					yield* store.setup;
					const failed = (
						flow: string,
						name: string,
						version: string,
						reason?: string,
					) => ({
						entityId: `${flow}:${name}`,
						facts: [
							{ type: "flow_started", flow, input: null, version },
							{
								type: "flow_failed",
								error: "x",
								...(reason === undefined ? {} : { reason }),
							},
						],
					});
					const many = Array.from({ length: 1_001 }, (_, k) => `f${1000 + k}`);
					const outside = `${FLOW}:outside`;
					yield* store.append([failed("Other.flow", "x", "1")]);
					yield* store.append([failed(FLOW, "first", "0")]);
					yield* Effect.sleep("5 millis");
					yield* store.append([
						...many.map((name) => failed(FLOW, name, "1")),
						failed(FLOW, "current", "2"),
						failed(FLOW, "outside", "1", "x"),
					]);
					expect(
						yield* failedVersions(store, { flow: FLOW, version: "2" }),
					).toEqual([
						{
							version: "1",
							count: many.length,
							newest: many
								.toReversed()
								.slice(0, FAILED_NAMED)
								.map((name) => `${FLOW}:${name}`),
						},
						{ version: "0", count: 1, newest: [`${FLOW}:first`] },
					]);
					expect((yield* store.instance(outside))?.state).toBe("ended");
				}),
			),
		),
	);
});

test("the open instances of a database whose rows hold no version yet are counted at the version each was started at", async () => {
	await withTestDatabase((url) =>
		Effect.runPromise(
			Effect.scoped(
				Effect.gen(function* () {
					const store = yield* postgresStore(url);
					yield* store.setup;
					const started = (flow: string, id: string, version: string) => ({
						entityId: `${flow}:${id}`,
						facts: [{ type: "flow_started", flow, input: null, version }],
						after: 0,
					});
					yield* store.append([
						started("P.one", "a", "1"),
						started("P.one", "b", "2"),
						started("P.one", "c", "2"),
						started("P.two", "a", "1"),
					]);
					const counted = yield* openVersions(store);
					expect(counted).toEqual([
						{ flow: "P.one", version: "1", count: 1 },
						{ flow: "P.one", version: "2", count: 2 },
						{ flow: "P.two", version: "1", count: 1 },
					]);
					yield* store.sql`ALTER TABLE instances DROP COLUMN version`;
					expect(yield* openVersions(store)).toEqual(counted);
				}),
			),
		),
	);
});
