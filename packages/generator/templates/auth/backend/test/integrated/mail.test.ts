import { runService } from "@psytogen/flow";
import { Effect } from "effect";
import { expect, test, vi } from "vitest";
import { baseUrl, tellOfUnproved } from "../../src/modules/Auth/auth.ts";
import {
	KEPT_FOR_RESETS,
	MOST_AN_HOUR,
	MOST_FROM_ALL,
} from "../../src/modules/Auth/letters.ts";
import { sendMail } from "../../src/modules/Auth/services/sendMail.ts";
import { flowStore } from "../../src/providers/offers/offers.ts";
import { linkIn, printed, served } from "../served.ts";

const PASSWORD = "a-long-enough-password";

const shape = (user: Record<string, unknown>) => ({
	...user,
	id: typeof user.id,
	createdAt: typeof user.createdAt,
	updatedAt: typeof user.updatedAt,
});

test("an address signs in once its link has proved it, never before; a known address signs up with the same answer, and its owner is written to; a sign-in with the right password of an unproved address is answered as a wrong one", async () => {
	await served(async ({ post, app }) => {
		const mails = printed();
		const ada = { email: "ada@example.com", password: PASSWORD, name: "Ada" };
		const page = `${new URL(baseUrl()).origin}/verify-email`;
		const made = await post(
			"sign-up/email",
			{ ...ada, callbackURL: page },
			{ host: "evil.example" },
		);
		expect(made.statusCode).toBe(200);
		expect(made.cookies).toEqual([]);
		await vi.waitFor(() => expect(mails()).toHaveLength(1));
		const link = linkIn(mails()[0]);
		expect(`${link.origin}${link.pathname}`).toBe(page);
		expect(made.body).not.toContain(link.searchParams.get("token"));

		const early = await post("sign-in/email", ada);
		const wrong = await post("sign-in/email", {
			...ada,
			password: "x".repeat(9),
		});
		expect(early.statusCode).toBe(401);
		expect(early.body).toBe(wrong.body);

		const token = link.searchParams.get("token");
		const opened = await app.inject({
			method: "GET",
			url: `/api/auth/verify-email?token=${token}`,
		});
		expect(opened.statusCode).toBe(404);
		const confirm = (password: string, by = token) =>
			post("confirm-email", { token: by, password });
		expect((await confirm(PASSWORD, "no-token")).statusCode).toBe(400);
		const proved = await confirm(PASSWORD);
		expect(proved.statusCode).toBe(200);
		expect(proved.cookies).toEqual([]);
		const signedIn = await post("sign-in/email", ada);
		expect(signedIn.statusCode).toBe(200);
		expect(signedIn.cookies).not.toEqual([]);

		const again = await post("sign-up/email", {
			...ada,
			password: "of-somebody-else",
		});
		expect(again.statusCode).toBe(made.statusCode);
		expect(again.cookies).toEqual([]);
		expect(shape(again.json().user)).toEqual(shape(made.json().user));
		await vi.waitFor(() => expect(mails()).toHaveLength(2));
		expect(mails()[1]).toContain("already has an account");
		expect(mails()[1]).not.toMatch(/https?:/);
		expect((await confirm("of-somebody-else")).statusCode).toBe(401);
		expect((await post("sign-in/email", ada)).statusCode).toBe(200);
	});
}, 60_000);

test("whoever signs up with an address that is not theirs never signs in to it, in whichever order they and its owner sign up and confirm", async () => {
	await served(async ({ post, auth }) => {
		const mails = printed();
		const email = "own@example.com";
		const stranger = { email, password: "of-the-stranger", name: "Stranger" };
		const owner = { email, password: "of-the-owner", name: "Owner" };
		let sent = 0;
		const signUp = async (person: typeof owner) => {
			const { statusCode, body } = await post("sign-up/email", person);
			expect(statusCode).toBe(200);
			sent += 1;
			await vi.waitFor(() => expect(mails()).toHaveLength(sent));
			expect(mails().at(-1)).not.toContain("Stranger");
			return {
				body,
				token: linkIn(mails().at(-1)).searchParams.get("token"),
			};
		};
		const confirm = async (token: string | null, { password }: typeof owner) =>
			(await post("confirm-email", { token, password })).statusCode;
		const signIn = async (person: typeof owner) =>
			(await post("sign-in/email", person)).statusCode;

		const first = await signUp(stranger);
		expect(await confirm(first.token, owner)).toBe(401);
		const second = await signUp(owner);
		expect(shape(JSON.parse(second.body).user)).toEqual({
			...shape(JSON.parse(first.body).user),
			name: "Owner",
		});
		expect(await confirm(first.token, owner)).toBe(400);

		const third = await signUp(stranger);
		expect(await confirm(second.token, owner)).toBe(400);
		expect(await confirm(third.token, owner)).toBe(401);
		expect([await signIn(owner), await signIn(stranger)]).toEqual([401, 401]);

		const fourth = await signUp(owner);
		const { password } = await auth.$context;
		const { verify } = password;
		let fifth: Awaited<ReturnType<typeof signUp>> | undefined;
		password.verify = async (asked) => {
			const right = await verify(asked);
			password.verify = verify;
			fifth = await signUp(stranger);
			return right;
		};
		expect(await confirm(fourth.token, owner)).toBe(400);
		expect(fifth).toBeDefined();
		expect([await signIn(owner), await signIn(stranger)]).toEqual([401, 401]);

		const sixth = await signUp(owner);
		expect(await confirm(sixth.token, owner)).toBe(200);
		const late = await post("sign-up/email", stranger);
		expect(late.statusCode).toBe(200);
		expect(await confirm(sixth.token, stranger)).toBe(401);
		expect([await signIn(owner), await signIn(stranger)]).toEqual([200, 401]);
	});
}, 60_000);

