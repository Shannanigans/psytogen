import { Effect } from "effect";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { mailPort } from "../../../ports/mail.ts";
import { resend } from "./index.ts";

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
	const answers = [422, 429, 500].map((status) =>
		Response.json({ message: `Invalid ${message.to}` }, { status }),
	);
	vi.stubGlobal("fetch", async () => {
		const answer = answers.shift();
		if (answer === undefined) throw new Error(`no route to ${message.to}`);
		return answer;
	});
	const sent = [];
	for (let n = 0; n < 4; n += 1) {
		sent.push(await Effect.runPromise(resend.make().send(message)));
	}
	expect(sent).toEqual([
		"refused",
		"unreachable",
		"unreachable",
		"unreachable",
	]);
	expect(logged).toHaveBeenCalledTimes(4);
	expect(logged.mock.calls.join()).not.toContain("@");
});
