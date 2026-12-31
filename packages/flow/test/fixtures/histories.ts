import { isDeepStrictEqual } from "node:util";
import { Effect } from "effect";
import { expect } from "vitest";
import { RETRY } from "../../src/constants.js";
import { endWrites, takenBounds } from "../../src/flow.js";
import {
	childOf,
	endedSignal,
	entityOf,
	type FlowId,
	flowOn,
	flowParty,
	inboxOf,
	nextSegment,
	segmentOf,
	threadOf,
} from "../../src/id.js";
import {
	dueAt,
	type Instance,
	instanceOf,
	rowOf,
	startsAFlow,
} from "../../src/instances.js";
import {
	CLOSED,
	dueOf,
	instanceState,
	lifecycleOf,
	wakes,
} from "../../src/lifecycle.js";
import { runnable } from "../../src/runner.js";
import {
	type Fact,
	type NewFact,
	rewind,
	StaleWrite,
	type Store,
	type StoreError,
	visible,
	type Write,
} from "../../src/store.js";

export const seeded = (seed: number): (() => number) => {
	let a = seed >>> 0;
	return () => {
		a = (a + 0x6d2b79f5) >>> 0;
		let t = a;
		t = Math.imul(t ^ (t >>> 15), t | 1);
		t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
		return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
	};
};

export const FLOW = "H.f";

const NAMES = ["a", "b", "c"];
const SENDERS = ["H.s:1", "H.s:2"];
const STEPS = ["s1", "s2"];
const KINDS = [
	"step_started",
	"step_attempted",
	"step_completed",
	"step_failed",
	"step_conflicted",
	"wait_started",
	"wait_ended",
	"run_failed",
	"run_failed",
	"flow_held",
	"flow_resumed",
	"flow_completed",
	"flow_failed",
];

export interface Written {
	readonly flows: Set<string>;
	readonly others: Set<string>;
}

