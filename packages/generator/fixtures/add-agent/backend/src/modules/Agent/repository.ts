import {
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
	Stream,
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

export const ownerOf = repository(
	(id: string): Effect.Effect<string | undefined, never, JournalStore> =>
		Effect.gen(function* () {
			const store: StoreReads = yield* JournalStore;
			const [first] = yield* Effect.orDie(
				store.load(entityId(id), { after: 0, upTo: 1 }),
			);
			const read =
				first === undefined
					? undefined
					: readFact(first, Fact, { versions, upcast });
			return read !== undefined && "by" in read ? read.by : undefined;
		}),
);

export const watch = repository(
	(
		id: string,
		after: number,
	): Effect.Effect<
		Stream.Stream<{ seq: number; kind: string }>,
		never,
		JournalStore
	> =>
		Effect.gen(function* () {
			const store: StoreReads = yield* JournalStore;
			const kinds = new Set(Object.keys(versions));
			return store.subscribe(entityId(id), { from: after }).pipe(
				Stream.orDie,
				Stream.filter(({ kind }) => kinds.has(kind)),
				Stream.map(({ seq, kind }) => ({ seq, kind })),
			);
		}),
);

export interface Held extends Loaded {
	readonly id: string;
}

export function next(held: Held | undefined, fact: Stored): Held | undefined {
	const read = readFact(fact, Fact, { versions, upcast });
	if (read === undefined) return held;
	return {
		id: fact.entityId,
		seq: fact.seq,
		state: apply(held?.state ?? initial, read),
	};
}
// psytogen:repository
