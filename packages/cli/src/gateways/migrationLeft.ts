import { createHash } from "node:crypto";
import { gateway, type Refusal } from "@psytogen/flow";
import { endsItsRecord } from "@psytogen/mapper";
import { Effect } from "effect";
import { openAnyJournal, unreadable } from "../journal-read.js";
import { type MigrationLeft, whyOf } from "../plan.js";

type Row = {
	readonly checksum: string;
	readonly ended: boolean;
};

const NOT_LOCKED = "(55P03)";

/** Such a migration's transaction holds its row from its first statement, so the lock is had once that is over. */
export const migrationLeft = gateway(
	(
		databaseUrl: string,
		{ name, sql: text }: { readonly name: string; readonly sql: string },
		ms: number,
	): Effect.Effect<MigrationLeft, Refusal> =>
		Effect.scoped(
			Effect.gen(function* () {
				const { store } = yield* openAnyJournal(databaseUrl);
				const { sql } = store;
				return yield* sql
					.withTransaction(
						Effect.gen(function* () {
							yield* sql`SET TRANSACTION ISOLATION LEVEL READ COMMITTED`;
							yield* sql`SELECT set_config('lock_timeout', ${String(ms)}, true)`;
							const [row] = yield* sql<Row>`
								SELECT checksum, finished_at IS NOT NULL AS ended
								FROM _prisma_migrations
								WHERE migration_name = ${name} AND rolled_back_at IS NULL
								ORDER BY started_at DESC LIMIT 1 FOR UPDATE`;
							if (row === undefined || row.ended) return "all" as const;
							if (
								row.checksum !== createHash("sha256").update(text).digest("hex")
							)
								return "another text" as const;
							if (!endsItsRecord(name, text)) return "not known" as const;
							return "nothing" as const;
						}),
					)
					.pipe(
						Effect.catch((error) =>
							whyOf(error)?.endsWith(NOT_LOCKED) === true
								? Effect.succeed("at work" as const)
								: Effect.fail(error),
						),
					);
			}),
		).pipe(Effect.catch(unreadable(databaseUrl))),
	{ sends: false, reaches: "Postgres" },
);