export const history = (
	store: Store,
	seed: number,
	length: number,
	check: (written: Written, at: string) => Effect.Effect<void, StoreError>,
): Effect.Effect<Written, StoreError> =>
	Effect.gen(function* () {
		const random = seeded(seed);
		const pick = <A>(from: ReadonlyArray<A>): A =>
			from[Math.floor(random() * from.length)] as A;
		const chance = (p: number) => random() < p;
		const written: Written = { flows: new Set(), others: new Set() };
		let made = 0;
		const top = (entityId: string) => store.highest(entityId);
		const clock = yield* store.clock;

		const factOf = (kind: string, inbox: number): NewFact => {
			const step = pick(STEPS);
			const name = pick(NAMES);
			switch (kind) {
				case "step_started":
				case "step_completed":
				case "step_failed":
					return { type: kind, step, worker: "w" };
				case "step_attempted":
					return {
						type: kind,
						step,
						attempt: 1 + Math.floor(random() * 3),
						error: "e",
					};
				case "step_conflicted":
					return { type: kind, step, entityId: "Order:1", seq: 1, worker: "w" };
				case "wait_started":
					return {
						type: kind,
						name,
						kind: pick(["signal", "signal", "timer", "guard"]),
						...(chance(0.4) ? { or: [pick(NAMES)] } : {}),
						...(chance(0.3) ? { above: Math.floor(random() * 4) } : {}),
						...(chance(0.6)
							? { until: clock + Math.floor(random() * 60_000) - 30_000 }
							: {}),
						...(chance(0.3) ? { from: pick(SENDERS) } : {}),
						worker: "w",
					};
				case "wait_ended":
					return {
						type: kind,
						name,
						...(chance(0.6) ? { signal: 1 + Math.floor(random() * 5) } : {}),
						...(chance(0.3)
							? {
									took: chance(0.2) ? endedSignal(pick(SENDERS)) : pick(NAMES),
								}
							: {}),
						worker: "w",
					};
				case "flow_held":
					return {
						type: kind,
						reason: "failures",
						failures: 5,
						error: "e",
						inbox,
						worker: "w",
					};
				case "flow_resumed":
					return { type: kind, signal: inbox, worker: "w" };
				case "flow_completed":
					return { type: kind, result: null, worker: "w" };
				case "flow_failed":
					return {
						type: kind,
						error: "e",
						...(chance(0.5) ? { reason: "r" } : { worker: "w" }),
					};
				default:
					return { type: kind, worker: "w", error: "e" };
			}
		};

		const start = (
			extra: { readonly by?: string; readonly parent?: string } = {},
		): NewFact => ({
			type: "flow_started",
			flow: FLOW,
			input: {},
			version: "1",
			...extra,
		});

		const append = (writes: ReadonlyArray<Write>) =>
			store.append(writes).pipe(
				Effect.catchIf(
					(error): error is StaleWrite => error instanceof StaleWrite,
					() => Effect.succeed([]),
				),
			);

		for (let at = 0; at < length; at += 1) {
			const flows = [...written.flows];
			const action =
				flows.length === 0
					? "start"
					: pick([
							"start",
							"journal",
							"journal",
							"journal",
							"journal",
							"signal",
							"signal",
							"child",
							"end",
							"close",
							"rewind",
							"domain",
							"thread",
							"fork",
						]);
			const id = flows.length === 0 ? "" : pick(flows);
			if (action === "start") {
				made += 1;
				const fresh =
					made % 5 === 0
						? `agent:${seed}.${made}`
						: flowOn(FLOW, `${seed}.${made}`);
				const facts: Array<NewFact> = [
					start(
						chance(0.7) ? { by: `user:${pick(["ada", "bob"])}:${seed}` } : {},
					),
				];
				if (chance(0.3)) {
					facts.push(factOf("step_started", 0));
					if (chance(0.5)) facts.push({ type: "rewound", to: 1 });
					facts.push(factOf(pick(KINDS), 0));
				}
				yield* append([{ entityId: fresh, facts, after: 0 }]);
				written.flows.add(fresh);
			} else if (action === "journal") {
				const inbox = yield* top(inboxOf(id));
				const facts = Array.from({ length: 1 + Math.floor(random() * 3) }, () =>
					factOf(pick(KINDS), inbox),
				);
				const writes: Array<Write> = [
					{ entityId: id, facts, after: yield* top(id) },
				];
				if (chance(0.2)) {
					writes.unshift({
						entityId: "Order:1",
						facts: [{ type: "OrderPlaced" }],
						versions: { OrderPlaced: 1 },
					});
					written.others.add("Order:1");
				}
				yield* append(writes);
			} else if (action === "signal") {
				const target = chance(0.1) ? `H${seed}.ghost:${made}` : id;
				const entityId = inboxOf(target);
				const ending = chance(0.15) ? pick(SENDERS) : undefined;
				const fact: NewFact =
					ending !== undefined
						? {
								type: "message_received",
								name: endedSignal(ending),
								payload: { ended: "completed", result: at },
								from: chance(0.8) ? flowParty(ending) : "user:ada",
							}
						: {
								type: "message_received",
								name: chance(0.2) ? RETRY : pick(NAMES),
								payload: at,
								...(chance(0.5)
									? {
											from: chance(0.5) ? "user:ada" : flowParty(pick(SENDERS)),
										}
									: {}),
							};
				yield* append([
					chance(0.5)
						? { entityId, facts: [fact] }
						: { entityId, facts: [fact], after: yield* top(entityId) },
				]);
				if (target !== id) written.others.add(target);
			} else if (action === "child") {
				made += 1;
				const child = childOf(id, made);
				yield* append([
					{
						entityId: id,
						facts: [
							{ type: "step_completed", step: "spawn", entities: [child] },
							...(chance(0.6)
								? [
										{
											type: "wait_started",
											name: pick(NAMES),
											kind: "signal",
											from: child,
											worker: "w",
										},
									]
								: []),
						],
						after: yield* top(id),
					},
					{
						entityId: child,
						facts: [start({ by: "user:ada", parent: id })],
						after: 0,
					},
				]);
				written.flows.add(child);
			} else if (action === "end") {
				const [first] = yield* store.load(id, { upTo: 1 });
				const completes = chance(0.5);
				yield* append([
					{
						entityId: id,
						facts: [
							completes
								? { type: "flow_completed", result: at, worker: "w" }
								: { type: "flow_failed", error: "e", worker: "w" },
						],
						after: yield* top(id),
					},
					...(yield* endWrites(
						store,
						id,
						first?.payload.parent,
						completes
							? { ended: "completed", result: at }
							: { ended: "failed", error: "e" },
					)),
				]);
			} else if (action === "close") {
				const next = nextSegment(id as FlowId);
				const [first] = yield* store.load(id, { upTo: 1 });
				const own: { readonly [key: string]: unknown } = first?.payload ?? {};
				const inbox = inboxOf(id);
				const bounds = [...takenBounds(visible(yield* store.load(id)))];
				const carried = chance(0.5);
				yield* append([
					{
						entityId: id,
						facts: [
							{ type: "step_completed", step: "close", result: next },
							{ type: "flow_closed", to: next, worker: "w" },
						],
						after: yield* top(id),
					},
					{
						entityId: next,
						facts: [
							{
								...start(),
								version: chance(0.3) ? "2" : "1",
								...(typeof own.by === "string" ? { by: own.by } : {}),
								...(typeof own.parent === "string"
									? { parent: own.parent }
									: {}),
								...(bounds.length === 0 ? {} : { bounds }),
							},
						],
						after: 0,
					},
					...(carried
						? [
								{
									entityId: inbox,
									facts: [
										{ type: "message_received", name: pick(NAMES), payload: 0 },
									],
									after: yield* top(inbox),
								},
							]
						: []),
				]);
				written.flows.add(next);
			} else if (action === "rewind") {
				const head = yield* top(id);
				const to = 1 + Math.floor(random() * head);
				if (chance(0.5)) {
					yield* rewind(store, id, to).pipe(
						Effect.catchIf(
							(error): error is StaleWrite => error instanceof StaleWrite,
							() => Effect.succeed([]),
						),
					);
				} else {
					yield* append([
						{ entityId: id, facts: [{ type: "rewound", to }], after: head },
					]);
				}
			} else if (action === "domain") {
				const onFlow = chance(0.3);
				const entityId = onFlow
					? pick([id, inboxOf(id)])
					: `Order:${1 + Math.floor(random() * 3)}`;
				yield* append([
					{
						entityId,
						facts: [{ type: "OrderPlaced" }],
						versions: { OrderPlaced: 1 },
					},
				]);
				if (!onFlow) written.others.add(entityId);
			} else if (action === "thread") {
				const thread = threadOf(segmentOf(id).first);
				yield* append([
					{
						entityId: thread,
						facts: [{ type: "thread_held", flow: id }],
					},
				]);
				written.others.add(thread);
			} else {
				made += 1;
				const head = yield* top(id);
				const forked = yield* store
					.fork(id, 1 + Math.floor(random() * head), `f${made}`)
					.pipe(
						Effect.catchIf(
							(error): error is StaleWrite => error instanceof StaleWrite,
							() => Effect.succeed(undefined),
						),
					);
				for (const copy of forked === undefined
					? []
					: [forked.id, ...forked.entities]) {
					const [first] = yield* store.load(copy, { upTo: 1 });
					if (first?.seq === 1 && first.kind === "flow_started") {
						written.flows.add(copy);
					} else {
						written.others.add(copy);
					}
				}
			}
			yield* check(written, `seed ${seed}, append ${at} (${action})`);
		}
		return written;
	});

