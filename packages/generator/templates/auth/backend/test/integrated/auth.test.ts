import { JournalStore, postgresStore, runUnitOfWork } from "@psytogen/flow";
import { Effect } from "effect";
import pg from "pg";
import { describe, expect, test, vi } from "vitest";
import { type Quiet, quietSince } from "../../src/modules/Auth/activity.ts";
import { baseUrl, createAuth } from "../../src/modules/Auth/auth.ts";
import { dayOf } from "../../src/modules/Auth/day.ts";
import { requireSession } from "../../src/modules/Auth/hooks.ts";
import { hashOf } from "../../src/modules/Auth/keys.ts";
import {
	callerStatement,
	holdersOf,
	roleOf,
	setRoleOf,
	userOf,
} from "../../src/modules/Auth/repository.ts";
import { prismaClient } from "../../src/providers/database/client.ts";
import { flowStore, mountStore } from "../../src/providers/offers/offers.ts";
import { ADMIN } from "../../src/providers/procedures/roles.ts";
import { buildApp } from "../../src/wiring/server/app.ts";
import { registrations } from "../../src/wiring/worker/registrations.ts";
import { endPool, withTestDatabase } from "../database.ts";
import { signedUp } from "../signedUp.ts";

describe("auth", () => {
	test("signs up through the handler, and a protected procedure and a hooked route read the session: me answers the email the user table holds", async () => {
		await withTestDatabase(async (connectionString) => {
			const pool = new pg.Pool({ connectionString });
			const app = buildApp(createAuth(prismaClient(pool)));
			app.route({
				method: "GET",
				url: "/signed-in",
				onRequest: [requireSession],
				handler: async () => ({
					ok: true,
				}),
			});
			await mountStore(registrations, {
				url: connectionString,
				sessions: true,
				callerStatement,
				closing: (stop) => app.addHook("onClose", stop),
				close: () => app.close(),
			});
			try {
				const denied = await app.inject({
					method: "GET",
					url: "/trpc/auth.me",
				});
				expect(denied.statusCode).toBe(401);
				expect(denied.body).toContain("UNAUTHORIZED");
				const hookDenied = await app.inject({
					method: "GET",
					url: "/signed-in",
				});
				expect(hookDenied.statusCode).toBe(401);

				const signUp = await signedUp(app, pool, {
					email: "someone@example.com",
					password: "a-long-enough-password",
					name: "Someone",
				});
				expect(signUp.statusCode).toBe(200);
				const cookie = signUp.cookies
					.map((c) => `${c.name}=${c.value}`)
					.join("; ");
				expect(cookie).toContain("better-auth.session_token");
				const value =
					signUp.cookies.find((each) => each.name.includes("session_token"))
						?.value ?? "";
				const held = value.slice(0, value.indexOf("."));
				expect(value).toContain(".");
				expect(held).not.toBe("");
				expect(signUp.body).not.toContain(held);
				const getSession = await app.inject({
					method: "GET",
					url: "/api/auth/get-session",
					headers: { cookie },
				});
				expect(getSession.statusCode).toBe(200);
				expect(getSession.body).not.toContain(held);
				expect(getSession.json().user.email).toBe("someone@example.com");
				const listSessions = await app.inject({
					method: "GET",
					url: "/api/auth/list-sessions",
					headers: { cookie },
				});
				expect(listSessions.statusCode).toBe(200);
				expect(listSessions.body).not.toContain(held);

				await app.listen({ port: 0, host: "127.0.0.1" });
				const me = await app.inject({
					method: "GET",
					url: `/trpc/auth.me?input=${encodeURIComponent("{}")}`,
					headers: { cookie },
				});
				expect(me.statusCode).toBe(200);
				expect(me.json().result.data).toBe("someone@example.com");
				expect(flowStore().callerStatement).toBe(callerStatement);
				const hooked = await app.inject({
					method: "GET",
					url: "/signed-in",
					headers: { cookie },
				});
				expect(hooked.statusCode).toBe(200);
			} finally {
				await app.close();
				expect(() => flowStore()).toThrow(/no flow store/);
				await endPool(pool);
			}
		});
	}, 60_000);

	test("a request with a person's session or key keeps today as their last active day, the requests of an admin at once writing once and the next none; better-auth's own answer to who is signed in keeps it too; nobody's request, or another site's page's, moves nobody's; a request waits for no holder of the account's row", async () => {
		await withTestDatabase(async (connectionString) => {
			const pool = new pg.Pool({ connectionString });
			const app = buildApp(createAuth(prismaClient(pool)));
			await mountStore(registrations, {
				url: connectionString,
				sessions: true,
				callerStatement,
				closing: (stop) => app.addHook("onClose", stop),
				close: () => app.close(),
			});
			try {
				const signUp = await signedUp(app, pool, {
					email: "ada@example.com",
					password: "a-long-enough-password",
					name: "Ada",
				});
				const { id } = signUp.json().user;
				const cookie = signUp.cookies
					.map((each) => `${each.name}=${each.value}`)
					.join("; ");
				const key = "an-obviously-fake-key";
				await pool.query(`UPDATE "user" SET role = $1`, [ADMIN]);
				await pool.query(
					`INSERT INTO "user" (id, name, email, "updatedAt") VALUES ('bob', 'Bob', 'bob@example.com', now())`,
				);
				await pool.query(
					`INSERT INTO "apiKey" (id, "userId", name, hash) VALUES ('k', $1, 'k', $2)`,
					[id, hashOf(key)],
				);
				const held = async (of: string) =>
					(
						await pool.query<{ day: string; written: string }>(
							`SELECT "lastActive"::text AS day, xmin::text AS written FROM "user" WHERE id = $1`,
							[of],
						)
					).rows[0];
				const today = dayOf(new Date());
				expect((await held(id))?.day).toBe(today);
				const age = () =>
					pool.query(`UPDATE "user" SET "lastActive" = '2020-01-02'`);
				const me = `/trpc/auth.me?input=${encodeURIComponent("{}")}`;
				const ask = async (url: string, headers: Record<string, string>) =>
					(await app.inject({ method: "GET", url, headers })).statusCode;

				await age();
				expect(await ask(me, {})).toBe(401);
				expect(await ask(me, { authorization: "Bearer no-key" })).toBe(401);
				const elsewhere = { cookie, "sec-fetch-site": "cross-site" };
				expect(await ask("/api/auth/get-session", elsewhere)).toBe(200);
				const holder = await pool.connect();
				await holder.query("BEGIN");
				await holder.query(`SELECT 1 FROM "user" WHERE id = $1 FOR UPDATE`, [
					id,
				]);
				expect(await ask("/api/auth/get-session", { cookie })).toBe(200);
				await holder.query("ROLLBACK");
				holder.release();
				expect((await held(id))?.day).toBe("2020-01-02");
				for (const [url, headers] of [
					[me, { cookie }],
					[me, { authorization: `Bearer ${key}` }],
					["/api/auth/get-session", { cookie }],
				] as const) {
					await age();
					const answers = await Promise.all(
						Array.from({ length: 10 }, () => ask(url, { ...headers })),
					);
					expect(new Set(answers)).toEqual(new Set([200]));
					const first = await held(id);
					expect(first?.day).toBe(today);
					expect(await ask(url, { ...headers })).toBe(200);
					expect(await held(id)).toEqual(first);
					expect((await held("bob"))?.day).toBe("2020-01-02");
				}
			} finally {
				await app.close();
				await endPool(pool);
			}
		});
	}, 60_000);

	test("a person who comes once a day stays signed in past the day their first cookie ends, the cookie renewed on whatever they ask, a refusal too, and kept by no shared cache; a key, a forged cookie and another site's page set none", async () => {
		await withTestDatabase(async (connectionString) => {
			const pool = new pg.Pool({ connectionString });
			const app = buildApp(createAuth(prismaClient(pool)));
			app.route({
				method: "GET",
				url: "/signed-in",
				onRequest: [requireSession],
				handler: async () => ({ ok: true }),
			});
			await mountStore(registrations, {
				url: connectionString,
				sessions: true,
				callerStatement,
				closing: (stop) => app.addHook("onClose", stop),
				close: () => app.close(),
			});
			const DAY = 86_400_000;
			const start = Date.now();
			vi.useFakeTimers({ toFake: ["Date"], now: start });
			try {
				const signUp = await signedUp(app, pool, {
					email: "ada@example.com",
					password: "a-long-enough-password",
					name: "Ada",
				});
				const [first] = signUp.cookies;
				if (first?.maxAge === undefined) throw new Error("no lasting cookie");
				const cookie = `${first.name}=${first.value}`;
				await pool.query(
					`INSERT INTO "apiKey" (id, "userId", name, hash) VALUES ('k', $1, 'k', $2)`,
					[signUp.json().user.id, hashOf("an-obviously-fake-key")],
				);
				const me = `/trpc/auth.me?input=${encodeURIComponent("{}")}`;
				const ask = (url: string, headers: Record<string, string>) =>
					app.inject({ method: "GET", url, headers });
				let ends = start + first.maxAge * 1000;
				const asked = [
					[me, 200],
					["/signed-in", 200],
					["/api/auth/get-session", 200],
					["/api/auth/list-sessions", 403],
				] as const;
				const past = Math.ceil(first.maxAge / 86_400) + 3;
				for (let day = 1; day <= past; day++) {
					vi.setSystemTime(start + day * DAY + day * 1000);
					for (const headers of [
						{ authorization: "Bearer an-obviously-fake-key" },
						{ cookie: cookie.replace("=", "=x") },
						{ cookie, "sec-fetch-site": "cross-site" },
					])
						expect((await ask("/signed-in", headers)).cookies).toEqual([]);
					expect(Date.now(), `the cookie on day ${day}`).toBeLessThan(ends);
					const [url, status] = asked[day % asked.length] ?? asked[0];
					const answer = await ask(url, { cookie });
					expect(answer.statusCode, url).toBe(status);
					expect(answer.cookies, `${url} on day ${day}`).toEqual([first]);
					expect(answer.headers["cache-control"], url).toMatch(/no-store/);
					ends = Date.now() + first.maxAge * 1000;
					expect((await ask(url, { cookie })).cookies).toEqual([]);
				}
			} finally {
				vi.useRealTimers();
				await app.close();
				await endPool(pool);
			}
		});
	}, 60_000);

	test("quietSince reads each person whose last active day is before the one given once, longest quiet first, a page after its last item, though that person came back and another is gone", async () => {
		await withTestDatabase(async (connectionString) => {
			const pool = new pg.Pool({ connectionString });
			try {
				await pool.query(
					`INSERT INTO "user" (id, name, email, "updatedAt", "lastActive")
					SELECT 'u' || n, 'x', n || '@example.com', now(), day::date
					FROM (VALUES (1, '2024-01-02'), (2, '2024-01-01'), (3, '2024-01-02'),
						(4, '2024-01-03'), (5, '2024-01-04')) AS given (n, day)`,
				);
				await Effect.runPromise(
					Effect.scoped(
						Effect.flatMap(postgresStore(connectionString), (store) =>
							Effect.promise(async () => {
								const page = (after?: Quiet) =>
									Effect.runPromise(
										quietSince("2024-01-04", { after, limit: 2 }).pipe(
											Effect.provideService(JournalStore, store),
										),
									);
								const first = await page();
								const one = { id: "u1", lastActive: "2024-01-02" };
								expect(first).toEqual({
									items: [{ id: "u2", lastActive: "2024-01-01" }, one],
									next: one,
								});
								await pool.query(
									`UPDATE "user" SET "lastActive" = now() WHERE id = 'u1'`,
								);
								await pool.query(`DELETE FROM "user" WHERE id = 'u4'`);
								expect(await page(first.next)).toEqual({
									items: [{ id: "u3", lastActive: "2024-01-02" }],
								});
							}),
						),
					),
				);
			} finally {
				await endPool(pool);
			}
		});
	}, 60_000);

	test("a sign-up or a change of the user holding text the store cannot hold is refused 400 in words before better-auth writes, a known address as a new one, nothing logged", async () => {
		await withTestDatabase(async (connectionString) => {
			const pool = new pg.Pool({ connectionString });
			const app = buildApp(createAuth(prismaClient(pool)));
			try {
				const signUp = (payload: Record<string, string>, ip: string) =>
					app.inject({
						method: "POST",
						url: "/api/auth/sign-up/email",
						remoteAddress: ip,
						payload: { password: "a-long-enough-password", ...payload },
					});
				const made = await signedUp(app, pool, {
					email: "ada@example.com",
					password: "a-long-enough-password",
					name: "Ada",
				});
				expect(made.statusCode).toBe(200);
				const cookie = made.cookies
					.map((each) => `${each.name}=${each.value}`)
					.join("; ");
				const logged = [
					vi.spyOn(console, "error"),
					vi.spyOn(console, "warn"),
					vi.spyOn(process.stderr, "write"),
				];
				const refused = (field: string, held: string) => ({
					code: "UNSTORABLE_TEXT",
					message: `the user's ${field} holds ${held}, which the store cannot hold; next: give it without ${held}`,
				});
				const named = await signUp(
					{ email: "nul@example.com", name: "a\u0000b" },
					"198.51.100.2",
				);
				expect(named.statusCode).toBe(400);
				expect(named.json()).toEqual(refused("name", "U+0000"));
				const known = await signUp(
					{ email: "ada@example.com", name: "a\u0000b" },
					"198.51.100.1",
				);
				expect(known.statusCode).toBe(400);
				expect(known.json()).toEqual(named.json());
				const pictured = await signUp(
					{
						email: "lone@example.com",
						name: "Lone",
						image: "https://example.com/\ud800.png",
					},
					"198.51.100.3",
				);
				expect(pictured.statusCode).toBe(400);
				expect(pictured.json()).toEqual(refused("image", "U+D800"));
				const renamed = await app.inject({
					method: "POST",
					url: "/api/auth/update-user",
					headers: { cookie, origin: new URL(baseUrl()).origin },
					payload: { name: "b\u0000" },
				});
				expect(renamed.statusCode).toBe(400);
				expect(renamed.json()).toEqual(refused("name", "U+0000"));
				for (const each of logged) expect(each).not.toHaveBeenCalled();
				const { rows } = await pool.query<{ email: string; name: string }>(
					`SELECT email, name FROM "user"`,
				);
				expect(rows).toEqual([{ email: "ada@example.com", name: "Ada" }]);
			} finally {
				vi.restoreAllMocks();
				await app.close();
				await endPool(pool);
			}
		});
	}, 60_000);

	test("a refused url rejects and leaves no store", async () => {
		await expect(
			mountStore(registrations, {
				url: "postgres://u:p@[bad/db",
				sessions: false,
				closing: () => {},
				close: () => {},
			}),
		).rejects.toThrow();
		expect(() => flowStore()).toThrow(/no flow store/);
	});

	test("userOf reads a user who signed up, with the role granted them, and none for an id no user holds", async () => {
		await withTestDatabase(async (connectionString) => {
			const pool = new pg.Pool({ connectionString });
			const app = buildApp(createAuth(prismaClient(pool)));
			try {
				const signUp = await signedUp(app, pool, {
					email: "someone@example.com",
					password: "a-long-enough-password",
					name: "Someone",
				});
				expect(signUp.statusCode).toBe(200);
				const { rows } = await pool.query<{ id: string }>(
					`UPDATE "user" SET role = 'admin' RETURNING id`,
				);
				const id = rows[0]?.id ?? "";
				const read = await Effect.runPromise(
					Effect.scoped(
						Effect.flatMap(postgresStore(connectionString), (store) =>
							Effect.all([userOf(id), userOf("no-such-user"), roleOf(id)]).pipe(
								Effect.provideService(JournalStore, store),
							),
						),
					),
				);
				expect(read).toEqual([{ id, role: "admin" }, undefined, "admin"]);
			} finally {
				await app.close();
				await endPool(pool);
			}
		});
	}, 60_000);

	test("holdersOf reads the ids of a role's holders, by id, at most the number asked, and none of a role nobody holds", async () => {
		await withTestDatabase(async (connectionString) => {
			const pool = new pg.Pool({ connectionString });
			try {
				await pool.query(
					`INSERT INTO "user" (id, name, email, "emailVerified", role, "createdAt", "updatedAt")
					VALUES ('u3', 'C', 'c@example.com', false, 'support', now(), now()),
						('u1', 'A', 'a@example.com', false, 'support', now(), now()),
						('u2', 'B', 'b@example.com', false, 'admin', now(), now())`,
				);
				const read = await Effect.runPromise(
					Effect.scoped(
						Effect.flatMap(postgresStore(connectionString), (store) =>
							Effect.all([
								holdersOf("support", 50),
								holdersOf("support", 1),
								holdersOf("auditor", 50),
							]).pipe(Effect.provideService(JournalStore, store)),
						),
					),
				);
				expect(read).toEqual([["u1", "u3"], ["u1"], []]);
			} finally {
				await endPool(pool);
			}
		});
	}, 60_000);

	test("setRoleOf sets a role and clears it, refuses the last admin and an email nobody holds, and leaves the rows", async () => {
		await withTestDatabase(async (connectionString) => {
			const pool = new pg.Pool({ connectionString });
			const insert = (email: string, role: string | null) =>
				pool.query(
					`INSERT INTO "user" (id, name, email, "emailVerified", role, "updatedAt") VALUES ($1, $2, $1, true, $3, now())`,
					[email, email.slice(0, email.indexOf("@")), role],
				);
			try {
				await insert("ada@example.com", ADMIN);
				await insert("bob@example.com", null);
				const set = (email: string, role: string | null) =>
					Effect.runPromise(
						Effect.scoped(
							Effect.flatMap(postgresStore(connectionString), (store) =>
								Effect.result(
									runUnitOfWork(
										setRoleOf({ email, id: email, role }, null),
										store,
									),
								),
							),
						),
					);
				const landed = { _tag: "Success" };
				expect(await set("bob@example.com", ADMIN)).toMatchObject(landed);
				expect(await set("bob@example.com", null)).toMatchObject(landed);
				expect(await set("ada@example.com", null)).toMatchObject({
					failure: { kind: "conflict" },
				});
				expect(await set("nobody@example.com", ADMIN)).toMatchObject({
					failure: { kind: "not found" },
				});
				expect(
					(
						await pool.query<{ email: string; role: string | null }>(
							`SELECT email, role FROM "user" ORDER BY email`,
						)
					).rows,
				).toEqual([
					{ email: "ada@example.com", role: ADMIN },
					{ email: "bob@example.com", role: null },
				]);
			} finally {
				await endPool(pool);
			}
		});
	}, 60_000);

	test("setRoleOf waits on the other admin's row and then refuses, leaving one admin", async () => {
		await withTestDatabase(async (connectionString) => {
			const pool = new pg.Pool({ connectionString });
			const first = "ada@example.com";
			const second = "bob@example.com";
			const insert = (email: string) =>
				pool.query(
					`INSERT INTO "user" (id, name, email, role, "updatedAt") VALUES ($1, $2, $1, $3, now())`,
					[email, email.slice(0, email.indexOf("@")), ADMIN],
				);
			const client = await pool.connect();
			try {
				await insert(first);
				await insert(second);
				await client.query("BEGIN");
				await client.query(`UPDATE "user" SET role = NULL WHERE email = $1`, [
					first,
				]);
				let answered: string | undefined;
				const pending = Effect.runPromise(
					Effect.scoped(
						Effect.flatMap(postgresStore(connectionString), (store) =>
							Effect.result(
								runUnitOfWork(
									setRoleOf({ email: second, id: second, role: null }, null),
									store,
								),
							),
						),
					),
				).then((result) => {
					answered = result._tag;
					return result;
				});
				await new Promise((resolve) => setTimeout(resolve, 300));
				const waiting = answered === undefined;
				await client.query("COMMIT");
				expect(await pending).toMatchObject({ failure: { kind: "conflict" } });
				expect(waiting).toBe(true);
				expect(
					(
						await pool.query<{ email: string }>(
							`SELECT email FROM "user" WHERE role = $1 ORDER BY email`,
							[ADMIN],
						)
					).rows,
				).toEqual([{ email: second }]);
			} finally {
				await client.query("ROLLBACK").catch(() => undefined);
				client.release();
				await endPool(pool);
			}
		});
	}, 60_000);

	test("two demotions at once, both waiting on one admin's row, leave one admin: one lands and the other is refused conflict", async () => {
		await withTestDatabase(async (connectionString) => {
			const pool = new pg.Pool({ connectionString });
			const first = "ada@example.com";
			const second = "bob@example.com";
			const insert = (email: string) =>
				pool.query(
					`INSERT INTO "user" (id, name, email, role, "updatedAt") VALUES ($1, $2, $1, $3, now())`,
					[email, email.slice(0, email.indexOf("@")), ADMIN],
				);
			const client = await pool.connect();
			try {
				await insert(first);
				await insert(second);
				await Effect.runPromise(
					Effect.scoped(
						Effect.flatMap(postgresStore(connectionString), (store) =>
							Effect.promise(async () => {
								let settled = 0;
								const demote = (email: string) =>
									Effect.runPromise(
										Effect.result(
											runUnitOfWork(
												setRoleOf({ email, id: email, role: null }, null),
												store,
											),
										),
									).then((result) => {
										settled += 1;
										return result;
									});
								for (const round of [1, 2, 3, 4, 5]) {
									await pool.query(`UPDATE "user" SET role = $1`, [ADMIN]);
									settled = 0;
									await client.query("BEGIN");
									await client.query(
										`SELECT id FROM "user" WHERE email = $1 FOR UPDATE`,
										[first],
									);
									const both = Promise.all([demote(first), demote(second)]);
									await new Promise((resolve) => setTimeout(resolve, 300));
									const waiting = settled === 0;
									await client.query("COMMIT");
									const results = await both;
									expect(waiting, `round ${round}`).toBe(true);
									expect(results.map(({ _tag }) => _tag).sort()).toEqual([
										"Failure",
										"Success",
									]);
									expect(
										results.find(({ _tag }) => _tag === "Failure"),
									).toMatchObject({ failure: { kind: "conflict" } });
									const admins = await pool.query<{ email: string }>(
										`SELECT email FROM "user" WHERE role = $1`,
										[ADMIN],
									);
									expect(admins.rows, `round ${round}`).toHaveLength(1);
								}
							}),
						),
					),
				);
			} finally {
				await client.query("ROLLBACK").catch(() => undefined);
				client.release();
				await endPool(pool);
			}
		});
	}, 60_000);

	test("one admin demoted twice at once, both waiting on the other admin's row, lands both times and leaves the other admin", async () => {
		await withTestDatabase(async (connectionString) => {
			const pool = new pg.Pool({ connectionString });
			const first = "ada@example.com";
			const second = "bob@example.com";
			const insert = (email: string) =>
				pool.query(
					`INSERT INTO "user" (id, name, email, role, "updatedAt") VALUES ($1, $2, $1, $3, now())`,
					[email, email.slice(0, email.indexOf("@")), ADMIN],
				);
			const client = await pool.connect();
			try {
				await insert(first);
				await insert(second);
				await client.query("BEGIN");
				await client.query(
					`SELECT id FROM "user" WHERE email = $1 FOR UPDATE`,
					[first],
				);
				let settled = 0;
				const both = Effect.runPromise(
					Effect.scoped(
						Effect.flatMap(postgresStore(connectionString), (store) =>
							Effect.promise(() => {
								const demote = () =>
									Effect.runPromise(
										Effect.result(
											runUnitOfWork(
												setRoleOf(
													{ email: second, id: second, role: null },
													null,
												),
												store,
											),
										),
									).then((result) => {
										settled += 1;
										return result;
									});
								return Promise.all([demote(), demote()]);
							}),
						),
					),
				);
				await new Promise((resolve) => setTimeout(resolve, 300));
				const waiting = settled === 0;
				await client.query("COMMIT");
				expect((await both).map(({ _tag }) => _tag)).toEqual([
					"Success",
					"Success",
				]);
				expect(waiting).toBe(true);
				expect(
					(
						await pool.query<{ email: string }>(
							`SELECT email FROM "user" WHERE role = $1`,
							[ADMIN],
						)
					).rows,
				).toEqual([{ email: first }]);
			} finally {
				await client.query("ROLLBACK").catch(() => undefined);
				client.release();
				await endPool(pool);
			}
		});
	}, 60_000);
});
