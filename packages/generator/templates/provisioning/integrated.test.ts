import { postgresStore, type Store } from "@psytogen/flow";
import { Effect, Redacted } from "effect";
import pg from "pg";
import { describe, expect, test } from "vitest";
import { createAuth } from "../../src/modules/Auth/auth.ts";
import {
	type Accounts,
	fromLibrary,
	provided,
	provision,
} from "../../src/modules/Auth/commands/provision.ts";
import { useSignInLibrary } from "../../src/modules/Auth/library.ts";
import { prismaClient } from "../../src/providers/database/client.ts";
import { useFlowStore } from "../../src/providers/offers/offers.ts";
import { ADMIN } from "../../src/providers/procedures/roles.ts";
import { buildApp } from "../../src/wiring/server/app.ts";
import { endPool, withTestDatabase } from "../database.ts";

const PASSWORD = "a-long-enough-password";
const EMAIL = "ada@example.com";

const io = (args: readonly string[], store?: Store) => {
	let out = "";
	let err = "";
	return {
		args,
		...(store === undefined ? {} : { store }),
		stdout: {
			write: (text: string) => {
				out += text;
			},
		},
		stderr: {
			write: (text: string) => {
				err += text;
			},
		},
		read: () => ({ out, err }),
	};
};

const withStore = (
	connectionString: string,
	use: (store: Store) => Promise<void>,
): Promise<void> =>
	Effect.runPromise(
		Effect.scoped(
			Effect.flatMap(postgresStore(connectionString), (store) =>
				Effect.promise(() => use(store)),
			),
		),
	);

const made = async (
	store: Store,
	accounts: () => Accounts,
	args: readonly string[],
	password = PASSWORD,
) => {
	const ran = io(args, store);
	const code = await provision(
		ran,
		accounts,
		async () => password,
		provided(store),
	);
	return { code, ...ran.read() };
};

const kinds = (row: Record<string, unknown> | undefined) =>
	Object.entries(row ?? {}).map(([column, value]) => [
		column,
		value === null ? "null" : value instanceof Date ? "date" : typeof value,
	]);

const hashForm = (hash: unknown) =>
	String(hash)
		.split(":")
		.map((part) => [part.length, /^[0-9a-f]+$/.test(part)]);