export const dueByRule = (
	journal: ReadonlyArray<Fact>,
	inbox: ReadonlyArray<Fact>,
): Date | undefined => {
	const shown = visible(journal);
	const life = lifecycleOf(shown);
	const bounds = takenBounds(shown);
	const woken = inbox.some((fact) => wakes(life, bounds, fact));
	return dueAt(dueOf(life, bounds), woken) ?? undefined;
};

/** Asserted only where the two differ: an assertion built for each of thousands of rows takes most of the run. */
const equal = (got: unknown, want: unknown, at: string): void => {
	if (!isDeepStrictEqual(got, want)) expect(got, at).toEqual(want);
};
const same = (got: unknown, want: unknown, at: string): void => {
	if (!Object.is(got, want)) expect(got, at).toBe(want);
};

interface Folded {
	readonly tops: string;
	readonly row: Instance;
	readonly due: Date | undefined;
}

const folds = new WeakMap<Store, Map<string, Folded>>();

export const rowsAreTheFold = (
	store: Store,
	written: Written,
	at: string,
): Effect.Effect<
	{ readonly now: number; readonly due: ReadonlySet<string> },
	StoreError
> =>
	Effect.gen(function* () {
		const now = yield* store.clock;
		const due = new Set<string>();
		const held = folds.get(store) ?? new Map<string, Folded>();
		folds.set(store, held);
		for (const id of written.flows) {
			const tops = `${yield* store.highest(id)}/${yield* store.highest(inboxOf(id))}`;
			let want = held.get(id);
			if (want?.tops !== tops) {
				const journal = yield* store.load(id);
				const inbox = yield* store.load(inboxOf(id));
				same(startsAFlow(journal), true, `${at}: ${id}`);
				const shown = visible(journal);
				const row = instanceOf(rowOf(id, journal, shown, inbox));
				same(row.state, instanceState(lifecycleOf(shown)), `${at}: ${id}`);
				same(row.head, journal.at(-1)?.seq, `${at}: ${id}`);
				want = { tops, row, due: dueByRule(journal, inbox) };
				held.set(id, want);
			}
			const got = yield* store.instance(id);
			equal(
				(yield* store.instance(nextSegment(id as FlowId))) !== undefined
					? { ...got, inbox: want.row.inbox }
					: got,
				want.row,
				`${at}: ${id}`,
			);
			equal(got?.due, want.due, `${at}: ${id}`);
			const runs = want.due !== undefined && want.due.getTime() <= now;
			same(yield* runnable(store, id, now), runs, `${at}: ${id}`);
			if (runs) due.add(id);
		}
		for (const id of written.others) {
			same(yield* store.instance(id), undefined, `${at}: ${id}`);
		}
		return { now, due };
	});

