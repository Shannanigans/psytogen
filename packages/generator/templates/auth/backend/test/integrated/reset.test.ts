import { setTimeout } from "node:timers/promises";
import type { LightMyRequestResponse } from "fastify";
import { expect, test, vi } from "vitest";
import { baseUrl } from "../../src/modules/Auth/auth.ts";
import {
	KEPT_FOR_RESETS,
	LINK_LASTS,
	MOST_AN_HOUR,
	MOST_FROM_ALL,
} from "../../src/modules/Auth/letters.ts";
import { linkIn, printed, type Served, served } from "../served.ts";

const OLD = "the-old-password";
const NEW = "the-new-password";

const cookiesOf = ({ cookies }: LightMyRequestResponse) => ({
	cookie: cookies.map(({ name, value }) => `${name}=${value}`).join("; "),
});

const tokenOf = (mail: string | undefined) =>
	new URLSearchParams(linkIn(mail).hash.slice(1)).get("token") ?? "";

function acting({ post, app, pool }: Served) {
	const mails = printed();
	let read = 0;
	const nextMail = async () => {
		read += 1;
		await vi.waitFor(() => expect(mails().length).toBeGreaterThanOrEqual(read));
		return mails()[read - 1];
	};
	const status = async (asked: Promise<LightMyRequestResponse>) =>
		(await asked).statusCode;
	const signUp = async (email: string, password: string) => {
		expect(
			await status(post("sign-up/email", { email, password, name: "N" })),
		).toBe(200);
		return nextMail();
	};
	const confirm = (mail: string | undefined, password: string) =>
		status(
			post("confirm-email", {
				token: linkIn(mail).searchParams.get("token"),
				password,
			}),
		);
	const ask = async (email: string) => {
		expect(await status(post("request-password-reset", { email }))).toBe(200);
		return nextMail();
	};
	const reset = (mail: string | undefined, newPassword: string) =>
		post("reset-password", { token: tokenOf(mail), newPassword });
	const signIn = (email: string, password: string) =>
		post("sign-in/email", { email, password });
	const proved = async (email: string, password = OLD) =>
		expect(await confirm(await signUp(email, password), password)).toBe(200);
	const signedIn = async (headers: { cookie: string }) =>
		(
			await app.inject({ method: "GET", url: "/api/auth/get-session", headers })
		).json() !== null;
	const count = async (table: string, email: string) => {
		const { rows } = await pool.query(
			`SELECT 1 FROM "${table}" JOIN "user" AS u ON u.id = "userId" WHERE u.email = $1`,
			[email],
		);
		return rows.length;
	};
	return {
		...{ mails, nextMail, status, signUp, confirm, ask, reset, signIn },
		...{ proved, signedIn, count },
	};
}

test("a forgotten password is replaced by a link that works once and for an hour, and the account's sessions, keys and other links end with it; asking for one ends nothing", async () => {
	await served(async (server) => {
		const { post, app, pool } = server;
		const act = acting(server);
		const email = "ada@example.com";
		await act.proved(email);
		const session = cookiesOf(await act.signIn(email, OLD));
		await pool.query(
			`INSERT INTO "apiKey" (id, "userId", name, hash) SELECT 'k', id, 'k', 'an-obviously-fake-hash' FROM "user"`,
		);
		const asked = await post(
			"request-password-reset",
			{ email },
			{ host: "evil.example", "x-forwarded-host": "evil.example" },
		);
		expect(asked.cookies).toEqual([]);
		const first = await act.nextMail();
		const link = linkIn(first);
		expect(link.href).toBe(
			`${new URL(baseUrl()).origin}/reset-password#token=${tokenOf(first)}`,
		);
		const second = await act.ask(email);
		const { rows } = await pool.query(`SELECT * FROM "verification"`);
		expect(rows).toHaveLength(2);
		expect(JSON.stringify(rows)).not.toContain(tokenOf(first));
		const opened = await app.inject({
			method: "GET",
			url: `/api/auth/reset-password/${tokenOf(first)}?callbackURL=/reset-password`,
		});
		expect(opened.statusCode).toBe(404);
		expect(await act.signedIn(session)).toBe(true);
		expect(await act.count("apiKey", email)).toBe(1);

		const short = await act.reset(first, "short");
		expect(short.json()).toMatchObject({ code: "PASSWORD_TOO_SHORT" });
		const [one, other] = await Promise.all([
			act.reset(first, NEW),
			act.reset(first, "of-the-same-link"),
		]);
		expect([one.statusCode, other.statusCode]).toEqual([200, 400]);
		expect(one.cookies).toEqual([]);
		for (const mail of [first, second])
			expect((await act.reset(mail, "again-and-again")).json()).toMatchObject({
				code: "INVALID_TOKEN",
			});
		expect(await act.signedIn(session)).toBe(false);
		expect(await act.count("session", email)).toBe(0);
		expect(await act.count("apiKey", email)).toBe(0);
		expect(await act.status(act.signIn(email, OLD))).toBe(401);
		expect(await act.status(act.signIn(email, NEW))).toBe(200);

		const late = await act.ask(email);
		vi.useFakeTimers({ toFake: ["Date"] });
		vi.setSystemTime(Date.now() + LINK_LASTS * 1000 + 1000);
		expect((await act.reset(late, OLD)).json()).toMatchObject({
			code: "INVALID_TOKEN",
		});
	});
}, 60_000);

