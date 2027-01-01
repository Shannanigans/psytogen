import { Effect } from "effect";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { mailPort } from "../../../ports/mail.ts";
import { REQUESTS_A_SECOND, resend } from "./index.ts";

const message = {
	to: "ada@example.com",
	subject: "A subject",
	text: "A text",
	key: "a-key",
};

beforeEach(() => {
	vi.stubEnv("RESEND_API_KEY", "re_an_obviously_fake_key");
	vi.stubEnv("MAIL_FROM", "Site <site@example.com>");
});

afterEach(() => {
	vi.unstubAllGlobals();
	vi.unstubAllEnvs();
	vi.restoreAllMocks();
});

test("the adapter holds its port's contract", async () => {
	vi.stubGlobal("fetch", async () => Response.json({ id: "1" }));
	await Effect.runPromise(mailPort.contract(resend.make()));
});

test("a message not sent is told by its status, never by Resend's words, which quote the address", async () => {
	const logged = vi.spyOn(console, "error").mockReturnValue();
	const answers = [422, 429, 401, 500].map((status) =>
		Response.json({ message: `Invalid ${message.to}` }, { status }),
	);
	vi.stubGlobal("fetch", async () => {
		const answer = answers.shift();
		if (answer === undefined) throw new Error(`no route to ${message.to}`);
		return answer;
	});
	const sent = [];
	for (let n = 0; n < 5; n += 1) {
		sent.push(await Effect.runPromise(resend.make().send(message)));
	}
	expect(sent).toEqual([
		"refused",
		"held",
		"held",
		"unreachable",
		"unreachable",
	]);
	expect(logged).toHaveBeenCalledTimes(5);
	expect(logged.mock.calls.join()).not.toContain("@");
});

test("messages sent at one moment leave no faster than the rate, each with its headers and key", async () => {
	const calls: { at: number; init: RequestInit }[] = [];
	vi.stubGlobal("fetch", async (_url: string, init: RequestInit) => {
		calls.push({ at: performance.now(), init });
		return Response.json({ id: "1" });
	});
	const headers = { "List-Unsubscribe": "<https://site.example.com/off>" };
	const { send } = resend.make();
	await Promise.all(
		["1", "2", "3"].map((key) =>
			Effect.runPromise(send({ ...message, key, headers })),
		),
	);
	const [first, , third] = calls;
	expect((third?.at ?? 0) - (first?.at ?? 0)).toBeGreaterThan(
		(2 * 1000) / REQUESTS_A_SECOND - 20,
	);
	expect(JSON.parse(String(first?.init.body))).toMatchObject({ headers });
	expect(
		calls.map(({ init }) => new Headers(init.headers).get("idempotency-key")),
	).toEqual(["1", "2", "3"]);
});
