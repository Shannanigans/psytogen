import { TRPCClientError } from "@trpc/client";
import type { ReactNode } from "react";
import { renderToString } from "react-dom/server";
import { MemoryRouter } from "react-router";
import { expect, test } from "vitest";
import {
	AddressBand,
	flowId,
	JOIN,
	LEAVE,
	LeaveForm,
	type Status,
	settled,
	WaitlistForm,
	type Words,
} from "./WaitlistForm.tsx";

const render = (node: ReactNode) =>
	renderToString(<MemoryRouter>{node}</MemoryRouter>);

const band = (words: Words, status: Status, ready = true) =>
	render(
		<AddressBand
			words={words}
			status={status}
			ready={ready}
			email=""
			onEmail={() => {}}
			onSubmit={() => {}}
		/>,
	);

const FORMS = [
	{ name: "the form that joins", words: JOIN, Form: WaitlistForm },
	{ name: "the form that takes off", words: LEAVE, Form: LeaveForm },
] as const;

const linesOf = (words: Words) => ({
	done: words.done,
	refused: "That is not an email address.",
	failed: "The address was not sent. Try again in a moment.",
});

test.each(FORMS)(
	"$name, as the server renders it: its sentence, one field, one button not yet pressable, the line for a browser without JavaScript, and no answer",
	({ words, Form }) => {
		const html = render(<Form />);
		expect(html).toContain(words.lead);
		expect(html).toContain(words.press);
		expect(html.match(/<input[\s>]/g)).toHaveLength(1);
		expect(html.match(/<button[\s>]/g)).toHaveLength(1);
		expect(html).toMatch(/<button [^>]*disabled=""/);
		expect(html).toContain("<noscript>This form needs JavaScript.</noscript>");
		expect(html).toMatch(/<form [^>]*noValidate=""/i);
		expect(html).not.toMatch(/<form [^>]*action=/);
		for (const line of Object.values(linesOf(words)))
			expect(html).not.toContain(line);
	},
);

test("the home page's form says what an address is kept for, and links to the page that says how it is taken off", () => {
	const html = render(<WaitlistForm />);
	expect(html).toContain(
		"Your address is kept to tell you when Psytogen opens, and for nothing else.",
	);
	expect(html).toContain('href="/privacy"');
});

test.each(FORMS)(
	"$name: each answer holds its own line and neither of the others; the button is pressable once ready, but not while a press is sent",
	({ words }) => {
		const lines = linesOf(words);
		for (const line of Object.values(lines)) {
			expect(band(words, "idle")).not.toContain(line);
			expect(band(words, "sending")).not.toContain(line);
		}
		for (const [status, line] of Object.entries(lines)) {
			const html = band(words, status as keyof typeof lines);
			expect(html).toContain(line);
			for (const other of Object.values(lines).filter((each) => each !== line))
				expect(html).not.toContain(other);
		}
		expect(band(words, "done")).toContain('aria-label="holds"');
		expect(band(words, "refused")).toContain('aria-label="fails"');
		expect(band(words, "failed")).toContain('aria-label="fails"');
		expect(band(words, "idle")).not.toMatch(/<button [^>]*disabled=""/);
		expect(band(words, "sending")).toMatch(/<button [^>]*disabled=""/);
		expect(band(words, "idle", false)).toMatch(/<button [^>]*disabled=""/);
	},
);

test("a press is done where the server accepts it, whatever it answers; refused for a BAD_REQUEST; failed for anything else", async () => {
	const refusedAs = (code: string, httpStatus: number) =>
		new TRPCClientError("[]", {
			result: {
				error: { code: -32600, message: "[]", data: { code, httpStatus } },
			},
		});
	for (const answer of [true, false, undefined]) {
		expect(await settled(async () => answer)).toBe("done");
	}
	for (const [error, said] of [
		[refusedAs("BAD_REQUEST", 400), "refused"],
		[refusedAs("TOO_MANY_REQUESTS", 429), "failed"],
		[new TypeError("fetch failed"), "failed"],
	] as const) {
		expect(await settled(() => Promise.reject(error))).toBe(said);
	}
});

test("a flow id is 32 hexadecimal digits of 16 random bytes, another each time", () => {
	expect(flowId((bytes) => bytes.fill(0xab))).toBe("ab".repeat(16));
	expect(flowId()).toMatch(/^[0-9a-f]{32}$/);
	expect(flowId()).not.toBe(flowId());
});
