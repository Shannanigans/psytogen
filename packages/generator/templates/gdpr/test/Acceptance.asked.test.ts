import { randomUUID } from "node:crypto";
import { Caller, service } from "@psytogen/flow";
import { Effect, Schema } from "effect";
import pg from "pg";
import { expect, test, vi } from "vitest";
import { POLICIES_OWED } from "../../src/modules/Acceptance/gate.ts";
import { createAuth } from "../../src/modules/Auth/auth.ts";
import { requireSession } from "../../src/modules/Auth/hooks.ts";
import { hashOf } from "../../src/modules/Auth/keys.ts";
import { callerStatement } from "../../src/modules/Auth/repository.ts";
import { prismaClient } from "../../src/providers/database/client.ts";
import { handle, mountStore } from "../../src/providers/offers/offers.ts";
import { ADMIN } from "../../src/providers/procedures/roles.ts";
import { buildApp } from "../../src/wiring/server/app.ts";
import { registrations } from "../../src/wiring/worker/registrations.ts";
import { endPool, withTestDatabase } from "../database.ts";
import { signedUp } from "../signedUp.ts";

vi.mock("../../src/modules/Policies/policies.ts", () => {
	const versions = [
		{
			version: 1,
			from: "2026-01-01",
			text: "text",
			hash: "hash 1",
			askAgain: false,
		},
	];
	return {
		terms: { name: "terms", asks: "acceptance", versions },
		news: { name: "news", asks: "consent", versions },
	};
});

const who = service({
	name: "who",
	description: "Answers anyone who they are.",
	input: Schema.Struct({}),
	run: () =>
		Effect.map(Caller, ({ user }) => ({ who: user?.id ?? "a stranger" })),
});

const SIGNED_IN = ["/for-signed-in/onRequest", "/for-signed-in/preHandler"];

test("a person who signed up is told by a code, by their session and by their key, that terms are owed; what answers it answers them, and once they accept, a consent still owed, they are let in", async () => {
	await withTestDatabase(async (connectionString) => {
		const pool = new pg.Pool({ connectionString });
		const app = buildApp(createAuth(prismaClient(pool)));
		app.route({
			method: "GET",
			url: "/for-anyone",
			handler: handle(who),
		});
		for (const hook of ["onRequest", "preHandler"]) {
			app.route({
				method: "GET",
				url: `/for-signed-in/${hook}`,
				[hook]: [requireSession],
				handler: handle(who),
			});
		}
		await mountStore(registrations, {
			url: connectionString,
			sessions: true,
			callerStatement,
			closing: (stop) => app.addHook("onClose", stop),
			close: () => app.close(),
		});
		try {
			const email = `${randomUUID()}@example.com`;
			const signUp = await signedUp(app, pool, {
				email,
				password: "a-long-enough-password",
				name: "Ada",
			});
			expect(signUp.statusCode).toBe(200);
			const { id } = signUp.json().user;
			const key = `an-obviously-fake-key-${randomUUID()}`;
			await pool.query(`UPDATE "user" SET role = $1`, [ADMIN]);
			await pool.query(
				`INSERT INTO "apiKey" (id, "userId", name, hash) VALUES ($1, $2, 'k', $3)`,
				[randomUUID(), id, hashOf(key)],
			);
			const session = {
				cookie: signUp.cookies
					.map((each) => `${each.name}=${each.value}`)
					.join("; "),
			};
			const both = [session, { authorization: `Bearer ${key}` }];
			const get = (url: string, headers: Record<string, string> = {}) =>
				app.inject({ method: "GET", url, headers });
			const read = (
				path: string,
				headers: Record<string, string>,
				input: object = {},
			) =>
				get(
					`/trpc/${path}?input=${encodeURIComponent(JSON.stringify(input))}`,
					headers,
				);
			const write = (path: string, input: object = {}) =>
				app.inject({
					method: "POST",
					url: `/trpc/${path}`,
					headers: session,
					payload: input,
				});

			for (const headers of both) {
				const refused = await read("erasure.requestsList", headers);
				expect(refused.statusCode).toBe(403);
				expect(refused.json().error.data.refused).toBe(POLICIES_OWED);
				for (const url of SIGNED_IN) {
					const route = await get(url, headers);
					expect(route.statusCode).toBe(403);
					expect(route.json().code).toBe(POLICIES_OWED);
				}
				expect((await get("/for-anyone", headers)).json()).toEqual({
					who: "a stranger",
				});
				const me = await read("auth.me", headers);
				expect(me.json().result.data).toBe(email);
				const policy = await read("policies.read", headers, { name: "terms" });
				expect(policy.statusCode).toBe(200);
				const owed = await read("acceptance.owed", headers);
				expect(owed.json().result.data).toMatchObject({
					owed: [{ policy: "terms" }, { policy: "news" }],
					policies: [
						{ policy: "terms", accepted: null },
						{ policy: "news", accepted: null },
					],
				});
				expect((await read("erasure.asked", headers)).statusCode).toBe(200);
			}
			expect((await get("/for-signed-in/onRequest")).statusCode).toBe(401);
			expect((await write("erasure.ask")).statusCode).toBe(200);
			expect((await write("erasure.cancel")).statusCode).toBe(200);
			const nothing = await write("acceptance.withdraw", { policy: "news" });
			expect(nothing.statusCode).toBe(400);
			expect(nothing.json().error.data.refused).toBeUndefined();

			const accepted = await write("acceptance.accept", {
				policies: [{ policy: "terms", version: 1 }],
			});
			expect(accepted.statusCode).toBe(200);
			for (const headers of both) {
				expect((await read("erasure.requestsList", headers)).statusCode).toBe(
					200,
				);
				for (const url of [...SIGNED_IN, "/for-anyone"]) {
					expect((await get(url, headers)).json()).toEqual({ who: id });
				}
			}
			const { owed } = (await read("acceptance.owed", session)).json().result
				.data;
			expect(owed).toMatchObject([{ policy: "news" }]);
		} finally {
			await app.close();
			await endPool(pool);
		}
	});
}, 60_000);

test("the services left open to a person who owes terms are those that answer it, their request to be erased, a policy's text and who they are", () => {
	const names = registrations.flatMap((each) =>
		(each.ungated ?? []).map(({ name }) => name),
	);
	expect(names).toEqual(
		expect.arrayContaining([
			...["accept", "owed", "withdraw"],
			...["ask", "asked", "cancel"],
			...["me", "read"],
		]),
	);
});