describe("auth.provision", () => {
	test("makes a user through Auth's service, with no session, who signs in with that password alone; the password and its hash printed nowhere", async () => {
		await withTestDatabase(async (connectionString) => {
			const pool = new pg.Pool({ connectionString });
			const auth = createAuth(prismaClient(pool));
			const app = buildApp(auth);
			useSignInLibrary(() => auth);
			try {
				await withStore(connectionString, async (store) => {
					const first = await made(store, () => fromLibrary(auth), [
						"user",
						EMAIL,
						ADMIN,
					]);
					expect(first.code, first.err).toBe(0);
					expect((await pool.query(`SELECT id FROM "session"`)).rows).toEqual(
						[],
					);
					const [row] = (
						await pool.query<{ role: string | null; password: string }>(
							`SELECT u.role, a.password FROM "user" u JOIN account a ON a."userId" = u.id WHERE u.email = $1`,
							[EMAIL],
						)
					).rows;
					expect(row?.role).toBe(ADMIN);
					const signed = await app.inject({
						method: "POST",
						url: "/api/auth/sign-in/email",
						payload: { email: EMAIL, password: PASSWORD },
					});
					expect(signed.statusCode).toBe(200);
					const denied = await app.inject({
						method: "POST",
						url: "/api/auth/sign-in/email",
						payload: { email: EMAIL, password: `${PASSWORD}-other` },
					});
					expect(denied.statusCode).toBe(401);
					const again = await made(store, () => fromLibrary(auth), [
						"user",
						EMAIL,
						ADMIN,
					]);
					expect(again.code).toBe(1);
					for (const said of [first, again]) {
						expect(`${said.out}${said.err}`).not.toContain(PASSWORD);
						expect(`${said.out}${said.err}`).not.toContain(
							String(row?.password),
						);
					}
				});
			} finally {
				useSignInLibrary(undefined);
				await app.close();
				await endPool(pool);
			}
		});
	}, 60_000);

	test("a provisioned user's rows are the ones the library's own sign-up writes: the same columns and kinds, a credential account on the user's id, ids of its length and a hash of its form; its lengths refused alike", async () => {
		await withTestDatabase(async (connectionString) => {
			const pool = new pg.Pool({ connectionString });
			const auth = createAuth(prismaClient(pool));
			const app = buildApp(auth);
			useSignInLibrary(() => auth);
			const signUp = async (email: string, password: string) =>
				(
					await app.inject({
						method: "POST",
						url: "/api/auth/sign-up/email",
						payload: { email, password, name: "eve" },
					})
				).statusCode;
			const rows = async (email: string) => {
				const [user] = (
					await pool.query(`SELECT * FROM "user" WHERE email = $1`, [email])
				).rows;
				const [account] = (
					await pool.query(`SELECT * FROM account WHERE "userId" = $1`, [
						user?.id,
					])
				).rows;
				return { user, account };
			};
			try {
				await withStore(connectionString, async (store) => {
					expect(await signUp("eve@example.com", PASSWORD)).toBe(200);
					const dora = await made(store, () => fromLibrary(auth), [
						"user",
						"dora@example.com",
					]);
					expect(dora.code, dora.err).toBe(0);
					const library = await rows("eve@example.com");
					const ours = await rows("dora@example.com");
					expect(kinds(ours.user)).toEqual(kinds(library.user));
					expect(kinds(ours.account)).toEqual(kinds(library.account));
					expect(library.user.emailVerified).toBe(false);
					expect(ours.user.emailVerified).toBe(true);
					for (const { user, account } of [library, ours]) {
						expect(account.providerId).toBe("credential");
						expect(account.accountId).toBe(user.id);
					}
					expect(ours.user.name).toBe("dora");
					expect(String(ours.user.id).length).toBe(
						String(library.user.id).length,
					);
					expect(String(ours.account.id).length).toBe(
						String(library.account.id).length,
					);
					expect(hashForm(ours.account.password)).toEqual(
						hashForm(library.account.password),
					);
					for (const typed of ["short", "x".repeat(129)]) {
						expect(await signUp("fay@example.com", typed)).toBe(400);
						const refused = await made(
							store,
							() => fromLibrary(auth),
							["user", "fay@example.com"],
							typed,
						);
						expect(refused.code).toBe(2);
						expect(refused.err).toBe(
							"auth.provision: the password must be 8 to 128 characters\n",
						);
					}
				});
			} finally {
				useSignInLibrary(undefined);
				await app.close();
				await endPool(pool);
			}
		});
	}, 60_000);

	test("two makes of one email at once, past the held check, under the server's reach: one lands and the other is refused, and no account is written without its user", async () => {
		await withTestDatabase(async (connectionString) => {
			const pool = new pg.Pool({ connectionString });
			const auth = createAuth(prismaClient(pool));
			useSignInLibrary(() => auth, "credentials");
			try {
				await withStore(connectionString, async (store) => {
					const make = () =>
						provided(store)({
							email: EMAIL,
							role: null,
							password: Redacted.make(PASSWORD),
						});
					const both = await Promise.all([make(), make()]);
					expect(both.filter((each) => "reason" in each)).toEqual([
						{
							reason: `a user already holds ${EMAIL}`,
							next: "run it again, since a sign-up may have taken the email as it ran; if it is refused again, give that user a role, or make a user of another email",
							kind: "conflict",
						},
					]);
					expect(
						(await pool.query(`SELECT "userId" FROM account`)).rows,
					).toEqual(
						(await pool.query(`SELECT id AS "userId" FROM "user"`)).rows,
					);
				});
			} finally {
				useSignInLibrary(undefined);
				await endPool(pool);
			}
		});
	}, 60_000);

	test("a stranger's sign-up with the operator's address makes way for the operator's account, whose password alone signs in; one ever signed in to is refused and stays", async () => {
		await withTestDatabase(async (connectionString) => {
			const pool = new pg.Pool({ connectionString });
			const auth = createAuth(prismaClient(pool));
			const app = buildApp(auth);
			useSignInLibrary(() => auth);
			const ask = async (path: string, email: string, password: string) =>
				(
					await app.inject({
						method: "POST",
						url: `/api/auth/${path}/email`,
						remoteAddress: "203.0.113.10",
						payload: { email, password, name: "n" },
					})
				).statusCode;
			const holders = async (email: string) =>
				(
					await pool.query(`SELECT id, role FROM "user" WHERE email = $1`, [
						email,
					])
				).rows;
			try {
				await withStore(connectionString, async (store) => {
					useFlowStore(store);
					const make = (email: string) =>
						made(store, () => fromLibrary(auth), ["user", email, ADMIN]);
					const STRANGERS = `${PASSWORD}-of-a-stranger`;
					expect(await ask("sign-up", EMAIL, STRANGERS)).toBe(200);
					const [stranger] = await holders(EMAIL);
					const first = await make(EMAIL);
					expect(first.code, first.err).toBe(0);
					const [operator, ...others] = await holders(EMAIL);
					expect(operator.id).not.toBe(stranger.id);
					expect([operator.role, others]).toEqual([ADMIN, []]);
					expect(await ask("sign-up", EMAIL, STRANGERS)).toBe(200);
					expect(await holders(EMAIL)).toEqual([operator]);
					expect(await ask("sign-in", EMAIL, STRANGERS)).toBe(401);
					expect(await ask("sign-in", EMAIL, PASSWORD)).toBe(200);

					const used = "used@example.com";
					expect(await ask("sign-up", used, STRANGERS)).toBe(200);
					const kept = await holders(used);
					await pool.query(
						`INSERT INTO "apiKey" (id, "userId", name, hash) VALUES ('k', $1, 'k', 'an-obviously-fake-hash')`,
						[kept[0].id],
					);
					expect((await make(used)).code).toBe(1);
					expect(await holders(used)).toEqual(kept);
				});
			} finally {
				useFlowStore(undefined);
				useSignInLibrary(undefined);
				await app.close();
				await endPool(pool);
			}
		});
	}, 60_000);

	test("a role is refused an account whose address is not confirmed, shown or named by its id, and given to the one a confirmed sign-up puts in its place", async () => {
		await withTestDatabase(async (connectionString) => {
			const pool = new pg.Pool({ connectionString });
			const auth = createAuth(prismaClient(pool));
			const app = buildApp(auth);
			const signUp = async (password: string) => {
				const answer = await app.inject({
					method: "POST",
					url: "/api/auth/sign-up/email",
					remoteAddress: "203.0.113.9",
					payload: { email: EMAIL, password, name: "ada" },
				});
				expect(answer.statusCode).toBe(200);
				const [row] = (
					await pool.query<{ id: string }>(
						`SELECT id FROM "user" WHERE email = $1`,
						[EMAIL],
					)
				).rows;
				return row?.id ?? "";
			};
			try {
				await withStore(connectionString, async (store) => {
					useFlowStore(store);
					const role = (...id: string[]) =>
						made(store, () => fromLibrary(auth), ["role", EMAIL, ADMIN, ...id]);
					const stranger = await signUp(`${PASSWORD}-of-a-stranger`);
					for (const refused of [await role(), await role(stranger)]) {
						expect(refused).toMatchObject({ code: 1, out: "" });
						expect(refused.err).toContain(
							`the address ${EMAIL} is not confirmed`,
						);
					}
					const owner = await signUp(PASSWORD);
					await pool.query(
						`UPDATE "user" SET "emailVerified" = true WHERE id = $1`,
						[owner],
					);
					expect((await role(stranger)).code).toBe(1);
					expect((await role(owner)).code).toBe(0);
					expect(
						(await pool.query(`SELECT id, role FROM "user"`)).rows,
					).toEqual([{ id: owner, role: ADMIN }]);
				});
			} finally {
				useFlowStore(undefined);
				await app.close();
				await endPool(pool);
			}
		});
	}, 60_000);

	test("gives a role in two steps through the store, building no sign-in library: an email alone answers the account and gives nothing, another account's id is refused, and the account's id gives it; an email nobody holds is refused", async () => {
		await withTestDatabase(async (connectionString) => {
			const pool = new pg.Pool({ connectionString });
			const auth = createAuth(prismaClient(pool));
			const noLibrary = (): Accounts => {
				throw new Error("the role form built the sign-in library");
			};
			try {
				await withStore(connectionString, async (store) => {
					useSignInLibrary(() => auth);
					expect(
						(await made(store, () => fromLibrary(auth), ["user", EMAIL])).code,
					).toBe(0);
					useSignInLibrary(() => {
						throw new Error("the role form built the sign-in library");
					});
					const held = async () =>
						(
							await pool.query<{ id: string; role: string | null }>(
								`SELECT id, role FROM "user" WHERE email = $1`,
								[EMAIL],
							)
						).rows[0];
					const id = (await held())?.id ?? "";
					const shown = await made(store, noLibrary, ["role", EMAIL, ADMIN]);
					expect(shown.code, shown.err).toBe(0);
					expect(shown.out).toContain(`role ${EMAIL} ${ADMIN} ${id}\n`);
					const other = await made(store, noLibrary, [
						"role",
						EMAIL,
						ADMIN,
						"another",
					]);
					expect(other.code).toBe(1);
					expect(await held()).toEqual({ id, role: null });
					const given = await made(store, noLibrary, [
						"role",
						EMAIL,
						ADMIN,
						id,
					]);
					expect(given.code, given.err).toBe(0);
					expect(await held()).toEqual({ id, role: ADMIN });
					const nobody = await made(store, noLibrary, [
						"role",
						"nobody@example.com",
						ADMIN,
					]);
					expect(nobody.code).toBe(1);
					expect(nobody.err).toContain(
						`make one: pnpm command auth.provision user nobody@example.com ${ADMIN}`,
					);
				});
			} finally {
				useSignInLibrary(undefined);
				await endPool(pool);
			}
		});
	}, 60_000);
});
