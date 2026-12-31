import {
	JournalStore,
	type PostgresStore,
	readFact,
	repository,
	type Store,
	type Fact as Stored,
	stage,
	visible,
} from "@psytogen/flow";
import { Effect, Stream } from "effect";
import { startersOf as starters } from "../Journal/access.ts";
import {
	entityId,
	type Fact,
	Fact as Facts,
	upcast,
	versions,
} from "./facts.ts";
import { apply, initial, type State } from "./state.ts";

const fold = (state: State, fact: Stored): State => {
	const read = readFact(fact, Facts, { versions, upcast });
	return read === undefined ? state : apply(state, read);
};

export interface Loaded {
	readonly state: State;
	readonly seq: number;
}

export const startersOf = repository(
	(id: string): Effect.Effect<ReadonlyArray<string>, never, JournalStore> =>
		Effect.gen(function* () {
			const store: Store = yield* JournalStore;
			return yield* Effect.orDie(starters(store, "Order", id, entityId(id)));
		}),
);

export const load = repository(
	(id: string): Effect.Effect<Loaded, never, JournalStore> =>
		Effect.gen(function* () {
			const store: Store = yield* JournalStore;
			const held = yield* Effect.orDie(store.load(entityId(id)));
			return {
				state: visible(held).reduce(fold, initial),
				seq: held.at(-1)?.seq ?? 0,
			};
		}),
);

export const append = repository(
	(id: string, facts: ReadonlyArray<Fact>, after: number) =>
		stage({ entityId: entityId(id), facts, after, versions }),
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
			const store: Store = yield* JournalStore;
			const kinds = new Set(Object.keys(versions));
			return store.subscribe(entityId(id), { from: after }).pipe(
				Stream.orDie,
				Stream.filter(({ kind }) => kinds.has(kind)),
				Stream.map(({ seq, kind }) => ({ seq, kind })),
			);
		}),
);

export const totalsOf = repository(
	(id: string): Effect.Effect<number | undefined, never, JournalStore> =>
		Effect.gen(function* () {
			const store: Store = yield* JournalStore;
			if (!("sql" in store)) return undefined;
			const postgres: PostgresStore = store as PostgresStore;
			const rows = yield* Effect.orDie(
				postgres.sql<{ readonly seq: number }>`
					SELECT seq FROM totals WHERE id = ${entityId(id)}`,
			);
			return rows[0]?.seq;
		}),
);
