import {
	type AnyFlow,
	agentParty,
	type Calling,
	endedAs,
	entityOf,
	type Flow,
	type FlowEnd,
	type From,
	flowOn,
	holderOf,
	type InstanceState,
	JournalStore,
	type PartyId,
	partyOf,
	type Rule,
	repository,
	type StoreError,
	type StoreReads,
	stageSignal,
	stageStart,
} from "@psytogen/flow";
import { type LastSaid, lastSaidIn, serverHealth } from "@psytogen/runtime";
import { Effect } from "effect";
import { registeredFlow } from "../../providers/offers/offers.ts";
import { nextOf, type Page, type Paged } from "./page.ts";

export const healthNow = repository(() => serverHealth);

export const starterOf = repository(
	(
		flow: string,
		id: string,
	): Effect.Effect<
		{ readonly by: PartyId | undefined } | undefined,
		never,
		JournalStore
	> =>
		Effect.gen(function* () {
			const store: StoreReads = yield* JournalStore;
			const row = yield* Effect.orDie(store.instance(flowOn(flow, id)));
			return row === undefined ? undefined : { by: row.by };
		}),
);

export const endOf = repository(
	(
		flow: string,
		id: string,
	): Effect.Effect<
		{ readonly id: string; readonly end: FlowEnd } | undefined,
		never,
		JournalStore
	> =>
		Effect.gen(function* () {
			const store: StoreReads = yield* JournalStore;
			const holder = yield* Effect.orDie(holderOf(store, flowOn(flow, id)));
			const row = yield* Effect.orDie(store.instance(holder));
			const end = row === undefined ? undefined : endedAs(row.state);
			if (end === undefined) return undefined;
			// A close may have handed the thread on since the first read.
			const now = yield* Effect.orDie(holderOf(store, flowOn(flow, id)));
			return now === holder ? { id: holder, end } : undefined;
		}),
);

export type AgentRun = "none" | "running" | "ended";

export const agentRun = repository(
	(agent: string): Effect.Effect<AgentRun, never, JournalStore> =>
		Effect.gen(function* () {
			const store: StoreReads = yield* JournalStore;
			const holder = yield* Effect.orDie(holderOf(store, agentParty(agent)));
			const row = yield* Effect.orDie(store.instance(holder));
			if (row === undefined) return "none";
			if (endedAs(row.state) === undefined) return "running";
			// A close may have handed the thread on since the first read.
			const now = yield* Effect.orDie(holderOf(store, agentParty(agent)));
			return now === holder ? "ended" : "running";
		}),
);

export const agentHolding = repository((flow: string, agent: string) =>
	Effect.gen(function* () {
		const store: StoreReads = yield* JournalStore;
		return yield* Effect.orDie(heldFrom(store, flow, agentParty(agent)));
	}),
);

export interface Listed {
	readonly id: string;
	readonly state: InstanceState;
	readonly segmentStartedAt: string;
	readonly last?: LastSaid;
}

export const startsBy = repository(
	(
		flow: string,
		caller: Calling,
		page: Page,
		mayFollow: (
			caller: Calling,
			record: { readonly starter: string | undefined },
		) => boolean,
	): Effect.Effect<Paged<Listed>, never, JournalStore> =>
		Effect.gen(function* () {
			const store: StoreReads = yield* JournalStore;
			const by = partyOf(caller);
			if (by === undefined) return { items: [] };
			const rows = yield* Effect.orDie(
				store.instances({ flow, by, before: page.before, limit: page.limit }),
			);
			const followed = rows.flatMap((row) => {
				const id = entityOf(row.thread, flow);
				return id !== undefined && mayFollow(caller, { starter: row.by })
					? [{ id, row }]
					: [];
			});
			const items = yield* Effect.forEach(followed, ({ id, row }) =>
				Effect.map(
					Effect.orDie(lastSaidIn(store, row.id, registeredFlow(flow))),
					(last): Listed => ({
						id,
						state: row.state,
						segmentStartedAt: row.startedAt.toISOString(),
						...(last === undefined ? {} : { last }),
					}),
				),
			);
			return { items, ...nextOf(rows, page.limit) };
		}),
);

export const begin = repository(
	<I extends { readonly id: string }>(
		flow: string,
		input: I,
		by: PartyId | undefined,
		more: {
			readonly from?: From | undefined;
			readonly cut?: ReadonlyArray<string> | undefined;
			readonly at?: string | undefined;
		} = {},
	) =>
		Effect.suspend(() =>
			stageStart(
				registeredFlow(flow) as Flow<I, unknown, unknown>,
				more.at ?? flowOn(flow, input.id),
				input,
				{ from: more.from, cut: more.cut, by },
			),
		).pipe(Effect.catchTag("BadFlowId", Effect.die)),
);

export function holdingIn(
	store: StoreReads,
	flow: string,
	id: string,
): Effect.Effect<
	{ readonly id: string; readonly definition: AnyFlow },
	StoreError
> {
	return heldFrom(store, flow, flowOn(flow, id));
}

function heldFrom(
	store: StoreReads,
	flow: string,
	first: string,
): Effect.Effect<
	{ readonly id: string; readonly definition: AnyFlow },
	StoreError
> {
	return Effect.gen(function* () {
		const holder = yield* holderOf(store, first);
		if (holder === first) {
			return { id: holder, definition: registeredFlow(flow) };
		}
		const row = yield* store.instance(holder);
		if (row === undefined) {
			return yield* Effect.die(
				new Error(`${first}'s thread is held by ${holder}, which is no flow`),
			);
		}
		return { id: holder, definition: registeredFlow(row.flow) };
	});
}

export const holding = repository((flow: string, id: string) =>
	Effect.gen(function* () {
		const store: StoreReads = yield* JournalStore;
		return yield* Effect.orDie(holdingIn(store, flow, id));
	}),
);

export const send = repository(
	(
		definition: AnyFlow,
		id: string,
		name: string,
		payload: unknown,
		options: {
			readonly key?: string;
			readonly admits?: Rule<{ readonly starter: string | undefined }>;
		},
	) => stageSignal(definition, id, name, payload, options),
);