test("asking is answered alike whether an address is proved, waiting to be, unknown or without a password; the proved one alone is sent a link, the one waiting is told to sign up again, and the log names nobody", async () => {
	await served(async (server) => {
		const { post, pool } = server;
		const act = acting(server);
		const logged = [
			vi.spyOn(console, "error").mockReturnValue(),
			vi.spyOn(console, "warn").mockReturnValue(),
		];
		await act.proved("proved@example.com");
		await act.proved("erased@example.com");
		await pool.query(
			`DELETE FROM account USING "user" AS u WHERE u.id = "userId" AND u.email = 'erased@example.com'`,
		);
		await act.signUp("waits@example.com", OLD);
		const sent = act.mails().length;
		for (const [status, more] of [
			[200, {}],
			[403, { redirectTo: "https://evil.example/reset-password" }],
			[400, { redirectTo: 1 }],
		] as const) {
			const answers = [];
			for (const who of ["unknown", "proved", "waits", "erased"]) {
				const { statusCode, body, headers } = await post(
					"request-password-reset",
					{ email: `${who}@example.com`, ...more },
				);
				expect(statusCode).toBe(status);
				answers.push({ body, headers: { ...headers, date: "" } });
			}
			for (const answer of answers) expect(answer).toEqual(answers[0]);
		}
		await vi.waitFor(() => expect(act.mails()).toHaveLength(sent + 2));
		const [link, again] = [
			act.mails().find((mail) => mail.includes("Choose a new password")),
			act.mails().find((mail) => mail.includes("Sign up again")),
		];
		expect(link).toContain("proved@example.com");
		expect(tokenOf(link)).not.toBe("");
		expect(again).toContain("waits@example.com");
		expect(again).not.toMatch(/https?:/);
		await post("reset-password", { token: "none", newPassword: "short" });
		const lines = logged.flatMap(({ mock }) => mock.calls).join();
		expect(lines).toContain("Password is too short");
		expect(lines).not.toContain("User not found");
		expect(lines).not.toMatch(/@example\.com/);
		expect(lines).not.toContain(tokenOf(link));
	});
}, 60_000);

test("a stranger and an address's owner sign up, confirm and reset in any order: the stranger never signs in, and the owner always does within a link", async () => {
	await served(async (server) => {
		const act = acting(server);
		const email = "own@example.com";
		const STRANGERS = "of-the-stranger";
		const both = async (password: string) => [
			await act.status(act.signIn(email, password)),
			await act.status(act.signIn(email, STRANGERS)),
		];

		const strangers = await act.signUp(email, STRANGERS);
		expect(await act.ask(email)).toContain("sign up again");
		const forgotten = await act.signUp(email, OLD);
		expect(await act.ask(email)).toContain("sign up again");
		const kept = await act.signUp(email, NEW);
		expect(await act.confirm(strangers, STRANGERS)).toBe(400);
		expect(await act.confirm(forgotten, OLD)).toBe(400);
		expect(await both(NEW)).toEqual([401, 401]);
		expect(await act.confirm(kept, NEW)).toBe(200);
		expect(await both(NEW)).toEqual([200, 401]);

		const link = await act.ask(email);
		expect(await act.signUp(email, STRANGERS)).toContain("already has");
		const theirs = await act.ask(email);
		expect(await both(NEW)).toEqual([200, 401]);
		expect((await act.reset(link, OLD)).statusCode).toBe(200);
		expect((await act.reset(theirs, STRANGERS)).statusCode).toBe(400);
		expect(await act.confirm(kept, NEW)).toBe(401);
		expect(await act.confirm(kept, STRANGERS)).toBe(401);
		expect(await act.confirm(kept, OLD)).toBe(200);
		expect(await both(OLD)).toEqual([200, 401]);
	});
}, 60_000);

