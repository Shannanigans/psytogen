import {
	type Calling,
	type JournalStore,
	query,
	type Refusal,
	refuse,
	repository,
	stageStatement,
	type Writes,
} from "@psytogen/flow";
import { Context, Effect } from "effect";
import { ADMIN } from "../../providers/procedures/roles.ts";
import { nextOf, type Page, type Paged } from "../Journal/page.ts";

type User = NonNullable<Calling["user"]>;

export type ReadUser = (
	id: string,
) => Effect.Effect<Calling["user"], never, JournalStore>;

const fromTable = repository(
	(id: string): Effect.Effect<Calling["user"], never, JournalStore> =>
		Effect.gen(function* () {
			const [user] = yield* query(
				(sql) => sql<User>`SELECT id, role FROM "user" WHERE id = ${id}`,
			);
			return user;
		}),
);

export const UserTable = Context.Reference<ReadUser>("Auth/UserTable", {
	defaultValue: () => fromTable,
});

export const userOf = repository(
	(id: string): Effect.Effect<Calling["user"], never, JournalStore> =>
		Effect.gen(function* () {
			const read = yield* UserTable;
			return yield* read(id);
		}),
);

export const emailOf = repository(
	(id: string): Effect.Effect<string | null, never, JournalStore> =>
		Effect.gen(function* () {
			const [row] = yield* query(
				(sql) =>
					sql<{ email: string }>`SELECT email FROM "user" WHERE id = ${id}`,
			);
			return row?.email ?? null;
		}),
);

export const callerStatement = repository((id: string, role: string) =>
	stageStatement(
		(sql) =>
			sql`SELECT 1 FROM "user" WHERE id = ${id} AND role = ${role} FOR SHARE`,
		{
			none: {
				reason: `the caller no longer holds the role ${role}`,
				next: "call it again",
				kind: "forbidden",
			},
		},
	),
);

export const roleOf = repository(
	(id: string): Effect.Effect<string | null, never, JournalStore> =>
		Effect.map(userOf(id), (user) => user?.role ?? null),
);

export const holdersOf = repository(
	(
		role: string,
		most: number,
	): Effect.Effect<readonly string[], never, JournalStore> =>
		Effect.map(
			query(
				(sql) =>
					sql<{
						id: string;
					}>`SELECT id FROM "user" WHERE role = ${role} ORDER BY id LIMIT ${most}`,
			),
			(rows) => rows.map((row) => row.id),
		),
);

export type RoleAnswer =
	| {
			readonly given: true;
			readonly email: string;
			readonly id: string;
			readonly role: string | null;
	  }
	| {
			readonly given: false;
			readonly email: string;
			readonly id: string;
			readonly role: string | null;
			readonly joined: string;
			readonly signedIn: boolean;
			readonly next: string;
	  };

const unproved = (email: string): Refusal => ({
	reason: `the address ${email} is not confirmed, so the account may be a stranger's`,
	next: "its owner confirms it by the link the sign-up was sent and its password, or signs up with it again on the site, which takes that account's place; then give the role",
	kind: "conflict",
});

const accountOf = repository(
	(
		email: string,
		role: string | null,
	): Effect.Effect<RoleAnswer, Refusal, JournalStore> =>
		Effect.gen(function* () {
			const [account] = yield* query(
				(sql) => sql<{
					id: string;
					role: string | null;
					createdAt: Date;
					proved: boolean;
					signedIn: boolean;
				}>`
					SELECT u.id, u.role, u."createdAt", u."emailVerified" AS proved, EXISTS (
						SELECT 1 FROM "session" AS s
						WHERE s."userId" = u.id AND s."expiresAt" > now()
					) AS "signedIn"
					FROM "user" AS u WHERE u.email = ${email}`,
			);
			if (account === undefined) {
				return yield* refuse(
					`no user holds ${email}`,
					"give the role to an email a user holds",
					"not found",
				);
			}
			if (role !== null && !account.proved) {
				const { reason, next, kind } = unproved(email);
				return yield* refuse(reason, next, kind);
			}
			return {
				given: false,
				email,
				id: account.id,
				role: account.role,
				joined: account.createdAt.toISOString(),
				signedIn: account.signedIn,
				next: "no role is changed yet: if this account is the person meant, call it again with this id",
			};
		}),
);

