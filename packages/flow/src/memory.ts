import { Effect, Queue, Stream } from "effect";
import { EVERY } from "./constants.js";
import { inboxOf, isRequestId } from "./id.js";
import {
	byEntity,
	type InstanceRow,
	type InstancesQuery,
	instanceOf,
	pageOf,
	planOf,
	readOf,
	rowOf,
	settled,
	startedIn,
	startsAFlow,
	type Touched,
	touchedBy,
	wakingOf,
} from "./instances.js";
import {
	addressesOf,
	movedRequests,
	openedFor,
	projectOpenRequest,
	type RequestAddress,
	type WaitingCountQuery,
	type WaitingQuery,
	waitingOf,
} from "./request.js";
import type {
	AppendOptions,
	Fact,
	Forked,
	Store,
	SubscribeOptions,
	Write,
} from "./store.js";
import {
	badVersion,
	ceilings,
	countedTo,
	deliver,
	forkMap,
	guarded,
	looseFence,
	StaleWrite,
	StoreError,
	storable,
	versionOf,
	visible,
} from "./store.js";

export interface MemoryStoreOptions {
	readonly clock?: (() => number) | undefined;
	readonly facts?: ReadonlyArray<Fact> | undefined;
}

export const memoryStore = (options: MemoryStoreOptions = {}): Store => {
	const now = options.clock ?? (() => Date.now());
	const rows = new Map<string, Array<Fact>>();
	for (const fact of options.facts ?? []) {
		const held = rows.get(fact.entityId) ?? [];
		if (held.some((row) => row.seq === fact.seq)) {
			throw new Error(
				`memoryStore: two facts given at ${fact.entityId}'s seq ${fact.seq}; next: give each seq once`,
			);
		}
		held.push({
			...fact,
			payload: JSON.parse(JSON.stringify(fact.payload)),
			recordedAt: new Date(fact.recordedAt.getTime()),
		});
		rows.set(fact.entityId, held);
	}
	const instances = new Map<string, InstanceRow>();
	const inOrder = (facts: ReadonlyArray<Fact>): Array<Fact> =>
		[...facts].sort((a, b) => a.seq - b.seq);
	const folded = (
		id: string,
		held: ReadonlyArray<Fact>,
		inbox: ReadonlyArray<Fact>,
	): InstanceRow | undefined => {
		const journal = inOrder(held);
		return startsAFlow(journal)
			? rowOf(id, journal, visible(journal), inOrder(inbox))
			: undefined;
	};
	const inboxIn = (
		id: string,
		from: ReadonlyMap<string, ReadonlyArray<Fact>>,
	): ReadonlyArray<Fact> =>
		from.get(inboxOf(id)) ?? rows.get(inboxOf(id)) ?? [];
	for (const [id, held] of rows) {
		const row = folded(id, held, inboxIn(id, rows));
		if (row !== undefined) instances.set(id, row);
	}
	const openings = new Map<string, number>();
	const openRequests = new Map<string, ReadonlyArray<RequestAddress>>();
	const projectedOf = (
		ids: ReadonlyArray<string>,
		held: (id: string) => ReadonlyArray<Fact>,
	): ReadonlyArray<readonly [string, ReadonlyArray<RequestAddress>]> =>
		ids.map((id) => [id, projectOpenRequest(visible(inOrder(held(id))))]);
	const project = (
		projected: ReadonlyArray<readonly [string, ReadonlyArray<RequestAddress>]>,
	) => {
		for (const [id, on] of projected) {
			if (!openings.has(id)) openings.set(id, openings.size + 1);
			if (on.length === 0) openRequests.delete(id);
			else openRequests.set(id, on);
		}
	};
	const rebuildOpen = () => {
		openRequests.clear();
		project(
			projectedOf(
				[...rows.keys()].filter(isRequestId),
				(id) => rows.get(id) ?? [],
			),
		);
		return [...openRequests.values()].reduce((n, on) => n + on.length, 0);
	};
	rebuildOpen();
	const currentOf = (first: string): string | undefined =>
		[...instances.values()]
			.filter((row) => row.thread === first)
			.sort((a, b) => b.segment - a.segment)[0]?.id;
	const settledIn = (row: InstanceRow, inbox: ReadonlyArray<Fact>) => {
		const { reads, wakes } = wakingOf(row);
		const found = inOrder(inbox).find(
			(fact) =>
				fact.kind === "message_received" &&
				reads.some(
					([name, after]) => fact.payload.name === name && fact.seq > after,
				) &&
				wakes(fact),
		);
		return settled(row, found === undefined ? [] : [found]);
	};
	const keep = (
		{ ids: journals, threads }: Touched,
		landed: ReadonlyMap<string, ReadonlyArray<Fact>>,
		staged: ReadonlyMap<string, ReadonlyArray<Fact>>,
	): Map<string, InstanceRow> => {
		const kept = new Map<string, InstanceRow>();
		const opened = new Set<string>();
		for (const thread of threads) {
			const found = startedIn(thread, journals, landed) ?? currentOf(thread);
			if (found !== undefined) opened.add(found);
		}
		const ids = [...new Set([...journals, ...opened])].sort();
		for (const id of ids) {
			const plan = planOf(
				id,
				landed,
				instances.get(id),
				opened.has(id) ? (landed.get(inboxOf(id)) ?? []) : [],
			);
			const row =
				plan.plan === "whole"
					? folded(id, staged.get(id) ?? [], inboxIn(id, staged))
					: plan.plan === "none"
						? undefined
						: plan.reads === undefined
							? plan.row
							: settledIn(plan.row, inboxIn(id, staged));
			if (row !== undefined) kept.set(id, row);
		}
		return kept;
	};
	let stamped = (options.facts ?? []).reduce(
		(max, fact) => Math.max(max, fact.recordedAt.getTime()),
		Number.NEGATIVE_INFINITY,
	);
	function topOf(facts: ReadonlyArray<Fact>): number {
		return facts.reduce((max, fact) => Math.max(max, fact.seq), 0);
	}

	const subscribers = new Map<string, Set<() => void>>();
	const wake = (entityIds: Iterable<string>) => {
		for (const entityId of entityIds) {
			for (const told of subscribers.get(entityId) ?? []) told();
		}
	};

	const json = <A>(value: A): A => JSON.parse(JSON.stringify(value));

	const append = (writes: ReadonlyArray<Write>, options?: AppendOptions) =>
		Effect.suspend(
			(): Effect.Effect<ReadonlyArray<Fact>, StaleWrite | StoreError> => {
				const both = badVersion(writes);
				if (both !== undefined) return Effect.die(both);
				const loose = looseFence(writes);
				if (loose !== undefined) return Effect.die(loose);
				const staged = new Map<string, Array<Fact>>();
				const written: Array<Fact> = [];
				const recordedAt = new Date(Math.max(now(), stamped + 1));
				for (const write of writes) {
					const held = staged.get(write.entityId) ?? [
						...(rows.get(write.entityId) ?? []),
					];
					const base = write.after ?? topOf(held);
					const extra = write.derive?.(written) ?? {};
					for (const [index, given] of write.facts.entries()) {
						const fact = { ...given, ...extra };
						const seq = base + 1 + index;
						if (held.some((row) => row.seq === seq)) {
							return Effect.fail(
								new StaleWrite({ entityId: write.entityId, seq }),
							);
						}
						const row: Fact = {
							entityId: write.entityId,
							seq,
							kind: fact.type,
							payload: storable(fact),
							recordedAt,
							version: versionOf(write, fact.type),
						};
						held.push(row);
						written.push(row);
					}
					staged.set(write.entityId, held);
				}
				const fenced = writes.find(
					(write) =>
						write.facts.length === 0 &&
						write.after !== undefined &&
						topOf(staged.get(write.entityId) ?? []) !== write.after,
				);
				if (fenced?.after !== undefined) {
					return Effect.fail(
						new StaleWrite({
							entityId: fenced.entityId,
							seq: fenced.after + 1,
						}),
					);
				}
				const kept = keep(touchedBy(writes), byEntity(written), staged);
				const projected = projectedOf(
					movedRequests(written),
					(id) => staged.get(id) ?? [],
				);
				const copies: ReadonlyArray<Fact> = written.map((row) => ({
					...row,
					payload: json(row.payload),
				}));
				return Effect.forEach(
					options?.inline ?? [],
					(project) =>
						project(copies).pipe(
							Effect.mapError((cause) => new StoreError({ cause })),
						),
					{ discard: true },
				).pipe(
					Effect.map(() => {
						for (const [entityId, held] of staged) rows.set(entityId, held);
						for (const [id, row] of kept) instances.set(id, row);
						project(projected);
						if (written.length > 0) stamped = recordedAt.getTime();
						wake(staged.keys());
						return copies;
					}),
				);
			},
		);

	const fork = (entityId: string, upTo: number, tag: string) =>
		Effect.suspend(() => {
			const head = (rows.get(entityId) ?? [])
				.filter((fact) => fact.seq <= upTo)
				.sort((a, b) => a.seq - b.seq);
			const map = forkMap(entityId, head, tag);
			const rewrite = (payload: Fact["payload"]): Fact["payload"] => {
				let text = JSON.stringify(payload);
				for (const [from, to] of map) {
					text = text.replaceAll(JSON.stringify(from), JSON.stringify(to));
				}
				return JSON.parse(text);
			};
			const cut = head.at(-1)?.recordedAt.getTime();
			const ceiling = ceilings(rows.get(entityId) ?? [], upTo);
			const staged = new Map<string, Array<Fact>>();
			const copied: Array<Fact> = [];
			for (const [index, [from, to]] of map.entries()) {
				const source =
					index === 0
						? head
						: (rows.get(from) ?? []).filter(
								(fact) =>
									cut !== undefined &&
									fact.recordedAt.getTime() <= cut &&
									fact.seq <= (ceiling.get(from) ?? Number.POSITIVE_INFINITY),
							);
				const held = [...(rows.get(to) ?? [])];
				for (const fact of [...source].sort((a, b) => a.seq - b.seq)) {
					if (held.some((row) => row.seq === fact.seq)) {
						return Effect.fail(new StaleWrite({ entityId: to, seq: fact.seq }));
					}
					const copy = {
						...fact,
						entityId: to,
						payload: rewrite(fact.payload),
					};
					held.push(copy);
					copied.push(copy);
				}
				staged.set(to, held);
			}
			const kept = keep(
				touchedBy(map.map(([, to]) => ({ entityId: to }))),
				byEntity(copied),
				staged,
			);
			const projected = projectedOf(
				movedRequests(copied),
				(id) => staged.get(id) ?? [],
			);
			for (const [id, held] of staged) rows.set(id, held);
			for (const [id, row] of kept) instances.set(id, row);
			project(projected);
			wake(staged.keys());
			const [first, ...domain] = map;
			return Effect.succeed<Forked>({
				id: first?.[1] ?? entityId,
				entities: domain.map(([, to]) => to),
			});
		});

	const load = (
		entityId: string,
		range?: {
			readonly after?: number | undefined;
			readonly upTo?: number | undefined;
		},
	) =>
		Effect.sync(() => {
			const above = range?.after ?? Number.NEGATIVE_INFINITY;
			const upTo = range?.upTo ?? Number.POSITIVE_INFINITY;
			return [...(rows.get(entityId) ?? [])]
				.sort((a, b) => a.seq - b.seq)
				.filter((fact) => fact.seq > above && fact.seq <= upTo)
				.map((fact) => ({ ...fact, payload: json(fact.payload) }));
		});

	const highest = (entityId: string) =>
		Effect.sync(() => topOf(rows.get(entityId) ?? []));

	const highestOfKind = (entityId: string, kind: string) =>
		Effect.sync(() =>
			topOf((rows.get(entityId) ?? []).filter((fact) => fact.kind === kind)),
		);

	const named = (
		entityId: string,
		reads: ReadonlyArray<readonly [string, number]>,
		limit: number,
	) =>
		Effect.sync(() => {
			const held = inOrder(rows.get(entityId) ?? []);
			return reads
				.flatMap(([name, after]) =>
					held
						.filter(
							(fact) =>
								fact.kind === "message_received" &&
								(name === EVERY || fact.payload.name === name) &&
								fact.seq > after,
						)
						.slice(0, limit),
				)
				.sort((a, b) => a.seq - b.seq)
				.map((fact) => ({ ...fact, payload: json(fact.payload) }));
		});

	const current = (first: string) => Effect.sync(() => currentOf(first));

	const keyed = (entityId: string, key: string) =>
		Effect.sync(() => {
			const found = inOrder(rows.get(entityId) ?? []).find(
				(fact) => fact.kind === "message_received" && fact.payload.key === key,
			);
			return found === undefined
				? undefined
				: { ...found, payload: json(found.payload) };
		});

	const noLaterThan = (
		entityId: string,
		point: { readonly entityId: string; readonly seq: number },
	) =>
		Effect.sync(() => {
			const at = rows
				.get(point.entityId)
				?.find((fact) => fact.seq === point.seq)
				?.recordedAt.getTime();
			return at === undefined
				? []
				: (rows.get(entityId) ?? [])
						.filter((fact) => fact.recordedAt.getTime() <= at)
						.map((fact) => fact.seq)
						.sort((a, b) => a - b);
		});

	const subscribe = (entityId: string, options: SubscribeOptions) =>
		Stream.callback<Fact, StoreError>((out) =>
			Effect.gen(function* () {
				const wakes = yield* Queue.unbounded<void>();
				const told = () => {
					Queue.offerUnsafe(wakes, undefined);
				};
				const set = subscribers.get(entityId) ?? new Set();
				subscribers.set(entityId, set);
				set.add(told);
				yield* Effect.addFinalizer(() =>
					Effect.sync(() => {
						set.delete(told);
						if (set.size === 0) subscribers.delete(entityId);
					}),
				);
				let last = options.from;
				for (;;) {
					for (const fact of yield* load(entityId)) {
						if (fact.seq <= last) continue;
						deliver(entityId, last, fact);
						last = fact.seq;
						yield* Queue.offer(out, fact);
					}
					yield* Queue.take(wakes);
				}
			}),
		);

	const instance = (id: string) =>
		Effect.sync(() => {
			const row = instances.get(id);
			return row === undefined ? undefined : instanceOf(row);
		});

	const readRows = (ids: ReadonlyArray<string>) =>
		Effect.sync(() =>
			[...new Set(ids)]
				.sort((a, b) => Buffer.compare(Buffer.from(a), Buffer.from(b)))
				.flatMap((id) => {
					const row = instances.get(id);
					return row === undefined ? [] : [readOf(row)];
				}),
		);

	const listed = (query: InstancesQuery) =>
		Effect.sync(() => pageOf(instances.values(), query));

	const waitingOn = ({ person, before, limit }: WaitingQuery) => {
		const after =
			before === undefined
				? Number.POSITIVE_INFINITY
				: openedFor(inOrder(rows.get(before.request) ?? [])[0], person)
					? openings.get(before.request)
					: undefined;
		if (after === undefined) return [];
		const by = new Set<string>(addressesOf(person));
		const orderOf = (id: string) => openings.get(id) ?? 0;
		return [...openRequests]
			.filter(
				([id, on]) =>
					orderOf(id) < after && on.some((address) => by.has(address)),
			)
			.sort(([a], [b]) => orderOf(b) - orderOf(a))
			.slice(0, limit)
			.flatMap(([id]) => {
				const listed = waitingOf(
					id,
					visible(inOrder(rows.get(id) ?? [])).map((fact) => ({
						...fact,
						payload: json(fact.payload),
					})),
					person,
				);
				return listed === undefined ? [] : [listed];
			});
	};

	const waitingCount = ({ person, limit }: WaitingCountQuery) =>
		Effect.sync(() =>
			countedTo(waitingOn({ person, limit: limit + 1 }).length, limit),
		);

	return guarded({
		setup: Effect.void,
		verify: () => Effect.void,
		append,
		load,
		highest,
		highestOfKind,
		keyed,
		named,
		current,
		noLaterThan,
		clock: Effect.sync(now),
		fork,
		subscribe,
		instance,
		rows: readRows,
		instances: listed,
		waitingFor: (query: WaitingQuery) => Effect.sync(() => waitingOn(query)),
		waitingCount,
		rebuildOpenRequests: Effect.sync(rebuildOpen),
	});
};
