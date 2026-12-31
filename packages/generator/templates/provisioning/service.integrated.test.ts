import { JournalStore, postgresStore, runService } from "@psytogen/flow";
import { Effect } from "effect";
import pg from "pg";
import { describe, expect, test } from "vitest";
import { createAuth } from "../../src/modules/Auth/auth.ts";
import { command } from "../../src/modules/Auth/commands/setRole.ts";
import { requireSession } from "../../src/modules/Auth/hooks.ts";
import { callerStatement, userOf } from "../../src/modules/Auth/repository.ts";
import { SET_ROLE_REFUSED } from "../../src/modules/Auth/rule.ts";
import { setRole } from "../../src/modules/Auth/services/setRole.ts";
import { prismaClient } from "../../src/providers/database/client.ts";
import { handle, useFlowStore } from "../../src/providers/offers/offers.ts";
import { ADMIN } from "../../src/providers/procedures/roles.ts";
import { runCommand } from "../../src/wiring/command-runner/commands.ts";
import { buildApp } from "../../src/wiring/server/app.ts";
import { endPool, untilLock, withTestDatabase } from "../database.ts";
import { signedUp } from "../signedUp.ts";

const PASSWORD = "a-long-enough-password";
const ADA = "ada@example.com";
const BOB = "bob@example.com";
const CAROL = "carol@example.com";

const rolesIn = async (pool: pg.Pool) =>
	(
		await pool.query<{ email: string; role: string | null }>(
			`SELECT email, role FROM "user" ORDER BY email`,
		)
	).rows;

const insertUser = (pool: pg.Pool, email: string, role: string | null) =>
	pool.query(
		`INSERT INTO "user" (id, name, email, "emailVerified", role, "updatedAt") VALUES ($1, $2, $1, true, $3, now())`,
		[email, email.slice(0, email.indexOf("@")), role],
	);

const storeOn = (connectionString: string) =>
	postgresStore(connectionString, { callerStatement });

const setRoleBy = (
	connectionString: string,
	by: string,
	email: string,
	role: string | null,
	id: string | null = email.toLowerCase(),
) =>
	Effect.runPromise(
		Effect.scoped(
			Effect.flatMap(storeOn(connectionString), (store) =>
				Effect.result(
					runService(
						setRole,
						{ email, id: id ?? undefined, role },
						{ source: "command", user: { id: by, role: ADMIN } },
						store,
					),
				),
			),
		),
	);