/** Locks every admin in id order before counting the others, so two at once still leave one. */
export const setRoleOf = repository(
	(
		{
			email,
			id,
			role,
		}: {
			readonly email: string;
			readonly id?: string | undefined;
			readonly role: string | null;
		},
		by: string | null,
	): Effect.Effect<RoleAnswer, Refusal, JournalStore | Writes> =>
		Effect.gen(function* () {
			if (id === undefined) return yield* accountOf(email, role);
			if (by !== null) {
				yield* stageStatement(
					(sql) => sql`
						SELECT 1 FROM (
							SELECT id FROM "user"
							WHERE role = ${ADMIN}
							ORDER BY id FOR NO KEY UPDATE
						) AS admins
						HAVING count(*) FILTER (WHERE admins.id = ${by}) > 0`,
					{
						none: {
							reason: `the user giving the role no longer holds the role ${ADMIN}`,
							next: "ask an admin to give it",
							kind: "forbidden",
						},
					},
					{ caller: true },
				);
			}
			yield* stageStatement(
				(sql) =>
					sql`SELECT id FROM "user" WHERE id = ${id} AND email = ${email}`,
				{
					none: {
						reason: `the account named does not hold ${email}`,
						next: "run it with the email and no id, to see which account holds it",
						kind: "not found",
					},
				},
			);
			if (role !== null) {
				yield* stageStatement(
					(sql) =>
						sql`SELECT id FROM "user" WHERE id = ${id} AND "emailVerified"`,
					{ none: unproved(email) },
				);
			}
			yield* stageStatement(
				(sql) => sql`
					UPDATE "user" SET role = ${role}, "updatedAt" = now()
					WHERE id = ${id} AND email = ${email}
						AND (role IS DISTINCT FROM ${ADMIN}
							OR ${role}::text = ${ADMIN}
							OR (SELECT count(*) FILTER (WHERE admins.id <> ${id})
								FROM (
									SELECT id FROM "user" WHERE role = ${ADMIN}
									ORDER BY id FOR NO KEY UPDATE
								) AS admins) > 0)`,
				{
					none: {
						reason: `${email} is the last user holding the role ${ADMIN}`,
						next: "give it to another user first",
						kind: "conflict",
					},
				},
			);
			return { given: true, email, id, role };
		}),
);

export const addUser = repository(
	(user: {
		readonly id: string;
		readonly account: string;
		readonly email: string;
		readonly name: string;
		readonly role: string | null;
		readonly hash: string;
		readonly instead: string | null;
	}): Effect.Effect<void, never, Writes> =>
		Effect.gen(function* () {
			yield* stageStatement(
				(sql) =>
					sql`DELETE FROM "user" WHERE id = ${user.instead} AND NOT "emailVerified"`,
			);
			yield* stageStatement(
				(sql) => sql`
					INSERT INTO "user" (id, name, email, "emailVerified", role, "createdAt", "updatedAt")
					VALUES (${user.id}, ${user.name}, ${user.email}, true, ${user.role}, now(), now())`,
				{
					held: {
						reason: `a user already holds ${user.email}`,
						next: "run it again, since a sign-up may have taken the email as it ran; if it is refused again, give that user a role, or make a user of another email",
						kind: "conflict",
					},
				},
			);
			yield* stageStatement(
				(sql) => sql`
					INSERT INTO account (id, "accountId", "providerId", "userId", password, "createdAt", "updatedAt")
					VALUES (${user.account}, ${user.id}, 'credential', ${user.id}, ${user.hash}, now(), now())`,
			);
		}),
);

export const unprovedOf = repository(
	(
		email: string | null,
		{ waiting }: { readonly waiting: boolean },
	): Effect.Effect<string | undefined, never, JournalStore> =>
		Effect.map(
			query(
				(sql) => sql<{ id: string }>`
					SELECT u.id FROM "user" AS u
					WHERE NOT u."emailVerified"
						AND (${email}::text IS NULL OR u.email = ${email})
						AND ((u."lastActive" > u."createdAt"
							OR EXISTS (SELECT 1 FROM "session" AS s WHERE s."userId" = u.id)
							OR EXISTS (SELECT 1 FROM "apiKey" AS k WHERE k."userId" = u.id)
							OR EXISTS (SELECT 1 FROM account AS a WHERE a."userId" = u.id AND a."providerId" <> 'credential')
						) IS TRUE) <> ${waiting}
					LIMIT 1`,
			),
			([row]) => row?.id,
		),
);

