import {
	flowOn,
	holderOf,
	JournalStore,
	readFact,
	repository,
	type Fact as Stored,
	type StoreReads,
	stage,
	visible,
} from "@psytogen/flow";
import {
	Effect,
	// psytogen:effect-imports
} from "effect";
import { entityId, Fact, upcast, versions } from "./facts.ts";
import { apply, initial, type State } from "./state.ts";
// psytogen:repository-imports

export interface Loaded {
	readonly state: State;
	readonly seq: number;
}

export const fold = (state: State, fact: Stored): State => {
	const read = readFact(fact, Fact, { versions, upcast });
	return read === undefined ? state : apply(state, read);
};

export const load = repository(
	(id: string): Effect.Effect<Loaded, never, JournalStore> =>
		Effect.gen(function* () {
			const store: StoreReads = yield* JournalStore;
			const held = yield* Effect.orDie(store.load(entityId(id)));
			return {
				state: visible(held).reduce(fold, initial),
				seq: held.at(-1)?.seq ?? 0,
			};
		}),
);

export const append = repository(
	(id: string, facts: ReadonlyArray<Fact>, after: number) =>
		stage({ entityId: entityId(id), facts, after, versions, schema: Fact }),
);

/** An issue's flow that the engine holds goes on only by a `retry`. */
export const isHeld = repository(
	(flow: string, id: string): Effect.Effect<boolean, never, JournalStore> =>
		Effect.gen(function* () {
			const store: StoreReads = yield* JournalStore;
			const holder = yield* Effect.orDie(holderOf(store, flowOn(flow, id)));
			const row = yield* Effect.orDie(store.instance(holder));
			return row?.state === "held";
		}),
);
// psytogen:repository
