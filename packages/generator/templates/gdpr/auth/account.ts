import {
	type JournalStore,
	query,
	type Refusal,
	repository,
	stageStatement,
	type Writes,
} from "@psytogen/flow";
import { type HeldAsked, type HeldPage, landNow } from "@psytogen/runtime";
import { Effect } from "effect";

type SignedOut = { readonly sessions: number; readonly keys: number };

const withNoWayIn = (id: string): Effect.Effect<void, never, Writes> =>
	Effect.gen(function* () {
		yield* stageStatement(
			(sql) => sql`DELETE FROM "verification"
				WHERE value = ${id} OR identifier = (SELECT email FROM "user" WHERE id = ${id})`,
		);
		yield* stageStatement(
			(sql) => sql`DELETE FROM "apiKey" WHERE "userId" = ${id}`,
		);
		yield* stageStatement(
			(sql) => sql`DELETE FROM "session" WHERE "userId" = ${id}`,
		);
		yield* stageStatement(
			(sql) => sql`DELETE FROM "account" WHERE "userId" = ${id}`,
		);
	});

/** At once and not at the service's commit, so no request is let in as them from then on. */
export const signOut = repository(
	(id: string): Effect.Effect<SignedOut, Refusal, JournalStore | Writes> =>
		landNow(
			Effect.gen(function* () {
				const [held] = yield* query(
					(sql) => sql<SignedOut>`SELECT
						(SELECT count(*) FROM "session" WHERE "userId" = ${id})::int AS sessions,
						(SELECT count(*) FROM "apiKey" WHERE "userId" = ${id})::int AS keys`,
				);
				yield* withNoWayIn(id);
				return held ?? { sessions: 0, keys: 0 };
			}),
		),
);

export const eraseAccount = repository(
	(
		id: string,
		{ left }: { readonly left: ReadonlyArray<unknown> },
	): Effect.Effect<number, never, JournalStore | Writes> =>
		Effect.gen(function* () {
			if (left.length > 0) return 0;
			const held = yield* query(
				(sql) => sql`SELECT id FROM "user" WHERE id = ${id}`,
			);
			yield* withNoWayIn(id);
			yield* stageStatement((sql) => sql`DELETE FROM "user" WHERE id = ${id}`);
			return held.length;
		}),
);

/** The account `id`, each session and each key: when it was made and from where, never what lets anyone in. */
export const exportAccount = repository(
	(
		id: string,
		{ after = "", limit }: HeldAsked,
	): Effect.Effect<HeldPage, never, JournalStore> =>
		Effect.gen(function* () {
			const rows = yield* query(
				(sql) => sql<{
					readonly key: string;
					readonly what: string;
					readonly at: Date;
					readonly data: unknown;
				}>`SELECT * FROM (
					SELECT 'account:' || id AS key, 'account' AS what, "createdAt" AS at,
						jsonb_build_object('name', name, 'email', email, 'emailVerified', "emailVerified", 'image', image, 'role', role, 'lastActive', "lastActive") AS data
					FROM "user" WHERE id = ${id}
					UNION ALL
					SELECT 'key:' || id, 'key', "createdAt",
						jsonb_build_object('name', name, 'expiresAt', "expiresAt")
					FROM "apiKey" WHERE "userId" = ${id}
					UNION ALL
					SELECT 'session:' || id, 'session', "createdAt",
						jsonb_build_object('ipAddress', "ipAddress", 'userAgent', "userAgent", 'expiresAt', "expiresAt")
					FROM "session" WHERE "userId" = ${id}
				) AS held WHERE key COLLATE "C" > ${after} ORDER BY key COLLATE "C" LIMIT ${limit}`,
			);
			const last = rows.at(-1);
			return {
				items: rows.map(({ key, what, at, data }) => ({
					id: key.slice(what.length + 1),
					what,
					at: at.toISOString(),
					data,
				})),
				...(last === undefined || rows.length < limit
					? {}
					: { next: last.key }),
			};
		}),
);
