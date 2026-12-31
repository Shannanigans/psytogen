import {
	type Calling,
	perform,
	postgresStore,
	runService,
} from "@psytogen/flow";
import { Effect, Schema } from "effect";
import type { FastifyRequest } from "fastify";
import pg from "pg";
import { describe, expect, test, vi } from "vitest";
import { baseUrl, createAuth } from "../../src/modules/Auth/auth.ts";
import { callerStatement } from "../../src/modules/Auth/repository.ts";
import {
	HOLD_KEYS_REFUSED,
	ISSUE_KEY_REFUSED,
} from "../../src/modules/Auth/rule.ts";
import { issueKey } from "../../src/modules/Auth/services/issueKey.ts";
import { listKeys } from "../../src/modules/Auth/services/listKeys.ts";
import { revokeKey } from "../../src/modules/Auth/services/revokeKey.ts";
import { sessionsOf } from "../../src/modules/Auth/sessions.ts";
import { prismaClient } from "../../src/providers/database/client.ts";
import { flowStore, openStore } from "../../src/providers/offers/offers.ts";
import { ADMIN } from "../../src/providers/procedures/roles.ts";
import { tools } from "../../src/wiring/mcp/tools.ts";
import { buildApp } from "../../src/wiring/server/app.ts";
import { endPool, withTestDatabase } from "../database.ts";
import { signedUp } from "../signedUp.ts";

const HEADERS = {
	"content-type": "application/json",
	accept: "application/json, text/event-stream",
};

const PASSWORD = "a-long-enough-password";

