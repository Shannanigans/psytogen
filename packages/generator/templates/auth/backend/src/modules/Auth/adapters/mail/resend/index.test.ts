import { Effect } from "effect";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { mailPort } from "../../../ports/mail.ts";
import { resend } from "./index.ts";

const message = {
	to: "ada@example.com",
	subject: "A subject",
	text: "https://example.com/verify-email?token=a-fake-token",
};

const answering = (answer: () => Promise<Response>) => {
	const asked = vi.fn((_url: string, _request: RequestInit) => answer());
	vi.stubGlobal("fetch", asked);
	return asked;
};

const whyNot = async () => {
	const logged = vi.spyOn(console, "error").mockReturnValue();
	await Effect.runPromise(Effect.flip(resend.make().send(message)));
	const line = logged.mock.calls.join();
	logged.mockRestore();
	return /not sent: (.*?);/.exec(line)?.[1];
};

beforeEach(() => {
	vi.stubEnv("RESEND_API_KEY", "re_an_obviously_fake_key");
	vi.stubEnv("MAIL_FROM", "Shop <shop@example.com>");
});

afterEach(() => {
	vi.unstubAllGlobals();
	vi.unstubAllEnvs();
});

test("the adapter holds its port's contract", async () => {
	answering(async () => Response.json({ id: "1" }));
	await Effect.runPromise(mailPort.contract(resend.make()));
});

test("one request to Resend, with the key, the from-address and the message, given a time to answer in", async () => {
	const asked = answering(async () => Response.json({ id: "1" }));
	await Effect.runPromise(resend.make().send(message));
	expect(asked).toHaveBeenCalledOnce();
	const [url, request] = asked.mock.calls[0] ?? [];
	expect(url).toBe("https://api.resend.com/emails");
	expect(request).toMatchObject({
		method: "POST",
		headers: { authorization: "Bearer re_an_obviously_fake_key" },
		signal: expect.any(AbortSignal),
	});
	expect(JSON.parse(String(request?.body))).toEqual({
		from: "Shop <shop@example.com>",
		...message,
	});
});

test("what stopped a message is told by status and by Resend's name for it, never by its words, which may quote the address", async () => {
	answering(async () =>
		Response.json(
			{ name: "validation_error", message: "ada@example.com is refused" },
			{ status: 403 },
		),
	);
	expect(await whyNot()).toBe("Resend answered 403 validation_error");
	answering(async () => new Response("ada@example.com", { status: 502 }));
	expect(await whyNot()).toBe("Resend answered 502");
	answering(async () => {
		throw new TypeError("fetch failed for ada@example.com");
	});
	expect(await whyNot()).toBe("Resend was not reached");
	answering(async () => {
		throw new DOMException("too long", "TimeoutError");
	});
	expect(await whyNot()).toBe("Resend did not answer in 10 seconds");
});

test("with no key it is not made, and says which setting is missing", () => {
	vi.stubEnv("RESEND_API_KEY", "");
	expect(() => resend.make()).toThrow(/RESEND_API_KEY\b[^.]* not set\./);
});