test("whoever knows the old password keeps nothing by a sign-in or a change of it under way as it is reset", async () => {
	await served(async (server) => {
		const { post, auth, pool } = server;
		const act = acting(server);
		const email = "bob@example.com";
		await act.proved(email);
		const { password } = await auth.$context;
		const { verify } = password;
		const hash = async () =>
			(await pool.query("SELECT password FROM account")).rows[0].password;

		const link = await act.ask(email);
		const before = await hash();
		let resetting: Promise<LightMyRequestResponse> | undefined;
		password.verify = async (asked) => {
			const right = await verify(asked);
			password.verify = verify;
			resetting = act.reset(link, NEW);
			await vi.waitFor(async () => expect(await hash()).not.toBe(before));
			return right;
		};
		const late = await act.signIn(email, OLD);
		expect(late.statusCode).toBe(200);
		expect((await resetting)?.statusCode).toBe(200);
		expect(await act.signedIn(cookiesOf(late))).toBe(false);

		const session = cookiesOf(await act.signIn(email, NEW));
		const change = () =>
			post(
				"change-password",
				{ currentPassword: NEW, newPassword: "of-the-thief" },
				{ ...session, origin: new URL(baseUrl()).origin },
			);
		const next = await act.ask(email);
		password.verify = async (asked) => {
			password.verify = verify;
			const right = await verify(asked);
			resetting = act.reset(next, OLD);
			await Promise.race([resetting, setTimeout(500)]);
			return right;
		};
		expect((await change()).statusCode).toBe(200);
		expect((await resetting)?.statusCode).toBe(200);
		expect((await change()).statusCode).toBe(401);
		expect(await act.status(act.signIn(email, "of-the-thief"))).toBe(401);
		expect(await act.status(act.signIn(email, OLD))).toBe(200);
	});
}, 60_000);

test("a link names a client's own page for it and no other, and one sent before an account's password went makes none", async () => {
	await served(async (server) => {
		const { post, pool } = server;
		const act = acting(server);
		const email = "eve@example.com";
		await act.proved(email);
		const { origin } = new URL(baseUrl());
		for (const [redirectTo, page] of [
			["/admin/reset-password?next=//evil.example#x", "/admin/reset-password"],
			[`${origin}/anything?to=https://evil.example`, "/reset-password"],
			[`${origin}/reset-password/../elsewhere`, "/reset-password"],
			["", "/reset-password"],
		] as const) {
			const asked = await post("request-password-reset", { email, redirectTo });
			expect(asked.statusCode, redirectTo).toBe(200);
			const link = linkIn(await act.nextMail());
			expect(link.href.split("#")[0], redirectTo).toBe(`${origin}${page}`);
		}
		const last = act.mails().at(-1);
		await pool.query("DELETE FROM account");
		expect((await act.reset(last, NEW)).json()).toMatchObject({
			code: "INVALID_TOKEN",
		});
		expect((await pool.query("SELECT 1 FROM account")).rows).toEqual([]);
	});
}, 60_000);

test("a sign-in, a reset or a change of password left silent holds no reset, writes neither session nor password once one went past it, and such a reset's link still works", async () => {
	await served(async (server) => {
		const { post, auth } = server;
		const act = acting(server);
		vi.spyOn(console, "error").mockReturnValue();
		const email = "ivy@example.com";
		await act.proved(email);
		await act.proved("joe@example.com");
		const { password } = await auth.$context;
		const { verify, hash } = password;
		const held = (ask: () => Promise<LightMyRequestResponse>) => {
			const { promise: wakes, resolve: wake } = Promise.withResolvers<void>();
			const { promise: asleep, resolve: sleeps } =
				Promise.withResolvers<void>();
			const silent = async <A>(done: Promise<A>) => {
				Object.assign(password, { verify, hash });
				const answer = await done;
				sleeps();
				await wakes;
				return answer;
			};
			password.verify = (asked) => silent(verify(asked));
			password.hash = (asked) => silent(hash(asked));
			return { answer: ask(), asleep, wake };
		};
		const link = await act.ask(email);
		const joes = await act.ask("joe@example.com");
		const signIn = held(() => act.signIn(email, OLD));
		await signIn.asleep;
		const reset = held(() => act.reset(joes, NEW));
		await reset.asleep;
		expect((await act.reset(link, NEW)).statusCode).toBe(200);
		signIn.wake();
		expect((await signIn.answer).statusCode).toBe(503);
		expect(await act.count("session", email)).toBe(0);
		reset.wake();
		expect((await reset.answer).statusCode).toBe(503);
		expect((await act.reset(joes, NEW)).statusCode).toBe(200);

		const session = cookiesOf(await act.signIn(email, NEW));
		const next = await act.ask(email);
		const change = held(() =>
			post(
				"change-password",
				{ currentPassword: NEW, newPassword: "of-the-thief" },
				{ ...session, origin: new URL(baseUrl()).origin },
			),
		);
		await change.asleep;
		expect((await act.reset(next, OLD)).statusCode).toBe(200);
		change.wake();
		expect((await change.answer).statusCode).toBe(503);
		expect(await act.status(act.signIn(email, OLD))).toBe(200);
	});
}, 60_000);