const newestFirst = (a: Instance, b: Instance): number =>
	b.startedAt.getTime() - a.startedAt.getTime() ||
	Buffer.compare(Buffer.from(b.id), Buffer.from(a.id));

export const listsAreTheRows = (
	store: Store,
	written: Written,
	at: string,
): Effect.Effect<void, StoreError> =>
	Effect.gen(function* () {
		const rows: Array<Instance> = [];
		for (const id of written.flows) {
			const row = yield* store.instance(id);
			if (row !== undefined) rows.push(row);
		}
		const people = [
			...new Set(rows.flatMap((row) => (row.by === undefined ? [] : [row.by]))),
		];
		for (const by of people) {
			const listed = rows
				.filter(
					(row) =>
						row.by === by &&
						row.flow === FLOW &&
						entityOf(row.thread, FLOW) !== undefined &&
						row.parent === undefined &&
						row.state !== CLOSED,
				)
				.sort(newestFirst);
			equal(
				yield* store.instances({ flow: FLOW, by, limit: 1000 }),
				listed,
				`${at}: ${by}`,
			);
			const paged: Array<Instance> = [];
			let before: string | undefined;
			for (;;) {
				const page = yield* store.instances({
					flow: FLOW,
					by,
					before,
					limit: 3,
				});
				paged.push(...page);
				if (page.length < 3) break;
				before = page.at(-1)?.id;
			}
			equal(paged, listed, `${at}: ${by}, paged`);
			equal(
				yield* store.instances({
					flow: FLOW,
					by,
					before: `${FLOW}:none`,
					limit: 1000,
				}),
				[],
				`${at}: ${by} after an id no row holds`,
			);
			const others = [
				rows.find((row) => row.by !== by),
				rows.find(
					(row) => row.by === by && entityOf(row.thread, FLOW) === undefined,
				),
			];
			for (const other of others) {
				if (other === undefined) continue;
				equal(
					yield* store.instances({
						flow: FLOW,
						by,
						before: other.id,
						limit: 1000,
					}),
					[],
					`${at}: ${by} after ${other.id}`,
				);
			}
		}
	});