describe("Auth.setRole", () => {
	test("a route and the command offering it refuse nobody and a signed-in user who is not an admin in the rule's words, writing nothing; an admin's call by email alone answers the account and writes nothing, and one naming its id writes the change", async () => {
		await withTestDatabase(async (connectionString) => {
			const pool = new pg.Pool({ connectionString });
			const app = buildApp(createAuth(prismaClient(pool)));
			app.route({
				method: "POST",
				url: "/set-role",
				onRequest: [requireSession],
				handler: handle(setRole),
			});
			app.route({
				method: "POST",
				url: "/set-role-open",
				handler: handle(setRole),
			});
			try {
				const signUp = async (email: string) => {
					const made = await signedUp(app, pool, {
						email,
						password: PASSWORD,
						name: email,
					});
					expect(made.statusCode).toBe(200);
					return {
						id: (made.json() as { user: { id: string } }).user.id,
						cookie: made.cookies.map((c) => `${c.name}=${c.value}`).join("; "),
					};
				};
				const ada = await signUp(ADA);
				const bob = await signUp(BOB);
				await pool.query(`UPDATE "user" SET role = $1 WHERE email = $2`, [
					ADMIN,
					ADA,
				]);
				await Effect.runPromise(
					Effect.scoped(
						Effect.flatMap(storeOn(connectionString), (store) =>
							Effect.promise(async () => {
								useFlowStore(store);
								try {
									const post = (
										url: string,
										cookie: string | undefined,
										role: string | null,
										id?: string,
									) =>
										app.inject({
											method: "POST",
											url,
											headers: cookie === undefined ? {} : { cookie },
											payload: { email: BOB, id, role },
										});
									const ran = async (argv: readonly string[]) => {
										let out = "";
										let err = "";
										const code = await runCommand(
											argv,
											{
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
												store,
											},
											[command],
											(id) =>
												Effect.runPromise(
													userOf(id).pipe(
														Effect.provideService(JournalStore, store),
													),
												),
										);
										return { code, out, err };
									};
									const unchanged = [
										{ email: ADA, role: ADMIN },
										{ email: BOB, role: null },
									];

									expect(
										(await post("/set-role", undefined, ADMIN)).statusCode,
									).toBe(401);
									for (const [url, cookie] of [
										["/set-role", bob.cookie],
										["/set-role-open", undefined],
									] as const) {
										const refused = await post(url, cookie, ADMIN);
										expect(refused.statusCode, url).toBe(403);
										expect(refused.json().message).toContain(
											SET_ROLE_REFUSED.reason,
										);
									}
									const input = JSON.stringify({ email: BOB, role: ADMIN });
									for (const argv of [
										["auth.setRole", input],
										["auth.setRole", input, "--as", bob.id],
									]) {
										const refused = await ran(argv);
										expect(refused.code, argv.join(" ")).toBe(1);
										expect(refused.out).toBe("");
										expect(refused.err).toContain(
											`setRole: ${SET_ROLE_REFUSED.reason}`,
										);
									}
									expect(await rolesIn(pool)).toEqual(unchanged);

									const shown = await post("/set-role", ada.cookie, ADMIN);
									expect(shown.statusCode).toBe(200);
									expect(shown.json()).toEqual({
										given: false,
										email: BOB,
										id: bob.id,
										role: null,
										joined: expect.stringMatching(/^\d{4}-\d\d-\d\dT/),
										signedIn: true,
										next: expect.any(String),
									});
									expect(await rolesIn(pool)).toEqual(unchanged);

									const given = await post(
										"/set-role",
										ada.cookie,
										ADMIN,
										bob.id,
									);
									expect(given.statusCode).toBe(200);
									expect(given.json()).toEqual({
										given: true,
										email: BOB,
										id: bob.id,
										role: ADMIN,
									});
									expect(await rolesIn(pool)).toEqual([
										{ email: ADA, role: ADMIN },
										{ email: BOB, role: ADMIN },
									]);
									const cleared = await ran([
										"auth.setRole",
										JSON.stringify({ email: BOB, id: bob.id, role: null }),
										"--as",
										ada.id,
									]);
									expect(cleared.code).toBe(0);
									expect(cleared.out).toBe(
										`${JSON.stringify({ given: true, email: BOB, id: bob.id, role: null })}\n`,
									);
									expect(await rolesIn(pool)).toEqual(unchanged);
								} finally {
									useFlowStore(undefined);
								}
							}),
						),
					),
				);
			} finally {
				await app.close();
				await endPool(pool);
			}
		});
	}, 60_000);

	test("for an admin: a role roles.ts does not list, an email nobody holds and another account's id are refused, the last admin is kept, and an admin takes their own role while another holds admin", async () => {
		await withTestDatabase(async (connectionString) => {
			const pool = new pg.Pool({ connectionString });
			const set = (email: string, role: string | null) =>
				setRoleBy(connectionString, ADA, email, role);
			try {
				await insertUser(pool, ADA, ADMIN);
				await insertUser(pool, BOB, null);
				expect(await set(BOB, "not a role")).toMatchObject({
					failure: { kind: "invalid" },
				});
				for (const [email, id] of [
					["nobody@example.com", null],
					["nobody@example.com", BOB],
					[BOB, ADA],
				] as const) {
					expect(
						await setRoleBy(connectionString, ADA, email, ADMIN, id),
					).toMatchObject({ failure: { kind: "not found" } });
				}
				expect(await set(ADA, null)).toMatchObject({
					failure: { kind: "conflict" },
				});
				expect(await rolesIn(pool)).toEqual([
					{ email: ADA, role: ADMIN },
					{ email: BOB, role: null },
				]);
				expect(await set("Bob@Example.com", ADMIN)).toMatchObject({
					_tag: "Success",
					success: { email: BOB, role: ADMIN },
				});
				expect(await set(ADA, null)).toMatchObject({ _tag: "Success" });
				expect(await rolesIn(pool)).toEqual([
					{ email: ADA, role: null },
					{ email: BOB, role: ADMIN },
				]);
			} finally {
				await endPool(pool);
			}
		});
	}, 60_000);

	test("an admin demoted before their call commits is refused whatever they ask, and another admin's call then lands", async () => {
		await withTestDatabase(async (connectionString) => {
			const pool = new pg.Pool({ connectionString });
			try {
				await insertUser(pool, ADA, ADMIN);
				await insertUser(pool, BOB, null);
				await insertUser(pool, CAROL, ADMIN);
				expect(
					await setRoleBy(connectionString, CAROL, ADA, null),
				).toMatchObject({ _tag: "Success" });
				const kept = await rolesIn(pool);
				for (const [email, role] of [
					[BOB, ADMIN],
					[ADA, ADMIN],
					[ADA, null],
					[CAROL, null],
					["nobody@example.com", ADMIN],
				] as const) {
					expect(
						await setRoleBy(connectionString, ADA, email, role),
						`${email} ${role}`,
					).toMatchObject({ failure: { kind: "forbidden" } });
				}
				expect(await rolesIn(pool)).toEqual(kept);
				expect(
					await setRoleBy(connectionString, CAROL, BOB, ADMIN),
				).toMatchObject({
					_tag: "Success",
					success: { email: BOB, role: ADMIN },
				});
			} finally {
				await endPool(pool);
			}
		});
	}, 60_000);

	test("an admin demoted while their call waits is refused when the demotion commits, and the role is not given", async () => {
		await withTestDatabase(async (connectionString) => {
			const pool = new pg.Pool({ connectionString });
			const holder = await pool.connect();
			try {
				await insertUser(pool, ADA, ADMIN);
				await insertUser(pool, BOB, null);
				await insertUser(pool, CAROL, ADMIN);
				await holder.query("BEGIN");
				await holder.query(`UPDATE "user" SET role = NULL WHERE id = $1`, [
					ADA,
				]);
				let settled = false;
				const pending = setRoleBy(connectionString, ADA, BOB, ADMIN).then(
					(result) => {
						settled = true;
						return result;
					},
				);
				try {
					expect(await untilLock(pool, 1, () => settled)).toBe(true);
					await holder.query("COMMIT");
					expect(await pending).toMatchObject({
						failure: { kind: "forbidden" },
					});
					expect(await rolesIn(pool)).toEqual([
						{ email: ADA, role: null },
						{ email: BOB, role: null },
						{ email: CAROL, role: ADMIN },
					]);
				} finally {
					await holder.query("ROLLBACK").catch(() => undefined);
					await pending.catch(() => undefined);
				}
			} finally {
				holder.release();
				await endPool(pool);
			}
		});
	}, 60_000);

	test("two admins removing each other, both waiting on the earliest admin's row, leave one admin and refuse the other", async () => {
		await withTestDatabase(async (connectionString) => {
			const pool = new pg.Pool({ connectionString });
			const holder = await pool.connect();
			try {
				await insertUser(pool, ADA, ADMIN);
				await insertUser(pool, BOB, null);
				await insertUser(pool, CAROL, ADMIN);
				await holder.query("BEGIN");
				await holder.query(`SELECT id FROM "user" WHERE id = $1 FOR UPDATE`, [
					ADA,
				]);
				let settled = 0;
				const removing = (by: string, email: string) =>
					setRoleBy(connectionString, by, email, null).then((result) => {
						settled += 1;
						return result;
					});
				const calls = [removing(ADA, CAROL)];
				try {
					expect(await untilLock(pool, 1, () => settled > 0)).toBe(true);
					calls.push(removing(CAROL, ADA));
					expect(await untilLock(pool, 2, () => settled > 0)).toBe(true);
					expect(
						(
							await pool.query<{ id: string }>(
								`SELECT id FROM "user" WHERE id = $1 FOR NO KEY UPDATE NOWAIT`,
								[CAROL],
							)
						).rows,
					).toEqual([{ id: CAROL }]);
					await holder.query("COMMIT");
					const results = await Promise.all(calls);
					expect(results.map(({ _tag }) => _tag).sort()).toEqual([
						"Failure",
						"Success",
					]);
					expect(results.find(({ _tag }) => _tag === "Failure")).toMatchObject({
						failure: { kind: "forbidden" },
					});
					expect(
						(await rolesIn(pool)).filter(({ role }) => role === ADMIN),
					).toHaveLength(1);
				} finally {
					await holder.query("ROLLBACK").catch(() => undefined);
					await Promise.all(calls.map((call) => call.catch(() => undefined)));
				}
			} finally {
				holder.release();
				await endPool(pool);
			}
		});
	}, 60_000);
});