test("a sign-up is answered alike whether its address is new, waiting to be proved or proved, whatever else it holds", async () => {
	await served(async ({ post, auth }) => {
		printed();
		const person = { password: PASSWORD, name: "N" };
		await post("sign-up/email", { ...person, email: "proved@example.com" });
		const { internalAdapter } = await auth.$context;
		await internalAdapter.updateUserByEmail("proved@example.com", {
			emailVerified: true,
		});
		await post("sign-up/email", { ...person, email: "waits@example.com" });
		for (const [n, [status, odd]] of (
			[
				[200, {}],
				[200, { image: "https://example.com/n.png", emailVerified: true }],
				[400, { name: "a\u0000" }],
				[400, { image: "a\u0000" }],
				[400, { password: "short" }],
				[400, { role: "admin" }],
			] as const
		).entries()) {
			const answers = [];
			for (const email of [
				`new-${n}@example.com`,
				"waits@example.com",
				"proved@example.com",
			]) {
				const answer = await post("sign-up/email", {
					...person,
					...odd,
					email,
				});
				expect(answer.statusCode, JSON.stringify(odd)).toBe(status);
				const { user, ...rest } = answer.json();
				answers.push({ ...rest, ...(user && shape({ ...user, email: "" })) });
			}
			expect(answers[1], JSON.stringify(odd)).toEqual(answers[0]);
			expect(answers[2], JSON.stringify(odd)).toEqual(answers[0]);
		}
	});
}, 60_000);

test("two sign-ups at once with an address not proved are both answered as any; one the library refuses leaves the one waiting, and one the library refuses late takes its place a stated number of times an hour", async () => {
	await served(async ({ post, auth }) => {
		printed();
		const bob = { email: "bob@example.com", password: PASSWORD, name: "Bob" };
		const both = () =>
			Promise.all([post("sign-up/email", bob), post("sign-up/email", bob)]);
		for (const { statusCode } of [...(await both()), ...(await both())])
			expect(statusCode).toBe(200);
		const { internalAdapter } = await auth.$context;
		const held = async () =>
			(await internalAdapter.findUserByEmail(bob.email))?.user.id ?? "";
		const waiting = await held();
		expect(
			(await post("sign-up/email", { ...bob, password: "short" })).statusCode,
		).toBe(400);
		expect(await held()).toBe(waiting);

		const from = "203.0.113.77";
		vi.useFakeTimers({ toFake: ["Date"] });
		for (let n = 0; n < MOST_AN_HOUR; n++) {
			vi.setSystemTime(Date.now() + 11_000);
			expect(await held()).not.toBe("");
			const late = { ...bob, role: "admin" };
			const refused = await post("sign-up/email", late, {}, from);
			expect(refused.statusCode).toBe(400);
			expect(await held()).toBe("");
			await post("sign-up/email", bob);
		}
		vi.setSystemTime(Date.now() + 11_000);
		const kept = await held();
		await post("sign-up/email", { ...bob, role: "admin" }, {}, from);
		expect(kept).not.toBe("");
		expect(await held()).toBe(kept);
	});
}, 60_000);

