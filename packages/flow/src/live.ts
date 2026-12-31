import type { Scope } from "effect";
import { Cause, Deferred, Effect, Stream } from "effect";
import type { Fact, Store } from "./store.js";
import { StoreError, visible } from "./store.js";

export interface Live<S> {
	readonly get: Effect.Effect<
		{ readonly state: S; readonly seq: number },
		StoreError
	>;
}

export const live = <S>(
	store: Store,
	entityId: string,
	apply: (state: S, fact: Fact) => S,
	initial: S,
): Effect.Effect<Live<S>, StoreError, Scope.Scope> =>
	Effect.gen(function* () {
		const raw: Array<Fact> = [];
		let state = initial;
		let seq = 0;
		let ended: StoreError | undefined;
		const highest = (yield* store.load(entityId)).at(-1)?.seq ?? 0;
		const caught = yield* Deferred.make<void, StoreError>();
		if (highest === 0) yield* Deferred.succeed(caught, undefined);

		const fold = (fact: Fact) =>
			Effect.gen(function* () {
				raw.push(fact);
				seq = fact.seq;
				state =
					fact.kind === "rewound"
						? visible(raw).reduce(
								(folded, held) => apply(folded, held),
								initial,
							)
						: apply(state, fact);
				if (seq >= highest) yield* Deferred.succeed(caught, undefined);
			});

		const end = (error: StoreError) =>
			Effect.gen(function* () {
				ended = error;
				yield* Deferred.fail(caught, error);
			});

		yield* store.subscribe(entityId, { from: 0 }).pipe(
			Stream.runForEach(fold),
			Effect.matchCauseEffect({
				onSuccess: () =>
					end(new StoreError({ cause: "the subscription ended" })),
				onFailure: (cause) =>
					end(
						new StoreError({
							cause: Cause.hasInterruptsOnly(cause)
								? "the subscription was interrupted"
								: Cause.squash(cause),
						}),
					),
			}),
			Effect.forkScoped,
		);
		yield* Deferred.await(caught);

		return {
			get: Effect.suspend(() =>
				ended === undefined
					? Effect.succeed({ state, seq })
					: Effect.fail(ended),
			),
		};
	});
