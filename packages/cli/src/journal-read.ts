import {
	describeFailure,
	postgresStore,
	refuse,
	StoreError,
} from "@psytogen/flow";
import { requiredTables } from "@psytogen/flow/schema";
import { Effect } from "effect";
import { firstLine, redact } from "./text.js";

export const NO_FLOW = {
	reason: (flowId: string) => `no flow ${flowId} in the journal`,
	next: "name a flow instance the journal holds",
};

const notMigrated = (missing: string): string => {
	const [first, ...more] = missing.split("\n");
	return `the database is not migrated to this release (${first}${more.length === 0 ? "" : `, and ${more.length} more`}); next: migrate it, in a generated project with pnpm --filter ./backend db:deploy, or name another database with --database`;
};

export const openAnyJournal = (...given: Parameters<typeof postgresStore>) =>
	Effect.flatMap(postgresStore(...given), (store) =>
		store.verify(Object.values(requiredTables)).pipe(
			Effect.as({ store, lacking: undefined }),
			Effect.catchTag("SchemaMismatch", ({ message }) =>
				Effect.succeed({
					store,
					lacking: new StoreError({ cause: new Error(notMigrated(message)) }),
				}),
			),
		),
	);

export const openJournal = (
	...given: Parameters<typeof postgresStore>
): ReturnType<typeof postgresStore> =>
	Effect.flatMap(openAnyJournal(...given), ({ store, lacking }) =>
		lacking === undefined ? Effect.succeed(store) : Effect.fail(lacking),
	);

export const unreadableLine = (failure: unknown, databaseUrl: string): string =>
	`cannot read the journal: ${redact(firstLine(describeFailure(failure)), databaseUrl)}`;

export const UNREADABLE_NEXT =
	"start the database, migrate it, or name another with --database";

export const unreadable = (databaseUrl: string) => (failure: unknown) =>
	refuse(unreadableLine(failure, databaseUrl), UNREADABLE_NEXT, "unavailable");

export const journalRead = <A>(databaseUrl: string, read: () => Promise<A>) =>
	Effect.scoped(openJournal(databaseUrl)).pipe(
		Effect.andThen(Effect.tryPromise({ try: read, catch: (cause) => cause })),
		Effect.catch(unreadable(databaseUrl)),
	);