test("an account not proved that was ever signed in to, as one from before addresses were proved, is deleted by no sign-up, and the start says such are held; one only waiting is not told of", async () => {
	await served(async ({ post, auth, pool }) => {
		printed();
		const told = vi.spyOn(process.stderr, "write").mockReturnValue(true);
		const lines = () =>
			told.mock.calls.filter(([text]) => String(text).startsWith("auth: "));
		for (const [name, use] of [
			[
				"ended",
				`INSERT INTO "session" (id, token, "userId", "expiresAt", "updatedAt") VALUES ('s', 't', $1, now() - interval '1 day', now())`,
			],
			[
				"key",
				`INSERT INTO "apiKey" (id, "userId", name, hash) VALUES ('k', $1, 'k', 'an-obviously-fake-hash')`,
			],
			[
				"later",
				`UPDATE "user" SET "createdAt" = "createdAt" - interval '2 days' WHERE id = $1`,
			],
		] as const) {
			const person = { email: `${name}@example.com`, password: PASSWORD, name };
			await post("sign-up/email", person);
			const { internalAdapter } = await auth.$context;
			const held = async () =>
				(await internalAdapter.findUserByEmail(person.email))?.user.id;
			told.mockClear();
			await tellOfUnproved();
			expect(lines(), name).toEqual([]);
			const id = await held();
			await pool.query(use, [id]);
			await tellOfUnproved();
			expect(lines(), name).toHaveLength(1);
			expect((await post("sign-up/email", person)).statusCode).toBe(200);
			expect(await held(), name).toBe(id);
			await pool.query(`DELETE FROM "user" WHERE id = $1`, [id]);
			await pool.query(`DELETE FROM "apiKey"`);
		}
	});
}, 60_000);

test("a link names no page of another site, and an address is written to a stated number of times an hour for one network, asked for more or not, which leaves another network's asking", async () => {
	await served(async ({ post, auth }) => {
		const mails = printed();
		const logged = vi.spyOn(console, "error").mockReturnValue();
		const eve = { email: "eve@example.com", password: PASSWORD, name: "Eve" };
		const elsewhere = await post("sign-up/email", {
			...eve,
			callbackURL: "https://evil.example/verify-email",
		});
		expect(elsewhere.statusCode).toBe(403);
		const ask = async (from: string) => {
			const { email } = eve;
			const body = { email };
			const asked = await post("send-verification-email", body, {}, from);
			expect(asked.json()).toEqual({ status: true });
		};
		const signUp = async () => {
			const { statusCode } = await post("sign-up/email", eve, {}, one);
			expect(statusCode).toBe(200);
			return (await internalAdapter.findUserByEmail(eve.email))?.user.id;
		};
		const { internalAdapter } = await auth.$context;
		const one = "2001:db8::1";
		await signUp();
		for (let n = 0; n < 3; n++) await ask(one);
		const fifth = await signUp();
		expect(await signUp()).toBe(fifth);
		await vi.waitFor(() => expect(mails()).toHaveLength(MOST_AN_HOUR));
		await ask("2001:db8:0:1::1");
		await vi.waitFor(() => expect(mails()).toHaveLength(MOST_AN_HOUR + 1));
		await Promise.all(
			Array.from({ length: MOST_FROM_ALL }, (_, n) => ask(`192.0.2.${n + 1}`)),
		);
		await vi.waitFor(() =>
			expect(mails()).toHaveLength(MOST_FROM_ALL - KEPT_FOR_RESETS),
		);
		for (const mail of mails())
			expect(mail).toContain(
				`${new URL(baseUrl()).origin}/verify-email?token=`,
			);
		expect(logged.mock.calls.join()).toContain("MOST_AN_HOUR");
		expect(logged.mock.calls.join()).not.toContain(eve.email);
	});
}, 60_000);

test("a sign-up is answered while its email is still being sent, and alike when it cannot be; the log says why and holds neither address nor link", async () => {
	vi.stubEnv("AUTH_MAIL", "resend");
	vi.stubEnv("RESEND_API_KEY", "re_an_obviously_fake_key");
	vi.stubEnv("MAIL_FROM", "shop@example.com");
	let answer: (response: Response) => void = () => {};
	const asked = vi.fn(
		() =>
			new Promise<Response>((resolve) => {
				answer = resolve;
			}),
	);
	vi.stubGlobal("fetch", asked);
	const logged = vi.spyOn(console, "error").mockReturnValue();
	await served(async ({ post }) => {
		const made = await post("sign-up/email", {
			email: "mia@example.com",
			password: PASSWORD,
			name: "Mia",
		});
		expect(made.statusCode).toBe(200);
		await vi.waitFor(() => expect(asked).toHaveBeenCalledOnce());
		expect(logged).not.toHaveBeenCalled();
		answer(Response.json({ name: "invalid_api_key" }, { status: 401 }));
		await vi.waitFor(() => expect(logged).toHaveBeenCalledOnce());
		const line = logged.mock.calls.join();
		expect(line).toContain("Resend answered 401 invalid_api_key");
		expect(line).not.toMatch(/mia|token/);

		const refused = Effect.runPromise(
			Effect.flip(
				runService(
					sendMail,
					{ to: "mia@example.com", subject: "s", text: "t" },
					{ source: "step", user: undefined, address: undefined },
					flowStore(),
				),
			),
		);
		await vi.waitFor(() => expect(asked).toHaveBeenCalledTimes(2));
		answer(new Response("", { status: 500 }));
		expect(await refused).toMatchObject({ kind: "unavailable" });
	});
}, 60_000);
