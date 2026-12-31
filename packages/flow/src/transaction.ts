import type { PgClient } from "@effect/sql-pg";
import {
	Cause,
	Clock,
	Context,
	Duration,
	Effect,
	Exit,
	Fiber,
	Scope,
	type Scope as Scoped,
} from "effect";
import { SqlClient, SqlError } from "effect/sql";

type Connection = Effect.Success<PgClient.PgClient["reserve"]>;

const LEAST = 5_000;

const Ending = Context.Reference<
	{ readonly limit: Duration.Duration; readonly at: number } | undefined
>("@psytogen/flow/Ending", { defaultValue: () => undefined });

export const endedWithin = <A, E, R>(
	effect: Effect.Effect<A, E, R>,
	within: Duration.Duration | undefined,
): Effect.Effect<A, E, R> =>
	within === undefined || !Duration.isFinite(within)
		? effect
		: Effect.flatMap(Ending, (ending) =>
				ending !== undefined
					? effect
					: Effect.flatMap(Clock.currentTimeMillis, (now) =>
							Effect.provideService(effect, Ending, {
								limit: within,
								at: now + Duration.toMillis(within),
							}),
						),
			);

const failed = (operation: string, message: string) =>
	new SqlError.SqlError({
		reason: new SqlError.UnknownError({
			cause: new Error(message),
			message,
			operation,
		}),
	});

const unanswered = (operation: string, limit: Duration.Duration) =>
	failed(
		operation,
		`the database did not answer the ${operation} of a write within ${Duration.toMillis(limit)} ms, and the write may still land; next: see what holds it, in pg_stat_activity`,
	);

/** Ended by the time alone: an interruption from outside waits, or a stopping worker would cut a `COMMIT`. */
const cutAt = <A>(
	statement: Effect.Effect<A, SqlError.SqlError>,
	millis: number,
	late: Effect.Effect<never, SqlError.SqlError>,
): Effect.Effect<A, SqlError.SqlError> =>
	Effect.uninterruptible(
		Effect.gen(function* () {
			const asked = yield* Effect.forkDetach(Effect.interruptible(statement), {
				startImmediately: true,
			});
			const timer = yield* Effect.forkDetach(
				Effect.interruptible(
					Effect.andThen(Effect.sleep(millis), Fiber.interrupt(asked)),
				),
				{ startImmediately: true },
			);
			const answer = yield* Fiber.await(asked);
			timer.interruptUnsafe();
			return yield* Exit.isFailure(answer) &&
			Cause.hasInterruptsOnly(answer.cause)
				? late
				: answer;
		}),
	);

const ending = <A>(
	operation: string,
	statement: Effect.Effect<A, SqlError.SqlError>,
	cut: Effect.Effect<unknown> = Effect.void,
): Effect.Effect<A, SqlError.SqlError> =>
	Effect.flatMap(Ending, (given) =>
		given === undefined
			? statement
			: Effect.flatMap(Clock.currentTimeMillis, (now) =>
					cutAt(
						statement,
						Math.max(given.at - now, LEAST),
						Effect.suspend(() =>
							Effect.andThen(
								cut,
								Effect.fail(unanswered(operation, given.limit)),
							),
						),
					),
				),
	);

/** The driver's own, which nothing ends as it waits for a connection, `BEGIN`, `COMMIT` or `ROLLBACK`, made to end. */
export const endable = (
	sql: PgClient.PgClient,
): PgClient.PgClient["withTransaction"] => {
	const run = (connection: Connection, text: string) =>
		connection.executeRaw(text, []) as Effect.Effect<
			{ readonly command?: string },
			SqlError.SqlError
		>;
	const control = (connection: Connection, operation: string, text: string) =>
		Effect.asVoid(ending(operation, run(connection, text)));
	/** One cut short may leave its connection in a transaction: released with this in flight it is closed, and once this is answered it is clean. */
	const alone = (
		connection: Connection,
		operation: "BEGIN" | "COMMIT" | "ROLLBACK",
	) =>
		ending(
			operation,
			run(connection, operation),
			Effect.suspend(() =>
				Effect.forkDetach(Effect.ignore(run(connection, "ROLLBACK")), {
					startImmediately: true,
				}),
			),
		);
	const transaction = SqlClient.makeWithTransaction({
		transactionService: sql.transactionService,
		spanAttributes: [],
		acquireConnection: Effect.gen(function* () {
			const scope = yield* Scope.make();
			const connection = yield* ending(
				"connection",
				Scope.provide(sql.reserve, scope),
			).pipe(
				Effect.onError((cause) => Scope.close(scope, Exit.failCause(cause))),
			);
			return [scope as Scoped.Closeable | undefined, connection] as const;
		}),
		begin: (connection) => Effect.asVoid(alone(connection, "BEGIN")),
		savepoint: (connection, id) =>
			control(connection, "SAVEPOINT", `SAVEPOINT effect_sql_${id}`),
		releaseSavepoint: (connection, id) =>
			control(connection, "SAVEPOINT", `RELEASE SAVEPOINT effect_sql_${id}`),
		commit: (connection) =>
			Effect.flatMap(alone(connection, "COMMIT"), ({ command }) =>
				command === "ROLLBACK"
					? Effect.fail(
							failed("commit", "COMMIT rolled back an aborted transaction"),
						)
					: Effect.void,
			),
		rollback: (connection) =>
			Effect.flatMap(Ending, (given) => {
				const undone = Effect.asVoid(alone(connection, "ROLLBACK"));
				return given === undefined ? undone : Effect.ignore(undone);
			}),
		rollbackSavepoint: (connection, id) =>
			control(connection, "ROLLBACK", `ROLLBACK TO SAVEPOINT effect_sql_${id}`),
	});
	return (body) =>
		Effect.flatMap(Ending, (given) =>
			given === undefined
				? transaction(body)
				: transaction(
						Effect.flatMap(Clock.currentTimeMillis, (now) =>
							Effect.timeoutOrElse(body, {
								duration: Math.max(given.at - now, LEAST),
								orElse: () =>
									Effect.fail(unanswered("statements", given.limit)),
							}),
						),
					),
		);
};
