import type { PgClient } from "@effect/sql-pg";
import { type Duration, Effect, Option } from "effect";
import { SqlError } from "effect/sql";
import { START_TIMEOUT } from "./constants.js";
import { type Store, StoreError, sqlOf } from "./store.js";

const failure = (cause: unknown) => new StoreError({ cause });

export const exclusive = <A, E, R>(
	sql: PgClient.PgClient,
	id: string,
	effect: Effect.Effect<A, E, R>,
	within: Duration.Duration = START_TIMEOUT,
): Effect.Effect<Option.Option<A>, E | StoreError, R> =>
	Effect.scoped(
		Effect.gen(function* () {
			const connection = yield* sql.reserve.pipe(Effect.mapError(failure));
			const rows = yield* connection
				.execute(
					"SELECT pg_try_advisory_lock(hashtext($1)) AS got",
					[id],
					undefined,
				)
				.pipe(Effect.mapError(failure));
			if (rows[0]?.got !== true) return Option.none<A>();
			const asked = connection.execute(
				"SELECT pg_advisory_unlock(hashtext($1))",
				[id],
				undefined,
			);
			const unlock = asked.pipe(
				Effect.interruptible,
				Effect.timeoutOrElse({
					duration: within,
					orElse: () =>
						Effect.forkDetach(Effect.ignore(asked), { startImmediately: true }),
				}),
				Effect.ignore,
			);
			return Option.some(yield* effect.pipe(Effect.ensuring(unlock)));
		}),
	);

export const unlessRunning = <A, E, B>(
	store: Store,
	id: string,
	act: Effect.Effect<A, E>,
	busy: () => B,
): Effect.Effect<A, E | B | StoreError> => {
	const sql = sqlOf(store);
	return sql === undefined
		? act
		: Effect.gen(function* () {
				const rows = yield* sql<{
					readonly got: boolean;
				}>`SELECT pg_try_advisory_xact_lock(hashtext(${id})) AS got`;
				return rows[0]?.got === true ? yield* act : yield* Effect.fail(busy());
			}).pipe(
				sql.withTransaction,
				Effect.mapError((error) =>
					SqlError.isSqlError(error) ? failure(error) : (error as E | B),
				),
			);
};