test("an asking for a reset the database never answers is told of, naming nobody, and the next is sent its link", async () => {
	await served(async (server) => {
		const { post, pool } = server;
		const act = acting(server);
		const logged = vi.spyOn(console, "error").mockReturnValue();
		await act.proved("ivy@example.com");
		const { rows } = await pool.query(`SELECT id FROM "user"`);
		await act.proved("zoe@example.com");
		await pool.query(`CREATE FUNCTION silent() RETURNS trigger LANGUAGE plpgsql AS $$
			BEGIN PERFORM pg_sleep(30); RETURN NEW; END $$`);
		await pool.query(`CREATE TRIGGER silent BEFORE INSERT ON "verification" FOR EACH ROW
			WHEN (NEW.value = '${rows[0].id}') EXECUTE FUNCTION silent()`);
		vi.useFakeTimers({ toFake: ["Date"] });
		vi.setSystemTime(Date.now() + 61_000);
		for (const who of ["ivy", "zoe"])
			await post("request-password-reset", { email: `${who}@example.com` });
		await vi.waitFor(
			() => expect(act.mails().at(-1)).toContain("Choose a new password"),
			{ timeout: 15_000 },
		);
		expect(act.mails().at(-1)).toContain("zoe@example.com");
		expect(logged.mock.calls.join()).toContain("silent");
		expect(logged.mock.calls.join()).not.toContain("@example.com");
		await pool.query(
			`SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname = current_database() AND wait_event = 'PgSleep'`,
		);
	});
}, 60_000);

test("a reset that cannot end the account's keys changes nothing, and its link still works", async () => {
	await served(async (server) => {
		const { pool } = server;
		const act = acting(server);
		vi.spyOn(console, "error").mockReturnValue();
		const email = "joe@example.com";
		await act.proved(email);
		await pool.query(
			`INSERT INTO "apiKey" (id, "userId", name, hash) SELECT 'k', id, 'k', 'an-obviously-fake-hash' FROM "user"`,
		);
		await pool.query(`CREATE FUNCTION refused() RETURNS trigger LANGUAGE plpgsql AS $$
			BEGIN RAISE EXCEPTION 'refused'; END $$`);
		await pool.query(
			`CREATE TRIGGER refused BEFORE DELETE ON "apiKey" EXECUTE FUNCTION refused()`,
		);
		const link = await act.ask(email);
		expect((await act.reset(link, NEW)).statusCode).toBe(500);
		expect(await act.status(act.signIn(email, NEW))).toBe(401);
		expect(await act.status(act.signIn(email, OLD))).toBe(200);
		await pool.query(`DROP TRIGGER refused ON "apiKey"`);
		expect((await act.reset(link, NEW)).statusCode).toBe(200);
		expect(await act.count("apiKey", email)).toBe(0);
	});
}, 60_000);

test("an address is sent a stated number of emails an hour, whoever asks and for whatever, and as many as anybody asks for leave its owner a link", async () => {
	await served(async (server) => {
		const { post } = server;
		const act = acting(server);
		const logged = vi.spyOn(console, "error").mockReturnValue();
		const email = "mia@example.com";
		await act.proved(email);
		const four = [9, 10, 11, 12].map((n) => `203.0.113.${n}`);
		const fromFour = async (path: string, payload: object) => {
			vi.useFakeTimers({ toFake: ["Date"] });
			for (let n = 0; n < MOST_AN_HOUR; n++) {
				vi.setSystemTime(Date.now() + 61_000);
				for (const from of four)
					expect((await post(path, payload, {}, from)).statusCode).toBe(200);
			}
			vi.useRealTimers();
		};
		const resets = () =>
			act.mails().filter((mail) => mail.includes("Choose a new password"));
		await fromFour("sign-up/email", { email, password: NEW, name: "N" });
		await vi.waitFor(() =>
			expect(act.mails()).toHaveLength(MOST_FROM_ALL - KEPT_FOR_RESETS),
		);
		await fromFour("request-password-reset", { email });
		await vi.waitFor(() => expect(resets()).toHaveLength(KEPT_FOR_RESETS));
		await vi.waitFor(() =>
			expect(logged.mock.calls.join()).toContain("KEPT_FOR_RESETS"),
		);
		expect(act.mails()).toHaveLength(MOST_FROM_ALL);
	});
}, 60_000);