export type KeyRow = {
	readonly id: string;
	readonly name: string;
	readonly createdAt: Date;
	readonly expiresAt: Date | null;
};

export const addKey = repository(
	(row: {
		readonly id: string;
		readonly userId: string;
		readonly name: string;
		readonly hash: string;
		readonly expiresAt: Date | null;
	}): Effect.Effect<void, never, Writes> =>
		stageStatement((sql) => sql`INSERT INTO "apiKey" ${sql.insert([row])}`),
);

export const keysOf = repository(
	(
		userId: string,
		page: Page,
	): Effect.Effect<Paged<KeyRow> | undefined, never, JournalStore> =>
		Effect.gen(function* () {
			const { before } = page;
			const rows = yield* query((sql) =>
				before === undefined
					? sql<KeyRow>`
						SELECT id, name, "createdAt", "expiresAt" FROM "apiKey"
						WHERE "userId" = ${userId}
						ORDER BY "createdAt" DESC, id DESC LIMIT ${page.limit}`
					: sql<KeyRow>`
						SELECT id, name, "createdAt", "expiresAt" FROM "apiKey"
						WHERE "userId" = ${userId} AND ("createdAt", id) < (
							SELECT "createdAt", id FROM "apiKey"
							WHERE id = ${before} AND "userId" = ${userId}
						)
						ORDER BY "createdAt" DESC, id DESC LIMIT ${page.limit}`,
			);
			if (rows.length === 0 && before !== undefined) {
				const named = yield* query(
					(sql) =>
						sql`SELECT id FROM "apiKey" WHERE id = ${before} AND "userId" = ${userId}`,
				);
				if (named.length === 0) return undefined;
			}
			return { items: rows, ...nextOf(rows, page.limit) };
		}),
);

export const keyOwnerOf = repository(
	(id: string): Effect.Effect<string | undefined, never, JournalStore> =>
		Effect.gen(function* () {
			const [row] = yield* query(
				(sql) =>
					sql<{
						userId: string;
					}>`SELECT "userId" FROM "apiKey" WHERE id = ${id}`,
			);
			return row?.userId;
		}),
);

export const removeKey = repository(
	(id: string): Effect.Effect<void, never, Writes> =>
		stageStatement((sql) => sql`DELETE FROM "apiKey" WHERE id = ${id}`, {
			none: {
				reason: `no key holds ${id}`,
				next: "revoke a key that is held",
				kind: "not found",
			},
		}),
);

export const holdsPassword = repository(
	(id: string): Effect.Effect<boolean, never, JournalStore> =>
		Effect.map(
			query(
				(sql) =>
					sql`SELECT 1 FROM account WHERE "userId" = ${id} AND password IS NOT NULL`,
			),
			(rows) => rows.length > 0,
		),
);

export const endAccessOf = repository(
	(id: string, using: string | null): Effect.Effect<void, never, Writes> =>
		Effect.gen(function* () {
			yield* stageStatement(
				(sql) => sql`DELETE FROM "session" WHERE "userId" = ${id}`,
			);
			yield* stageStatement(
				(sql) => sql`DELETE FROM "apiKey" WHERE "userId" = ${id}`,
			);
			yield* stageStatement(
				(sql) =>
					sql`DELETE FROM "verification" WHERE value = ${id} AND id IS DISTINCT FROM ${using}`,
			);
		}),
);

export type Holder = User & { readonly lastActive: string };

export const holderOf = repository(
	(hash: string): Effect.Effect<Holder | undefined, never, JournalStore> =>
		Effect.gen(function* () {
			const [user] = yield* query(
				(sql) => sql<Holder>`
					SELECT u.id, u.role, u."lastActive"::text AS "lastActive"
					FROM "apiKey" AS k
					JOIN "user" AS u ON u.id = k."userId"
					WHERE k.hash = ${hash}
						AND (k."expiresAt" IS NULL OR k."expiresAt" > now())`,
			);
			return user;
		}),
);
