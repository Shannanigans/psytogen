import {
	createStaticHandler,
	RouterContextProvider,
	type StaticHandlerContext,
} from "react-router";
import { expect, test, vi } from "vitest";
import { callerContext } from "../context.ts";
import * as ConfirmPage from "../pages/ConfirmPage.tsx";
import * as LeavePage from "../pages/LeavePage.tsx";

test.each([
	["confirm", ConfirmPage],
	["leave", LeavePage],
] as const)(
	"opening the page of a link made to %s presses nothing, by GET or HEAD; only its button does",
	async (_press, page) => {
		const pressed = vi.fn(async () => ({}));
		const context = new RouterContextProvider();
		context.set(callerContext, {
			mailingList: { confirm: pressed, leave: pressed, joinStart: pressed },
		} as never);
		const { query } = createStaticHandler([
			{ path: "/link", ...page } as never,
		]);
		const open = (method: string) =>
			query(
				new Request("https://site.example.com/link?token=the-token", {
					method,
				}),
				{ requestContext: context },
			) as Promise<StaticHandlerContext>;
		for (const method of ["GET", "HEAD"]) {
			expect((await open(method)).statusCode).toBe(200);
		}
		expect(pressed).not.toHaveBeenCalled();
		await open("POST");
		expect(pressed.mock.calls).toEqual([[{ token: "the-token" }]]);
	},
);

test("a mail program's one-click post to the link takes its address off, with no page opened, no session and no origin", async () => {
	const leave = vi.fn(async () => ({}));
	const context = new RouterContextProvider();
	context.set(callerContext, { mailingList: { leave } } as never);
	const { query } = createStaticHandler([
		{ path: "/link", ...LeavePage } as never,
	]);
	const answered = (await query(
		new Request("https://site.example.com/link?token=the-token", {
			method: "POST",
			body: new URLSearchParams({ "List-Unsubscribe": "One-Click" }),
		}),
		{ requestContext: context },
	)) as StaticHandlerContext;
	expect(answered.statusCode).toBe(200);
	expect(leave.mock.calls).toEqual([[{ token: "the-token" }]]);
});
