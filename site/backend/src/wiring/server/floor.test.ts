import { memoryStore, type Store } from "@psytogen/flow";
import { Effect } from "effect";
import { afterEach, expect, test } from "vitest";
import { registration } from "../../modules/MailingList/registration.ts";
import { ANSWERED_AFTER_MS } from "../../paths/web.ts";
import { useFlowStore, useFlows } from "../../providers/offers/offers.ts";
import { buildApp } from "./app.ts";

const EMAIL = "ada@example.com";

afterEach(() => {
	useFlowStore(undefined);
	useFlows(undefined);
});

test("a press to join, whose write takes half the floor, is answered at the same floor, however the procedure's path is spelled", async () => {
	const inner = memoryStore();
	const slow: Store = {
		...inner,
		append: (writes, options) =>
			Effect.andThen(
				Effect.sleep(ANSWERED_AFTER_MS / 2),
				inner.append(writes, options),
			),
	};
	useFlowStore(slow);
	useFlows(registration.flows);
	const app = buildApp();
	const press = (url: string, payload: object) =>
		app.inject({ method: "POST", url, payload });
	try {
		// The first request of a process is slower than its floor by the code it loads.
		await press("/trpc/mailingList.joinStart", { email: EMAIL });
		const took = [];
		for (const [url, payload] of [
			["/trpc/mailingList.joinStart", { email: EMAIL }],
			["/trpc/mailingList%2EjoinStart", { email: EMAIL }],
		] as const) {
			const sent = performance.now();
			await press(url, payload);
			took.push(performance.now() - sent);
		}
		for (const each of took) {
			// A timer may fire up to a millisecond before its time.
			expect(each).toBeGreaterThanOrEqual(ANSWERED_AFTER_MS - 1);
			expect(Math.abs(each - (took[0] ?? 0))).toBeLessThan(
				ANSWERED_AFTER_MS / 4,
			);
		}
	} finally {
		await app.close();
	}
});