describe("the MCP endpoint, with a session or a key", () => {
	test("a session token is no bearer: the cookie's value, whole or before its `.`, as `Bearer` with no cookie, or no header, answers 401 and names no tool; the cookie from the base URL's origin lists every tool", async () => {
		await withTestDatabase(async (connectionString) => {
			const pool = new pg.Pool({ connectionString });
			const app = buildApp(createAuth(prismaClient(pool)));
			try {
				const signUp = await signedUp(app, pool, {
					email: "agent@example.com",
					password: PASSWORD,
					name: "Agent",
				});
				expect(signUp.statusCode).toBe(200);
				const session = signUp.cookies.find((each) =>
					each.name.endsWith("session_token"),
				);
				const value = decodeURIComponent(String(session?.value));
				expect(value).toContain(".");
				const list = (headers: Record<string, string>) =>
					app.inject({
						method: "POST",
						url: "/mcp",
						headers: { ...HEADERS, ...headers },
						payload: { jsonrpc: "2.0", id: 1, method: "tools/list" },
					});
				for (const refused of [
					await list({ authorization: `Bearer ${value}` }),
					await list({ authorization: `Bearer ${value.split(".")[0]}` }),
					await list({}),
				]) {
					expect(refused.statusCode).toBe(401);
					for (const each of tools) {
						expect(refused.body).not.toContain(each.name);
					}
				}
				const cookie = signUp.cookies
					.map((each) => `${each.name}=${each.value}`)
					.join("; ");
				const listed = await list({
					cookie,
					origin: new URL(baseUrl()).origin,
				});
				expect(listed.statusCode).toBe(200);
				expect(
					listed.json().result.tools.map((each: { name: string }) => each.name),
				).toEqual(tools.map((each) => each.name));
			} finally {
				await app.close();
				await endPool(pool);
			}
		});
	}, 60_000);

	test("no answer to sign-up or sign-in carries `set-auth-token`: a sign-in carrying `Sec-Fetch-Site`, one carrying the session cookie, and one from Node's `fetch` with a trusted `Origin`", async () => {
		await withTestDatabase(async (connectionString) => {
			vi.stubEnv("DATABASE_URL", connectionString);
			const pool = new pg.Pool({ connectionString });
			const app = buildApp(createAuth(prismaClient(pool)));
			try {
				const user = {
					email: "agent@example.com",
					password: PASSWORD,
				};
				const signUp = await signedUp(app, pool, { ...user, name: "Agent" });
				expect(signUp.statusCode).toBe(200);
				expect(signUp.headers["set-auth-token"]).toBeUndefined();
				const origin = new URL(baseUrl()).origin;
				const signIn = (headers: Record<string, string>) =>
					app.inject({
						method: "POST",
						url: "/api/auth/sign-in/email",
						headers: { origin, ...headers },
						payload: user,
					});
				const page = await signIn({ "sec-fetch-site": "same-origin" });
				expect(page.statusCode).toBe(200);
				expect(page.headers["set-auth-token"]).toBeUndefined();
				const cookie = signUp.cookies
					.map((each) => `${each.name}=${each.value}`)
					.join("; ");
				const signedIn = await signIn({ cookie });
				expect(signedIn.statusCode).toBe(200);
				expect(signedIn.headers["set-auth-token"]).toBeUndefined();
				const base = await app.listen({ port: 0, host: "127.0.0.1" });
				const node = await fetch(new URL("/api/auth/sign-in/email", base), {
					method: "POST",
					headers: { "content-type": "application/json", origin },
					body: JSON.stringify(user),
				});
				expect(node.status).toBe(200);
				expect(node.headers.get("set-auth-token")).toBeNull();
			} finally {
				await app.close();
				await endPool(pool);
				vi.unstubAllEnvs();
			}
		});
	}, 60_000);

	test("an Auth-issued key lists every tool as its holder with the holder's current role; revoked or expired, 401; another user, even an admin, cannot issue for the first, and only an admin lists or revokes another's keys", async () => {
		await withTestDatabase(async (connectionString) => {
			const pool = new pg.Pool({ connectionString });
			const auth = createAuth(prismaClient(pool));
			const app = buildApp(auth);
			const signUp = async (email: string) => {
				const made = await signedUp(app, pool, {
					email,
					password: PASSWORD,
					name: email,
				});
				expect(made.statusCode).toBe(200);
				return (made.json() as { user: { id: string } }).user.id;
			};
			const first = await signUp("first@example.com");
			const second = await signUp("second@example.com");
			const list = (authorization: string) =>
				app.inject({
					method: "POST",
					url: "/mcp",
					headers: { ...HEADERS, authorization },
					payload: { jsonrpc: "2.0", id: 1, method: "tools/list" },
				});
			await Effect.runPromise(
				Effect.scoped(
					Effect.flatMap(
						openStore(connectionString, [], { callerStatement }),
						() =>
							Effect.promise(async () => {
								let out = "";
								let err = "";
								const code = await perform(
									{
										args: [
											JSON.stringify({
												user: first,
												name: "mcp",
											}),
										],
										stdout: { write: (text: string) => (out += text) },
										stderr: { write: (text: string) => (err += text) },
										user: { id: first, role: null },
										store: flowStore(),
									},
									issueKey,
									(input, calling, store) =>
										runService(issueKey, input, calling, store),
								);
								expect(code).toBe(0);
								expect(err).toBe("");
								expect(out.split("\n")).toHaveLength(2);
								const issued = JSON.parse(out) as {
									id: string;
									name: string;
									expiresAt: null;
									key: string;
								};
								expect(issued).toMatchObject({
									name: "mcp",
									expiresAt: null,
								});
								expect(typeof issued.key).toBe("string");
								expect(issued.key.length).toBeGreaterThan(0);
								const key = issued.key;
								const listed = await list(`Bearer ${key}`);
								expect(listed.statusCode).toBe(200);
								expect(
									listed
										.json()
										.result.tools.map((each: { name: string }) => each.name),
								).toEqual(tools.map((each) => each.name));
								expect(listed.body).not.toContain(key);
								const held = await Effect.runPromise(
									runService(
										listKeys,
										{ user: first },
										{ source: "command", user: { id: first, role: null } },
										flowStore(),
									),
								);
								expect(held).toEqual({
									items: [
										{
											id: issued.id,
											name: "mcp",
											createdAt: expect.any(Date),
											expiresAt: null,
										},
									],
								});
								expect(JSON.stringify(held)).not.toContain(key);
								expect(JSON.stringify(held)).not.toContain("hash");
								const { rows } = await pool.query<{ hash: string }>(
									`SELECT hash FROM "apiKey" WHERE id = $1`,
									[issued.id],
								);
								expect(rows[0]?.hash).not.toBe(key);
								expect(rows[0]?.hash).not.toContain(key);
								const stolen = await perform(
									{
										args: [
											JSON.stringify({
												user: first,
												name: "stolen",
											}),
										],
										stdout: { write: () => {} },
										stderr: { write: () => {} },
										user: { id: second, role: null },
										store: flowStore(),
									},
									issueKey,
									(input, calling, store) =>
										runService(issueKey, input, calling, store),
								);
								expect(stolen).toBe(1);
								const as = (id: string, role: string | null = null) => ({
									source: "command" as const,
									user: { id, role },
								});
								const refusal = (run: Effect.Effect<unknown, unknown>) =>
									Effect.runPromise(Effect.flip(run));
								expect(
									await refusal(
										runService(
											listKeys,
											{ user: first },
											as(second),
											flowStore(),
										),
									),
								).toMatchObject(HOLD_KEYS_REFUSED);
								expect(
									await refusal(
										runService(
											revokeKey,
											{ id: issued.id },
											as(second),
											flowStore(),
										),
									),
								).toMatchObject(HOLD_KEYS_REFUSED);
								const sessionOf = (bearer: string, cookie?: string) =>
									sessionsOf(auth).getSession({
										method: "POST",
										url: "/mcp",
										headers: {
											authorization: `Bearer ${bearer}`,
											...(cookie === undefined ? {} : { cookie }),
										},
									} as FastifyRequest);
								const giveRole = (id: string, role: string | null) =>
									pool.query(`UPDATE "user" SET role = $2 WHERE id = $1`, [
										id,
										role,
									]);
								expect(
									await sessionOf(
										key,
										"better-auth.session_token=not-a-real-session",
									),
								).toBeNull();
								await giveRole(first, "admin");
								expect(await sessionOf(key)).toStrictEqual({
									user: { id: first, role: "admin" },
								});
								await giveRole(first, null);
								expect(await sessionOf(key)).toStrictEqual({
									user: { id: first, role: null },
								});
								await giveRole(second, "admin");
								expect(
									await refusal(
										runService(
											issueKey,
											{ user: first, name: "admin" },
											as(second, "admin"),
											flowStore(),
										),
									),
								).toMatchObject(ISSUE_KEY_REFUSED);
								expect(
									(
										await Effect.runPromise(
											runService(
												listKeys,
												{ user: first },
												as(second, "admin"),
												flowStore(),
											),
										)
									).items,
								).toHaveLength(1);
								await Effect.runPromise(
									runService(
										revokeKey,
										{ id: issued.id },
										{ source: "command", user: { id: first, role: null } },
										flowStore(),
									),
								);
								const revoked = await list(`Bearer ${key}`);
								expect(revoked.statusCode).toBe(401);
								let expiredOut = "";
								const expiredCode = await perform(
									{
										args: [
											JSON.stringify({
												user: first,
												name: "short",
												expiresAt: new Date(Date.now() + 60_000).toISOString(),
											}),
										],
										stdout: {
											write: (text: string) => (expiredOut += text),
										},
										stderr: { write: () => {} },
										user: { id: first, role: null },
										store: flowStore(),
									},
									issueKey,
									(input, calling, store) =>
										runService(issueKey, input, calling, store),
								);
								expect(expiredCode).toBe(0);
								const expired = JSON.parse(expiredOut) as {
									id: string;
									key: string;
								};
								await pool.query(
									`UPDATE "apiKey" SET "expiresAt" = now() - interval '1 minute' WHERE id = $1`,
									[expired.id],
								);
								const past = await list(`Bearer ${expired.key}`);
								expect(past.statusCode).toBe(401);
							}),
					),
				),
			);
			await app.close();
			await endPool(pool);
		});
	}, 60_000);

	test("a user's keys are listed newest first, a page after the next of the one before, to their owner and an admin alike; a before naming no key of theirs, another user's among them, refused in one set of words; a page of more than 50 does not decode", async () => {
		await withTestDatabase(async (connectionString) => {
			const pool = new pg.Pool({ connectionString });
			try {
				for (const [id, userId, at] of [
					["k1", "ada", "2026-01-01T00:00:00.000Z"],
					["k2", "ada", "2026-01-02T00:00:00.000Z"],
					["k3", "ada", "2026-01-02T00:00:00.000Z"],
					["b1", "bob", "2026-01-03T00:00:00.000Z"],
				] as const) {
					await pool.query(
						`INSERT INTO "apiKey" (id, "userId", name, hash, "createdAt") VALUES ($1, $2, $1, $1 || '-hash', $3)`,
						[id, userId, at],
					);
				}
				const ran = (
					input: { user: string; before?: string; limit?: number },
					calling: Calling,
				) =>
					Effect.scoped(
						Effect.flatMap(
							postgresStore(connectionString, { callerStatement }),
							(store) => runService(listKeys, input, calling, store),
						),
					);
				const asked = (...args: Parameters<typeof ran>) =>
					Effect.runPromise(ran(...args));
				const refused = (...args: Parameters<typeof ran>) =>
					Effect.runPromise(Effect.flip(ran(...args)));
				const ada: Calling = {
					source: "command",
					user: { id: "ada", role: null },
				};
				const admin: Calling = {
					source: "command",
					user: { id: "bob", role: ADMIN },
				};
				const key = (id: string, at: string) => ({
					id,
					name: id,
					createdAt: new Date(at),
					expiresAt: null,
				});
				for (const calling of [ada, admin]) {
					expect(await asked({ user: "ada", limit: 2 }, calling)).toEqual({
						items: [
							key("k3", "2026-01-02T00:00:00.000Z"),
							key("k2", "2026-01-02T00:00:00.000Z"),
						],
						next: "k2",
					});
					expect(
						await asked({ user: "ada", before: "k2", limit: 2 }, calling),
					).toEqual({ items: [key("k1", "2026-01-01T00:00:00.000Z")] });
					const unknown = await refused(
						{ user: "ada", before: "gone" },
						calling,
					);
					expect(unknown).toMatchObject({ kind: "not found" });
					expect(await refused({ user: "ada", before: "b1" }, calling)).toEqual(
						unknown,
					);
				}
				expect(
					await refused(
						{ user: "ada" },
						{ source: "command", user: { id: "bob", role: null } },
					),
				).toMatchObject(HOLD_KEYS_REFUSED);
				expect(
					Schema.decodeUnknownResult(listKeys.input)({ user: "ada", limit: 51 })
						._tag,
				).toBe("Failure");
			} finally {
				await endPool(pool);
			}
		});
	}, 60_000);
});
